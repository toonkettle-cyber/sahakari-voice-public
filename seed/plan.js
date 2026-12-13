// Loan plan for the demo seeds (B9.4, S-M13): how many instalments the loan was sanctioned for.
// Fictional: sanction ÷ EMI, rounded up (Lakshmi: 60,000 ÷ 2,500 = 24). Real societies keep this
// on the loan master; the adapters read it when the column exists and leave it out when not.
export const tenureOf = (m) => m.tenure ?? Math.ceil(m.sanction / m.emi);
