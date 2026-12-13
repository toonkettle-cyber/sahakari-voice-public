// Step C: the society speaks first — due-date reminders and notices, heard in the app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { createNoticeStore, cleanNotice, dueWithin, MAX_NOTICE } from '../cloud/notices.js';
import { tempSocietyBExport, waitFor, quiet, loginAs, postJson, NO_LIMITS } from './helpers.js';

let cloud, base, exp, adapter, bridge;
const TOKEN = 'test-token-b';
const NOW = Date.parse('2026-11-30T10:00:00+05:30'); // B's next due date is 5 Dec 2026: within 10 days

before(async () => {
  exp = tempSocietyBExport();
  const tenants = createTenantStore([{ societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKEN }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, env: {}, rateLimits: NO_LIMITS, now: () => NOW, ivrRingDelayMs: 10 });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createCsvExportAdapter({ exportDir: exp.exportDir, copyDir: exp.copyDir, refreshMs: 0, log: quiet });
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'B', token: TOKEN, tier: 'LITE', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('B'));
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  exp?.cleanup();
});

const get = async (path, cookie) => {
  const r = await fetch(base + path, { headers: cookie ? { cookie } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

test('notice text: plain, at most 300 characters; longer is rejected', async () => {
  assert.equal(cleanNotice('  Meeting on  Friday\n10am  '), 'Meeting on Friday 10am');
  assert.equal(cleanNotice('x'.repeat(MAX_NOTICE)), 'x'.repeat(MAX_NOTICE));
  assert.equal(cleanNotice('x'.repeat(MAX_NOTICE + 1)), null);
  assert.equal(cleanNotice('   '), null);
  assert.equal(cleanNotice(42), null);
  const r = await postJson(base, '/api/admin/societies/B/notice', { text: 'y'.repeat(301) });
  assert.equal(r.status, 400);
  assert.equal(dueWithin('2026-12-05', '2026-11-30'), true);
  assert.equal(dueWithin('2026-12-15', '2026-11-30'), false);
  assert.equal(dueWithin('2026-11-29', '2026-11-30'), false);
});

test('due-date reminders: first name + date only, never a balance; audited as SENT with a count', async () => {
  const r = await postJson(base, '/api/admin/societies/B/reminders', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, 10, 'every B member is due on 5 Dec');
  const ramya = cloud.notices.unreadFor('B', 'B2002');
  assert.equal(ramya.length, 1);
  const row = ramya[0];
  assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'id', 'kind', 'memberId', 'societyId', 'text', 'textEn']);
  assert.equal(row.kind, 'reminder');
  assert.equal(row.textEn, 'Ramya, your next instalment is due on 5 December 2026.');
  assert.match(row.text, /^രമ്യ, നിങ്ങളുടെ അടുത്ത അടവ് ഡിസംബർ 5-ന് ആണ്\.$/);
  for (const t of [row.text, row.textEn]) assert.doesNotMatch(t, /₹|രൂപ|\d{1,3},\d{3}|2,500|65,000/, 'no amounts');
  const sent = cloud.audit.all().find((a) => a.intent === 'REMINDER' && a.outcome === 'SENT');
  assert.equal(sent.channel, 'notice');
  assert.equal(sent.count, 10);
  assert.ok(!('text' in sent));
});

test('the inbox is session-scoped: Janaki cannot read or mark Ramya’s reminder', async () => {
  const ramya = await loginAs(base, 'B', 'B2002');
  const janaki = await loginAs(base, 'B', 'B2001');
  assert.equal((await get('/api/inbox')).status, 401, 'no session, no inbox');
  const rInbox = (await get('/api/inbox', ramya)).body.items;
  const jInbox = (await get('/api/inbox', janaki)).body.items;
  const rId = rInbox.find((i) => i.kind === 'reminder').id;
  assert.ok(!jInbox.some((i) => i.id === rId), 'Janaki does not see Ramya’s reminder');
  assert.match(jInbox.find((i) => i.kind === 'reminder').textEn, /^Janaki,/);
  assert.equal((await postJson(base, `/api/inbox/${rId}/heard`, {}, janaki)).status, 404);
  assert.equal((await postJson(base, '/api/inbox/nothex/heard', {}, janaki)).status, 400);
});

test('a notice to everyone reaches each member once; hearing it is audited HEARD', async () => {
  const r = await postJson(base, '/api/admin/societies/B/notice', { text: 'General body meeting on Sunday at 10 am in the society hall.' });
  assert.equal(r.status, 200);
  const sumathi = await loginAs(base, 'B', 'B2003');
  const items = (await get('/api/inbox', sumathi)).body.items;
  const n = items.find((i) => i.kind === 'notice');
  assert.equal(n.textLocal, 'General body meeting on Sunday at 10 am in the society hall.');
  assert.equal((await postJson(base, `/api/inbox/${n.id}/heard`, {}, sumathi)).status, 200);
  assert.ok(!(await get('/api/inbox', sumathi)).body.items.some((i) => i.id === n.id), 'heard: gone for her');
  const leela = await loginAs(base, 'B', 'B2005');
  assert.ok((await get('/api/inbox', leela)).body.items.some((i) => i.id === n.id), 'still there for the others');
  const heard = cloud.audit.all().filter((a) => a.outcome === 'HEARD');
  assert.ok(heard.some((a) => a.intent === 'NOTICE' && a.channel === 'notice'));
});

test('Ramya hears her reminder, then "എത്ര?" gets the instalment amount, live after her PIN login', async () => {
  const ramya = await loginAs(base, 'B', 'B2002');
  const item = (await get('/api/inbox', ramya)).body.items.find((i) => i.kind === 'reminder');
  assert.equal((await postJson(base, `/api/inbox/${item.id}/heard`, {}, ramya)).status, 200);
  const a = await postJson(base, '/api/ask', { transcript: 'എത്ര?' }, ramya);
  assert.equal(a.body.kind, 'answer');
  assert.equal(a.body.intent, 'GET_NEXT_DUE');
  assert.equal(a.body.source, 'live');
  assert.equal(a.body.numbers.emi, 2500);
  const heard = cloud.audit.all().find((x) => x.outcome === 'HEARD' && x.intent === 'REMINDER');
  assert.equal(heard.memberId, 'B2002');
});

test('notices expire after 7 days', () => {
  let t = 0;
  const store = createNoticeStore({ now: () => t });
  store.add({ societyId: 'B', memberId: null, kind: 'notice', text: 'hi' });
  assert.equal(store.unreadFor('B', 'B2001').length, 1);
  t = 7 * 24 * 3600 * 1000 + 1;
  assert.equal(store.unreadFor('B', 'B2001').length, 0);
});

test('IVR: after her PIN, Janaki hears "you have a message", presses 1, hears her reminder, then the menu', async () => {
  const phone = '9846112233'; // shared family phone, Janaki is a feature-phone member
  const c = await postJson(base, '/api/ivr/sim/calls', { societyId: 'B', callerId: phone });
  const id = c.body.callId;
  await waitFor(async () => (await get(`/api/ivr/sim/calls/${id}`)).body.state === 'ringing');
  const ev = async (type, digit) => (await postJson(base, `/api/ivr/sim/calls/${id}/events`, { type, digit })).body;
  await ev('ANSWER');
  await ev('DTMF', '1'); // Janaki
  let v;
  for (const d of '3817') v = await ev('DTMF', d);
  assert.equal(v.state, 'inbox');
  assert.match(v.prompt.en, /You have \d message\(s\) from your society\. Press 1/);
  v = await ev('DTMF', '1');
  assert.equal(v.state, 'menu');
  assert.match(v.prompt.en, /Janaki, your next instalment is due on 5 December 2026\./);
  assert.match(v.prompt.en, /Loan balance 1/);
  const janaki = await loginAs(base, 'B', 'B2001');
  assert.equal((await get('/api/inbox', janaki)).body.items.length, 0, 'heard on the phone = heard in the app');
  assert.ok(cloud.audit.all().some((a) => a.memberId === 'B2001' && a.outcome === 'HEARD'));
});
