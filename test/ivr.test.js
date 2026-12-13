// Step 5: IVR. (1) the pure call state machine on fake timers, (2) the /phone simulator API end to end
// through real bridges for both societies, sharing answerQuery() and the PIN lock with the app.
import { test, describe, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createIvrSession, MENU } from '../cloud/ivr/session.js';
import { demoIdentity, UNREGISTERED_DEMO_PHONE } from '../cloud/identity.js';
import { LANG } from '../cloud/lang.js';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, tempSocietyBExport, waitFor, quiet, memberClient, seedMember, NO_LIMITS } from './helpers.js';

const SOC_A = { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila' };
const SHARED_A = '9847012041'; // A1001 Lakshmi (4826) + A1002 Ammini (1357)
const SINGLE_A = '9847056647'; // A1006 Shantha (8251), feature phone
const SHARED_B = (await import('../seed/society-b.js')).SHARED_PHONE; // B2001 Janaki (3817) + B2002 Ramya (5290)

// ---------- (1) pure state machine, fake timers ----------
describe('IVR session state machine (fake timers)', () => {
  let calls;
  const fakeAnswer = async (q) => {
    calls.push(q);
    return { intent: q.intent, textMl: `ML ${q.intent} ${q.memberId}`, textEn: `EN ${q.intent} ${q.memberId}`, numbers: {}, source: 'live', asOf: null, outcome: 'OK' };
  };
  const make = (callerId, identity = demoIdentity()) =>
    createIvrSession({ society: SOC_A, callerId, identity, answerQuery: fakeAnswer, timers: { setTimeout, clearTimeout } });
  const keys = async (s, digits) => {
    let v;
    for (const d of digits) v = await s.send({ type: 'DTMF', digit: d });
    return v;
  };

  beforeEach(() => {
    calls = [];
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  after(() => mock.timers.reset());

  test('missed call -> cut -> society calls back after ~2s', async () => {
    const s = make(SINGLE_A);
    const v = await s.send({ type: 'MISSED_CALL' });
    assert.equal(v.state, 'missed_call');
    assert.equal(v.prompt.ml, LANG.ml.ivr.missedCall);
    assert.equal((await s.send({ type: 'ANSWER' })).state, 'missed_call', 'nothing to answer yet');
    mock.timers.tick(1999);
    assert.equal(s.view().state, 'missed_call');
    mock.timers.tick(1);
    assert.equal(s.view().state, 'ringing');
    mock.timers.reset();
  });

  test('unregistered caller -> "not registered" message, call ends', async () => {
    const s = make(UNREGISTERED_DEMO_PHONE);
    await s.send({ type: 'MISSED_CALL' });
    mock.timers.tick(2000);
    const v = await s.send({ type: 'ANSWER' });
    assert.equal(v.state, 'end');
    assert.equal(v.endReason, 'UNREGISTERED');
    assert.ok(v.prompt.ml.includes('ഈ നമ്പർ രജിസ്റ്റർ ചെയ്തിട്ടില്ല'));
    assert.equal((await keys(s, '1')).state, 'end', 'keys do nothing after the call ended');
    assert.equal(calls.length, 0);
    mock.timers.reset();
  });

  test('ringing unanswered for 30s -> call ends', async () => {
    const s = make(SINGLE_A);
    await s.send({ type: 'MISSED_CALL' });
    mock.timers.tick(2000);
    mock.timers.tick(30000);
    assert.equal(s.view().endReason, 'NO_ANSWER');
    mock.timers.reset();
  });

  const answered = async (phone) => {
    const s = make(phone);
    await s.send({ type: 'MISSED_CALL' });
    mock.timers.tick(2000);
    return { s, v: await s.send({ type: 'ANSWER' }) };
  };

  test('one member on the phone: straight to PIN; PIN is masked and never spoken back', async () => {
    const { s, v } = await answered(SINGLE_A);
    assert.equal(v.state, 'pin');
    assert.ok(v.prompt.ml.includes('ശാന്ത'));
    const before = v.seq;
    const v3 = await keys(s, '825');
    assert.equal(v3.pinLength, 3);
    assert.equal(v3.seq, before, 'typing PIN digits says nothing');
    assert.ok(!JSON.stringify(v3).includes('825'));
    const v4 = await keys(s, '1');
    assert.equal(v4.state, 'menu');
    assert.equal(v4.prompt.ml, LANG.ml.ivr.menu);
    assert.ok(!JSON.stringify(v4).includes('8251'));
    mock.timers.reset();
  });

  test('shared phone: "who is calling?" first, then the PIN is checked against THAT member only', async () => {
    const { s, v } = await answered(SHARED_A);
    assert.equal(v.state, 'member_pick');
    assert.ok(v.prompt.ml.includes('ലക്ഷ്മി ആണെങ്കിൽ 1 അമർത്തുക'));
    assert.ok(v.prompt.ml.includes('അമ്മിണി ആണെങ്കിൽ 2 അമർത്തുക'));
    assert.equal((await keys(s, '7')).state, 'member_pick', 'no 7th member');
    assert.equal((await keys(s, '2')).state, 'pin');
    // Lakshmi's PIN must not log Ammini in
    const wrong = await keys(s, '4826');
    assert.equal(wrong.state, 'pin');
    assert.ok(wrong.prompt.ml.includes('2'), 'says 2 tries left');
    const ok = await keys(s, '1357');
    assert.equal(ok.state, 'menu');
    assert.equal(ok.member.nameEn, 'Ammini');
    await keys(s, '1');
    assert.equal(calls.at(-1).memberId, 'A1002');
    mock.timers.reset();
  });

  test('menu keys map to the allowlisted intents, always via answerQuery with channel "ivr"', async () => {
    const { s } = await answered(SINGLE_A);
    await keys(s, '8251');
    for (const [d, intent] of Object.entries(MENU)) {
      const v = await keys(s, d);
      assert.equal(v.state, 'answer');
      assert.ok(v.prompt.ml.startsWith(`ML ${intent} A1006`));
      assert.ok(v.prompt.ml.endsWith(LANG.ml.ivr.footer));
    }
    assert.deepEqual(calls.map((c) => [c.intent, c.channel, c.phone]), Object.values(MENU).map((i) => [i, 'ivr', SINGLE_A]));
    mock.timers.reset();
  });

  test('9 repeats the last answer (no new lookup), 0 returns to the menu', async () => {
    const { s } = await answered(SINGLE_A);
    await keys(s, '8251');
    const a = await keys(s, '1');
    const r = await keys(s, '9');
    assert.equal(r.state, 'answer');
    assert.equal(r.prompt.ml, a.prompt.ml);
    assert.ok(r.seq > a.seq, 'spoken again');
    assert.equal(calls.length, 1, 'repeat does not query the bridge again');
    const m = await keys(s, '0');
    assert.equal(m.state, 'menu');
    assert.equal(m.prompt.ml, LANG.ml.ivr.menu);
    mock.timers.reset();
  });

  test('HANGUP ends the call from any state', async () => {
    const reach = {
      idle: async () => make(SINGLE_A),
      missed_call: async () => {
        const s = make(SINGLE_A);
        await s.send({ type: 'MISSED_CALL' });
        return s;
      },
      ringing: async () => {
        const s = make(SINGLE_A);
        await s.send({ type: 'MISSED_CALL' });
        mock.timers.tick(2000);
        return s;
      },
      member_pick: async () => (await answered(SHARED_A)).s,
      pin: async () => (await answered(SINGLE_A)).s,
      menu: async () => {
        const { s } = await answered(SINGLE_A);
        await keys(s, '8251');
        return s;
      },
      answer: async () => {
        const { s } = await answered(SINGLE_A);
        await keys(s, '82511');
        return s;
      },
    };
    for (const [state, get] of Object.entries(reach)) {
      const s = await get();
      assert.equal(s.view().state, state);
      const v = await s.send({ type: 'HANGUP' });
      assert.equal(v.state, 'end', `HANGUP from ${state}`);
      assert.equal(v.endReason, 'HANGUP');
    }
    // a hung-up missed call never rings
    const s = await reach.missed_call();
    await s.send({ type: 'HANGUP' });
    mock.timers.tick(5000);
    assert.equal(s.view().state, 'end');
    mock.timers.reset();
  });

  test('3 wrong PINs lock that member and end the call; the other member on the phone is not locked', async () => {
    const identity = demoIdentity();
    const s = make(SHARED_A, identity);
    await s.send({ type: 'MISSED_CALL' });
    mock.timers.tick(2000);
    await s.send({ type: 'ANSWER' });
    await keys(s, '1'); // Lakshmi
    const v = await keys(s, '000011112222');
    assert.equal(v.state, 'end');
    assert.equal(v.endReason, 'LOCKED');
    assert.equal(identity.isLocked('A', 'A1001'), true);
    assert.equal(identity.isLocked('A', 'A1002'), false);
    mock.timers.reset();
  });
});

// ---------- (2) /phone simulator API, end to end ----------
describe('/phone simulator end to end (real bridges)', () => {
  const TOKENS = { A: 'tok-a', B: 'tok-b' };
  let cloud, base, dbA, expB, adA, adB, brA, brB;
  // Manual fake timers for the call-back ring, so the HTTP tests never wait 2 real seconds.
  const pending = [];
  const fakeTimers = {
    setTimeout: (fn, ms) => {
      const t = { fn, ms, done: false };
      pending.push(t);
      return t;
    },
    clearTimeout: (t) => t && (t.done = true),
  };
  const fireRing = () => {
    const t = pending.find((x) => !x.done && x.ms === 2000);
    assert.ok(t, 'call-back timer scheduled at 2s');
    t.done = true;
    t.fn();
  };

  before(async () => {
    dbA = tempSeededDb();
    expB = tempSocietyBExport();
    const tenants = createTenantStore([
      { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: TOKENS.A },
      { societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKENS.B },
    ]);
    cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, cacheKey: 'test-key', env: {}, ivrTimers: fakeTimers, rateLimits: NO_LIMITS });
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

  const post = async (path, body) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const memberPost = memberClient(() => base);
  const query = async (societyId, memberId, intent) => (await memberPost('/api/query', { societyId, memberId, intent })).body;
  /** App login (phone from the seed + the given PIN) */
  const pinLogin = (societyId, memberId, pin) => post('/api/login/pin', { societyId, phone: seedMember(societyId, memberId).phone, memberId, pin });
  const ev = async (callId, type, digit) => (await post(`/api/ivr/sim/calls/${callId}/events`, { type, digit })).body;
  const dial = async (societyId, callerId) => {
    const r = await post('/api/ivr/sim/calls', { societyId, callerId });
    assert.equal(r.status, 201);
    assert.equal(r.body.state, 'missed_call');
    fireRing();
    const v = await (await fetch(`${base}/api/ivr/sim/calls/${r.body.callId}`)).json();
    assert.equal(v.state, 'ringing');
    return { callId: r.body.callId, view: await ev(r.body.callId, 'ANSWER') };
  };
  const keys = async (callId, digits) => {
    let v;
    for (const d of digits) v = await ev(callId, 'DTMF', d);
    return v;
  };
  const sim = (id, set) => post(`/api/admin/societies/${id}/sim`, set);

  test('the simulator lists feature-phone numbers (with the shared family phones) plus one unregistered number', async () => {
    const r = await (await fetch(`${base}/api/ivr/sim/phones`)).json();
    assert.equal(r.mode, 'simulator');
    const ids = r.phones.map((p) => `${p.societyId}:${p.phone}`);
    assert.ok(ids.includes(`A:${SHARED_A}`) && ids.includes(`A:${SINGLE_A}`) && ids.includes(`B:${SHARED_B}`));
    assert.equal(r.phones.filter((p) => p.unregistered).length, 1);
    assert.deepEqual(r.phones.find((p) => p.phone === SHARED_A).namesEn, ['Lakshmi', 'Ammini']);
    assert.ok(!JSON.stringify(r).match(/pin|savings|loan/i), 'no PINs or figures');
  });

  test('unregistered caller over HTTP -> message + end', async () => {
    const { view } = await dial('A', UNREGISTERED_DEMO_PHONE);
    assert.deepEqual([view.state, view.endReason], ['end', 'UNREGISTERED']);
    assert.ok(view.prompt.ml.includes('ഈ നമ്പർ രജിസ്റ്റർ ചെയ്തിട്ടില്ല'));
  });

  test('press 1 -> the same loan figure the app gets from answerQuery; audit row has channel "ivr" and no amounts', async () => {
    const app = await query('A', 'A1006', 'GET_LOAN');
    assert.equal(app.source, 'live');
    const { callId, view } = await dial('A', SINGLE_A);
    assert.equal(view.state, 'pin');
    assert.equal((await keys(callId, '8251')).state, 'menu');
    const a = await keys(callId, '1');
    assert.equal(a.state, 'answer');
    assert.ok(a.prompt.ml.startsWith(app.textMl), 'IVR speaks exactly the answerQuery text');
    assert.ok(a.prompt.ml.includes('70,000'));

    const row = cloud.audit.all().at(-1);
    assert.deepEqual(Object.keys(row).sort(), ['channel', 'intent', 'latencyMs', 'memberId', 'outcome', 'phone', 'societyId', 'source', 'ts']);
    assert.deepEqual([row.channel, row.societyId, row.memberId, row.phone, row.intent, row.source, row.outcome], ['ivr', 'A', 'A1006', SINGLE_A, 'GET_LOAN', 'live', 'OK']);
    const text = JSON.stringify(Object.entries(row).filter(([k]) => k !== 'latencyMs' && k !== 'ts'));
    assert.ok(!/70,?000|2,?500/.test(text), 'no balances in the audit row');
    const st = (await (await fetch(`${base}/api/admin/state`)).json());
    assert.ok(st.societies.find((s) => s.societyId === 'A').queries.byChannel.ivr >= 1);
    assert.equal(st.ivr.mode, 'simulator');
    await ev(callId, 'HANGUP');
  });

  test('shared family phone in B: pick Ramya -> her PIN -> her loan, not Janaki\'s', async () => {
    const { callId, view } = await dial('B', SHARED_B);
    assert.equal(view.state, 'member_pick');
    await keys(callId, '2');
    await keys(callId, '5290');
    const a = await keys(callId, '1');
    const ramya = await query('B', 'B2002', 'GET_LOAN');
    const janaki = await query('B', 'B2001', 'GET_LOAN');
    assert.ok(a.prompt.ml.startsWith(ramya.textMl));
    assert.ok(!a.prompt.ml.includes(janaki.textMl));
    await ev(callId, 'HANGUP');
  });

  test('wrong PIN x3 on the IVR -> locked; app login for that member is locked too (right PIN refused)', async () => {
    const { callId } = await dial('A', SHARED_A);
    await keys(callId, '1'); // Lakshmi
    let v = await keys(callId, '0000');
    assert.equal(v.state, 'pin');
    v = await keys(callId, '9999');
    assert.equal(v.state, 'pin');
    v = await keys(callId, '1357'); // Ammini's PIN — still wrong for Lakshmi
    assert.deepEqual([v.state, v.endReason], ['end', 'LOCKED']);

    const login = await pinLogin('A', 'A1001', '4826');
    assert.equal(login.status, 423);
    assert.equal(login.body.error, 'LOCKED');
    // the other member on the same phone is not locked, in either channel
    assert.equal((await pinLogin('A', 'A1002', '1357')).status, 200);
    // calling back: picking the locked member ends the call straight away
    const again = await dial('A', SHARED_A);
    const p = await keys(again.callId, '1');
    assert.deepEqual([p.state, p.endReason], ['end', 'LOCKED']);
    const st = await (await fetch(`${base}/api/admin/state`)).json();
    assert.ok(st.societies.find((s) => s.societyId === 'A').events.some((e) => e.type === 'lock' && e.text.includes('••1001') && !e.text.includes('A1001')));
  });

  test('wrong PIN x3 in the app -> the IVR refuses that member as well', async () => {
    for (let i = 0; i < 2; i++) assert.equal((await pinLogin('A', 'A1009', '0000')).status, 401);
    assert.equal((await pinLogin('A', 'A1009', '0000')).status, 423);
    const { view } = await dial('A', '9847089970'); // Geetha, feature phone
    assert.deepEqual([view.state, view.endReason], ['end', 'LOCKED']);
  });

  test('server off (A, STANDARD) -> spoken answer carries the snapshot freshness phrase', async () => {
    await sim('A', { serverPower: 'off' });
    await waitFor(() => cloud.hub.status('A').sim.serverPower === 'off');
    const { callId } = await dial('A', SINGLE_A);
    await keys(callId, '8251');
    const a = await keys(callId, '1');
    assert.equal(a.state, 'answer');
    assert.match(a.prompt.ml, /അടച്ചപ്പോഴുള്ള കണക്ക്/);
    assert.equal(cloud.audit.all().at(-1).source, 'snapshot');
    await ev(callId, 'HANGUP');
    await sim('A', { serverPower: 'on' });
    await waitFor(() => cloud.hub.isOnline('A') && cloud.hub.status('A').sim.serverPower === 'on');
  });

  test('B offline + STRICT -> office-hours message spoken, then back to the menu', async () => {
    await post('/api/admin/societies/B/mode', { mode: 'STRICT' });
    await sim('B', { internet: 'offline' });
    await waitFor(() => !cloud.hub.isOnline('B'));
    const { callId } = await dial('B', '9846445566'); // Leela, feature phone
    await keys(callId, '2604');
    const a = await keys(callId, '1');
    assert.equal(a.state, 'menu');
    assert.ok(a.prompt.ml.startsWith(LANG.ml.errors.OFFLINE));
    assert.ok(a.prompt.ml.includes('10') && a.prompt.ml.endsWith(LANG.ml.ivr.menu));
    assert.equal(cloud.audit.all().at(-1).source, 'offline');
    assert.equal(cloud.audit.all().at(-1).channel, 'ivr');
    await ev(callId, 'HANGUP');
    await sim('B', { internet: 'broadband' });
    await post('/api/admin/societies/B/mode', { mode: 'RESILIENT' });
    await waitFor(() => cloud.hub.isOnline('B'));
  });

  test('bad input is rejected; unknown calls are 404', async () => {
    assert.equal((await post('/api/ivr/sim/calls', { societyId: 'Z', callerId: SINGLE_A })).status, 404);
    assert.equal((await post('/api/ivr/sim/calls', { societyId: 'A', callerId: '12' })).status, 400);
    assert.equal((await post('/api/ivr/sim/calls/nope/events', { type: 'HANGUP' })).status, 404);
    const r = await post('/api/ivr/sim/calls', { societyId: 'A', callerId: SINGLE_A });
    assert.equal((await post(`/api/ivr/sim/calls/${r.body.callId}/events`, { type: 'DTMF', digit: '12' })).status, 400);
    assert.equal((await post(`/api/ivr/sim/calls/${r.body.callId}/events`, { type: 'SQL' })).status, 400);
  });

  test('POST /ivr/webhook without IVR_PROVIDER_KEY -> "key not set"', async () => {
    const r = await post('/ivr/webhook', { CallSid: 'x', From: SINGLE_A });
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'key not set');
    assert.equal(r.body.mode, 'simulator');
  });

  test('app login: right PIN ok, wrong PIN counts down, member not on that phone refused', async () => {
    const ok = await pinLogin('B', 'B2003', '1468');
    assert.deepEqual([ok.status, ok.body.member.nameEn, ok.body.member.acctLast4], [200, 'Sumathi', '2003']);
    const bad = await pinLogin('B', 'B2003', '1111');
    assert.deepEqual([bad.status, bad.body.attemptsLeft], [401, 2]);
    assert.equal((await pinLogin('B', 'B2003', '1468')).status, 200, 'success resets the counter');
    assert.equal((await post('/api/login/pin', { societyId: 'B', phone: '9846223344', memberId: 'B9999', pin: '1468' })).status, 401);
    assert.equal((await pinLogin('B', 'B2003', '12')).status, 400);
  });
});
