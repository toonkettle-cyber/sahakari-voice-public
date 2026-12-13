// Step 6: identity end to end. Phone -> member picker -> PIN login with a server-side session,
// /api/ask + /api/query only through that session, the per-member PIN lock shared with the IVR,
// rate limits shared by app + IVR (10/member, 20/phone per hour), masking, and clerk enrollment.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSessionStore } from '../cloud/sessions.js';
import { createRateLimiter } from '../cloud/rateLimit.js';
import { LANG } from '../cloud/lang.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, postJson, seedMember } from './helpers.js';

const SHARED_A = '9847012041'; // A1001 Lakshmi (4826) + A1002 Ammini (1357)
const SHARED_B = '9846112233'; // B2001 Janaki (3817) + B2002 Ramya (5290)
const TOKENS = { A: 'tok-a', B: 'tok-b' };
const MIN = 60 * 1000;

// ---------- units ----------
describe('session store and rate limiter (fake clock)', () => {
  test('a session expires after 5 idle minutes by default (shared family phones); every use refreshes it', () => {
    let t = 0;
    const s = createSessionStore({ now: () => t });
    const tok = s.create({ societyId: 'A', memberId: 'A1001', phone: SHARED_A });
    assert.match(tok, /^[A-Za-z0-9_-]{43}$/, 'opaque 256-bit token');
    t = 4 * MIN;
    assert.equal(s.get(tok).memberId, 'A1001');
    t = 8 * MIN; // 4 min after the last use
    assert.ok(s.get(tok));
    t = 13 * MIN; // 5 min idle
    assert.equal(s.get(tok), null);
    assert.equal(s.get(tok), null, 'stays gone');
    assert.equal(s.get('not-a-token'), null);
  });

  test('destroyMember ends only that member\'s sessions', () => {
    const s = createSessionStore();
    const a = s.create({ societyId: 'A', memberId: 'A1001', phone: SHARED_A });
    const b = s.create({ societyId: 'A', memberId: 'A1002', phone: SHARED_A });
    assert.equal(s.destroyMember('A', 'A1001'), 1);
    assert.equal(s.get(a), null);
    assert.ok(s.get(b));
  });

  test('sliding window: 10/member, 20/phone, refused queries are not counted, an hour later room again', () => {
    let t = 0;
    const r = createRateLimiter({ now: () => t });
    for (let i = 0; i < 10; i++) assert.ok(r.take({ societyId: 'A', memberId: 'A1', phone: 'p' }).ok);
    assert.deepEqual(r.take({ societyId: 'A', memberId: 'A1', phone: 'p' }), { ok: false, scope: 'member' });
    for (let i = 0; i < 10; i++) assert.ok(r.take({ societyId: 'A', memberId: 'A2', phone: 'p' }).ok);
    assert.deepEqual(r.take({ societyId: 'A', memberId: 'A3', phone: 'p' }), { ok: false, scope: 'phone' });
    assert.ok(r.take({ societyId: 'B', memberId: 'A3', phone: 'p' }).ok, 'per society');
    t = 60 * MIN + 1;
    assert.ok(r.take({ societyId: 'A', memberId: 'A1', phone: 'p' }).ok);
  });
});

// ---------- end to end: real cloud + both bridges ----------
describe('step 6 over HTTP (real bridges, fake clock)', () => {
  let cloud, base, dbA, expB, adA, adB, brA, brB;
  let offset = 0;
  const responses = []; // every API body seen, for the masking check

  before(async () => {
    dbA = tempSeededDb();
    expB = tempSocietyBExport();
    const tenants = createTenantStore([
      { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: TOKENS.A },
      { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B },
    ]);
    // default limits (10 / 20 per hour); the clock only moves sessions, locks and rate windows
    cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', env: {}, ivrRingDelayMs: 1, now: () => Date.now() + offset });
    const { port } = await cloud.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${port}`;
    const cloudUrl = `ws://127.0.0.1:${port}/bridge`;
    adA = createSqlViewAdapter(dbA.path);
    adB = createCsvExportAdapter({ exportDir: expB.exportDir, copyDir: expB.copyDir, refreshMs: 0, log: quiet });
    const common = { cloudUrl, log: quiet, minBackoffMs: 20, maxBackoffMs: 80 };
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

  const post = async (path, body, cookie) => {
    const r = await postJson(base, path, body, cookie);
    responses.push(JSON.stringify(r.body));
    return r;
  };
  const get = async (path, cookie) => {
    const r = await fetch(base + path, { headers: cookie ? { cookie } : {} });
    const body = await r.json();
    responses.push(JSON.stringify(body));
    return { status: r.status, body };
  };
  const login = async (societyId, memberId, pin) => {
    const m = seedMember(societyId, memberId);
    const r = await post('/api/login/pin', { societyId, phone: m.phone, memberId, pin: pin ?? m.demoPin });
    return { ...r, cookie: r.status === 200 ? r.headers.get('set-cookie').split(';')[0] : null };
  };
  const ask = (cookie, transcript, extra = {}) => post('/api/ask', { transcript, ...extra }, cookie);
  const lastAudit = () => cloud.audit.all().at(-1);

  // IVR helpers
  const ev = async (callId, type, digit) => (await post(`/api/ivr/sim/calls/${callId}/events`, { type, digit })).body;
  const ring = async (societyId, callerId) => {
    const r = await post('/api/ivr/sim/calls', { societyId, callerId });
    await waitFor(async () => (await get(`/api/ivr/sim/calls/${r.body.callId}`)).body.state === 'ringing');
    return r.body.callId;
  };
  const keys = async (callId, digits) => {
    let v;
    for (const d of digits) v = await ev(callId, 'DTMF', d);
    return v;
  };

  test('/api/ask and /api/query without a session -> 401', async () => {
    assert.equal((await ask(null, 'loan balance', { societyId: 'A', memberId: 'A1001' })).status, 401);
    assert.equal((await post('/api/query', { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN' })).status, 401);
    assert.equal((await ask('sahakari_sid=forged-token-forged-token-forged-token-xxxx', 'loan balance')).status, 401);
    assert.equal((await get('/api/session')).status, 401);
    assert.equal(cloud.audit.all().length, 0, 'nothing reached answerQuery');
  });

  test('login: shared phone lists both members, single phone one, unknown phone the same shape (empty)', async () => {
    const shared = await post('/api/login/phone', { societyId: 'A', phone: SHARED_A });
    assert.equal(shared.status, 200);
    // P1: masked labels only before the PIN; no names leak to whoever types the number
    assert.deepEqual(shared.body.members, [
      { memberId: 'A1001', label: 'ല… ••1001', labelEn: 'L… ••1001', acctLast4: '1001' },
      { memberId: 'A1002', label: 'അ… ••1002', labelEn: 'A… ••1002', acctLast4: '1002' },
    ]);
    assert.doesNotMatch(JSON.stringify(shared.body), /ലക്ഷ്മി|Lakshmi|അമ്മിണി|Ammini/);
    const single = await post('/api/login/phone', { societyId: 'A', phone: '9847023310' });
    assert.deepEqual(single.body.members.map((m) => m.memberId), ['A1003']);
    const unknown = await post('/api/login/phone', { societyId: 'A', phone: '9000000001' });
    assert.equal(unknown.status, 200);
    assert.deepEqual(Object.keys(unknown.body), Object.keys(shared.body));
    assert.deepEqual(unknown.body, { members: [] });
    // the phone is scoped to its society
    assert.deepEqual((await post('/api/login/phone', { societyId: 'B', phone: SHARED_A })).body, { members: [] });
    assert.equal((await post('/api/login/phone', { societyId: 'A', phone: '12' })).status, 400);
    assert.ok(!/pin|hash|savings|loan/i.test(JSON.stringify(shared.body)));
  });

  test('PIN login sets an httpOnly SameSite=Strict cookie; /api/session says who (masked)', async () => {
    const r = await login('A', 'A1001');
    assert.equal(r.status, 200);
    const sc = r.headers.get('set-cookie');
    assert.match(sc, /^sahakari_sid=[A-Za-z0-9_-]{43};/);
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Strict/);
    assert.deepEqual(r.body, { ok: true, societyId: 'A', member: { memberId: 'A1001', nameMl: 'ലക്ഷ്മി', nameEn: 'Lakshmi', acctLast4: '1001' } });
    assert.deepEqual((await get('/api/session', r.cookie)).body.member.acctLast4, '1001');
    // a PIN only works for a member linked to THAT phone
    assert.equal((await post('/api/login/pin', { societyId: 'A', phone: SHARED_A, memberId: 'A1003', pin: '7314' })).status, 401);
  });

  test('with A1001\'s session, asking for another member in the body still answers for A1001 only', async () => {
    const { cookie } = await login('A', 'A1001');
    for (const extra of [{ memberId: 'A1003' }, { societyId: 'B', memberId: 'B2002' }, { memberId: "A1001' OR 1=1" }]) {
      const r = await ask(cookie, 'loan balance', extra);
      assert.equal(r.status, 200);
      assert.equal(r.body.numbers.loanOutstanding, 50000, 'Lakshmi\'s loan');
      assert.match(r.body.textMl, /^ലക്ഷ്മി/);
      assert.deepEqual([lastAudit().societyId, lastAudit().memberId, lastAudit().phone], ['A', 'A1001', SHARED_A]);
    }
    const q = await post('/api/query', { societyId: 'A', memberId: 'A1003', intent: 'GET_SAVINGS' }, cookie);
    assert.equal(q.body.numbers.savings, 18500, 'Lakshmi\'s savings, not Saraswathi\'s');
    assert.match(q.body.textEn, /^Lakshmi,/, 'English answer uses the English name');
  });

  test('logout ends the session', async () => {
    const { cookie } = await login('A', 'A1002');
    assert.equal((await ask(cookie, 'savings')).status, 200);
    const out = await post('/api/logout', {}, cookie);
    assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await ask(cookie, 'savings')).status, 401);
  });

  test('IVR: no answer before a verified PIN (DTMF 1 while ringing, on the picker, during the PIN)', async () => {
    const before = cloud.audit.all().length;
    // single phone, A1009 Geetha
    const callId = await ring('A', '9847089970');
    let v = await ev(callId, 'DTMF', '1'); // still ringing: keys do nothing
    assert.equal(v.state, 'ringing');
    v = await ev(callId, 'ANSWER');
    assert.equal(v.state, 'pin');
    const promptAtPin = v.prompt;
    v = await ev(callId, 'DTMF', '1');
    assert.deepEqual([v.state, v.pinLength], ['pin', 1], '"1" is a PIN digit, not the loan menu');
    assert.deepEqual(v.prompt, promptAtPin, 'nothing new spoken');
    v = await keys(callId, '111'); // 1111 is wrong
    assert.equal(v.state, 'pin');
    v = await ev(callId, 'DTMF', '1');
    assert.equal(v.state, 'pin');
    assert.equal(cloud.audit.all().length, before, 'answerQuery never ran');
    await ev(callId, 'HANGUP');
    // shared phone: "1" on the picker picks a member, it does not answer
    const c2 = await ring('B', SHARED_B);
    assert.equal((await ev(c2, 'ANSWER')).state, 'member_pick');
    assert.equal((await ev(c2, 'DTMF', '1')).state, 'pin');
    assert.equal(cloud.audit.all().length, before);
    await ev(c2, 'HANGUP');
  });

  test('3 wrong PINs in the app lock that member in the IVR too and end her sessions; the other member on the phone is fine', async () => {
    const { cookie } = await login('A', 'A1001');
    assert.equal((await ask(cookie, 'loan')).status, 200);
    assert.equal((await login('A', 'A1001', '0000')).body.attemptsLeft, 2);
    assert.equal((await login('A', 'A1001', '1357')).body.attemptsLeft, 1); // Ammini's PIN is wrong for Lakshmi
    const locked = await login('A', 'A1001', '9999');
    assert.deepEqual([locked.status, locked.body.error], [423, 'LOCKED']);
    assert.equal((await login('A', 'A1001')).status, 423, 'right PIN refused while locked');
    assert.equal((await ask(cookie, 'loan')).status, 401, 'lock ended her open session');

    const callId = await ring('A', SHARED_A);
    await ev(callId, 'ANSWER');
    const p = await ev(callId, 'DTMF', '1'); // Lakshmi
    assert.deepEqual([p.state, p.endReason], ['end', 'LOCKED']);
    assert.ok(p.prompt.ml.includes(LANG.ml.ivr.locked));

    // Ammini, same phone: app and IVR both still work
    assert.equal((await login('A', 'A1002')).status, 200);
    const c2 = await ring('A', SHARED_A);
    await ev(c2, 'ANSWER');
    await ev(c2, 'DTMF', '2');
    assert.equal((await keys(c2, '1357')).state, 'menu');
    await ev(c2, 'HANGUP');
  });

  test('member limit: app + IVR share one counter; the 11th query in the hour is rate_limited', async () => {
    const member = 'A1006'; // Shantha, own phone
    const { cookie } = await login('A', member);
    for (let i = 0; i < 5; i++) assert.equal((await ask(cookie, 'loan balance')).body.outcome, 'OK');
    const callId = await ring('A', '9847056647');
    await ev(callId, 'ANSWER');
    await keys(callId, '8251');
    for (let i = 0; i < 5; i++) assert.equal((await ev(callId, 'DTMF', '2')).state, 'answer');
    // 11th: IVR says so politely and goes back to the menu
    const v = await ev(callId, 'DTMF', '1');
    assert.equal(v.state, 'menu');
    assert.ok(v.prompt.ml.startsWith(LANG.ml.errors.RATE_LIMITED));
    assert.deepEqual([lastAudit().outcome, lastAudit().channel, lastAudit().memberId], ['RATE_LIMITED', 'ivr', member]);
    await ev(callId, 'HANGUP');
    // and the app is limited too
    const r = await ask(cookie, 'savings');
    assert.deepEqual([r.status, r.body.outcome, r.body.source], [200, 'RATE_LIMITED', 'none']);
    assert.equal(r.body.textMl, LANG.ml.errors.RATE_LIMITED);
    assert.deepEqual(r.body.numbers, {});
    assert.equal(lastAudit().outcome, 'RATE_LIMITED');
  });

  test('phone limit: 20/hour across the members of a shared phone; the 21st is rate_limited', async () => {
    const janaki = (await login('B', 'B2001')).cookie;
    const ramya = (await login('B', 'B2002')).cookie;
    for (let i = 0; i < 10; i++) assert.equal((await ask(janaki, 'loan balance')).body.outcome, 'OK');
    for (let i = 0; i < 10; i++) assert.equal((await ask(ramya, 'savings')).body.outcome, 'OK');
    assert.equal((await ask(ramya, 'loan')).body.outcome, 'RATE_LIMITED', '21st on the phone');
    // A third member on the same phone has used nothing herself, yet the phone is full.
    const enr = await post('/api/admin/societies/B/enroll', { memberId: 'B2003', phone: SHARED_B, pin: '2468' });
    assert.equal(enr.status, 200);
    const sumathi = (await post('/api/login/pin', { societyId: 'B', phone: SHARED_B, memberId: 'B2003', pin: '2468' })).headers.get('set-cookie').split(';')[0];
    const s = await ask(sumathi, 'loan');
    assert.equal(s.body.outcome, 'RATE_LIMITED');
    assert.deepEqual([lastAudit().memberId, lastAudit().phone, lastAudit().outcome], ['B2003', SHARED_B, 'RATE_LIMITED']);
    // ... an hour later the window has slid on (sessions have expired too: log in again)
    offset += 61 * MIN;
    assert.equal((await ask(ramya, 'loan')).status, 401, 'idle session expired');
    const again = (await login('B', 'B2002')).cookie;
    assert.equal((await ask(again, 'loan')).body.outcome, 'OK');
  });

  test('session expiry on the fake clock: 4 min idle ok, 5 min idle -> 401', async () => {
    const { cookie } = await login('A', 'A1009');
    offset += 4 * MIN;
    assert.equal((await ask(cookie, 'due date')).status, 200);
    offset += 4 * MIN;
    assert.equal((await get('/api/session', cookie)).status, 200);
    offset += 5 * MIN;
    assert.equal((await ask(cookie, 'due date')).status, 401);
  });

  test('enrollment: links phone + PIN; rejects a PIN already used on that phone and a 6th member', async () => {
    const phone = '9000011111';
    const five = ['A1004', 'A1005', 'A1007', 'A1008', 'A1010'];
    for (const [i, memberId] of five.entries()) {
      const r = await post('/api/admin/societies/A/enroll', { memberId, phone, pin: String(1111 * (i + 1)) });
      assert.deepEqual([r.status, r.body.householdSize, r.body.phone], [200, i + 1, '••1111']);
    }
    const sixth = await post('/api/admin/societies/A/enroll', { memberId: 'A1003', phone, pin: '9876' });
    assert.equal(sixth.status, 409);
    assert.match(sixth.body.error, /at most 5/);
    const dup = await post('/api/admin/societies/A/enroll', { memberId: 'A1003', phone: SHARED_A, pin: '1357' }); // Ammini's PIN
    assert.equal(dup.status, 409);
    assert.match(dup.body.error, /PIN already used/);
    assert.equal((await post('/api/admin/societies/A/enroll', { memberId: 'A9999', phone, pin: '1234' })).status, 404);
    assert.equal((await post('/api/admin/societies/A/enroll', { memberId: 'A1003', phone: '12', pin: '1234' })).status, 400);
    // the new links work: picker shows all five, a new PIN logs in, the old phone no longer lists her
    assert.equal((await post('/api/login/phone', { societyId: 'A', phone })).body.members.length, 5);
    assert.equal((await post('/api/login/pin', { societyId: 'A', phone, memberId: 'A1005', pin: '2222' })).status, 200);
    assert.deepEqual((await post('/api/login/phone', { societyId: 'A', phone: '9847045536' })).body, { members: [] });
    const roster = (await get('/api/admin/societies/A/members')).body.members;
    assert.equal(roster.find((m) => m.memberId === 'A1005').phoneMasked, '••1111');
    assert.ok(!/pinHash|scrypt/.test(JSON.stringify(roster)));
  });

  test('masking: no legacy account number in any API response; admin audit shows ••last4 only', async () => {
    // walk the remaining read endpoints too
    const { cookie } = await login('A', 'A1003');
    for (const t of ['loan', 'savings', 'due date', 'interest', 'last transactions']) await ask(cookie, t);
    await get('/api/societies');
    await get('/api/ivr/sim/phones');
    const st = await get('/api/admin/state');
    for (const r of st.body.audit) {
      assert.match(r.member, /^••\d{4}$/);
      assert.ok(r.phone === null || /^••\d{4}$/.test(r.phone));
      assert.ok(!('memberId' in r));
    }
    const auditDump = JSON.stringify(st.body.audit) + JSON.stringify(st.body.societies.map((s) => s.events));
    assert.ok(!/\b[AB]\d{4}\b/.test(auditDump), 'no full member number in admin audit/events');
    assert.ok(!/\d{10}/.test(auditDump), 'no full phone number in admin audit/events');

    const db = new DatabaseSync(dbA.path, { readOnly: true });
    const accounts = db.prepare('SELECT SB_ACNO AS sb, LN_ACNO AS ln FROM MEMBER_MST').all().flatMap((r) => [r.sb, r.ln]);
    db.close();
    const csv = readFileSync(join(expB.exportDir, 'members.csv'), 'utf8').trim().split(/\r?\n/).slice(1);
    for (const line of csv) {
      const c = line.split(',');
      accounts.push(c[4], c[6]);
    }
    assert.ok(accounts.length >= 40 && accounts.every(Boolean));
    const all = responses.join('\n');
    assert.ok(responses.length > 50);
    for (const acno of accounts) assert.ok(!all.includes(acno), `account number ${acno} leaked`);
  });
});
