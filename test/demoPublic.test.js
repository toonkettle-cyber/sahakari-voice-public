// Step E: DEMO_PUBLIC=1 — judge's guide data, guarded admin, auto-revert, Reset demo; start-all config.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createDemoGuard, PUBLIC_LIMITS } from '../cloud/demo.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { createSqliteClerk, createCsvClerk } from '../bridge/clerk.js';
import { startBridge } from '../bridge/bridge.js';
import { resetSocietyA, seedSocietyB } from '../seed/seed.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, loginAs, postJson, seedMember } from './helpers.js';

let cloud, base, dbA, expB, adA, adB, brA, brB;
const TOKENS = { A: 'tok-a', B: 'tok-b' };

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKENS.A },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, env: { DEMO_PUBLIC: '1' } });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  const cloudUrl = `ws://127.0.0.1:${port}/bridge`;
  adA = createSqlViewAdapter(dbA.path);
  adB = createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet });
  const clerkA = Object.assign(createSqliteClerk(dbA.path), { reset: () => resetSocietyA(dbA.path) });
  const clerkB = Object.assign(createCsvClerk(expB.exportDir), { reset: () => seedSocietyB(expB.exportDir) });
  const common = { cloudUrl, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 };
  brA = startBridge({ ...common, societyId: 'A', token: TOKENS.A, tier: 'STANDARD', adapter: adA, clerk: clerkA });
  brB = startBridge({ ...common, societyId: 'B', token: TOKENS.B, tier: 'LITE', adapter: adB, clerk: clerkB });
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

const get = async (path, cookie) => (await fetch(base + path, { headers: cookie ? { cookie } : {} })).json();

test('judge guide data: four fictional personas with phones and PINs (public mode only)', async () => {
  const d = await get('/api/demo');
  assert.equal(d.public, true);
  assert.deepEqual(d.personas.map((p) => p.societyId), ['A', 'B', 'C', 'D']);
  assert.deepEqual(d.personas[0].members.map((m) => m.nameEn), ['Lakshmi', 'Ammini']);
  assert.deepEqual(d.personas[1].members.map((m) => m.nameEn), ['Janaki', 'Ramya']);
  assert.deepEqual(d.personas[2].members.map((m) => m.nameEn), ['Kamla Devi', 'Pooja']);
  assert.equal(d.personas[2].lang, 'hi');
  assert.deepEqual(d.personas[3].members.map((m) => m.nameEn), ['Mary', 'Priya']);
  assert.equal(d.personas[3].lang, 'en');
  for (const p of d.personas) for (const m of p.members) assert.match(m.pin, /^\d{4}$/);
  assert.deepEqual(d.limits, PUBLIC_LIMITS);

  const off = createCloud({ tenants: createTenantStore([]), log: quiet, env: {} });
  const { port } = await off.listen(0, '127.0.0.1');
  const r = await (await fetch(`http://127.0.0.1:${port}/api/demo`)).json();
  await off.close();
  assert.deepEqual(r, { public: false }, 'no PINs outside the public demo');
});

test('public admin: enrollment off, clerk edit capped at ₹1,00,000, reset allowed; limits shown', async () => {
  assert.equal((await postJson(base, '/api/admin/societies/A/enroll', { memberId: 'A1001', phone: '9000000001', pin: '1111' })).status, 403);
  assert.equal((await postJson(base, '/api/admin/societies/A/repayment', { memberId: 'A1001', amount: 100001 })).status, 400);
  const st = await get('/api/admin/state');
  assert.equal(st.demo.public, true);
  assert.deepEqual(st.demo.limits, { perMember: 60, perPhone: 120 });
  assert.deepEqual(st.demo.productionLimits, { perMember: 10, perPhone: 20 });
});

test('rate limits are raised to 60/hour per member in public mode', async () => {
  const cookie = await loginAs(base, 'A', 'A1003');
  let last;
  for (let i = 0; i < 11; i++) last = await postJson(base, '/api/query', { intent: 'GET_SAVINGS' }, cookie);
  assert.equal(last.body.outcome, 'OK', 'the 11th query in an hour still answers (production limit is 10)');
});

test('a toggle starts a 5-minute revert countdown, shown in the admin state', async () => {
  const r = await postJson(base, '/api/admin/societies/A/mode', { mode: 'RESILIENT' });
  assert.equal(r.status, 200);
  const at = Date.parse(r.body.revertAt);
  assert.ok(at - Date.now() > 4.9 * 60000 && at - Date.now() <= 5 * 60000 + 1000);
});

test('auto-revert puts the mode and the simulation toggles back (fake timers)', () => {
  const timers = { fns: [], setTimeout(fn) { this.fns.push(fn); return this.fns.length; }, clearTimeout() {} };
  const modes = { A: 'RESILIENT' };
  const sent = [];
  const guard = createDemoGuard({
    enabled: true,
    tenants: { get: (id) => ({ societyId: id, mode: modes[id] }), setMode: (id, m) => (modes[id] = m) },
    hub: { control: (id, set) => sent.push([id, set]) },
    events: { add() {} },
    initialModes: { A: 'STRICT' },
    timers,
  });
  guard.touch('A');
  assert.ok(guard.revertAt('A'));
  timers.fns[0]();
  assert.equal(modes.A, 'STRICT');
  assert.deepEqual(sent, [['A', { serverPower: 'on', internet: 'broadband' }]]);
  assert.equal(guard.revertAt('A'), null);
});

test('Reset demo: legacy stores re-seeded via the bridges, PIN locks, notices and toggles cleared', async () => {
  // change things: a clerk repayment in A and in B, a lock, a notice, server off
  assert.equal((await postJson(base, '/api/admin/societies/A/repayment', { memberId: 'A1001', amount: 5000 })).status, 200);
  assert.equal((await postJson(base, '/api/admin/societies/B/repayment', { memberId: 'B2002', amount: 5000 })).status, 200);
  const ammini = seedMember('A', 'A1002');
  for (let i = 0; i < 3; i++) await postJson(base, '/api/login/pin', { societyId: 'A', phone: ammini.phone, memberId: 'A1002', pin: '0000' });
  assert.equal((await postJson(base, '/api/login/pin', { societyId: 'A', phone: ammini.phone, memberId: 'A1002', pin: ammini.demoPin })).status, 423);
  await postJson(base, '/api/admin/societies/B/notice', { text: 'Meeting on Sunday' });
  await postJson(base, '/api/admin/societies/B/sim', { serverPower: 'off' });
  // Offline on the data link AND back on its simulation link (what an operator sees before pressing
  // Reset); pressing it in the few ms between the two links was a race on a busy test host.
  await waitFor(() => !cloud.hub.isOnline('B') && cloud.hub.status('B').reachable, { timeoutMs: 5000 });

  const r = await postJson(base, '/api/admin/reset', {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.societies, { A: 'ok', B: 'ok' });
  assert.ok(cloud.hub.isOnline('B'), 'B is back on');

  assert.equal(adA.getSummary('A1001').loanOutstanding, 50000, 'A back to the seed');
  assert.equal(adB.getSummary('B2002').loanOutstanding, 65000, 'B back to the seed');
  assert.equal((await postJson(base, '/api/login/pin', { societyId: 'A', phone: ammini.phone, memberId: 'A1002', pin: ammini.demoPin })).status, 200, 'unlocked');
  assert.equal(cloud.notices.count('B'), 0);
  const st = await get('/api/admin/state');
  assert.equal(st.societies.find((s) => s.societyId === 'A').mode, 'STRICT', 'mode back to how it started');
  assert.ok(st.societies.every((s) => s.revertAt === null));
});

test('outside the public demo, reset is refused', async () => {
  const off = createCloud({ tenants: createTenantStore([]), log: quiet, env: {} });
  const { port } = await off.listen(0, '127.0.0.1');
  const r = await postJson(`http://127.0.0.1:${port}`, '/api/admin/reset', {});
  await off.close();
  assert.equal(r.status, 403);
});

test('start-all mirrors docker-compose: cloud + bridges a, b, c, d with per-society data folders', async () => {
  process.env.DATA_DIR ||= dbA.dir;
  const { SERVICES } = await import('../scripts/start-all.js');
  assert.deepEqual(SERVICES.map((s) => s.tag), ['cloud', 'a', 'b', 'c', 'd']);
  const [cl, a, b, c, d] = SERVICES;
  assert.ok(cl.critical);
  assert.equal(cl.env.HOST, '0.0.0.0');
  assert.deepEqual([a.env.BRIDGE_TIER, b.env.BRIDGE_TIER, c.env.BRIDGE_TIER], ['STANDARD', 'LITE', 'LITE']);
  assert.equal(c.env.CSV_PROFILE, 'gomti');
  assert.match(a.env.CLOUD_WS_URL, /^ws:\/\/127\.0\.0\.1:\d+\/bridge$/);
  assert.ok(a.env.LEGACY_DB_PATH.includes(`${'a'}`) && b.env.EXPORT_DIR !== c.env.EXPORT_DIR);
  assert.equal(d.env.SOCIETY_ID, 'D');
  assert.ok(!d.env.CSV_PROFILE, 'D reads the standard export format, like B');
  assert.ok(new Set([b.env.EXPORT_DIR, c.env.EXPORT_DIR, d.env.EXPORT_DIR]).size === 3);
  for (const s of [a, b, c, d]) assert.ok(s.args.some((x) => x.startsWith('--max-old-space-size=')));
});

test('speech-to-text slot: browser by default, "key not set" for a provider without a key', async () => {
  const { sttMode } = await import('../cloud/stt.js');
  assert.deepEqual(sttMode({}), { provider: 'browser', status: 'browser speech' });
  assert.equal(sttMode({ STT_PROVIDER: 'wispr' }).status, 'key not set');
  const c = createCloud({ tenants: createTenantStore([]), log: quiet, env: { STT_PROVIDER: 'sarvam' } });
  const { port } = await c.listen(0, '127.0.0.1');
  const r = await fetch(`http://127.0.0.1:${port}/api/stt`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array([1, 2, 3]) });
  await c.close();
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'key not set', provider: 'sarvam' });
});
