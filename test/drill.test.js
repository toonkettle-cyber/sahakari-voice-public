// A5 "Resilience drill": the step plan uses only the existing admin toggles (/sim and /mode), and
// run for real it moves the answer source live -> snapshot (STANDARD) / cache (LITE) -> offline -> live.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { drillSteps, latestAnswerSince, auditMark } from '../web/src/drill.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

const TOKENS = { A: 'tok-a', B: 'tok-b' };
let cloud, base, dbA, expB, adA, adB, brA, brB;

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: TOKENS.A },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', rateLimits: NO_LIMITS });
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

const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const memberPost = memberClient(() => base);
const adminState = async () => (await fetch(base + '/api/admin/state')).json();

test('drill steps use only the existing /sim and /mode admin endpoints', () => {
  for (const s of [{ societyId: 'A', tier: 'STANDARD', mode: 'STRICT' }, { societyId: 'B', tier: 'LITE', mode: 'RESILIENT' }]) {
    const steps = drillSteps(s);
    assert.deepEqual(steps.map((x) => x.id), ['live', 'power-off', 'strict', 'back']);
    for (const a of steps.flatMap((x) => x.actions)) assert.match(a.path, new RegExp(`^/api/admin/societies/${s.societyId}/(sim|mode)$`));
    assert.deepEqual(steps.map((x) => x.expect), ['live', s.tier === 'LITE' ? 'cache' : 'snapshot', 'offline', 'live']);
    assert.deepEqual(steps.at(-1).actions.at(-1).body, { mode: s.mode }, 'ends in the starting mode');
  }
});

for (const [societyId, memberId] of [['A', 'A1003'], ['B', 'B2003']]) {
  test(`drill run for real on society ${societyId}: each step gives the expected answer source`, async () => {
    const start = (await adminState()).societies.find((s) => s.societyId === societyId);
    for (const step of drillSteps(start)) {
      const mark = auditMark((await adminState()).audit, societyId);
      for (const a of step.actions) assert.equal((await post(a.path, a.body)).status, 200, `${step.id} ${a.path}`);
      const want = step.expect;
      // the toggles reach the bridge over its socket: wait until the answer source has moved
      await waitFor(async () => (await memberPost('/api/query', { societyId, memberId, intent: 'GET_LOAN' })).body.source === want, { timeoutMs: 5000, stepMs: 100 });
      const got = latestAnswerSince((await adminState()).audit, societyId, mark);
      assert.equal(got.source, want, `${societyId} ${step.id}`);
      assert.ok(!JSON.stringify(got).match(/loanOutstanding|savings|₹/), 'audit rows hold no balances');
    }
    const end = (await adminState()).societies.find((s) => s.societyId === societyId);
    assert.equal(end.mode, start.mode);
  });
}
