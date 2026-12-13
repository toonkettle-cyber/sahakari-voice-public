// C3 — "Ask the books" (S-O2/S-O3, O-ASK-01..04): a staff question -> one office query -> answer.
// The question is parsed here, on the office PC (shared/officeIntent.js, keyword-first); no AI host
// and no cloud call is involved. Lists are spoken as a summary, never row by row (O-ASK-02).
import { officeIntent, listSummary } from '@sahakari/shared/officeIntent';

const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const day = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'not set');
const FLOW = { MEMBER_LOOKUP: 'O-ASK-01', MEMBER_SUMMARY: 'O-ASK-01', MEMBER_LAST_TXNS: 'O-ASK-01', OVERDUE_LIST: 'O-ASK-02', COLLECTIONS_TODAY: 'O-ASK-03', DUES_NEXT_DAYS: 'O-ASK-04' };

export const UNDERSTOOD = {
  MEMBER_LOOKUP: (i) => `One member: “${i.name}”${i.focus && i.focus !== 'summary' ? ` · ${i.focus === 'txns' ? 'last payments' : i.focus}` : ''}`,
  MEMBER_SUMMARY: (i) => `Member ${i.memberId}`,
  MEMBER_LAST_TXNS: (i) => `Last payments of ${i.memberId}`,
  OVERDUE_LIST: (i) => `Overdue list${i.withinDays ? ', this week' : ''}`,
  COLLECTIONS_TODAY: () => "Today's collection",
  DUES_NEXT_DAYS: (i) => `Dues in the next ${i.days} days`,
};

/** Spoken line for one member (staff hear it at the desk). */
export function memberLine(s) {
  const who = s.nameEn || s.name;
  if (s.type === 'MEMBER_LAST_TXNS') return s.txns.length ? `${who}: last payment ${rupees(s.txns[0].amount)} on ${day(s.txns[0].date)}.` : `${who}: no payments in the books.`;
  const due = s.overdueDays ? `overdue ${s.overdueDays} ${s.overdueDays === 1 ? 'day' : 'days'}` : `next due ${day(s.nextDue)}`;
  return `${who}: loan left ${rupees(s.loanOutstanding)}, ${due}, savings ${rupees(s.savings)}.`;
}

export function askRoutes({ reader }, { record, DeskError }) {
  function memberAnswer(memberId, focus) {
    const type = focus === 'txns' ? 'MEMBER_LAST_TXNS' : 'MEMBER_SUMMARY';
    const r = reader.run({ type: 'MEMBER_SUMMARY', memberId });
    const result = type === 'MEMBER_LAST_TXNS' ? { ...r, type } : r;
    return { kind: 'member', focus, result, speech: memberLine(result) };
  }
  return {
    '/api/office/ask': (b, who) => {
      const text = String(b.text || '').slice(0, 300);
      const intent = officeIntent(text);
      if (!intent.type) {
        record(who, 'O-ASK', 'not understood');
        return { kind: 'unclear', speech: 'Sorry, I did not get that. Try “Lakshmi’s loan balance” or “who is overdue this week”.' };
      }
      const understood = UNDERSTOOD[intent.type](intent);
      try {
        let out;
        if (intent.type === 'MEMBER_LOOKUP') {
          const found = reader.run({ type: 'MEMBER_LOOKUP', name: intent.name });
          if (found.matches.length === 1) out = memberAnswer(found.matches[0].memberId, intent.focus);
          else if (!found.matches.length) out = { kind: 'none', speech: `No member called ${intent.name} in the books.` };
          else out = { kind: 'choice', focus: intent.focus, matches: found.matches, speech: `${found.matches.length} members are called ${intent.name}. Pick one by member number.` };
        } else if (intent.type === 'MEMBER_SUMMARY') out = memberAnswer(intent.memberId, intent.focus);
        else {
          const result = reader.run(intent);
          out = { kind: 'list', result, speech: listSummary(result) };
        }
        record(who, intent.type, out.kind === 'none' ? 'no match' : out.kind === 'choice' ? 'choice' : 'ok');
        return { intent: { type: intent.type, focus: intent.focus || null, flow: FLOW[intent.type] }, understood, ...out };
      } catch (e) {
        record(who, intent.type, e.code || 'error');
        throw new DeskError(e.code === 'NOT_FOUND' ? 404 : 503, e.code || 'ERROR', { message: e.message, understood });
      }
    },
    /** Pick one member from a choice list (O-ASK-01). */
    '/api/office/member': (b, who) => {
      try {
        const out = memberAnswer(b.memberId, b.focus === 'txns' ? 'txns' : 'summary');
        record(who, out.result.type, 'ok');
        return out;
      } catch (e) {
        throw new DeskError(e.code === 'NOT_FOUND' ? 404 : e.code === 'BAD_QUERY' ? 400 : 503, e.code || 'ERROR', { message: e.message });
      }
    },
    /** Today strip: collections today, dues in the next 10 days, overdue. */
    '/api/office/today': () => {
      try {
        const c = reader.run({ type: 'COLLECTIONS_TODAY' });
        const d = reader.run({ type: 'DUES_NEXT_DAYS', days: 10 });
        const o = reader.run({ type: 'OVERDUE_LIST' });
        return { collections: { n: c.n, total: c.total }, dues: { count: d.count, total: d.total }, overdue: { count: o.count, total: o.total }, date: c.date };
      } catch (e) {
        throw new DeskError(503, e.code || 'ERROR', { message: e.message });
      }
    },
  };
}
