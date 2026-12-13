// Audit log. Rows hold who/what/how — never balances or any MemberSummary numbers.
// Notice send rows also carry count: how many members a reminder/notice send reached (channel notice). Never text or figures.
const FIELDS = ['ts', 'societyId', 'memberId', 'phone', 'channel', 'intent', 'source', 'latencyMs', 'outcome'];

/** Default retention for audit rows (AUDIT_RETENTION_DAYS). */
export const AUDIT_RETENTION_DAYS = 90;

/**
 * retentionDays: rows older than this are dropped by purge() (the cloud runs it on a timer).
 * Rows also stay capped at `max`.
 */
export function createAuditLog({ max = 5000, now = () => Date.now(), retentionDays = AUDIT_RETENTION_DAYS } = {}) {
  let rows = [];
  return {
    add(row) {
      const clean = {};
      for (const f of FIELDS) clean[f] = row[f] ?? null;
      clean.ts = clean.ts || new Date(now()).toISOString();
      if (row.channel === 'notice' && Number.isInteger(row.count)) clean.count = row.count; // send rows only
      rows.push(clean);
      if (rows.length > max) rows.shift();
      return clean;
    },
    recent(n = 50) {
      return rows.slice(-n).reverse();
    },
    all() {
      return rows.slice();
    },
    /** Drop rows older than the retention period. Returns how many were removed. */
    purge() {
      const cutoff = now() - retentionDays * 24 * 60 * 60 * 1000;
      const before = rows.length;
      rows = rows.filter((r) => Date.parse(r.ts) >= cutoff);
      return before - rows.length;
    },
    retentionDays,
  };
}
