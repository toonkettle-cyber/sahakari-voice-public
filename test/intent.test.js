import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keywordIntent, normalize, MIN_CONFIDENCE } from '@sahakari/shared/intent';

// [phrase, expected intent (null = should ask again), script]
export const TABLE = [
  // Malayalam script
  ['ലോണിൽ ഇനി എത്ര അടക്കണം', 'GET_LOAN', 'ml'],
  ['ലോണിൽ ഇനി എത്ര അടയ്ക്കണം?', 'GET_LOAN', 'ml'],
  ['എന്റെ വായ്പ ബാക്കി എത്രയാണ്', 'GET_LOAN', 'ml'],
  ['ഇനി എത്ര രൂപ അടയ്ക്കാനുണ്ട്', 'GET_LOAN', 'ml'],
  ['എന്റെ സമ്പാദ്യം എത്ര', 'GET_SAVINGS', 'ml'],
  ['നിക്ഷേപത്തിൽ എത്ര രൂപയുണ്ട്', 'GET_SAVINGS', 'ml'],
  ['അടുത്ത അടവ് എന്നാണ്', 'GET_NEXT_DUE', 'ml'],
  ['അവസാന തീയതി എന്നാണ്', 'GET_NEXT_DUE', 'ml'],
  ['ഇനി എന്ന് അടയ്ക്കണം', 'GET_NEXT_DUE', 'ml'],
  ['പലിശ എത്ര', 'GET_INTEREST', 'ml'],
  ['ലോണിന്റെ പലിശ നിരക്ക് എത്ര ശതമാനം', 'GET_INTEREST', 'ml'],
  ['അവസാന ഇടപാടുകൾ', 'GET_RECENT_TXNS', 'ml'],
  ['കഴിഞ്ഞ ഇടപാടുകൾ പറയൂ', 'GET_RECENT_TXNS', 'ml'],
  ['500 രൂപ അടക്കണം', 'DEPOSIT', 'ml'],
  ['ആയിരം അല്ല, 1000 രൂപ അടയ്ക്കണം', 'DEPOSIT', 'ml'],
  ['ഇന്ന് മഴ പെയ്യുമോ', null, 'ml'],

  // Manglish
  ['loan ethra', 'GET_LOAN', 'manglish'],
  ['loan baaki ethra und', 'GET_LOAN', 'manglish'],
  ['ini ethra adakkanam', 'GET_LOAN', 'manglish'],
  ['ini ethra adaykkanam', 'GET_LOAN', 'manglish'],
  ['balance ethra', 'GET_SAVINGS', 'manglish'],
  ['ente sambadyam ethra', 'GET_SAVINGS', 'manglish'],
  ['adutha adavu ennanu', 'GET_NEXT_DUE', 'manglish'],
  ['eppol adakkanam', 'GET_NEXT_DUE', 'manglish'],
  ['palisha ethra', 'GET_INTEREST', 'manglish'],
  ['last idapadukal', 'GET_RECENT_TXNS', 'manglish'],
  ['500 roopa adakkanam', 'DEPOSIT', 'manglish'],
  ['sughamano chechi', null, 'manglish'],

  // English
  ['loan balance', 'GET_LOAN', 'en'],
  ['how much is left on my loan', 'GET_LOAN', 'en'],
  ['what is my savings balance', 'GET_SAVINGS', 'en'],
  ['due date', 'GET_NEXT_DUE', 'en'],
  ['last date to pay', 'GET_NEXT_DUE', 'en'],
  ['when is my next EMI', 'GET_NEXT_DUE', 'en'],
  ['interest', 'GET_INTEREST', 'en'],
  ['what is the interest rate on my loan', 'GET_INTEREST', 'en'],
  ['last transactions', 'GET_RECENT_TXNS', 'en'],
  ['show my recent transactions', 'GET_RECENT_TXNS', 'en'],
  ['I want to pay ₹1,500', 'DEPOSIT', 'en'],
  ['what is the weather today', null, 'en'],
];

test(`keywordIntent table: at least 27 of ${TABLE.length} phrases correct`, (t) => {
  assert.ok(TABLE.length >= 30);
  const misses = [];
  for (const [phrase, want] of TABLE) {
    const got = keywordIntent(phrase);
    if (got.intent !== want) misses.push(`  "${phrase}" -> ${got.intent} (conf ${got.confidence}), want ${want}`);
  }
  const passed = TABLE.length - misses.length;
  t.diagnostic(`intent pass count: ${passed}/${TABLE.length}`);
  if (misses.length) t.diagnostic(`misses:\n${misses.join('\n')}`);
  for (const s of ['ml', 'manglish', 'en']) assert.ok(TABLE.filter((r) => r[2] === s).length >= 10, `>=10 ${s} phrases`);
  assert.ok(passed >= 27, `only ${passed}/${TABLE.length} correct`);
});

test('DEPOSIT pulls out the amount', () => {
  assert.deepEqual([keywordIntent('500 രൂപ അടക്കണം').intent, keywordIntent('500 രൂപ അടക്കണം').amount], ['DEPOSIT', 500]);
  assert.equal(keywordIntent('I want to pay ₹1,500').amount, 1500);
  assert.equal(keywordIntent('൫൦൦ രൂപ അടയ്ക്കണം').amount, 500, 'Malayalam digits');
  assert.equal(keywordIntent('loan balance').amount, null, 'amount only reported for DEPOSIT');
});

test('a question about paying is not a deposit', () => {
  assert.equal(keywordIntent('ലോണിൽ ഇനി 500 എത്ര അടക്കണം').intent, 'GET_LOAN');
});

test('atomic chillu, old ZWJ chillu and ZWNJ spellings give the same result', () => {
  const atomic = 'ലോണിൽ ഇനി എത്ര അടക്കണം';
  const zwj = 'ലോണിൽ ഇനി എത്ര അടക്കണം'.replace('ൽ', 'ല്‍');
  assert.notEqual(atomic, zwj);
  assert.equal(normalize(atomic), normalize(zwj));
  assert.equal(keywordIntent(zwj).intent, 'GET_LOAN');
  assert.equal(normalize('ഇടപാടുകൾ'), normalize('ഇടപാടുകള്‍'));
});

test('empty and gibberish input give low confidence', () => {
  for (const s of ['', '   ', null, undefined, 'asdf qwer', '!!!', 'hmm']) {
    const r = keywordIntent(s);
    assert.equal(r.intent, null, String(s));
    assert.ok(r.confidence < MIN_CONFIDENCE);
  }
});
