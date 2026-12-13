import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { handleQuery } from '../bridge/handler.js';
import { validateMemberSummary } from '@sahakari/shared';
import { tempSeededDb } from './helpers.js';

test('sqlView adapter maps legacy rows to MemberSummary', () => {
  const t = tempSeededDb();
  const a = createSqlViewAdapter(t.path);
  try {
    const s = a.getSummary('A1001');
    assert.deepEqual(validateMemberSummary(s), []);
    assert.equal(s.name, 'ലക്ഷ്മി');
    assert.equal(s.savings, 18500);
    assert.equal(s.loanOutstanding, 50000); // 60000 - 4 × 2500
    assert.equal(s.emi, 2500);
    assert.equal(s.rate, 10.5);
    assert.equal(s.nextDue, '2026-12-20');
    assert.equal(s.lastTxns.length, 5);
    assert.deepEqual(s.lastTxns[0], { date: '2026-11-20', kind: 'CR', amount: 2500, narration: 'EMI RECEIVED' });
    assert.equal(s.lastTxns[4].kind, 'DR');
    assert.equal(a.getSummary('A9999'), null);
    assert.equal(a.getSummary("A1001' OR 1=1 --"), null);
  } finally {
    a.close();
    t.cleanup();
  }
});

test('bridge connection is read-only', async () => {
  const t = tempSeededDb();
  const { DatabaseSync } = await import('node:sqlite');
  const ro = new DatabaseSync(t.path, { readOnly: true });
  try {
    assert.throws(() => ro.exec("UPDATE MEMBER_MST SET SB_BAL = 0"), /readonly/i);
  } finally {
    ro.close();
    t.cleanup();
  }
});

test('handler serves only allowlisted query types', () => {
  const t = tempSeededDb();
  const a = createSqlViewAdapter(t.path);
  try {
    const ok = handleQuery(a, { reqId: 'r1', queryType: 'GET_LOAN', memberId: 'A1001' });
    assert.equal(ok.ok, true);
    assert.equal(ok.summary.loanOutstanding, 50000);

    for (const queryType of ['SELECT * FROM MEMBER_MST', 'DROP', 'get_loan', 'SQL', undefined, 42]) {
      const r = handleQuery(a, { reqId: 'r2', queryType, memberId: 'A1001' });
      assert.deepEqual([r.ok, r.error], [false, 'QUERY_TYPE_NOT_ALLOWED'], String(queryType));
    }
    assert.equal(handleQuery(a, { reqId: 'r3', queryType: 'GET_LOAN', memberId: "1; DROP TABLE x" }).error, 'BAD_MEMBER_ID');
    assert.equal(handleQuery(a, { reqId: 'r4', queryType: 'GET_LOAN', memberId: 'A9999' }).error, 'MEMBER_NOT_FOUND');
    assert.equal(handleQuery(a, { queryType: 'GET_LOAN', memberId: 'A1001' }).error, 'BAD_REQUEST');
  } finally {
    a.close();
    t.cleanup();
  }
});

test('a bridge started before the cloud keeps retrying and pairs once the cloud is up', async () => {
  const { createCloud } = await import('../cloud/app.js');
  const { createTenantStore } = await import('../cloud/tenants.js');
  const { startBridge } = await import('../bridge/bridge.js');
  const { waitFor, quiet } = await import('./helpers.js');
  const tenants = () => createTenantStore([{ societyId: 'A', nameMl: 'x', nameEn: 'x', tier: 'STANDARD', mode: 'STRICT', pairingToken: 'tok' }]);

  // find a free port, then leave it closed: the cloud is "not up yet"
  const probe = createCloud({ tenants: tenants(), log: quiet });
  const { port } = await probe.listen(0, '127.0.0.1');
  await probe.close();

  const t = tempSeededDb();
  const adapter = createSqlViewAdapter(t.path);
  const states = [];
  const bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'A', token: 'tok', tier: 'STANDARD', adapter, log: quiet, minBackoffMs: 20, maxBackoffMs: 50 });
  bridge.onState((s) => states.push(s));
  let cloud;
  try {
    await waitFor(() => states.filter((s) => s === 'offline').length >= 2, { timeoutMs: 8000 });
    cloud = createCloud({ tenants: tenants(), log: quiet });
    await cloud.listen(port, '127.0.0.1');
    // the cloud marks it online on HELLO; the bridge flips to 'online' when the WELCOME arrives a moment later
    await waitFor(() => cloud.hub.isOnline('A') && bridge.state === 'online', { timeoutMs: 8000 });
    assert.equal(bridge.state, 'online');
  } finally {
    bridge.stop();
    adapter.close();
    await cloud?.close();
    t.cleanup();
  }
});
