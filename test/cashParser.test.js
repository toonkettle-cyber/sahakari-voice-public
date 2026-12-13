// H2 — count the cash by voice (O-CASH-01): parser cases in ml/en/hi, totals, mismatch wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCash, cashTotal, cashVerdict, cashReadBack, emptyCount } from '../shared/cashParser.js';

const one = (text) => parseCash(text).rows;

const CASES = [
  // English, digits
  ['500 times 20', { 500: 20 }],
  ['500 x 20', { 500: 20 }],
  ['500x20', { 500: 20 }],
  ['20 of 500', { 500: 20 }],
  ['20 notes of 500', { 500: 20 }],
  ['500 rupee notes 20', { 500: 20 }],
  ['₹200 notes, 7', { 200: 7 }],
  ['100 into 15', { 100: 15 }],
  ['15 hundreds', { 100: 15 }],
  ['500s 4', { 500: 4 }],
  // English, words
  ['twenty five-hundreds', { 500: 20 }],
  ['twenty five hundreds', { 500: 20 }],
  ['five hundred times twenty', { 500: 20 }],
  ['five hundred twenty', { 500: 20 }],
  ['eight fifties', { 50: 8 }],
  ['twelve twenties', { 20: 12 }],
  ['thirty tens', { 10: 30 }],
  ['two hundred times seven', { 200: 7 }],
  // several in one breath
  ['500 times 20, 100 times 15 and 50 times 8', { 500: 20, 100: 15, 50: 8 }],
  ['500 20 100 15', { 500: 20, 100: 15 }],
  ['coins 85', { coins: 85 }],
  ['500 times 2 and coins 37', { 500: 2, coins: 37 }],
  // Malayalam
  ['അഞ്ഞൂറിന്റെ ഇരുപത്', { 500: 20 }],
  ['നൂറിന്റെ പതിനഞ്ച്', { 100: 15 }],
  ['അമ്പതിന്റെ എട്ട്', { 50: 8 }],
  ['ഇരുന്നൂറിന്റെ ഏഴ്', { 200: 7 }],
  ['പത്തിന്റെ മുപ്പത്', { 10: 30 }],
  ['അഞ്ഞൂറ് രൂപയുടെ ഇരുപത്', { 500: 20 }],
  ['അഞ്ഞൂറിന്റെ ഇരുപതും നൂറിന്റെ പത്തും', { 500: 20, 100: 10 }],
  ['ചില്ലറ 85', { coins: 85 }],
  // Hindi
  ['पाँच सौ के बीस', { 500: 20 }],
  ['सौ के पंद्रह', { 100: 15 }],
  ['पचास के आठ', { 50: 8 }],
  ['दो सौ के सात', { 200: 7 }],
  ['500 के 20', { 500: 20 }],
  ['सिक्के 40', { coins: 40 }],
];

for (const [said, rows] of CASES) {
  test(`cash parser: "${said}"`, () => assert.deepEqual(one(said), Object.fromEntries(Object.entries(rows).map(([k, v]) => [String(k), v]))));
}

test('cash parser: words that are not a count change nothing', () => {
  assert.deepEqual(one('let me count the cash'), {});
  assert.deepEqual(one('300 times 4'), {}, 'there is no 300 note');
});

test('cash parser: a repeat replaces that row, other rows stay, "just heard" marks it', () => {
  let c = parseCash('500 times 20, 100 times 15');
  c = parseCash('500 times 21', c);
  assert.deepEqual(c.rows, { 500: 21, 100: 15 });
  assert.deepEqual(c.last, ['500']);
});

test('cash parser: clear resets in each language', () => {
  for (const w of ['clear', 'start again', 'മായ്ക്കുക', 'साफ़ करो']) {
    const c = parseCash(w, parseCash('500 times 20'));
    assert.equal(c.cleared, true, w);
    assert.deepEqual(c.rows, {}, w);
  }
  assert.deepEqual(emptyCount(), { rows: {}, last: [] });
});

test('cash total adds notes and coins', () => {
  assert.equal(cashTotal({ 500: 20, 100: 15, 50: 8, coins: 85 }), 10000 + 1500 + 400 + 85);
  assert.equal(cashTotal({}), 0);
});

test('verdict wording: matches, short by, over by', () => {
  assert.deepEqual(cashVerdict(11985, 11985), { status: 'match', diff: 0, text: 'Matches the day book.' });
  assert.deepEqual(cashVerdict(11500, 12000), { status: 'short', diff: -500, text: 'Short by ₹500.' });
  assert.deepEqual(cashVerdict(13250, 12000), { status: 'over', diff: 1250, text: 'Over by ₹1,250.' });
});

test('read-back lists the rows, the total and the verdict', () => {
  assert.equal(cashReadBack({ 500: 20, 100: 15, coins: 85 }, 11585), '500 times 20, 100 times 15, coins ₹85. Total ₹11,585. Matches the day book.');
  assert.equal(cashReadBack({}), 'Total ₹0.');
});
