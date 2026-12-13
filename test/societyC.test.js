// Step D: Society C (fictional, Uttar Pradesh), Hindi. Same bridge code as B with another vendor's
// CSV column profile; answers, follow-ups and the IVR in Hindi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCloud } from '../cloud/app.js';
import { createTenantStore, defaultTenants } from '../cloud/tenants.js';
import { createCsvExportAdapter, csvRecords } from '../bridge/adapters/csvExport.js';
import { createCsvClerk } from '../bridge/clerk.js';
import { startBridge } from '../bridge/bridge.js';
import { keywordIntent } from '@sahakari/shared/intent';
import { members as seedC, SHARED_PHONE } from '../seed/society-c.js';
import { tempSocietyCExport, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

let cloud, base, exp, adapter, bridge;
const TOKEN = 'test-token-c';

before(async () => {
  exp = tempSocietyCExport();
  const tenants = createTenantStore([{ societyId: 'C', nameMl: 'गोमती महिला बचत सहकारी समिति', nameEn: 'Gomti', tier: 'LITE', pairingToken: TOKEN, lang: 'hi', state: 'Uttar Pradesh' }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1500, env: {}, ivrRingDelayMs: 10, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createCsvExportAdapter({ exportDir: exp.exportDir, copyDir: exp.copyDir, refreshMs: 0, log: quiet, profile: 'gomti' });
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'C', token: TOKEN, tier: 'LITE', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('C'));
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  exp?.cleanup();
});

const memberPost = memberClient(() => base);
const say = (transcript, memberId = 'C3002') => memberPost('/api/ask', { societyId: 'C', memberId, transcript });
const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('seed: 10 fictional Hindi-named members, 3 feature phones, one shared phone with different PINs', () => {
  assert.equal(seedC.length, 10);
  assert.equal(seedC.filter((m) => m.featurePhone).length, 3);
  const shared = seedC.filter((m) => m.phone === SHARED_PHONE);
  assert.deepEqual(shared.map((m) => m.nameEn), ['Kamla Devi', 'Pooja']);
  assert.notEqual(shared[0].demoPin, shared[1].demoPin);
  assert.ok(shared[0].featurePhone);
  for (const m of seedC) {
    assert.match(m.nameMl, /[ऀ-ॿ]/);
    assert.match(m.phone, /^\d{10}$/);
    assert.ok(m.savings >= 2000 && m.savings <= 40000);
    const out = m.sanction - 4 * m.emi;
    assert.ok(out >= 10000 && out <= 100000, m.memberId);
    assert.ok(m.rate >= 9 && m.rate <= 12);
  }
});

test('different vendor, same bridge: Hindi column names and DD.MM.YYYY dates map to MemberSummary', () => {
  const head = readFileSync(join(exp.exportDir, 'members.csv'), 'utf8');
  assert.match(head, /SADASYA_KOD/);
  const s = adapter.getSummary('C3002');
  assert.equal(s.name, 'पूजा');
  assert.equal(s.loanOutstanding, 50000);
  assert.equal(s.nextDue, '2026-12-20');
  assert.equal(s.lastTxns.length, 5);
  assert.equal(s.lastTxns[0].date, '2026-11-20');
});

test('the default tenants include C: Uttar Pradesh, Hindi, LITE', () => {
  const c = defaultTenants({}).get('C');
  assert.deepEqual([c.lang, c.state, c.tier, c.mode], ['hi', 'Uttar Pradesh', 'LITE', 'RESILIENT']);
  assert.ok(!('tokenHash' in c));
});

test('Pooja asks in Hindi -> Hindi answer (textLocal), English beneath; follow-up "और अगली किस्त कब है?"', async () => {
  let r = await say('मेरा लोन कितना बाकी है?');
  assert.equal(r.status, 200);
  assert.equal(r.body.intent, 'GET_LOAN');
  assert.equal(r.body.lang, 'hi');
  assert.equal(r.body.source, 'live');
  assert.match(r.body.textLocal, /पूजा जी, आपके लोन में अभी 50,000 रुपये बाकी हैं/);
  assert.match(r.body.textEn, /Pooja, you still have ₹50,000/);
  assert.ok(!('textMl' in r.body), 'no Malayalam field for a Hindi society');
  r = await say('और अगली किस्त कब है?');
  assert.equal(r.body.intent, 'GET_NEXT_DUE');
  assert.match(r.body.textLocal, /20 दिसंबर/);
  r = await say('बस, धन्यवाद');
  assert.equal(r.body.kind, 'end');
  assert.match(r.body.textLocal, /धन्यवाद/);
});

test('Hindi what-if and why, and a Hindi retry with Hindi examples', async () => {
  let r = await say('अगर मैं हर महीने 500 रुपये ज़्यादा दूं तो लोन कब खत्म होगा', 'C3003');
  assert.equal(r.body.intent, 'WHAT_IF_EXTRA');
  assert.match(r.body.textLocal, /यह अनुमान है/);
  r = await say('मेरा लोन क्यों कम हुआ', 'C3003');
  assert.equal(r.body.intent, 'EXPLAIN_CHANGE');
  assert.match(r.body.textLocal, /जमा किए/);
  r = await say('आज बारिश होगी क्या', 'C3003');
  assert.equal(r.body.kind, 'boundary', 'A3: weather is out of scope');
  assert.match(r.body.textLocal, /सिर्फ़ समिति के रिकॉर्ड/);
  r = await say('हैलो हैलो', 'C3003');
  assert.equal(r.body.kind, 'retry');
  assert.match(r.body.textLocal, /दोबारा/);
  assert.match(r.body.examples[0].ml, /लोन/);
});

test('counter clerk writes in the vendor column order; the next answer is live', async () => {
  createCsvClerk(exp.exportDir, { profile: 'gomti' }).recordRepayment('C3004', 3000);
  const rows = csvRecords(readFileSync(join(exp.exportDir, 'loans.csv'), 'utf8'));
  const last = rows.at(-1);
  assert.equal(last.SADASYA_KOD, 'C3004');
  assert.equal(last.JAMA, '3000.00');
  assert.match(last.TITHI, /^\d{2}\.\d{2}\.\d{4}$/);
  adapter.refresh();
  const r = await say('मेरा लोन कितना बाकी है?', 'C3004');
  assert.equal(r.body.numbers.loanOutstanding, 90000 - 4 * 3000 - 3000);
});

test('/phone with the C shared feature phone: Hindi picker -> Kamla Devi -> PIN -> 1 -> her loan in Hindi', async () => {
  const c = await post('/api/ivr/sim/calls', { societyId: 'C', callerId: SHARED_PHONE });
  assert.equal(c.status, 201);
  const id = c.body.callId;
  await waitFor(async () => (await (await fetch(`${base}/api/ivr/sim/calls/${id}`)).json()).state === 'ringing');
  const ev = async (type, digit) => (await post(`/api/ivr/sim/calls/${id}/events`, { type, digit })).body;
  let v = await ev('ANSWER');
  assert.equal(v.state, 'member_pick');
  assert.equal(v.lang, 'hi');
  assert.match(v.prompt.local, /अगर आप कमला देवी हैं, तो 1 दबाएँ/);
  assert.match(v.prompt.en, /If you are Kamla Devi, press 1/);
  v = await ev('DTMF', '1');
  assert.match(v.prompt.local, /कमला देवी, अपना 4 अंकों का पिन/);
  for (const d of '2719') v = await ev('DTMF', d);
  assert.equal(v.state, 'menu');
  assert.match(v.prompt.local, /लोन बाकी के लिए 1/);
  v = await ev('DTMF', '1');
  assert.equal(v.state, 'answer');
  assert.match(v.prompt.local, /कमला देवी जी, आपके लोन में अभी 32,000 रुपये बाकी हैं/);
  assert.doesNotMatch(v.prompt.local, /50,000/, 'not the loan of Pooja');
  assert.match(v.prompt.local, /फिर से सुनने के लिए 9/);
});

test('Hindi keywords: Devanagari and Hinglish', () => {
  const table = [
    ['मेरा लोन कितना बाकी है', 'GET_LOAN'],
    ['karz kitna baaki hai', 'GET_LOAN'],
    ['मेरी बचत कितनी है', 'GET_SAVINGS'],
    ['bachat kitni hai', 'GET_SAVINGS'],
    ['अगली किस्त कब है', 'GET_NEXT_DUE'],
    ['agli kisht kab hai', 'GET_NEXT_DUE'],
    ['ब्याज दर कितनी है', 'GET_INTEREST'],
    ['byaj kitna hai', 'GET_INTEREST'],
    ['पिछले लेन-देन बताओ', 'GET_RECENT_TXNS'],
    ['pichhle len den', 'GET_RECENT_TXNS'],
    ['बस', 'END'],
    ['क्या पूछ सकती हूँ', 'CAPABILITIES'],
  ];
  for (const [t, want] of table) assert.equal(keywordIntent(t).intent, want, t);
});
