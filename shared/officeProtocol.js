// Office product allowlist (ADR-04, approved by Sha on 12 Dec as the ONE allowlist change).
//
// OFFICE_QUERY_TYPES are society-wide, read-only questions the Office desk asks the books. They are
// answered LOCALLY by the bridge on the office PC (console at 127.0.0.1:7070/office) and are never
// sent to, or answerable from, the cloud: the bridge's cloud handler rejects them, and nothing from
// the office desk goes over the cloud WebSocket. The member allowlist QUERY_TYPES does not grow.
import { isValidMemberId } from './protocol.js';

export const OFFICE_QUERY_TYPES = Object.freeze([
  'MEMBER_LOOKUP',
  'MEMBER_SUMMARY',
  'COLLECTIONS_TODAY',
  'OVERDUE_LIST',
  'DUES_NEXT_DAYS',
  'MEMBER_LAST_TXNS',
]);

export const isOfficeQueryType = (t) => typeof t === 'string' && OFFICE_QUERY_TYPES.includes(t);

/** Which parameters each office query takes. Anything else in the request is dropped. */
const PARAMS = Object.freeze({
  MEMBER_LOOKUP: ['name'],
  MEMBER_SUMMARY: ['memberId'],
  COLLECTIONS_TODAY: [],
  OVERDUE_LIST: ['withinDays'],
  DUES_NEXT_DAYS: ['days'],
  MEMBER_LAST_TXNS: ['memberId'],
});

/**
 * Validates one office query. Returns a clean copy `{ type, ...params }` or null.
 * There is no free-form SQL and no free-form filter: a name (for lookup), a member id, or a day count.
 */
export function validateOfficeQuery(q) {
  if (!q || typeof q !== 'object' || !isOfficeQueryType(q.type)) return null;
  const out = { type: q.type };
  for (const p of PARAMS[q.type]) {
    const v = q[p];
    if (p === 'memberId') {
      if (!isValidMemberId(v)) return null;
      out.memberId = v;
    } else if (p === 'name') {
      if (typeof v !== 'string') return null;
      const s = v.normalize('NFC').trim();
      if (!s || s.length > 60 || /[<>{};=*%$\\]/.test(s)) return null;
      out.name = s;
    } else if (p === 'days' || p === 'withinDays') {
      if (v === undefined || v === null) continue;
      if (!Number.isInteger(v) || v < 1 || v > 60) return null;
      out[p] = v;
    }
  }
  if (q.type === 'DUES_NEXT_DAYS' && out.days === undefined) out.days = 10;
  return out;
}

/** Day-book limits (ADR-05, T-09). */
export const SLIP_KINDS = Object.freeze(['LOAN_REPAYMENT', 'SAVINGS_DEPOSIT']);
export const SLIP_MODES = Object.freeze(['cash', 'upi', 'cheque']);
export const SLIP_MAX_AMOUNT = 100000; // ₹1,00,000 per slip
export const DAYBOOK_STATUSES = Object.freeze(['draft', 'checked', 'approved', 'in_books', 'flagged', 'void']);
export const STAFF_ROLES = Object.freeze(['clerk', 'secretary']);
