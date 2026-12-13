// Step P: privacy hardening P1–P6.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createAuditLog, AUDIT_RETENTION_DAYS } from '../cloud/audit.js';
import { SESSION_IDLE_MS } from '../cloud/sessions.js';
import { maskedLabel } from '../cloud/identity.js';
import { demoPersonas } from '../cloud/demo.js';
import { LANG } from '../cloud/lang.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { startBridge } from '../bridge/bridge.js';
import { afterSpeaking, idleExpired, CLIENT_IDLE_MS, needsSpeechNotice } from '../web/src/convo.js';
import { tempSeededDb, waitFor, quiet, loginAs, postJson, seedMember } from './helpers.js';

const MIN = 60 * 1000;
let cloud, base, db, adapter, bridge;
let offset = 0;
const TOKEN = 'tok-a';

before(async () => {
  db = tempSeededDb();
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKEN }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, env: {}, now: () => Date.now() + offset });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createSqlViewAdapter(db.path);
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'A', token: TOKEN, tier: 'STANDARD', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('A'));
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  db?.cleanup();
});

/** A throwaway cloud with its own env (no bridges needed). */
async function withCloud(env, fn) {
  const c = createCloud({ tenants: createTenantStore([{ societyId: 'A', nameMl: 'x', nameEn: 'x', tier: 'STANDARD', pairingToken: 't' }]), log: quiet, env });
  const { port } = await c.listen(0, '127.0.0.1');
  try {
    return await fn(`http://127.0.0.1:${port}`, c);
  } finally {
    await c.close();
  }
}

test('P1: before the PIN only masked labels (first letter + ••last4); the full name only after login', async () => {
  assert.equal(maskedLabel('ലക്ഷ്മി', 'A1001'), 'ല… ••1001');
  assert.equal(maskedLabel('Lakshmi', 'A1001'), 'L… ••1001');
  assert.equal(maskedLabel('कमला देवी', 'C3001'), 'क… ••3001');
  assert.equal(maskedLabel('पूजा', 'C3002'), 'पू… ••3002', 'whole first grapheme, vowel sign included');
  const lakshmi = seedMember('A', 'A1001');
  const r = await postJson(base, '/api/login/phone', { societyId: 'A', phone: lakshmi.phone });
  for (const m of r.body.members) {
    assert.deepEqual(Object.keys(m).sort(), ['acctLast4', 'label', 'labelEn', 'memberId']);
    assert.match(m.label, /^.{1,3}… ••\d{4}$/u);
  }
  assert.doesNotMatch(JSON.stringify(r.body), /Lakshmi|Ammini|ലക്ഷ്മി|അമ്മിണി/);
  const login = await postJson(base, '/api/login/pin', { societyId: 'A', phone: lakshmi.phone, memberId: 'A1001', pin: lakshmi.demoPin });
  assert.equal(login.body.member.nameEn, 'Lakshmi', 'full name after a successful PIN login');
  // the judge's guide tells judges which masked label to pick
  assert.equal(demoPersonas()[0].members[0].label, 'ല… ••1001');
});

test('P2: Quiet mode strings in every language; quiet mode never starts the mic by itself', () => {
  for (const l of ['ml', 'hi', 'en']) for (const k of ['quietMode', 'quietTip']) assert.ok(LANG[l].ui[k], `${l}.${k}`);
  assert.equal(LANG.en.ui.quietTip, 'In a crowd? Turn on Quiet mode.');
  assert.equal(LANG.ml.ui.quietMode, 'ശബ്ദമില്ലാതെ');
  assert.equal(LANG.hi.ui.quietMode, 'चुपचाप');
  assert.equal(afterSpeaking({ kind: 'answer', convoMode: true, active: true, quiet: true }), 'stop');
  assert.equal(afterSpeaking({ kind: 'answer', convoMode: true, active: true, quiet: false }), 'follow-up');
  const ask = readFileSync(new URL('../web/src/AskScreen.jsx', import.meta.url), 'utf8');
  assert.match(ask, /store\.get\('quietMode'\)/, 'remembered on the device');
});

test('P3: END logs out (the cookie stops working); server idle timeout is 5 minutes and configurable', async () => {
  const cookie = await loginAs(base, 'A', 'A1003');
  const end = await postJson(base, '/api/ask', { transcript: 'മതി' }, cookie);
  assert.equal(end.body.kind, 'end');
  assert.equal(end.body.loggedOut, true);
  assert.match(end.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await postJson(base, '/api/ask', { transcript: 'loan ethra' }, cookie)).status, 401);

  assert.equal(SESSION_IDLE_MS, 5 * MIN);
  const c2 = await loginAs(base, 'A', 'A1004');
  offset += 4 * MIN;
  assert.equal((await postJson(base, '/api/ask', { transcript: 'loan ethra' }, c2)).status, 200);
  offset += 5 * MIN;
  assert.equal((await postJson(base, '/api/ask', { transcript: 'loan ethra' }, c2)).status, 401, '5 idle minutes');
  offset = 0;

  let t = 0;
  const c = createCloud({ tenants: createTenantStore([]), log: quiet, env: { SESSION_IDLE_MS: '60000' }, now: () => t });
  const tok = c.sessions.create({ societyId: 'A', memberId: 'A1001', phone: '9847012041' });
  t = 59000;
  assert.ok(c.sessions.get(tok));
  t = 59000 + 60000;
  assert.equal(c.sessions.get(tok), null, 'SESSION_IDLE_MS respected');
  await c.close();

  assert.equal(CLIENT_IDLE_MS, 3 * MIN, 'the app logs out after 3 minutes with no question');
  assert.equal(idleExpired(0, 3 * MIN - 1), false);
  assert.equal(idleExpired(0, 3 * MIN), true);
  for (const l of ['ml', 'hi', 'en']) assert.ok(LANG[l].ui.safeLogout);
  assert.match(LANG.en.ui.safeLogout, /^For your safety, logged out/);
});

test('P4: one-time speech notice before the first mic use, with OK and Type instead', () => {
  assert.equal(needsSpeechNotice(null), true);
  assert.equal(needsSpeechNotice('ok'), false);
  assert.equal(LANG.en.ui.speechNotice, "Your question is turned into text by your browser's speech service. Your account details are never sent to it.");
  for (const l of ['ml', 'hi']) assert.ok(LANG[l].ui.speechNotice);
  const ask = readFileSync(new URL('../web/src/AskScreen.jsx', import.meta.url), 'utf8');
  assert.match(ask, /acceptSpeechNotice/);
  assert.match(ask, /LU\.typeInstead/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes(LANG.en.ui.speechNotice), 'same line in the README privacy section');
});

test('P5: ADMIN_PASSWORD protects /admin and /api/admin/*; open without it and in DEMO_PUBLIC', async () => {
  await withCloud({ ADMIN_PASSWORD: 's3cret' }, async (b) => {
    const no = await fetch(b + '/api/admin/state');
    assert.equal(no.status, 401);
    assert.match(no.headers.get('www-authenticate'), /^Basic/);
    assert.equal((await fetch(b + '/admin', { headers: { accept: 'text/html' } })).status, 401);
    const bad = await fetch(b + '/api/admin/state', { headers: { authorization: 'Basic ' + Buffer.from('admin:nope').toString('base64') } });
    assert.equal(bad.status, 401);
    const ok = await fetch(b + '/api/admin/state', { headers: { authorization: 'Basic ' + Buffer.from('admin:s3cret').toString('base64') } });
    assert.equal(ok.status, 200);
    assert.equal((await fetch(b + '/api/health')).status, 200, 'member endpoints are not behind it');
  });
  await withCloud({}, async (b) => assert.equal((await fetch(b + '/api/admin/state')).status, 200));
  await withCloud({ ADMIN_PASSWORD: 's3cret', DEMO_PUBLIC: '1' }, async (b) => assert.equal((await fetch(b + '/api/admin/state')).status, 200, 'public demo stays open'));
});

test('P6: audit rows older than AUDIT_RETENTION_DAYS (default 90) are purged', async () => {
  assert.equal(AUDIT_RETENTION_DAYS, 90);
  let t = Date.parse('2026-01-01T00:00:00Z');
  const log = createAuditLog({ now: () => t });
  log.add({ societyId: 'A', memberId: 'A1001', channel: 'app', intent: 'GET_LOAN', outcome: 'OK' });
  t += 60 * 24 * 3600 * 1000;
  log.add({ societyId: 'A', memberId: 'A1002', channel: 'app', intent: 'GET_LOAN', outcome: 'OK' });
  t += 31 * 24 * 3600 * 1000; // first row is now 91 days old
  assert.equal(log.purge(), 1);
  assert.deepEqual(log.all().map((r) => r.memberId), ['A1002']);
  await withCloud({ AUDIT_RETENTION_DAYS: '7' }, async (_b, c) => assert.equal(c.audit.retentionDays, 7));
});

test('notice composer warns against dictating balances; README has a Privacy section', () => {
  const admin = readFileSync(new URL('../web/src/Admin.jsx', import.meta.url), 'utf8');
  assert.ok(admin.includes("Don't dictate balances or account numbers. Reminders are created automatically."));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /^## Privacy$/m);
  for (const w of ['Wispr Flow', 'WhatsApp', 'AUDIT_RETENTION_DAYS', 'ADMIN_PASSWORD', 'SESSION_IDLE_MS']) assert.ok(readme.includes(w), w);
});
