// Cloud side of SocietyLedger: the admin shows a link to the society's counter software and hides the
// old "record a repayment" control (still available with ADMIN_CLERK_EDIT=1); /healthz exists.
// Also the full chain: a counter entry in SocietyLedger (sql mode) -> bridge -> cloud answer.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore, defaultTenants, cleanLedgerUrl } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { startBridge } from '../bridge/bridge.js';
import { openLedgerStore, KINDS } from '../apps/ledger/store.js';
import { tempSeededDb, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

const tenantsWith = (ledgerUrl) =>
  createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: 'tok-a', ledgerUrl },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: 'tok-b' },
  ]);

async function adminState(t, { ledgerUrl, env = {} }) {
  const cloud = createCloud({ tenants: tenantsWith(ledgerUrl), log: quiet, cacheKey: 'test-key', env, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  t.after(() => cloud.close());
  const base = `http://127.0.0.1:${port}`;
  const state = await (await fetch(`${base}/api/admin/state`)).json();
  return { base, byId: Object.fromEntries(state.societies.map((s) => [s.societyId, s])) };
}

describe('admin: SocietyLedger link', () => {
  test('a society with a ledger gets the link and no old clerk control; others keep the control', async (t) => {
    const { byId } = await adminState(t, { ledgerUrl: 'http://localhost:7171' });
    assert.equal(byId.A.ledgerUrl, 'http://localhost:7171/');
    assert.equal(byId.A.clerkEdit, false);
    assert.equal(byId.B.ledgerUrl, null);
    assert.equal(byId.B.clerkEdit, true);
  });

  test('ADMIN_CLERK_EDIT=1 keeps the old control next to the link', async (t) => {
    const { byId } = await adminState(t, { ledgerUrl: 'http://localhost:7171', env: { ADMIN_CLERK_EDIT: '1' } });
    assert.equal(byId.A.clerkEdit, true);
  });

  test('only plain http(s) links are accepted', () => {
    assert.equal(cleanLedgerUrl('javascript:alert(1)'), null);
    assert.equal(cleanLedgerUrl('http://user:pw@localhost:7171'), null);
    assert.equal(cleanLedgerUrl('not a url'), null);
    assert.equal(cleanLedgerUrl(''), null);
    assert.equal(cleanLedgerUrl('https://ledger.example/'), 'https://ledger.example/');
  });

  test('defaultTenants reads SOCIETY_X_LEDGER_URL; none set = no link (Railway / start-all unchanged)', () => {
    assert.equal(defaultTenants({}).get('A').ledgerUrl, null);
    assert.equal(defaultTenants({ SOCIETY_B_LEDGER_URL: 'http://localhost:7172' }).get('B').ledgerUrl, 'http://localhost:7172/');
  });

  test('GET /healthz and GET /api/health return the same { ok: true }', async (t) => {
    const { base } = await adminState(t, {});
    assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true });
    assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { ok: true });
  });
});

test('end to end: repayment posted in SocietyLedger (sql mode) is the next live answer', async (t) => {
  const db = tempSeededDb();
  const cloud = createCloud({ tenants: tenantsWith('http://localhost:7171'), log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  const adapter = createSqlViewAdapter(db.path);
  const bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'A', token: 'tok-a', tier: 'STANDARD', adapter, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 });
  const ledger = openLedgerStore({ dbPath: db.path });
  t.after(async () => {
    bridge.stop();
    adapter.close();
    ledger.close();
    await cloud.close();
    db.cleanup();
  });
  await waitFor(() => cloud.hub.isOnline('A'));
  const memberPost = memberClient(`http://127.0.0.1:${port}`);
  const ask = async () => (await memberPost('/api/query', { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN' })).body;
  const before = await ask();
  assert.equal(before.source, 'live');
  ledger.post({ memberId: 'A1001', kind: KINDS.LOAN_REPAYMENT, amount: 2000 });
  const after = await ask();
  assert.equal(after.source, 'live');
  assert.equal(after.numbers.loanOutstanding, before.numbers.loanOutstanding - 2000);
});
