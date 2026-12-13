// G1: production-like finale defaults (DEMO_MODE=finale, DEMO_PUBLIC=0) and the operator-only
// test-members card. G3 role split: the operator password opens /operator and /admin; the society
// admin password never opens /operator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { isFinale, FINALE_LIMITS, FINALE_LOCK_MS, FINALE_IDLE_MS } from '../cloud/demo.js';
import { cardRows } from '../cloud/operatorCard.js';
import { defaultTenants } from '../cloud/tenants.js';
import { hashPassword } from '../scripts/hash-password.mjs';
import { quiet, seedMember, postJson, SEED } from './helpers.js';

const tenants = () =>
  createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: 'tok-aaaaaaaa' },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: 'tok-bbbbbbbb' },
  ]);
const basic = (pw) => ({ authorization: `Basic ${Buffer.from(`x:${pw}`).toString('base64')}` });
const ADMIN_PW = 'society admin password';
const OP_PW = 'operator password here';
const ADMIN_HASH = hashPassword(ADMIN_PW, { N: 16384 });
const OP_HASH = hashPassword(OP_PW, { N: 16384 });

async function start(t, env, extra = {}) {
  const cloud = createCloud({ tenants: tenants(), log: quiet, cacheKey: 'k', env, ...extra });
  const { port } = await cloud.listen(0, '127.0.0.1');
  t.after(() => cloud.close());
  return { cloud, base: `http://127.0.0.1:${port}` };
}

test('G1: DEMO_MODE=finale values (documented demo values)', () => {
  assert.equal(isFinale({ DEMO_MODE: 'finale' }), true);
  assert.equal(isFinale({}), false);
  assert.deepEqual({ ...FINALE_LIMITS }, { perMember: 60, perPhone: 120 });
  assert.equal(FINALE_LOCK_MS, 2 * 60 * 1000);
  assert.equal(FINALE_IDLE_MS, 3 * 60 * 1000);
});

test('G1: finale = no judge guide or banner, 60 questions/member/hour, PIN lock 2 min, idle logout 3 min', async (t) => {
  let clock = Date.parse('2026-12-14T05:00:00Z');
  const { cloud, base } = await start(t, { DEMO_MODE: 'finale', OPERATOR_PASSWORD_HASH: OP_HASH }, { now: () => clock });
  assert.deepEqual(await (await fetch(base + '/api/demo')).json(), { public: false });
  // rate limit 60 per member
  const who = { societyId: 'A', memberId: 'A1003', phone: seedMember('A', 'A1003').phone };
  for (let i = 0; i < 60; i++) assert.equal(cloud.rateLimiter.take(who).ok, true, `question ${i + 1}`);
  assert.equal(cloud.rateLimiter.take(who).ok, false);
  // PIN lock: 3 wrong tries -> locked for 2 minutes, that member only
  const m = seedMember('A', 'A1002');
  for (let i = 0; i < 3; i++) await postJson(base, '/api/login/pin', { societyId: 'A', phone: m.phone, memberId: m.memberId, pin: m.demoPin === '0000' ? '1111' : '0000' });
  const locked = await postJson(base, '/api/login/pin', { societyId: 'A', phone: m.phone, memberId: m.memberId, pin: m.demoPin });
  assert.equal(locked.status, 423);
  assert.equal(Date.parse(locked.body.lockedUntil) - clock, FINALE_LOCK_MS);
  clock += FINALE_LOCK_MS + 1000;
  const ok = await postJson(base, '/api/login/pin', { societyId: 'A', phone: m.phone, memberId: m.memberId, pin: m.demoPin });
  assert.equal(ok.status, 200);
  // idle logout after 3 minutes
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  clock += FINALE_IDLE_MS - 1000;
  assert.equal((await fetch(base + '/api/session', { headers: { cookie } })).status, 200);
  clock += FINALE_IDLE_MS;
  assert.equal((await fetch(base + '/api/session', { headers: { cookie } })).status, 401);
});

test('G1: production defaults are unchanged without DEMO_MODE (10/hour, 15 min lock)', async (t) => {
  let clock = Date.parse('2026-12-14T05:00:00Z');
  const { cloud, base } = await start(t, {}, { now: () => clock });
  const who = { societyId: 'A', memberId: 'A1003', phone: seedMember('A', 'A1003').phone };
  for (let i = 0; i < 10; i++) cloud.rateLimiter.take(who);
  assert.equal(cloud.rateLimiter.take(who).ok, false);
  const m = seedMember('A', 'A1004');
  let r;
  for (let i = 0; i < 3; i++) r = await postJson(base, '/api/login/pin', { societyId: 'A', phone: m.phone, memberId: m.memberId, pin: m.demoPin === '0000' ? '1111' : '0000' });
  assert.equal(Date.parse(r.body.lockedUntil) - clock, 15 * 60 * 1000);
});

test('G1: test-members card lists 3 phones + PINs per society, shared phone first', () => {
  const rows = cardRows(defaultTenants({}));
  assert.equal(rows.length, 4);
  for (const s of rows) {
    assert.equal(s.phones.length, 3, s.societyId);
    assert.equal(s.phones[0].shared, true, `${s.societyId}: shared family phone first`);
    for (const p of s.phones) for (const m of p.members) assert.equal(m.pin, SEED[s.societyId].find((x) => x.memberId === m.memberId).demoPin);
  }
});

test('G3 roles: operator password opens /operator and /admin; the admin password never opens /operator', async (t) => {
  const { base } = await start(t, { ADMIN_PASSWORD_HASH: ADMIN_HASH, OPERATOR_PASSWORD_HASH: OP_HASH, DEMO_MODE: 'finale' });
  const card = base + '/operator/card';
  assert.equal((await fetch(card)).status, 401);
  assert.equal((await fetch(card, { headers: basic(ADMIN_PW) })).status, 401, 'society admin cannot open the operator console');
  const r = await fetch(card, { headers: basic(OP_PW) });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /test members/);
  assert.match(html, /<td class="pin">\d{4}<\/td>/);
  assert.equal((await fetch(base + '/api/admin/state', { headers: basic(OP_PW) })).status, 200, 'operator can open the society admin');
  assert.equal((await fetch(base + '/api/admin/state', { headers: basic(ADMIN_PW) })).status, 200);
  assert.equal((await fetch(base + '/api/admin/state')).status, 401);
});

test('G3 roles: without OPERATOR_PASSWORD_HASH the console is locked when the admin is locked or in finale, open in local dev', async (t) => {
  const locked = await start(t, { ADMIN_PASSWORD_HASH: ADMIN_HASH });
  assert.equal((await fetch(locked.base + '/operator/card', { headers: basic(ADMIN_PW) })).status, 503);
  const fin = await start(t, { DEMO_MODE: 'finale' });
  assert.equal((await fetch(fin.base + '/operator/card')).status, 503);
  const dev = await start(t, {});
  assert.equal((await fetch(dev.base + '/operator/card')).status, 200);
});
