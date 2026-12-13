// Shared contract between cloud and bridges.
// Anything a bridge will answer is listed here. There is no free-form SQL anywhere.

export const QUERY_TYPES = Object.freeze([
  'GET_SAVINGS',
  'GET_LOAN',
  'GET_NEXT_DUE',
  'GET_INTEREST',
  'GET_RECENT_TXNS',
]);

export const TIERS = Object.freeze(['STANDARD', 'LITE']);
/** app = member app, ivr = missed-call line, notice = the society speaking first (reminders, notices). */
export const CHANNELS = Object.freeze(['app', 'ivr', 'notice']);
export const MODES = Object.freeze(['STRICT', 'RESILIENT']);
/** Where an answer came from. live = bridge read the legacy store now; snapshot = STANDARD box
 *  answering from its closing snapshot (own UPS); cache = cloud's minimal encrypted cache. */
export const SOURCES = Object.freeze(['live', 'snapshot', 'cache']);

// Simulation toggles (admin -> cloud -> bridge `control` message).
export const SIM = Object.freeze({
  serverPower: Object.freeze(['on', 'off']),
  internet: Object.freeze(['broadband', '4g', 'offline']),
});
/** The only fields the cached copy of a member may hold (besides asOf). */
export const CACHE_FIELDS = Object.freeze(['savings', 'loanOutstanding', 'nextDue']);
/** Intents the cloud cache can answer. */
export const CACHE_INTENTS = Object.freeze(['GET_SAVINGS', 'GET_LOAN', 'GET_NEXT_DUE']);

/** Validates a partial sim update; returns a clean copy or null. */
export function cleanSimUpdate(set) {
  if (!set || typeof set !== 'object') return null;
  const out = {};
  for (const k of Object.keys(SIM)) {
    if (set[k] === undefined) continue;
    if (!SIM[k].includes(set[k])) return null;
    out[k] = set[k];
  }
  return Object.keys(out).length ? out : null;
}

// WebSocket message types
// A bridge opens ONE of two link roles:
//   data - normal link: queries, status, final snapshot, clerk edits. Counts as "online".
//   sim  - simulation-only link used while the bridge is simulated as disconnected (LITE PC
//          powered off, or internet offline). It carries only control + status, never queries,
//          and the cloud treats the society as OFFLINE. It is what lets the admin switch it back on.
export const ROLES = Object.freeze(['data', 'sim']);

export const MSG = Object.freeze({
  HELLO: 'hello', // bridge -> cloud  { societyId, token, tier, adapter, role }
  WELCOME: 'welcome', // cloud -> bridge  { societyId, role, mode }
  QUERY: 'query', // cloud -> bridge  { reqId, queryType, memberId }
  RESULT: 'result', // bridge -> cloud  { reqId, ok, summary?, source?, error? }
  CONTROL: 'control', // cloud -> bridge  { set: { serverPower?, internet? } }
  STATUS: 'status', // bridge -> cloud  { serverPower, internet, snapshotAt, retryAttempts }
  SNAPSHOT: 'snapshot', // bridge -> cloud  { reqId, closedAt, members: [{ memberId, savings, loanOutstanding, nextDue }] }
  SNAPSHOT_ACK: 'snapshot_ack', // cloud -> bridge  { reqId, accepted }
  CLERK_EDIT: 'clerk_edit', // cloud -> bridge  { reqId, memberId, amount }  (demo: counter clerk)
  CLERK_RESULT: 'clerk_result', // bridge -> cloud  { reqId, ok, error? }
  DEMO_RESET: 'demo_reset', // cloud -> bridge  { reqId }  (public demo: re-seed the legacy store; reply CLERK_RESULT)
  // M-INBOX-02 (C4): a day-book payment was found in the society's books. Goes ONLY to that member's own
  // session inbox (the cloud composes "first name + amount + receipt no."). The one Office-desk event that
  // leaves the office; office queries, lists and day-book entries never do.
  RECEIPT_READY: 'receipt_ready', // bridge -> cloud  { memberId, amount, receiptNo|null }
});

// WebSocket close codes used by the cloud
export const CLOSE = Object.freeze({
  BAD_HELLO: 4000,
  BAD_TOKEN: 4001,
  REPLACED: 4002,
});

// Member ids are short legacy codes like "A1001". Keep this strict.
const MEMBER_ID_RE = /^[A-Z]{1,3}\d{1,8}$/;

export function isValidQueryType(t) {
  return typeof t === 'string' && QUERY_TYPES.includes(t);
}

export function isValidMemberId(id) {
  return typeof id === 'string' && MEMBER_ID_RE.test(id);
}

/**
 * MemberSummary:
 * { memberId, name, phone, savings, loanOutstanding, emi, nextDue, rate, lastTxns[<=5], asOf }
 * Optional (B9.4, S-M13 loan journey): instalmentsTotal, instalmentsPaid (whole numbers, paid <= total).
 * They are read by the adapters when the society's system has them; never in the cloud cache.
 * Amounts are whole rupees (integers). nextDue is YYYY-MM-DD. asOf is an ISO timestamp.
 * Returns a list of problems; empty means valid.
 */
export function validateMemberSummary(s) {
  const errs = [];
  if (!s || typeof s !== 'object') return ['not an object'];
  if (!isValidMemberId(s.memberId)) errs.push('memberId');
  if (typeof s.name !== 'string' || !s.name) errs.push('name');
  if (s.phone !== null && typeof s.phone !== 'string') errs.push('phone');
  for (const k of ['savings', 'loanOutstanding', 'emi']) {
    if (!Number.isInteger(s[k]) || s[k] < 0) errs.push(k);
  }
  if (typeof s.rate !== 'number' || s.rate < 0 || s.rate > 100) errs.push('rate');
  if (s.nextDue !== null && !/^\d{4}-\d{2}-\d{2}$/.test(s.nextDue)) errs.push('nextDue');
  if (!Array.isArray(s.lastTxns) || s.lastTxns.length > 5) errs.push('lastTxns');
  else {
    for (const t of s.lastTxns) {
      if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !Number.isInteger(t.amount) || !['DR', 'CR'].includes(t.kind)) {
        errs.push('lastTxns[]');
        break;
      }
    }
  }
  if (typeof s.asOf !== 'string' || Number.isNaN(Date.parse(s.asOf))) errs.push('asOf');
  if (s.instalmentsTotal !== undefined && (!Number.isInteger(s.instalmentsTotal) || s.instalmentsTotal <= 0)) errs.push('instalmentsTotal');
  if (s.instalmentsPaid !== undefined && (!Number.isInteger(s.instalmentsPaid) || s.instalmentsPaid < 0 || s.instalmentsPaid > (s.instalmentsTotal ?? Infinity))) errs.push('instalmentsPaid');
  return errs;
}

export function maskAccount(acno) {
  const s = String(acno ?? '');
  return s.length <= 4 ? s : '••' + s.slice(-4);
}

/**
 * Derived intents (v3): computed in the cloud from the summary of an EXISTING allowlisted query.
 * They never reach a bridge under their own name, so QUERY_TYPES (the bridge allowlist) stays as is.
 */
export const DERIVED_INTENTS = Object.freeze({ EXPLAIN_CHANGE: 'GET_RECENT_TXNS', WHAT_IF_EXTRA: 'GET_LOAN' });
