// S-M6 answer cards: which v5 card(s) a reply from /api/ask becomes. Pure, so it is testable.
// The figures are only the ones the server returned for that intent (numbers come only from the
// society's records); this file never computes a balance.

const ANSWERED = ['live', 'snapshot', 'cache'];

/** Card for one intent from the reply's numbers, or null when the numbers for it are missing. */
function cardFor(intent, n, reply) {
  switch (intent) {
    case 'GET_LOAN':
      if (n.loanOutstanding == null) return null;
      if (reply.view === 'journey') return { type: 'journey', intent, loanOutstanding: n.loanOutstanding, emi: n.emi, nextDue: n.nextDue, rate: n.rate, instalmentsTotal: n.instalmentsTotal, instalmentsPaid: n.instalmentsPaid };
      return { type: 'loan', intent, amount: n.loanOutstanding, nextDue: n.nextDue ?? null, emi: n.emi ?? null };
    case 'GET_SAVINGS':
      return n.savings == null ? null : { type: 'savings', intent, amount: n.savings };
    case 'GET_NEXT_DUE':
      return n.nextDue == null ? null : { type: 'due', intent, nextDue: n.nextDue, emi: n.emi ?? null };
    case 'GET_INTEREST':
      return n.rate == null ? null : { type: 'interest', intent, rate: n.rate };
    case 'GET_RECENT_TXNS':
      return n.lastTxns ? { type: 'txns', intent, txns: n.lastTxns } : null;
    case 'EXPLAIN_CHANGE':
      return n.kind === 'CR' || n.kind === 'DR' ? { type: 'explain', intent, ...n } : null;
    case 'WHAT_IF_EXTRA':
      return n.whatIf ? { type: 'extra', intent, whatIf: n.whatIf, loan: n.loan || null, today: n.today || null } : null;
    default:
      return null;
  }
}

/** -> [] (just the spoken sentence) or one card per answered intent (compound = 2 cards). */
export function answerCards(reply) {
  if (!reply || reply.kind !== 'answer' || reply.outcome !== 'OK' || !ANSWERED.includes(reply.source)) return [];
  const intents = reply.intents?.length ? reply.intents : [reply.intent];
  const n = reply.numbers || {};
  return intents.map((i) => cardFor(i, n, reply)).filter(Boolean);
}

/** Source chip: Live (dot), today's close / saved figures (clock, amber) — always an icon, never colour alone. */
export function sourceChip(reply) {
  if (!reply || reply.kind !== 'answer') return null;
  if (reply.source === 'live') return { kind: 'live' };
  if (reply.source === 'snapshot') return { kind: 'snapshot', asOf: reply.asOf };
  if (reply.source === 'cache') return { kind: 'saved', asOf: reply.asOf };
  if (reply.source === 'offline') return { kind: 'offline' };
  return null;
}

/** Which row list an unclear / help / boundary reply shows (S-M7). */
export function helpRows(reply) {
  if (!reply) return [];
  if (reply.capabilities?.length) return reply.capabilities.map((c) => ({ text: c.local, ask: c.local }));
  if (reply.examples?.length) return reply.examples.map((e) => ({ text: e.ml, ask: e.ml }));
  return [];
}

/** Icon for a question row, from the words in it (rows that ask when tapped). */
export function rowIcon(text = '') {
  const t = String(text).toLowerCase();
  if (/പലിശ|interest|ब्याज/.test(t)) return 'percent';
  if (/അടവ്|due|instal|किस्त/.test(t) && !/ലോണിൽ|loan left|बाकी/.test(t)) return 'calendar';
  if (/ഇടപാട|transaction|लेन/.test(t)) return 'list';
  if (/സമ്പാദ്യ|saving|बचत/.test(t)) return 'savings';
  if (/കൂടുതൽ|extra|ज़्यादा|ज्यादा/.test(t)) return 'route';
  return 'loan';
}
