// SQL-view adapter: reads a legacy SQLite DB through a read-only connection,
// only via the restricted views V_MEMBER_SUMMARY and V_LOAN_TXNS,
// and maps rows to the common MemberSummary shape.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { isValidMemberId } from '@sahakari/shared';

// The complete set of SQL this adapter can ever run. Nothing is built from input;
// memberId is only ever a bound parameter.
const SQL = Object.freeze({
  summary: `SELECT MEM_NO, MEM_NAME, MOBILE, SB_BAL, LN_EMI, LN_ROI, NEXT_DUE_ISO, LN_OUTSTANDING
            FROM V_MEMBER_SUMMARY WHERE MEM_NO = ?`,
  // B9.4: the same row plus the loan plan, when the view has those (optional) columns.
  summaryPlan: `SELECT MEM_NO, MEM_NAME, MOBILE, SB_BAL, LN_EMI, LN_ROI, NEXT_DUE_ISO, LN_OUTSTANDING, LN_TENURE, LN_PAID_COUNT
            FROM V_MEMBER_SUMMARY WHERE MEM_NO = ?`,
  ids: `SELECT MEM_NO FROM V_MEMBER_SUMMARY ORDER BY MEM_NO`,
  // Office desk (ADR-04, local only): names for lookup. V_MEMBER_NAMES has the English name too.
  names: `SELECT MEM_NO, MEM_NAME, MEM_NAME_EN, MOBILE FROM V_MEMBER_NAMES ORDER BY MEM_NO`,
  namesBasic: `SELECT MEM_NO, MEM_NAME, MOBILE FROM V_MEMBER_SUMMARY ORDER BY MEM_NO`,
  txns: `SELECT TXN_DT_ISO, NARRATION, DR_AMT, CR_AMT
         FROM V_LOAN_TXNS WHERE MEM_NO = ? ORDER BY TXN_DT_ISO DESC, TXN_ID DESC LIMIT 5`,
});

const rupees = (v) => Math.round(Number(v) || 0);

/** Optional MemberSummary fields (B9.4): only when the tenure is a positive whole number. */
export function loanPlan(tenure, paid) {
  const total = Number(tenure);
  if (!Number.isInteger(total) || total <= 0) return {};
  return { instalmentsTotal: total, instalmentsPaid: Math.max(0, Math.min(total, Math.round(Number(paid) || 0))) };
}

export function createSqlViewAdapter(dbPath) {
  if (!existsSync(dbPath)) throw new Error(`legacy DB not found: ${dbPath}`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  db.exec('PRAGMA query_only = ON');
  let stSummary;
  try {
    stSummary = db.prepare(SQL.summaryPlan);
  } catch {
    stSummary = db.prepare(SQL.summary); // an older view without the loan plan: the fields are left out
  }
  const stTxns = db.prepare(SQL.txns);
  const stIds = db.prepare(SQL.ids);
  let stNames;
  try {
    stNames = db.prepare(SQL.names);
  } catch {
    stNames = db.prepare(SQL.namesBasic); // an older DB without the names view: no English names
  }

  return {
    kind: 'sqlview',
    /** @returns MemberSummary | null */
    getSummary(memberId) {
      if (!isValidMemberId(memberId)) return null;
      const r = stSummary.get(memberId);
      if (!r) return null;
      const lastTxns = stTxns.all(memberId).map((t) => {
        const dr = rupees(t.DR_AMT);
        return {
          date: t.TXN_DT_ISO,
          kind: dr > 0 ? 'DR' : 'CR',
          amount: dr > 0 ? dr : rupees(t.CR_AMT),
          narration: t.NARRATION || '',
        };
      });
      return {
        memberId: r.MEM_NO,
        name: r.MEM_NAME,
        phone: r.MOBILE || null,
        savings: rupees(r.SB_BAL),
        loanOutstanding: Math.max(0, rupees(r.LN_OUTSTANDING)),
        emi: rupees(r.LN_EMI),
        nextDue: /^\d{4}-\d{2}-\d{2}$/.test(r.NEXT_DUE_ISO || '') ? r.NEXT_DUE_ISO : null,
        rate: Number(r.LN_ROI) || 0,
        lastTxns,
        ...loanPlan(r.LN_TENURE, r.LN_PAID_COUNT),
        asOf: new Date().toISOString(),
      };
    },
    /** Every member id (used to take the closing snapshot). */
    listMemberIds() {
      return stIds.all().map((r) => r.MEM_NO).filter(isValidMemberId);
    },
    /** Office desk only (never sent to the cloud): [{ memberId, name, nameEn, phone }]. */
    officeIndex() {
      return stNames.all().filter((r) => isValidMemberId(r.MEM_NO)).map((r) => ({ memberId: r.MEM_NO, name: r.MEM_NAME, nameEn: r.MEM_NAME_EN || '', phone: r.MOBILE || null }));
    },
    close() {
      db.close();
    },
  };
}
