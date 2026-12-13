// Step B: explanations and what-if are plain arithmetic on her own summary (hand-worked numbers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthsToClear, totalInterest, whatIfExtra, explainChange, addMonths, round10, monthlyRate } from '../cloud/derived.js';
import { renderDerived } from '../cloud/answerQuery.js';
import { QUERY_TYPES, DERIVED_INTENTS } from '@sahakari/shared';

test('the bridge allowlist does not grow; derived intents map onto existing queries', () => {
  assert.deepEqual([...QUERY_TYPES], ['GET_SAVINGS', 'GET_LOAN', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS']);
  assert.deepEqual({ ...DERIVED_INTENTS }, { EXPLAIN_CHANGE: 'GET_RECENT_TXNS', WHAT_IF_EXTRA: 'GET_LOAN' });
  for (const base of Object.values(DERIVED_INTENTS)) assert.ok(QUERY_TYPES.includes(base));
});

test('months to clear: n = ceil(-ln(1 - rP/E) / ln(1 + r))', () => {
  assert.equal(monthlyRate(12), 0.01);
  // ₹1,00,000 at 12% with the textbook 12-month EMI ₹8,884.88 clears in exactly 12 months
  assert.equal(monthsToClear(100000, 8884.88, 0.01), 12);
  // ₹12,000 at 12%, ₹1,000/month: -ln(0.88)/ln(1.01) = 12.85 -> 13
  assert.equal(monthsToClear(12000, 1000, 0.01), 13);
  // zero interest: plain division
  assert.equal(monthsToClear(10000, 1000, 0), 10);
  assert.equal(monthsToClear(0, 1000, 0.01), 0);
});

test('never clears when the payment does not cover the monthly interest (E <= rP)', () => {
  assert.equal(monthsToClear(100000, 1000, 0.01), Infinity, 'E == rP');
  assert.equal(monthsToClear(100000, 900, 0.01), Infinity, 'E < rP');
  const w = whatIfExtra({ loanOutstanding: 100000, emi: 400, rate: 12, nextDue: '2026-12-10' }, 500, { monthly: true });
  assert.equal(w.kind, 'NEVER');
});

test('total interest: ₹1,00,000 at 12% over 12 months is about ₹6,619', () => {
  const i = totalInterest(100000, 8884.88, 0.01);
  assert.ok(Math.abs(i - 6618.56) < 1, String(i));
  assert.equal(round10(6618.56), 6620);
});

test('one-time extra payment now: P - extra with the normal EMI', () => {
  const s = { loanOutstanding: 12000, emi: 1000, rate: 12, nextDue: '2026-12-10' };
  const w = whatIfExtra(s, 2000);
  // base 13 months (Dec 2026 .. Dec 2027); 10,000 left: -ln(0.9)/ln(1.01) = 10.59 -> 11 (.. Oct 2027)
  assert.equal(w.kind, 'RESULT');
  assert.equal(w.baseMonths, 13);
  assert.equal(w.newMonths, 11);
  assert.equal(w.monthsSaved, 2);
  assert.equal(w.baseEnd, '2027-12');
  assert.equal(w.newEnd, '2027-10');
  assert.ok(w.interestSaved > 0 && w.interestSaved % 10 === 0);
  assert.ok(w.interestSaved < 2000, 'saving is interest only, never the principal');
});

test('monthly extra: E + extra', () => {
  const s = { loanOutstanding: 12000, emi: 1000, rate: 12, nextDue: '2026-12-10' };
  const w = whatIfExtra(s, 500, { monthly: true });
  // -ln(1 - 120/1500)/ln(1.01) = 8.38 -> 9 months (Dec 2026 .. Aug 2027)
  assert.equal(w.newMonths, 9);
  assert.equal(w.newEnd, '2027-08');
  assert.equal(w.monthsSaved, 4);
});

test('guards: no loan, too big, no amount, pays it all off', () => {
  const s = { loanOutstanding: 12000, emi: 1000, rate: 12, nextDue: '2026-12-10' };
  assert.equal(whatIfExtra({ ...s, loanOutstanding: 0 }, 1000).kind, 'NO_LOAN');
  assert.equal(whatIfExtra(s, 1000001).kind, 'TOO_BIG');
  assert.equal(whatIfExtra(s, 1000000).kind, 'CLOSES_NOW');
  assert.equal(whatIfExtra(s, null).kind, 'NO_AMOUNT');
  assert.equal(whatIfExtra(s, 15000).kind, 'CLOSES_NOW');
  assert.equal(addMonths('2026-12-10', 1), '2027-01');
});

test('explain: last repayment -> before = after + amount; disbursal says a loan was given', () => {
  const cr = explainChange({ loanOutstanding: 47500, lastTxns: [{ date: '2026-11-30', kind: 'CR', amount: 2500 }] });
  assert.deepEqual(cr, { kind: 'CR', date: '2026-11-30', amount: 2500, before: 50000, after: 47500 });
  assert.equal(explainChange({ loanOutstanding: 60000, lastTxns: [{ date: '2026-01-05', kind: 'DR', amount: 60000 }] }).kind, 'DR');
  assert.equal(explainChange({ loanOutstanding: 0, lastTxns: [] }).kind, 'NONE');
});

test('templates: whole sentences, estimate line, no unfilled placeholders, in ml and en', () => {
  const s = { name: 'ലക്ഷ്മി', loanOutstanding: 50000, emi: 2500, rate: 10.5, nextDue: '2026-12-10', lastTxns: [{ date: '2026-11-30', kind: 'CR', amount: 2500 }] };
  for (const lang of ['ml', 'en']) {
    const w = renderDerived('WHAT_IF_EXTRA', s, lang, { amount: 1000 }, lang === 'en' ? 'Lakshmi' : null, '2026-11-30').text;
    assert.doesNotMatch(w, /\{\w+\}/, w);
    assert.match(w, lang === 'ml' ? /ഏകദേശ കണക്കാണ്/ : /This is an estimate/);
    const e = renderDerived('EXPLAIN_CHANGE', s, lang, {}, null, '2026-11-30').text;
    assert.doesNotMatch(e, /\{\w+\}/, e);
    assert.match(e, /50,000/);
    assert.match(e, /52,500/);
  }
  const never = renderDerived('WHAT_IF_EXTRA', { ...s, emi: 100, rate: 12 }, 'en', { amount: 100, monthly: true }, 'Lakshmi').text;
  assert.match(never, /never finish/);
  assert.doesNotMatch(never, /estimate/);
});
