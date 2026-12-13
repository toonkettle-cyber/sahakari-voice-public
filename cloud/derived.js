// Derived intents (v3 step B): explanations and what-if, computed in the cloud from the summary of
// an EXISTING allowlisted bridge query. The bridge allowlist does not grow.
//
// "AI understands the question. Numbers come only from the society's records."
// Everything here is plain, checkable arithmetic on the member's own summary. Nothing is changed
// and no money moves.

/** Payoff maths. r = monthly rate (rate / 1200), P = principal outstanding, E = monthly payment. */
export const monthlyRate = (ratePct) => Number(ratePct) / 1200;

/** n = ceil(-ln(1 - r·P/E) / ln(1 + r)); Infinity if the payment never clears the loan (E <= r·P). */
export function monthsToClear(P, E, r) {
  if (P <= 0) return 0;
  if (E <= 0) return Infinity;
  if (r === 0) return Math.ceil(P / E);
  if (E <= r * P) return Infinity;
  // tiny epsilon so an exact whole number of months doesn't round up on float noise
  return Math.ceil(-Math.log(1 - (r * P) / E) / Math.log(1 + r) - 1e-9);
}

/** Total interest paid month by month until the balance is cleared (last payment is smaller). */
export function totalInterest(P, E, r) {
  if (monthsToClear(P, E, r) === Infinity) return Infinity;
  let b = P;
  let interest = 0;
  for (let i = 0; b > 0.005 && i < 1200; i++) {
    const it = b * r;
    interest += it;
    b = b + it - Math.min(E, b + it);
  }
  return interest;
}

export const round10 = (n) => Math.round(n / 10) * 10;
export const MAX_EXTRA = 1000000; // above 10 lakh: "please check the amount"

/** "2026-12-10" + k months -> "YYYY-MM" (the k-th instalment after the next one). */
export function addMonths(isoDate, k) {
  const [y, m] = isoDate.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/**
 * What if she pays `extra` more — once now, or every month?
 * -> { kind: 'RESULT' | 'NEVER' | 'NO_LOAN' | 'TOO_BIG' | 'NO_AMOUNT' | 'CLOSES_NOW', ... }
 * Closing months count from the next due date (instalment 1 = nextDue's month).
 */
export function whatIfExtra({ loanOutstanding: P, emi, rate, nextDue }, extra, { monthly = false, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!P || P <= 0) return { kind: 'NO_LOAN' };
  if (!extra || extra <= 0) return { kind: 'NO_AMOUNT' };
  if (extra > MAX_EXTRA) return { kind: 'TOO_BIG', extra };
  const r = monthlyRate(rate);
  const start = nextDue || today;
  if (!monthly && extra >= P) return { kind: 'CLOSES_NOW', extra, monthly };

  const baseMonths = monthsToClear(P, emi, r);
  const [newP, newE] = monthly ? [P, emi + extra] : [P - extra, emi];
  const newMonths = monthsToClear(newP, newE, r);
  if (newMonths === Infinity) return { kind: 'NEVER', extra, monthly };

  const out = {
    kind: 'RESULT',
    extra,
    monthly,
    newMonths,
    newEnd: addMonths(start, newMonths - 1),
    baseMonths: baseMonths === Infinity ? null : baseMonths,
    baseEnd: baseMonths === Infinity ? null : addMonths(start, baseMonths - 1),
  };
  if (baseMonths !== Infinity) {
    out.monthsSaved = baseMonths - newMonths;
    out.interestSaved = Math.max(0, round10(totalInterest(P, emi, r) - totalInterest(newP, newE, r)));
  }
  return out;
}

/**
 * Why did my loan change? From the most recent loan transaction (lastTxns is newest first).
 * CR (repayment): before = after + amount. DR (disbursal): a loan was given.
 */
export function explainChange({ loanOutstanding, lastTxns }) {
  const t = lastTxns?.[0];
  if (!t) return { kind: 'NONE' };
  if (t.kind === 'CR') return { kind: 'CR', date: t.date, amount: t.amount, before: loanOutstanding + t.amount, after: loanOutstanding };
  return { kind: 'DR', date: t.date, amount: t.amount, after: loanOutstanding };
}
