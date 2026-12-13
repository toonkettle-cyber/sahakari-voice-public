// S-M13 loan journey + S-M14 pay-extra stepper: pure view maths over the figures the server sent.
// The payoff formula is the server's own (cloud/derived.js), imported, never re-typed.
import { monthsToClear, monthlyRate, whatIfExtra, addMonths } from '../../cloud/derived.js';

export const DOTS_PER_ROW = 12;

/**
 * Journey card model. With instalmentsTotal + instalmentsPaid: dot rows (paid filled, the next one
 * ringed, the rest empty; rows of 12) and paid vs left totals. Without them: only "K instalments to
 * go", K from the payoff formula (null when it cannot be worked out).
 */
export function journeyView({ loanOutstanding, emi, rate, instalmentsTotal, instalmentsPaid }) {
  const total = Number(instalmentsTotal);
  if (Number.isInteger(total) && total > 0 && Number.isInteger(instalmentsPaid)) {
    const paid = Math.min(Math.max(0, instalmentsPaid), total);
    const dots = Array.from({ length: total }, (_, i) => (i < paid ? 'paid' : i === paid ? 'next' : 'todo'));
    const rows = [];
    for (let i = 0; i < dots.length; i += DOTS_PER_ROW) rows.push(dots.slice(i, i + DOTS_PER_ROW));
    return { mode: 'dots', total, paid, rows, paidAmount: emi ? paid * emi : null, left: loanOutstanding };
  }
  const k = emi ? monthsToClear(loanOutstanding, emi, monthlyRate(rate || 0)) : Infinity;
  return { mode: 'left', k: Number.isFinite(k) ? k : null, left: loanOutstanding };
}

export const EXTRA_STEP = 500;

/** Pay-extra stepper: the same whatIfExtra() the server ran, on the loan figures it returned. */
export function extraView(loan, extra, { monthly = true, today } = {}) {
  const w = whatIfExtra(loan, Math.max(0, extra), today ? { monthly, today } : { monthly });
  if (w.kind !== 'RESULT') return { kind: w.kind, extra };
  const baseMonths = w.baseMonths;
  return {
    kind: 'RESULT',
    extra,
    baseMonths,
    newMonths: w.newMonths,
    baseEnd: w.baseEnd,
    newEnd: w.newEnd,
    monthsSaved: w.monthsSaved ?? null,
    interestSaved: w.interestSaved ?? null,
    // bar lengths (0..1): "as now" is the full bar
    barNew: baseMonths ? w.newMonths / baseMonths : 1,
  };
}

export const stepExtra = (extra, dir) => Math.max(EXTRA_STEP, Math.min(1000000, (Number(extra) || 0) + dir * EXTRA_STEP));
export { addMonths };
