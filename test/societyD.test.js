// Society D (fictional, Bengaluru): an English-only society for judges who do not read Malayalam or
// Hindi. Same bridge code and export format as B; answers, follow-ups, notices and the IVR in English.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore, defaultTenants } from '../cloud/tenants.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { parseOperatorCommand } from '../shared/operatorCommands.js';
import { members as seedD, SHARED_PHONE, society } from '../seed/society-d.js';
import { tempSocietyDExport, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

let cloud, base, exp, adapter, bridge;
const TOKEN = 'test-token-d';

before(async () => {
  exp = tempSocietyDExport();
  const tenants = createTenantStore([{ societyId: 'D', nameMl: society.nameMl, nameEn: society.nameEn, tier: 'LITE', pairingToken: TOKEN, lang: 'en', state: 'Karnataka' }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, env: {}, ivrRingDelayMs: 10, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createCsvExportAdapter({ exportDir: exp.exportDir, copyDir: exp.copyDir, refreshMs: 0, log: quiet });
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'D', token: TOKEN, tier: 'LITE', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('D'));
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  exp?.cleanup();
});

const memberPost = memberClient(() => base);
const say = (transcript, memberId = 'D4002') => memberPost('/api/ask', { societyId: 'D', memberId, transcript });
const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('seed D: 8 fictional English-named members, one shared phone with different PINs, next due 20 Dec', () => {
  assert.equal(seedD.length, 8);
  const shared = seedD.filter((m) => m.phone === SHARED_PHONE);
  assert.deepEqual(shared.map((m) => m.nameEn), ['Mary', 'Priya']);
  assert.notEqual(shared[0].demoPin, shared[1].demoPin);
  for (const m of seedD) {
    assert.match(m.memberId, /^D\d{4}$/);
    assert.equal(m.nameMl, m.nameEn, 'the local name is the English name');
    assert.match(m.phone, /^\d{10}$/);
    assert.ok(m.sanction - 4 * m.emi > 0, m.memberId);
  }
  const s = adapter.getSummary('D4002');
  assert.equal(s.nextDue, '2026-12-20');
  assert.equal(s.loanOutstanding, 80000 - 4 * 3000);
});

test('default tenants: D is English, in Karnataka, LITE', () => {
  const d = defaultTenants({}).get('D');
  assert.equal(d.lang, 'en');
  assert.equal(d.state, 'Karnataka');
  assert.equal(d.tier, 'LITE');
});

test('Priya asks in English -> English answer only, live; follow-up and goodbye in English', async () => {
  let r = await say('How much is left on my loan?');
  assert.equal(r.status, 200);
  assert.equal(r.body.intent, 'GET_LOAN');
  assert.equal(r.body.lang, 'en');
  assert.equal(r.body.source, 'live');
  assert.match(r.body.textLocal, /Priya, you still have ₹68,000/);
  assert.equal(r.body.textLocal, r.body.textEn, 'one language: the local line is the English line');
  assert.ok(!('textMl' in r.body));
  r = await say('and when is my next instalment?');
  assert.equal(r.body.intent, 'GET_NEXT_DUE');
  assert.match(r.body.textLocal, /20 December 2026/);
  r = await say('what is my savings balance');
  assert.match(r.body.textLocal, /₹7,200/);
  r = await say('will it rain today', 'D4003');
  assert.equal(r.body.kind, 'boundary');
  assert.doesNotMatch(r.body.textLocal, /[ഀ-ൿऀ-ॿ]/, 'no Malayalam or Hindi anywhere');
});

test('/phone with the D shared feature phone: English picker -> Mary -> PIN -> 1 -> her loan in English', async () => {
  const c = await post('/api/ivr/sim/calls', { societyId: 'D', callerId: SHARED_PHONE });
  assert.equal(c.status, 201);
  const id = c.body.callId;
  await waitFor(async () => (await (await fetch(`${base}/api/ivr/sim/calls/${id}`)).json()).state === 'ringing');
  const ev = async (type, digit) => (await post(`/api/ivr/sim/calls/${id}/events`, { type, digit })).body;
  let v = await ev('ANSWER');
  assert.equal(v.state, 'member_pick');
  assert.equal(v.lang, 'en');
  assert.match(v.prompt.local, /If you are Mary, press 1/);
  v = await ev('DTMF', '1');
  for (const d of '4127') v = await ev('DTMF', d);
  assert.equal(v.state, 'menu');
  v = await ev('DTMF', '1');
  assert.equal(v.state, 'answer');
  assert.match(v.prompt.local, /Mary, you still have ₹40,000/);
  assert.doesNotMatch(v.prompt.local, /[ഀ-ൿऀ-ॿ]/);
});

test('operator console knows Society D by name or letter', () => {
  assert.deepEqual(parseOperatorCommand('power cut at cauvery'), parseOperatorCommand('power cut at society d'));
  assert.equal(parseOperatorCommand('power cut at society d').societyId, 'D');
});
