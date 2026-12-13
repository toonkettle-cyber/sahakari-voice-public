// B9.5 · S-M14 pay extra: the card's ± ₹500 stepper re-runs the server's whatIfExtra() on the loan
// figures the answer returned. Its maths must match derived.js exactly, step after step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whatIfExtra } from '../cloud/derived.js';
import { extraView, stepExtra, EXTRA_STEP } from '../web/src/loanJourney.js';
import { renderDerived } from '../cloud/answerQuery.js';
import { answerCards } from '../web/src/answerView.js';

const loan = { loanOutstanding: 50000, emi: 2500, rate: 10.5, nextDue: '2026-12-10' };

test('stepper: every ±₹500 step gives exactly what derived.js gives for that amount', () => {
  for (const monthly of [true, false]) {
    let extra = 500;
    for (let i = 0; i < 12; i++) {
      const v = extraView(loan, extra, { monthly });
      const w = whatIfExtra(loan, extra, { monthly });
      assert.equal(v.kind, w.kind, `${monthly ? 'monthly' : 'once'} ₹${extra}`);
      if (w.kind === 'RESULT') {
        assert.deepEqual([v.newMonths, v.newEnd, v.baseMonths, v.baseEnd, v.monthsSaved, v.interestSaved], [w.newMonths, w.newEnd, w.baseMonths, w.baseEnd, w.monthsSaved, w.interestSaved]);
        assert.ok(v.barNew > 0 && v.barNew <= 1, 'the "paying more" bar is never longer than "as now"');
      }
      extra = stepExtra(extra, 1);
    }
  }
});

test('stepper bounds: steps of ₹500, never below ₹500, never above the ₹10 lakh guard', () => {
  assert.equal(EXTRA_STEP, 500);
  assert.equal(stepExtra(1000, 1), 1500);
  assert.equal(stepExtra(1000, -1), 500);
  assert.equal(stepExtra(500, -1), 500);
  assert.equal(stepExtra(1000000, 1), 1000000);
});

test('once-off extra that clears the loan, and a monthly extra that cannot: same kinds as the server', () => {
  assert.equal(extraView(loan, 60000, { monthly: false }).kind, 'CLOSES_NOW');
  assert.equal(extraView({ ...loan, emi: 100 }, 0 + 1, { monthly: true }).kind, 'NEVER');
});

test('the answer carries the loan figures the estimate used, so the card can step without a query', () => {
  const s = { name: 'ലക്ഷ്മി', ...loan, lastTxns: [] };
  const r = renderDerived('WHAT_IF_EXTRA', s, 'ml', { amount: 1000, monthly: true }, null, '2026-12-01');
  assert.deepEqual(r.numbers.loan, loan);
  assert.equal(r.numbers.today, '2026-12-01');
  assert.deepEqual(r.numbers.whatIf, whatIfExtra(loan, 1000, { monthly: true, today: '2026-12-01' }));
  const [card] = answerCards({ kind: 'answer', outcome: 'OK', source: 'live', intent: 'WHAT_IF_EXTRA', numbers: r.numbers });
  assert.equal(card.type, 'extra');
  assert.deepEqual(extraView(card.loan, 1000, { monthly: true, today: card.today }).newEnd, r.numbers.whatIf.newEnd);
});
