// Two societies end to end: one cloud, bridge-a (STANDARD, SQL view) and bridge-b
// (LITE, CSV export copy) running the SAME bridge code. Queries are routed by societyId.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

const TOKENS = { A: 'test-token-a', B: 'test-token-b' };
let cloud, base, wsUrl, dbA, expB, adA, adB, brA, brB;
const hubCalls = [];

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKENS.A },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', mode: 'RESILIENT', pairingToken: TOKENS.B },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1000, rateLimits: NO_LIMITS });
  // record every request the cloud routes to a bridge
  const realRequest = cloud.hub.request;
  cloud.hub.request = (societyId, ...rest) => {
    hubCalls.push(societyId);
    return realRequest(societyId, ...rest);
  };
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/bridge`;
  adA = createSqlViewAdapter(dbA.path);
  adB = createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet });
  brA = startBridge({ cloudUrl: wsUrl, societyId: 'A', token: TOKENS.A, tier: 'STANDARD', adapter: adA, log: quiet });
  brB = startBridge({ cloudUrl: wsUrl, societyId: 'B', token: TOKENS.B, tier: 'LITE', adapter: adB, log: quiet });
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

const post = memberClient(() => base);

test('both societies are listed with their tier and their own online bridge', async () => {
  const list = await (await fetch(base + '/api/societies')).json();
  assert.deepEqual(
    list.map((s) => [s.societyId, s.tier, s.bridge.online, s.bridge.tier, s.bridge.adapter]),
    [
      ['A', 'STANDARD', true, 'STANDARD', 'sqlview'],
      ['B', 'LITE', true, 'LITE', 'csv'],
    ],
  );
});

test('bridge-b (LITE, CSV) answers GET_LOAN end to end, live, in Malayalam', async () => {
  const t0 = performance.now();
  const { status, body } = await post('/api/query', { societyId: 'B', memberId: 'B2001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(status, 200);
  assert.equal(body.source, 'live');
  assert.equal(body.outcome, 'OK');
  assert.equal(body.numbers.loanOutstanding, 37000);
  assert.match(body.textMl, /^ജാനകി, .*37,000 രൂപ/);
  assert.equal(body.asOf, adB.copiedAt, 'asOf = when the bridge copied the export');
  assert.ok(performance.now() - t0 < 3000);

  const spoken = await post('/api/ask', { societyId: 'B', memberId: 'B2002', transcript: 'ലോണിൽ ഇനി എത്ര അടയ്ക്കണം?' });
  assert.equal(spoken.body.intent, 'GET_LOAN');
  assert.equal(spoken.body.numbers.loanOutstanding, 65000);
});

test('each query goes to the bridge of its own society', async () => {
  hubCalls.length = 0;
  const a = await post('/api/query', { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  const b = await post('/api/query', { societyId: 'B', memberId: 'B2002', intent: 'GET_SAVINGS', channel: 'app' });
  assert.deepEqual(hubCalls, ['A', 'B']);
  assert.equal(a.body.numbers.loanOutstanding, 50000); // from legacy-a.sqlite
  assert.equal(b.body.numbers.savings, 6200); // from Society B's CSV copy

  // a member id only exists in its own society's records: no login over HTTP, and the core agrees
  assert.equal((await post('/api/query', { societyId: 'A', memberId: 'B2001', intent: 'GET_LOAN' })).status, 401);
  assert.equal((await cloud.answerQuery({ societyId: 'A', memberId: 'B2001', intent: 'GET_LOAN', channel: 'app' })).outcome, 'MEMBER_NOT_FOUND');
  assert.equal((await cloud.answerQuery({ societyId: 'B', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' })).outcome, 'MEMBER_NOT_FOUND');
});

test('a clerk edit in Society B shows up after the next export copy and does not touch Society A', async () => {
  appendFileSync(join(expB.exportDir, 'loans.csv'), 'B2001,MSL/2001,20-11-2026,EMI recd,0.00,2000.00\r\n');
  adB.refresh();
  const b = await post('/api/query', { societyId: 'B', memberId: 'B2001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(b.body.numbers.loanOutstanding, 35000);
  const a = await post('/api/query', { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(a.body.numbers.loanOutstanding, 50000);
});

test('an unknown society is rejected and never reaches any bridge', async () => {
  hubCalls.length = 0;
  for (const societyId of ['Z', '', 'a', '__proto__', 42]) {
    const q = await post('/api/query', { societyId, memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
    assert.equal(q.status, 401, `query ${String(societyId)} -> ${q.status}`);
    const s = await post('/api/ask', { societyId, memberId: 'A1001', transcript: 'loan balance' });
    assert.equal(s.status, 401, `ask ${String(societyId)} -> ${s.status}`);
    const l = await post('/api/login/phone', { societyId, phone: '9847012041' });
    assert.ok([400, 404].includes(l.status), `login ${String(societyId)} -> ${l.status}`);
  }
  // the channel-agnostic core says the same thing (used by the IVR later)
  const core = await cloud.answerQuery({ societyId: 'Z', memberId: 'A1001', intent: 'GET_LOAN', channel: 'ivr' });
  assert.equal(core.outcome, 'UNKNOWN_SOCIETY');
  assert.deepEqual(hubCalls, []);
});

test('a bridge cannot pair as another society or as an unknown society', async () => {
  for (const [societyId, token] of [['B', TOKENS.A], ['Z', TOKENS.A], ['A', TOKENS.B]]) {
    const states = [];
    const rogue = startBridge({ cloudUrl: wsUrl, societyId, token, tier: 'LITE', adapter: adA, log: quiet, minBackoffMs: 5000 });
    rogue.onState((s) => states.push(s));
    await waitFor(() => states.includes('offline'));
    rogue.stop();
    assert.ok(!states.includes('online'), `${societyId} with the wrong token was accepted`);
  }
  // genuine bridges untouched, and B still answers from B's data
  assert.ok(cloud.hub.isOnline('A') && cloud.hub.isOnline('B'));
  const b = await post('/api/query', { societyId: 'B', memberId: 'B2002', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(b.body.numbers.loanOutstanding, 65000);
});

test('one society going offline does not affect the other', async () => {
  brB.stop();
  await waitFor(() => !cloud.hub.isOnline('B'));
  const a = await post('/api/query', { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(a.body.source, 'live');
  assert.equal(cloud.hub.isOnline('A'), true);
});
