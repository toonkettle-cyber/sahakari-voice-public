// G4 off-script hardening, run for real against all three societies (A SQL view, B CSV, C Hindi
// CSV): a judge session of 20 random off-script phrases each (seeded, so a failure reproduces)
// gives no 5xx and no dead end - every reply is an answer, a boundary, help, or a clear error with
// a next step. Then "Next judge" (spoken yes) re-seeds the stores, and a fresh login works on
// every seeded phone, each within 1 s.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { createSqliteClerk, createCsvClerk } from '../bridge/clerk.js';
import { startBridge } from '../bridge/bridge.js';
import { resetSocietyA, seedSocietyB, seedSocietyC } from '../seed/seed.js';
import { hashPassword } from '../scripts/hash-password.mjs';
import { tempSeededDb, tempSocietyBExport, tempSocietyCExport, waitFor, quiet, postJson, SEED, NO_LIMITS } from './helpers.js';

const CORPUS = JSON.parse(readFileSync(new URL('./fixtures/offscript.json', import.meta.url), 'utf8'));
const TOKENS = { A: 'tok-a', B: 'tok-b', C: 'tok-c' };
const OP_PW = 'operator password for tests';
const JUDGE = { A: 'A1003', B: 'B2003', C: 'C3003' };
let cloud, base, dbA, expB, expC, ads, brs;

before(async () => {
  dbA = tempSeededDb();
  expB = tempSocietyBExport();
  expC = tempSocietyCExport();
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: TOKENS.A, officePhone: '0480 270 0101' },
    { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B, officePhone: '0484 260 0202' },
    { societyId: 'C', nameMl: 'गोमती', nameEn: 'Gomti', tier: 'LITE', pairingToken: TOKENS.C, lang: 'hi', state: 'Uttar Pradesh', officePhone: '0522 240 0303' },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', rateLimits: NO_LIMITS, env: { DEMO_MODE: 'finale', OPERATOR_PASSWORD_HASH: hashPassword(OP_PW, { N: 16384 }) } });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  const common = { cloudUrl: `ws://127.0.0.1:${port}/bridge`, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 };
  ads = [
    createSqlViewAdapter(dbA.path),
    createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet }),
    createCsvExportAdapter({ exportDir: expC.exportDir, copyDir: expC.copyDir, refreshMs: 0, log: quiet, profile: 'gomti' }),
  ];
  brs = [
    startBridge({ ...common, societyId: 'A', token: TOKENS.A, tier: 'STANDARD', adapter: ads[0], clerk: Object.assign(createSqliteClerk(dbA.path), { reset: () => resetSocietyA(dbA.path) }) }),
    startBridge({ ...common, societyId: 'B', token: TOKENS.B, tier: 'LITE', adapter: ads[1], clerk: Object.assign(createCsvClerk(expB.exportDir), { reset: () => seedSocietyB(expB.exportDir) }) }),
    startBridge({ ...common, societyId: 'C', token: TOKENS.C, tier: 'LITE', adapter: ads[2], clerk: Object.assign(createCsvClerk(expC.exportDir, { profile: 'gomti' }), { reset: () => seedSocietyC(expC.exportDir) }) }),
  ];
  await waitFor(() => ['A', 'B', 'C'].every((id) => cloud.hub.isOnline(id)), { timeoutMs: 5000 });
});

after(async () => {
  brs?.forEach((b) => b.stop());
  ads?.forEach((a) => a.close?.());
  await cloud?.close();
  dbA?.cleanup();
  expB?.cleanup();
  expC?.cleanup();
});

/** Small seeded PRNG (mulberry32): "random", but the same 20 phrases on every run. */
function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (list, n, seed) => {
  const r = rng(seed);
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
};
const login = async (societyId, memberId) => {
  const m = SEED[societyId].find((x) => x.memberId === memberId);
  const r = await postJson(base, '/api/login/pin', { societyId, phone: m.phone, memberId, pin: m.demoPin });
  assert.equal(r.status, 200, `${societyId} ${memberId} login`);
  return r.headers.get('set-cookie').split(';')[0];
};

/** Not a dead end: something she can hear, plus a way on. */
function assertNoDeadEnd(r, phrase) {
  assert.ok(r.status < 500, `${phrase}: HTTP ${r.status}`);
  assert.equal(r.status, 200, `${phrase}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  const b = r.body;
  assert.ok(['answer', 'info', 'boundary', 'retry', 'end'].includes(b.kind), `${phrase}: kind ${b.kind}`);
  assert.ok(typeof b.textEn === 'string' && b.textEn.trim(), `${phrase}: an English line`);
  assert.ok(typeof b.textLocal === 'string' && b.textLocal.trim(), `${phrase}: a line in her language`);
  if (b.kind === 'retry') assert.ok(b.examples?.length >= 3, `${phrase}: retry offers examples`);
  if (b.kind === 'boundary') assert.ok(b.officePhone, `${phrase}: boundary gives the office phone`);
  if (b.kind === 'answer' && b.outcome !== 'OK') assert.ok(b.textEn.length > 10, `${phrase}: a clear error`);
}

const LANGS = { A: ['ml', 'manglish', 'en', 'asr'], B: ['ml', 'manglish', 'en', 'asr'], C: ['hi', 'hinglish', 'en'] };
for (const [i, sid] of ['A', 'B', 'C'].entries()) {
  test(`G4: judge session in society ${sid}, 20 random off-script phrases, no 5xx and no dead end`, async () => {
    const phrases = pick(CORPUS.filter((p) => LANGS[sid].includes(p.lang)), 20, 2026 + i);
    assert.equal(phrases.length, 20);
    let cookie = await login(sid, JUDGE[sid]);
    for (const p of phrases) {
      const r = await postJson(base, '/api/ask', { transcript: p.text }, cookie);
      assertNoDeadEnd(r, p.text);
      if (r.body.kind === 'end') cookie = await login(sid, JUDGE[sid]); // "that's all" logs out: the judge logs in again
    }
  });
}

test('G4: after "Next judge" a fresh login works on every seeded phone, each within 1 s', async () => {
  const old = await login('B', 'B2001');
  const auth = `Basic ${Buffer.from(`op:${OP_PW}`).toString('base64')}`;
  const op = async (text) => (await (await fetch(base + '/api/operator/command', { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth }, body: JSON.stringify({ text, by: 'voice' }) })).json());
  assert.equal((await op('next judge')).outcome, 'CONFIRM');
  const done = await op('yes');
  assert.equal(done.outcome, 'NEXT_JUDGE', done.say);
  assert.equal((await fetch(base + '/api/session', { headers: { cookie: old } })).status, 401);
  for (const sid of ['A', 'B', 'C']) {
    const phones = [...new Set(SEED[sid].map((m) => m.phone))];
    for (const [k, phone] of phones.entries()) {
      for (const m of SEED[sid].filter((x) => x.phone === phone)) {
        const t0 = Date.now();
        // the phone-number lookup is throttled per address (20 / 10 min): check it on the first 5 phones per society
        if (k < 5) {
          const list = await postJson(base, '/api/login/phone', { societyId: sid, phone });
          assert.equal(list.status, 200);
          assert.ok(list.body.members.some((x) => x.memberId === m.memberId));
        }
        const r = await postJson(base, '/api/login/pin', { societyId: sid, phone, memberId: m.memberId, pin: m.demoPin });
        assert.equal(r.status, 200, `${sid} ${m.memberId}`);
        assert.ok(Date.now() - t0 < 1000, `${sid} ${m.memberId} took ${Date.now() - t0} ms`);
      }
    }
  }
});
