// Step 4 end to end: simulation toggles, STANDARD snapshot, LITE final snapshot -> cache,
// STRICT / RESILIENT, cache TTL on a fake clock, admin legacy edits through the bridge.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { createSqliteClerk, createCsvClerk } from '../bridge/clerk.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

const TOKENS = { A: 'tok-a', B: 'tok-b' };
let cloud, base, dbA, expB, adA, adB, brA, brB;
let clockOffset = 0; // fake clock for the cloud (cache TTL, freshness)

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: TOKENS.A },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, now: () => Date.now() + clockOffset, cacheKey: 'test-key', rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  const cloudUrl = `ws://127.0.0.1:${port}/bridge`;
  adA = createSqlViewAdapter(dbA.path);
  adB = createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet });
  const common = { cloudUrl, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 };
  brA = startBridge({ ...common, societyId: 'A', token: TOKENS.A, tier: 'STANDARD', adapter: adA, clerk: createSqliteClerk(dbA.path) });
  brB = startBridge({ ...common, societyId: 'B', token: TOKENS.B, tier: 'LITE', adapter: adB, clerk: createCsvClerk(expB.exportDir) });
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

beforeEach(() => (clockOffset = 0));

const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const memberPost = memberClient(() => base);
const ask = async (societyId, memberId, intent) => (await memberPost('/api/query', { societyId, memberId, intent })).body;
const state = async () => (await (await fetch(base + '/api/admin/state')).json()).societies;
const sim = (id, set) => post(`/api/admin/societies/${id}/sim`, set);
const backOnline = async () => {
  await sim('A', { serverPower: 'on', internet: 'broadband' });
  await sim('B', { serverPower: 'on', internet: 'broadband' });
  await waitFor(() => cloud.hub.isOnline('A') && cloud.hub.isOnline('B') && cloud.hub.status('A').sim.serverPower === 'on' && cloud.hub.status('B').sim.serverPower === 'on');
};

test('tenant modes default by tier: STANDARD -> STRICT, LITE -> RESILIENT', async () => {
  const s = await state();
  assert.deepEqual(s.map((x) => [x.societyId, x.tier, x.mode]), [['A', 'STANDARD', 'STRICT'], ['B', 'LITE', 'RESILIENT']]);
});

test('a legacy edit through the bridge changes the next live answer (A: SQLite)', async () => {
  assert.equal((await ask('A', 'A1003', 'GET_LOAN')).numbers.loanOutstanding, 88000);
  const r = await post('/api/admin/societies/A/repayment', { memberId: 'A1003', amount: 3000 });
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  const a = await ask('A', 'A1003', 'GET_LOAN');
  assert.equal(a.source, 'live');
  assert.equal(a.numbers.loanOutstanding, 85000);
  assert.equal(a.textMl.includes('85,000'), true);
});

test('a legacy edit through the bridge lands in the ORIGINAL export CSV and is re-copied (B)', async () => {
  assert.equal((await ask('B', 'B2003', 'GET_LOAN')).numbers.loanOutstanding, 24000);
  const r = await post('/api/admin/societies/B/repayment', { memberId: 'B2003', amount: 1500 });
  assert.equal(r.status, 200);
  const original = readFileSync(join(expB.exportDir, 'loans.csv'), 'utf8');
  assert.match(original, /B2003,MSL\/2003,\d{2}-\d{2}-\d{4},EMI recd at counter,0\.00,1500\.00\r\n$/);
  assert.equal(readFileSync(join(expB.copyDir, 'loans.csv'), 'utf8'), original, 'bridge re-copied the export');
  assert.equal((await ask('B', 'B2003', 'GET_LOAN')).numbers.loanOutstanding, 22500);
});

test('admin edit validation', async () => {
  assert.equal((await post('/api/admin/societies/A/repayment', { memberId: 'A9999', amount: 100 })).status, 404);
  for (const amount of [0, -5, 1.5, '100', 2000000]) assert.equal((await post('/api/admin/societies/A/repayment', { memberId: 'A1001', amount })).status, 400, String(amount));
  assert.equal((await post('/api/admin/societies/A/repayment', { memberId: "A1' OR 1", amount: 100 })).status, 400);
  assert.equal((await post('/api/admin/societies/Z/repayment', { memberId: 'A1001', amount: 100 })).status, 404);
  assert.equal((await sim('A', { serverPower: 'maybe' })).status, 400);
  assert.equal((await sim('A', { internet: '5g' })).status, 400);
  assert.equal((await sim('A', {})).status, 400);
  assert.equal((await post('/api/admin/societies/A/mode', { mode: 'LAX' })).status, 400);
});

test('STANDARD power off -> box stays connected, answers from closing snapshot', async () => {
  await sim('A', { serverPower: 'off' });
  await waitFor(() => cloud.hub.status('A').sim.serverPower === 'off');
  const st = cloud.hub.status('A');
  assert.equal(st.online, true, 'Bridge Box on its own UPS stays connected');
  assert.ok(st.snapshotAt);

  const a = await ask('A', 'A1001', 'GET_LOAN');
  assert.equal(a.source, 'snapshot');
  assert.equal(a.asOf, st.snapshotAt, 'asOf = closing time');
  assert.equal(a.numbers.loanOutstanding, 50000);
  assert.match(a.textMl, /അടച്ചപ്പോഴുള്ള കണക്ക്\.$/);
  assert.match(a.textEn, /close/);
  // full summary is in the snapshot, so every intent still works
  assert.equal((await ask('A', 'A1001', 'GET_INTEREST')).source, 'snapshot');

  // the legacy server is off: the clerk cannot write, and the snapshot does not change
  assert.equal((await post('/api/admin/societies/A/repayment', { memberId: 'A1001', amount: 500 })).status, 409);
  await backOnline();
  assert.equal((await ask('A', 'A1001', 'GET_LOAN')).source, 'live');
});

test('LITE power off -> final snapshot pushed, bridge disconnects, cache answers', async () => {
  await sim('B', { serverPower: 'off' });
  await waitFor(() => !cloud.hub.isOnline('B') && cloud.hub.status('B').lastSnapshot && cloud.hub.status('B').link === 'sim'); // the sim link dials in a moment after the data link closes
  const st = cloud.hub.status('B');
  assert.equal(st.link, 'sim', 'only the simulation link remains');
  assert.equal(st.lastSnapshot.members, 10);
  assert.equal(st.lastSnapshot.cached, 10);
  assert.equal(cloud.cache.count('B'), 10);
  const ev = cloud.events.recent('B').map((e) => e.text).join('\n');
  assert.match(ev, /final closing snapshot received: 10 members/);
  assert.match(ev, /bridge offline/);

  clockOffset = 2 * 60e3; // ask 2 minutes later
  const a = await ask('B', 'B2001', 'GET_LOAN');
  assert.equal(a.source, 'cache');
  assert.equal(a.outcome, 'OK');
  assert.deepEqual(a.numbers, { loanOutstanding: 37000, nextDue: '2026-12-05' }, 'cache: only its own fields (B9.4 shows the cached next due too)');
  assert.equal(a.asOf, st.lastSnapshot.closedAt);
  assert.equal(a.textMl, 'നിങ്ങളുടെ ലോണിൽ ഇനി 37,000 രൂപ അടയ്ക്കാനുണ്ട്. 2 മിനിറ്റ് മുമ്പുള്ള കണക്ക്.');
  assert.match(a.textEn, /Figures from 2 min ago\.$/);
  assert.equal((await ask('B', 'B2002', 'GET_SAVINGS')).numbers.savings, 6200);
  assert.equal((await ask('B', 'B2002', 'GET_NEXT_DUE')).numbers.nextDue, '2026-12-05');

  // intents the cache cannot hold get a polite message, no figures
  const i = await ask('B', 'B2001', 'GET_INTEREST');
  assert.equal(i.outcome, 'NOT_IN_CACHE');
  assert.deepEqual(i.numbers, {});
  assert.match(i.textEn, /available when/);
  assert.equal((await ask('B', 'B2001', 'GET_RECENT_TXNS')).outcome, 'NOT_IN_CACHE');
});

test('cache expires after the 24h TTL (fake clock)', async () => {
  // B is still powered off from the previous test
  assert.equal(cloud.hub.isOnline('B'), false);
  clockOffset = 23 * 3600e3;
  assert.equal((await ask('B', 'B2001', 'GET_LOAN')).source, 'cache');
  clockOffset = 24 * 3600e3 + 60e3;
  const a = await ask('B', 'B2001', 'GET_LOAN');
  assert.equal(a.source, 'offline');
  assert.match(a.textMl, /10 മുതൽ വൈകിട്ട് 5/);
  assert.deepEqual(a.numbers, {});
  assert.equal(cloud.cache.count('B'), 0);
});

test('power back on via the simulation link -> LITE bridge reconnects, live again', async () => {
  await sim('B', { serverPower: 'on' });
  await waitFor(() => cloud.hub.isOnline('B'));
  const a = await ask('B', 'B2001', 'GET_LOAN');
  assert.equal(a.source, 'live');
  assert.equal(a.textMl.includes('മുമ്പുള്ള'), false, 'no freshness phrase on live answers');
});

test('STRICT + internet offline -> office-hours message; bridge keeps retrying', async () => {
  await sim('A', { internet: 'offline' });
  await waitFor(() => !cloud.hub.isOnline('A') && cloud.hub.status('A').retryAttempts >= 2);
  assert.equal(cloud.hub.status('A').link, 'sim');
  const a = await ask('A', 'A1001', 'GET_LOAN');
  assert.equal(a.source, 'offline');
  assert.equal(a.textMl, 'സംഘത്തിന്റെ സിസ്റ്റം ഇപ്പോൾ ലഭ്യമല്ല. ഓഫീസ് സമയം രാവിലെ 10 മുതൽ വൈകിട്ട് 5 വരെ.');
  assert.match(a.textEn, /offline.*10am to 5pm/);
  assert.equal(cloud.cache.count('A'), 0, 'STRICT keeps nothing in the cloud');
  await backOnline();
  assert.equal(cloud.hub.status('A').retryAttempts, 0);
});

test('RESILIENT STANDARD tenant: live answers fill the cache, used when the bridge drops; STRICT purges it', async () => {
  assert.equal((await post('/api/admin/societies/A/mode', { mode: 'RESILIENT' })).status, 200);
  await ask('A', 'A1005', 'GET_SAVINGS'); // live -> cached minimal fields
  assert.equal(cloud.cache.count('A'), 1);
  await sim('A', { internet: 'offline' });
  await waitFor(() => !cloud.hub.isOnline('A'));
  const a = await ask('A', 'A1005', 'GET_LOAN');
  assert.equal(a.source, 'cache');
  assert.equal(a.numbers.loanOutstanding, 18000);
  assert.equal((await ask('A', 'A1006', 'GET_LOAN')).source, 'offline', 'never asked before -> nothing cached');
  const r = await post('/api/admin/societies/A/mode', { mode: 'STRICT' });
  assert.equal(r.body.cacheEntries, 0);
  assert.equal((await ask('A', 'A1005', 'GET_LOAN')).source, 'offline');
  await backOnline();
});

test('internet 4G adds ~300ms latency', async () => {
  const t0 = performance.now();
  await ask('A', 'A1001', 'GET_LOAN');
  const fast = performance.now() - t0;
  await sim('A', { internet: '4g' });
  await waitFor(() => cloud.hub.status('A').sim.internet === '4g');
  const t1 = performance.now();
  const a = await ask('A', 'A1001', 'GET_LOAN');
  const slow = performance.now() - t1;
  assert.equal(a.source, 'live');
  assert.ok(slow >= 290 && slow > fast, `4g ${slow}ms vs broadband ${fast}ms`);
  await backOnline();
});

test('admin state: tier, bridge status, counts by source and channel, audit without balances', async () => {
  const [A, B] = await state();
  assert.equal(A.bridge.online, true);
  assert.deepEqual(A.bridge.sim, { serverPower: 'on', internet: 'broadband' });
  assert.ok(A.queries.bySource.live > 0 && A.queries.bySource.snapshot > 0 && A.queries.bySource.offline > 0);
  assert.ok(B.queries.bySource.cache > 0);
  assert.ok(A.queries.byChannel.app > 0);
  assert.equal(A.queries.byChannel.ivr, 0);
  assert.ok(A.queries.officeVisitsAvoided > 0);
  assert.ok(B.bridge.lastSnapshot.closedAt);
  assert.ok(A.events.length > 0);
  const { audit } = await (await fetch(base + '/api/admin/state')).json();
  assert.ok(audit.some((r) => r.source === 'cache') && audit.some((r) => r.source === 'snapshot'));
  for (const r of audit) {
    assert.deepEqual(Object.keys(r).sort(), ['channel', 'intent', 'latencyMs', 'member', 'outcome', 'phone', 'societyId', 'source', 'ts']);
    assert.match(r.member, /^••\d{4}$/, 'member number masked');
    assert.match(r.phone, /^••\d{4}$/, 'phone masked');
  }
  const dump = JSON.stringify(audit);
  for (const n of ['37,000', '37000', '50000', '6200', '88000']) assert.ok(!dump.includes(n), `audit leaks ${n}`);
});

test('/admin is served by the app (SPA route)', async () => {
  const html = await (await fetch(base + '/admin', { headers: { accept: 'text/html' } })).text();
  assert.match(html, /<div id="root">/);
});
