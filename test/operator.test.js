// G3 operator console, for real against two bridges: scenes go through the existing mode / toggle
// paths, act -> announce -> 10 s undo restores the previous state exactly, "next judge" needs a yes,
// every command is logged, and "power cut at Nila" gives the saved-figures (today's close) answer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { sourceChip } from '../web/src/answerView.js';
import { UNDO_MS } from '../cloud/operator.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, memberClient, loginAs, NO_LIMITS } from './helpers.js';

const TOKENS = { A: 'tok-a', B: 'tok-b' };
let cloud, base, dbA, expB, adA, adB, brA, brB;
let skew = 0; // fake clock offset, to step past the undo window
const clock = () => Date.now() + skew;

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila Vanitha Co-operative Society', tier: 'STANDARD', pairingToken: TOKENS.A },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar Mahila Co-operative Society', tier: 'LITE', pairingToken: TOKENS.B },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', rateLimits: NO_LIMITS, now: clock });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  const common = { cloudUrl: `ws://127.0.0.1:${port}/bridge`, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 };
  adA = createSqlViewAdapter(dbA.path);
  adB = createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet });
  brA = startBridge({ ...common, societyId: 'A', token: TOKENS.A, tier: 'STANDARD', adapter: adA });
  brB = startBridge({ ...common, societyId: 'B', token: TOKENS.B, tier: 'LITE', adapter: adB });
  await waitFor(() => cloud.hub.isOnline('A') && cloud.hub.isOnline('B'));
});

after(async () => {
  brA?.stop();
  brB?.stop();
  adA?.close();
  adB?.close();
  await cloud?.close();
  dbA?.cleanup();
  expB?.cleanup();
});

const say = async (text, by = 'voice') => (await fetch(base + '/api/operator/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, by }) })).json();
const tap = async (scene, societyId) => (await fetch(base + '/api/operator/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene, societyId, by: 'tap' }) })).json();
const state = async () => (await fetch(base + '/api/operator/state')).json();
const memberPost = memberClient(() => base);
const soc = (st, id) => st.societies.find((s) => s.societyId === id);

test('strict mode for Periyar: applied at once, announced, and undo restores the previous mode exactly', async () => {
  assert.equal(soc(await state(), 'B').mode, 'RESILIENT');
  const r = await say('strict mode for Periyar');
  assert.equal(r.outcome, 'APPLIED');
  assert.match(r.say, /^Done\. Periyar is in strict mode.*Say undo to go back\.$/);
  assert.ok(r.undoUntil);
  assert.equal(cloud.tenants.get('B').mode, 'STRICT');
  const u = await say('undo');
  assert.equal(u.outcome, 'UNDONE');
  assert.equal(cloud.tenants.get('B').mode, 'RESILIENT');
  assert.equal((await say('undo')).outcome, 'NOTHING_TO_UNDO', 'one undo per change');
});

test('undo works for 10 seconds only', async () => {
  await tap('INTERNET_4G', 'B');
  await waitFor(() => cloud.hub.status('B').sim.internet === '4g');
  skew += UNDO_MS + 1000;
  assert.equal((await say('undo')).outcome, 'NOTHING_TO_UNDO');
  assert.equal(cloud.hub.status('B').sim.internet, '4g');
  await say('normal day');
  await waitFor(() => cloud.hub.status('B').sim.internet === 'broadband');
});

test('G-v5: "power cut at Nila" -> the phone gets the saved-figures answer (today\'s close + time); undo -> live again', async () => {
  const r = await say('power cut at Nila');
  assert.equal(r.outcome, 'APPLIED');
  assert.match(r.say, /today's close/);
  await waitFor(async () => (await memberPost('/api/query', { societyId: 'A', memberId: 'A1003', intent: 'GET_LOAN' })).body.source === 'snapshot', { timeoutMs: 5000, stepMs: 100 });
  const ans = (await memberPost('/api/query', { societyId: 'A', memberId: 'A1003', intent: 'GET_LOAN' })).body;
  const chip = sourceChip({ kind: 'answer', ...ans });
  assert.equal(chip.kind, 'snapshot', 'amber banner with the time (S-M6 saved figures)');
  assert.ok(Date.parse(chip.asOf), 'the banner shows a time');
  assert.equal((await say('undo')).outcome, 'UNDONE');
  await waitFor(async () => (await memberPost('/api/query', { societyId: 'A', memberId: 'A1003', intent: 'GET_LOAN' })).body.source === 'live', { timeoutMs: 5000, stepMs: 100 });
});

test('status: one line per society (online, mode, last answer source)', async () => {
  const r = await say('status');
  assert.equal(r.outcome, 'STATUS');
  assert.match(r.say, /Nila: online, strict mode, last answer live records\./);
  assert.match(r.say, /Periyar: online, resilient mode/);
});

test('unknown and near-miss commands change nothing and list what it can do', async () => {
  const before = JSON.stringify((await state()).societies.map(({ lastSource, ...s }) => s));
  for (const t of ['make Periyar richer', 'power cut', 'undo the strict mode', 'delete everything']) {
    const r = await say(t);
    assert.equal(r.ok, false, t);
  }
  assert.match((await say('make tea')).say, /^I can do: /);
  assert.match((await say('resilient')).say, /^Which society\?/);
  assert.equal(JSON.stringify((await state()).societies.map(({ lastSource, ...s }) => s)), before);
});

test('next judge: needs a yes; then sessions end, PINs unlock, epoch changes, scenes back to normal', async () => {
  const cookie = await loginAs(base, 'A', 'A1003');
  assert.ok(cookie);
  await say('Periyar on 4G');
  const epoch0 = (await (await fetch(base + '/api/epoch')).json()).epoch;
  const ask = await say('next judge');
  assert.equal(ask.outcome, 'CONFIRM');
  assert.equal(ask.confirmPending, true);
  assert.match(ask.say, /Say yes/);
  assert.equal((await fetch(base + '/api/session', { headers: { cookie } })).status, 200, 'nothing happens before the yes');
  assert.equal((await say('no')).outcome, 'CANCELLED');
  assert.equal((await say('yes')).outcome, 'NOTHING_TO_CONFIRM', 'a yes needs a fresh "next judge"');
  await say('next judge');
  const done = await say('yes');
  assert.ok(['NEXT_JUDGE', 'NEXT_JUDGE_PARTIAL'].includes(done.outcome), done.say);
  assert.equal((await fetch(base + '/api/session', { headers: { cookie } })).status, 401, 'everyone logged out');
  const epoch1 = (await (await fetch(base + '/api/epoch')).json()).epoch;
  assert.ok(epoch1 && epoch1 !== epoch0, 'devices see a new epoch');
  assert.equal(done.active, 'NORMAL');
  await waitFor(() => cloud.hub.status('B').sim.internet === 'broadband');
  assert.equal((await say('undo')).outcome, 'NOTHING_TO_UNDO', 'next judge is not undoable');
});

test('every command is in the log with operator, scene, voice|tap and outcome; no member data', async () => {
  const { log } = await state();
  assert.ok(log.length >= 10);
  for (const row of log) {
    assert.deepEqual(Object.keys(row).sort(), ['by', 'command', 'operator', 'outcome', 'scene', 'societyId', 'ts']);
    assert.ok(['voice', 'tap'].includes(row.by));
  }
  assert.ok(log.some((r) => r.by === 'tap' && r.scene === 'INTERNET_4G'));
  assert.ok(log.some((r) => r.scene === 'NEXT_JUDGE' && r.outcome.startsWith('NEXT_JUDGE')));
  assert.ok(!JSON.stringify(log).match(/₹|A1003|loanOutstanding/));
});

test('T-15: the operator console is not linked from any member or society page', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../web/src/', import.meta.url);
  for (const f of readdirSync(dir)) {
    if (!/\.(jsx?|css)$/.test(f) || ['Operator.jsx', 'main.jsx'].includes(f)) continue;
    assert.ok(!readFileSync(new URL(f, dir), 'utf8').includes('/operator'), `${f} links to /operator`);
  }
  const op = readFileSync(new URL('Operator.jsx', dir), 'utf8');
  assert.match(op, /data\.speech\?\.label/, 'operator console shows the speech provider status (F)');
  assert.match(op, /data\.ai\?\.label/);
});
