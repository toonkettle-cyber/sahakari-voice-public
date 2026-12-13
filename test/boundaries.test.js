// A3 (M-ASK-05, M-ASK-06, S-M7): capabilities, out-of-scope boundaries and the "not understood" escalation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore, cleanOfficePhone } from '../cloud/tenants.js';
import { keywordIntent } from '@sahakari/shared/intent';
import { LANG } from '../cloud/lang.js';
import { quiet, memberClient, NO_LIMITS } from './helpers.js';

let cloud, base, hubCalls;
before(async () => {
  const tenants = createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: 't-a', officePhone: '0480 270 0101' },
    { societyId: 'C', nameMl: 'गोमती', nameEn: 'Gomti', tier: 'LITE', mode: 'RESILIENT', pairingToken: 't-c', lang: 'hi', officePhone: '0522 240 0303' },
  ]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 300, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  const real = cloud.hub.request.bind(cloud.hub);
  hubCalls = 0;
  cloud.hub.request = (...a) => (hubCalls++, real(...a));
});
after(() => cloud?.close());

const post = memberClient(() => base);
const askA = (transcript, memberId = 'A1001') => post('/api/ask', { societyId: 'A', memberId, transcript });
const askC = (transcript) => post('/api/ask', { societyId: 'C', memberId: 'C3001', transcript });

test('out of scope (money movement, new loan, weather, gold rate) -> calm boundary, office number, no bridge call, audited', async () => {
  const cases = [
    [askA, 'transfer 500 to my son'],
    [askA, 'send money to Ammini'],
    [askA, 'withdraw 2000'],
    [askA, 'loan venam'],
    [askA, 'എനിക്ക് ഒരു ലോൺ വേണം'],
    [askA, 'പണം അയക്കൂ'],
    [askA, "what's the weather today"],
    [askA, 'gold rate today'],
    [askC, 'पैसे भेजो'],
    [askC, 'मुझे लोन चाहिए'],
    [askC, 'sone ka bhav kya hai'],
  ];
  for (const [ask, t] of cases) {
    const calls = hubCalls;
    const rows = cloud.audit.all().length;
    const r = await ask(t);
    assert.equal(r.status, 200, t);
    assert.equal(r.body.kind, 'boundary', t);
    assert.equal(r.body.intent, 'OUT_OF_SCOPE', t);
    assert.equal(hubCalls, calls, `${t}: no bridge call`);
    assert.match(r.body.textEn, /I can only read your society's records\. For that, please visit or call the office\. Office phone: 0[0-9 ]+\./, t);
    assert.ok(!('numbers' in r.body) && !('source' in r.body), 'never pretends to act');
    const row = cloud.audit.all().slice(rows).at(-1);
    assert.deepEqual([row.intent, row.outcome, row.source], ['OUT_OF_SCOPE', 'OUT_OF_SCOPE', 'none']);
  }
  const hi = await askC('withdraw karna hai');
  assert.ok(hi.body.textLocal.startsWith(LANG.hi.boundary), 'Hindi society: Hindi boundary');
  assert.equal(hi.body.officePhone, '0522 240 0303');
});

test('capabilities: the six things she can ask, spoken, plus 3 example chips — in each language', async () => {
  for (const [ask, t, lang] of [[askA, 'what can you do', 'ml'], [askA, 'എന്തൊക്കെ ചോദിക്കാം', 'ml'], [askC, 'kya puch sakti hoon', 'hi']]) {
    const r = await ask(t);
    assert.equal(r.body.kind, 'info', t);
    assert.equal(r.body.intent, 'CAPABILITIES', t);
    assert.equal(r.body.capabilities.length, 6);
    assert.equal(r.body.examples.length, 3);
    for (const c of LANG[lang].capabilities.items) assert.ok(r.body.textLocal.includes(c), `${lang}: ${c} is spoken`);
    assert.ok(r.body.textEn.startsWith('You can ask me six things:'));
  }
});

test('every capability row, tapped, is understood as the right question', () => {
  const want = ['GET_LOAN', 'GET_SAVINGS', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS', 'WHAT_IF_EXTRA'];
  for (const lang of ['ml', 'hi', 'en']) LANG[lang].capabilities.items.forEach((t, i) => assert.equal(keywordIntent(t).intent, want[i], `${lang}: ${t}`));
});

test('not understood: 1st -> say again + 3 chips; 2nd -> six things, type instead, office; 3rd -> mic paused; reset on success', async () => {
  const m = 'A1003';
  let r = await askA('blah blah', m);
  assert.deepEqual([r.body.kind, r.body.misses, r.body.examples.length], ['retry', 1, 3]);
  assert.equal(r.body.textEn, LANG.en.retry);
  assert.ok(!r.body.capabilities && !r.body.offerType && !r.body.pauseMic);

  r = await askA('hmm hmm', m);
  assert.equal(r.body.misses, 2);
  assert.equal(r.body.textEn, LANG.en.retry2);
  assert.equal(r.body.capabilities.length, 6);
  assert.equal(r.body.offerType, true);
  assert.equal(r.body.officePhone, '0480 270 0101');
  assert.ok(!r.body.pauseMic);

  r = await askA('la la la', m);
  assert.deepEqual([r.body.misses, r.body.pauseMic, r.body.textEn], [3, true, LANG.en.retry3]);

  await askA('loan balance', m); // understood (here the society is offline, but the question was clear)
  r = await askA('blah', m);
  assert.equal(r.body.misses, 1, 'any understood question resets the count');
});

test('office phone numbers are cleaned: digits, spaces, + and - only', () => {
  assert.equal(cleanOfficePhone('0480 270 0101'), '0480 270 0101');
  assert.equal(cleanOfficePhone('+91-484-2600202'), '+91-484-2600202');
  for (const bad of ['javascript:alert(1)', '12', '', null, '0480<b>']) assert.equal(cleanOfficePhone(bad), null);
});
