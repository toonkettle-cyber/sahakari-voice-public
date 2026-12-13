// B9.3 · v5 login + ask screens: voice login helpers (S-M1/S-M2), answer cards (S-M6),
// M-ASK-05 escalation incl. the third-miss language switch (S-M7), the one-time Quiet tip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchSociety, digitsFromSpeech, readBackDigits, groupPhone } from '../web/src/voiceLogin.js';
import { answerCards, sourceChip, helpRows, rowIcon } from '../web/src/answerView.js';
import { escalation, shouldOfferQuietTip } from '../web/src/convo.js';

const SOCIETIES = [
  { societyId: 'A', nameMl: 'നിള വനിതാ സഹകരണ സംഘം', nameEn: 'Nila Vanitha Co-operative Society' },
  { societyId: 'B', nameMl: 'പെരിയാർ മഹിളാ സഹകരണ സംഘം', nameEn: 'Periyar Mahila Co-operative Society' },
  { societyId: 'C', nameLocal: 'गोमती महिला बचत सहकारी समिति', nameEn: 'Gomti Mahila Bachat Sahkari Samiti' },
];

test('S-M1 society by voice: local script, English, prefix match; shared words never decide', () => {
  assert.equal(matchSociety('നിള', SOCIETIES)?.societyId, 'A');
  assert.equal(matchSociety('periyar society', SOCIETIES)?.societyId, 'B');
  assert.equal(matchSociety('गोमती', SOCIETIES)?.societyId, 'C');
  assert.equal(matchSociety('സഹകരണ സംഘം', SOCIETIES), null, 'generic words alone match nothing');
  assert.equal(matchSociety('mahila', SOCIETIES), null, 'a tie (B and C) asks her to pick');
  assert.equal(matchSociety('', SOCIETIES), null);
});

test('S-M2 phone by voice: digit words in ml / Manglish / hi / en, double/triple, +91 and 0 stripped', () => {
  assert.equal(digitsFromSpeech('ഒമ്പത് എട്ട് നാല് ആറ് ഒന്ന് ഒന്ന് രണ്ട് രണ്ട് മൂന്ന് മൂന്ന്'), '9846112233');
  assert.equal(digitsFromSpeech('nine eight four six double one double two triple three'), '98461122333');
  assert.equal(digitsFromSpeech('नौ आठ चार छह एक एक दो दो तीन तीन'), '9846112233');
  assert.equal(digitsFromSpeech('+91 98461 12233'), '9846112233');
  assert.equal(digitsFromSpeech('0 9846112233'), '9846112233');
  assert.equal(digitsFromSpeech('൯൮൪൬൧൧൨൨൩൩'), '9846112233', 'Malayalam digits');
  assert.equal(readBackDigits('9846112233', ['0', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']), 'nine eight four six one — one two two three three');
  assert.equal(groupPhone('9846112233'), '98461 12233');
});

test('S-M6 answer cards: one per answered intent, only from server figures, never for misses', () => {
  const loan = { kind: 'answer', outcome: 'OK', source: 'live', intent: 'GET_LOAN', numbers: { loanOutstanding: 37000, emi: 2000 } };
  assert.deepEqual(answerCards(loan), [{ type: 'loan', intent: 'GET_LOAN', amount: 37000, nextDue: null, emi: 2000 }]);
  const both = { ...loan, intents: ['GET_LOAN', 'GET_SAVINGS'], numbers: { loanOutstanding: 37000, emi: 2000, savings: 12000 } };
  assert.deepEqual(answerCards(both).map((c) => c.type), ['loan', 'savings'], 'compound question = two cards');
  assert.deepEqual(answerCards({ ...loan, source: 'offline' }), [], 'offline: sentence only');
  assert.deepEqual(answerCards({ kind: 'retry', misses: 1 }), []);
  assert.deepEqual(answerCards({ ...loan, numbers: {} }), [], 'missing figure -> no card, never a made-up number');
  assert.deepEqual(sourceChip({ ...loan, source: 'cache', asOf: 'x' }), { kind: 'saved', asOf: 'x' });
  assert.deepEqual(sourceChip({ ...loan, source: 'snapshot', asOf: 'y' }), { kind: 'snapshot', asOf: 'y' });
  assert.equal(helpRows({ capabilities: [{ local: 'ലോൺ' }], examples: [{ ml: 'x' }] }).length, 1, 'capabilities win over examples');
  assert.equal(rowIcon('പലിശ എത്ര?'), 'percent');
  assert.equal(rowIcon('എന്റെ സമ്പാദ്യം എത്ര?'), 'savings');
  assert.equal(rowIcon('ലോണിൽ ഇനി എത്ര അടക്കണം?'), 'loan');
});

test('M-ASK-05 escalation: 1 retry, 2 warning + six + type + office, 3 paused mic (counter unchanged)', () => {
  const r = (misses) => ({ kind: 'retry', misses, officePhone: '0480 000000' });
  assert.equal(escalation({ kind: 'answer' }), null, 'an understood question resets everything');
  const one = escalation(r(1));
  assert.deepEqual([one.level, one.rows, one.warning, one.pauseMic, one.offerType, one.switchTo], [1, 'three', false, false, false, null]);
  const two = escalation(r(2));
  assert.deepEqual([two.rows, two.warning, two.pauseMic, two.offerType, two.callOffice, two.switchTo], ['six', true, false, true, true, null]);
  const three = escalation(r(3));
  assert.deepEqual([three.level, three.pauseMic, three.offerType, three.callOffice], [3, true, true, true]);
  assert.equal(escalation(r(7)).level, 3, '3+ stays at the third level');
});

test('M-ASK-05 third miss: the language switch — English for ml/hi societies, and back again', () => {
  const third = { kind: 'retry', misses: 3 };
  assert.equal(escalation(third, { societyLang: 'ml' }).switchTo, 'en', 'Malayalam society -> "Speak in English?"');
  assert.equal(escalation(third, { societyLang: 'hi' }).switchTo, 'en', 'Hindi society -> English');
  assert.equal(escalation(third, { societyLang: 'ml', talkLang: 'en' }).switchTo, 'ml', 'already in English -> back to Malayalam');
  assert.equal(escalation(third, { societyLang: 'hi', talkLang: 'en' }).switchTo, 'hi');
  assert.equal(escalation({ kind: 'retry', misses: 2 }, { societyLang: 'ml' }).switchTo, null, 'only on the third miss');
  const L = Object.fromEntries(['ml', 'hi', 'en'].map((l) => [l, JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'))]));
  for (const l of ['ml', 'hi', 'en']) for (const to of ['ml', 'hi', 'en']) assert.ok(L[l].v5.unclear.switchTo[to], `${l}: switchTo.${to}`);
  assert.equal(L.en.v5.unclear.switchTo.en, 'Speak in English?');
});

test('Layout bug 2: the Quiet tip is truly one-time (per device, and once per visit if storage is blocked)', () => {
  assert.equal(shouldOfferQuietTip({}), true, 'first answer on a new device');
  assert.equal(shouldOfferQuietTip({ stored: 'seen' }), false, 'dismissed with ശരി -> never again');
  assert.equal(shouldOfferQuietTip({ shownThisVisit: true }), false, 'storage blocked: still only once');
  assert.equal(shouldOfferQuietTip({ quiet: true }), false, 'already quiet');
  const src = readFileSync(new URL('../web/src/AskScreen.jsx', import.meta.url), 'utf8');
  assert.match(src, /store\.set\('quietTip', 'seen'\)/);
  assert.doesNotMatch(src, /className="[^"]*quiet-chip/, 'no Quiet chip squeezed into the dock (bug 3): it lives in the account sheet');
});
