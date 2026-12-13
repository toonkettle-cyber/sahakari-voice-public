// SocietyLedger store (DEMO). Holds the society's member master and loan ledger in the SAME table
// layout the STANDARD bridge reads (MEMBER_MST, LOAN_LEDGER), plus two tables of its own:
//   SL_ENTRY - the counter's receipt book (every repayment / deposit posted here)
//   SL_META  - day status and export bookkeeping
//
//   sql mode: the file IS the society's legacy DB (legacy-a.sqlite). The bridge keeps its own
//             read-only connection and reads only its restricted views; it never sees SL_* tables.
//   csv mode: the file is SocietyLedger's private DB; the bridge sees only the CSV export.
//
// Dates in MEMBER_MST / LOAN_LEDGER are DD/MM/YYYY (the legacy format). Amounts are rupees.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { isValidMemberId } from '@sahakari/shared';

export const KINDS = Object.freeze({ LOAN_REPAYMENT: 'LOAN_REPAYMENT', SAVINGS_DEPOSIT: 'SAVINGS_DEPOSIT' });
export const MAX_ENTRY = 1000000; // ₹10,00,000 per counter entry

// Same columns as seed/seed.js (Society A's legacy DB). IF NOT EXISTS: in sql mode they already exist.
const LEGACY_TABLES = `
CREATE TABLE IF NOT EXISTS MEMBER_MST (
  MEM_NO TEXT PRIMARY KEY, MEM_NAME TEXT NOT NULL, MEM_NAME_EN TEXT, MOBILE TEXT, SB_ACNO TEXT,
  SB_BAL REAL NOT NULL DEFAULT 0, LN_ACNO TEXT, LN_EMI REAL, LN_ROI REAL, LN_NEXT_DUE TEXT, LAST_UPD TEXT,
  LN_TENURE INTEGER
);
CREATE TABLE IF NOT EXISTS LOAN_LEDGER (
  TXN_ID INTEGER PRIMARY KEY AUTOINCREMENT, MEM_NO TEXT NOT NULL REFERENCES MEMBER_MST(MEM_NO),
  LN_ACNO TEXT NOT NULL, TXN_DT TEXT NOT NULL, NARRATION TEXT,
  DR_AMT REAL NOT NULL DEFAULT 0, CR_AMT REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS IX_LEDGER_MEM ON LOAN_LEDGER(MEM_NO);
`;

const LEDGER_TABLES = `
CREATE TABLE IF NOT EXISTS SL_ENTRY (
  ENTRY_NO  INTEGER PRIMARY KEY AUTOINCREMENT,
  MEM_NO    TEXT NOT NULL,
  KIND      TEXT NOT NULL CHECK (KIND IN ('LOAN_REPAYMENT', 'SAVINGS_DEPOSIT')),
  AMOUNT    REAL NOT NULL,
  ENTRY_DT  TEXT NOT NULL,   -- DD/MM/YYYY (business date)
  POSTED_AT TEXT NOT NULL,   -- ISO timestamp
  BAL_AFTER REAL NOT NULL,   -- loan outstanding or savings balance after this entry
  LOAN_TXN_ID INTEGER        -- the LOAN_LEDGER row a repayment created (orders same-day history)
);
CREATE TABLE IF NOT EXISTS SL_META (K TEXT PRIMARY KEY, V TEXT);
`;

export class LedgerError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}

const rupees = (v) => Math.round(Number(v) || 0);

/** Today in IST: { dmy: 'DD/MM/YYYY', iso: 'YYYY-MM-DD' }. */
export function istDay(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { dmy: `${p.day}/${p.month}/${p.year}`, iso: `${p.year}-${p.month}-${p.day}` };
}

/** 'DD/MM/YYYY' -> 'YYYY-MM-DD' (or null). */
export const dmyToIso = (d) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(d || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

const SUMMARY_SQL = `
  SELECT m.MEM_NO, m.MEM_NAME, m.MEM_NAME_EN, m.MOBILE, m.SB_ACNO, m.SB_BAL, m.LN_ACNO, m.LN_EMI, m.LN_ROI, m.LN_NEXT_DUE,
         COALESCE((SELECT SUM(l.DR_AMT) - SUM(l.CR_AMT) FROM LOAN_LEDGER l WHERE l.MEM_NO = m.MEM_NO), 0) AS LN_OUTSTANDING
  FROM MEMBER_MST m`;

const toMember = (r) =>
  r && {
    memberId: r.MEM_NO,
    nameMl: r.MEM_NAME,
    nameEn: r.MEM_NAME_EN || '',
    phone: r.MOBILE || '',
    sbAccount: r.SB_ACNO || '',
    savings: rupees(r.SB_BAL),
    loanAccount: r.LN_ACNO || '',
    loanOutstanding: Math.max(0, rupees(r.LN_OUTSTANDING)),
    emi: rupees(r.LN_EMI),
    rate: Number(r.LN_ROI) || 0,
    nextDue: r.LN_NEXT_DUE || '',
  };

/**
 * @param {object} o
 * @param {string} o.dbPath           SQLite file (created if missing)
 * @param {string} [o.loanNarration]  narration written on counter repayments
 */
export function openLedgerStore({ dbPath, loanNarration = 'EMI RECEIVED (COUNTER)', now = () => new Date() }) {
  const path = resolve(dbPath);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // The bridge (sql mode) or the demo clerk may hold the file briefly: wait instead of failing.
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(LEGACY_TABLES + LEDGER_TABLES);
  // B9.4: a DB made before the loan plan existed gets the optional column (nullable, nothing else changes).
  if (!db.prepare('PRAGMA table_info(MEMBER_MST)').all().some((c) => c.name === 'LN_TENURE')) db.exec('ALTER TABLE MEMBER_MST ADD COLUMN LN_TENURE INTEGER');

  const st = {
    all: db.prepare(`${SUMMARY_SQL} ORDER BY m.MEM_NO`),
    search: db.prepare(`${SUMMARY_SQL}
      WHERE m.MEM_NO LIKE ? ESCAPE '\\' OR m.MEM_NAME LIKE ? ESCAPE '\\' OR m.MEM_NAME_EN LIKE ? ESCAPE '\\' OR substr(m.MOBILE, -4) = ?
      ORDER BY m.MEM_NO`),
    one: db.prepare(`${SUMMARY_SQL} WHERE m.MEM_NO = ?`),
    count: db.prepare('SELECT COUNT(*) AS n FROM MEMBER_MST'),
    loanTxns: db.prepare(`SELECT l.TXN_ID, l.TXN_DT, l.NARRATION, l.DR_AMT, l.CR_AMT, e.POSTED_AT
      FROM LOAN_LEDGER l LEFT JOIN SL_ENTRY e ON e.LOAN_TXN_ID = l.TXN_ID WHERE l.MEM_NO = ? ORDER BY l.TXN_ID DESC LIMIT ?`),
    sbTxns: db.prepare(`SELECT ENTRY_NO, ENTRY_DT, AMOUNT, POSTED_AT FROM SL_ENTRY WHERE MEM_NO = ? AND KIND = 'SAVINGS_DEPOSIT' ORDER BY ENTRY_NO DESC LIMIT ?`),
    insLoan: db.prepare(`INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES (?, ?, ?, ?, 0, ?)`),
    setNarration: db.prepare(`UPDATE LOAN_LEDGER SET NARRATION = ? WHERE TXN_ID = ?`),
    addSavings: db.prepare(`UPDATE MEMBER_MST SET SB_BAL = SB_BAL + ?, LAST_UPD = ? WHERE MEM_NO = ?`),
    touch: db.prepare(`UPDATE MEMBER_MST SET LAST_UPD = ? WHERE MEM_NO = ?`),
    insEntry: db.prepare(`INSERT INTO SL_ENTRY (MEM_NO, KIND, AMOUNT, ENTRY_DT, POSTED_AT, BAL_AFTER, LOAN_TXN_ID) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    entry: db.prepare(`SELECT * FROM SL_ENTRY WHERE ENTRY_NO = ?`),
    todays: db.prepare(`SELECT KIND, COUNT(*) AS n, SUM(AMOUNT) AS total FROM SL_ENTRY WHERE ENTRY_DT = ? GROUP BY KIND`),
    getMeta: db.prepare('SELECT V FROM SL_META WHERE K = ?'),
    setMeta: db.prepare('INSERT INTO SL_META (K, V) VALUES (?, ?) ON CONFLICT(K) DO UPDATE SET V = excluded.V'),
    dumpMembers: db.prepare('SELECT * FROM MEMBER_MST ORDER BY MEM_NO'),
    dumpLoans: db.prepare('SELECT * FROM LOAN_LEDGER ORDER BY TXN_ID'),
  };

  const meta = {
    get: (k) => st.getMeta.get(k)?.V ?? null,
    set: (k, v) => st.setMeta.run(k, v == null ? null : String(v)),
  };

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const likeArg = (q) => `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

  const store = {
    path,
    meta,
    memberCount: () => st.count.get().n,

    listMembers(q = '') {
      const s = String(q).trim().slice(0, 40);
      if (!s) return st.all.all().map(toMember);
      const like = likeArg(s);
      return st.search.all(like, like, like, /^\d{4}$/.test(s) ? s : '#').map(toMember);
    },

    getMember(memberId) {
      if (!isValidMemberId(memberId)) return null;
      return toMember(st.one.get(memberId));
    },

    /** Last n transactions across the loan ledger and savings deposits, newest first. */
    history(memberId, n = 10) {
      if (!isValidMemberId(memberId)) return [];
      const loan = st.loanTxns.all(memberId, n).map((t) => ({
        account: 'Loan',
        date: t.TXN_DT,
        iso: dmyToIso(t.TXN_DT) || '',
        narration: t.NARRATION || '',
        debit: rupees(t.DR_AMT),
        credit: rupees(t.CR_AMT),
        postedAt: t.POSTED_AT || '',
        seq: t.TXN_ID,
      }));
      const sb = st.sbTxns.all(memberId, n).map((t) => ({
        account: 'Savings',
        date: t.ENTRY_DT,
        iso: dmyToIso(t.ENTRY_DT) || '',
        narration: `Deposit at counter (receipt ${receiptNo(t.ENTRY_NO)})`,
        debit: 0,
        credit: rupees(t.AMOUNT),
        postedAt: t.POSTED_AT || '',
        seq: t.ENTRY_NO,
      }));
      // Newest first: by date, then by counter posting time (rows from elsewhere have none and sort
      // after the counter's rows of that day), then by row number within the same table.
      const cmp = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
      return [...loan, ...sb].sort((a, b) => cmp(a.iso, b.iso) || cmp(a.postedAt, b.postedAt) || (a.account === b.account ? b.seq - a.seq : 0)).slice(0, n);
    },

    // ---- business day -----------------------------------------------------------------------------
    day() {
      return {
        open: meta.get('day_status') !== 'closed',
        today: istDay(now()).dmy,
        closedAt: meta.get('day_closed_at'),
        closedOn: meta.get('day_closed_on'),
        openedAt: meta.get('day_opened_at'),
      };
    },
    closeDay() {
      if (meta.get('day_status') === 'closed') throw new LedgerError('DAY_CLOSED', 'The day is already closed.');
      meta.set('day_status', 'closed');
      meta.set('day_closed_at', now().toISOString());
      meta.set('day_closed_on', istDay(now()).dmy);
      return store.day();
    },
    openDay() {
      meta.set('day_status', 'open');
      meta.set('day_opened_at', now().toISOString());
      return store.day();
    },
    todaysTotals() {
      const out = { LOAN_REPAYMENT: { n: 0, total: 0 }, SAVINGS_DEPOSIT: { n: 0, total: 0 } };
      for (const r of st.todays.all(istDay(now()).dmy)) out[r.KIND] = { n: r.n, total: rupees(r.total) };
      return out;
    },

    // ---- counter entry ----------------------------------------------------------------------------
    /** Post a loan repayment or savings deposit dated today. Returns the receipt (SL_ENTRY row). */
    post({ memberId, kind, amount }) {
      if (meta.get('day_status') === 'closed') throw new LedgerError('DAY_CLOSED', 'The day is closed. Open the day before posting entries.');
      if (!Object.hasOwn(KINDS, kind)) throw new LedgerError('BAD_KIND', 'Choose loan repayment or savings deposit.');
      if (!isValidMemberId(memberId)) throw new LedgerError('BAD_MEMBER', 'Unknown member number.');
      if (!Number.isInteger(amount) || amount < 1 || amount > MAX_ENTRY) throw new LedgerError('BAD_AMOUNT', `Amount must be whole rupees, 1 to ${MAX_ENTRY.toLocaleString('en-IN')}.`);
      const when = now();
      const { dmy } = istDay(when);
      const no = tx(() => {
        const m = toMember(st.one.get(memberId));
        if (!m) throw new LedgerError('MEMBER_NOT_FOUND', 'Unknown member number.');
        let after;
        let loanTxnId = null;
        if (kind === KINDS.LOAN_REPAYMENT) {
          if (!m.loanAccount) throw new LedgerError('NO_LOAN', 'This member has no loan account.');
          if (amount > m.loanOutstanding) throw new LedgerError('EXCEEDS_OUTSTANDING', `Repayment is more than the loan outstanding (₹${m.loanOutstanding.toLocaleString('en-IN')}).`);
          loanTxnId = Number(st.insLoan.run(memberId, m.loanAccount, dmy, loanNarration, amount).lastInsertRowid);
          st.touch.run(dmy, memberId);
          after = m.loanOutstanding - amount;
        } else {
          st.addSavings.run(amount, dmy, memberId);
          after = m.savings + amount;
        }
        const entryNo = Number(st.insEntry.run(memberId, kind, amount, dmy, when.toISOString(), after, loanTxnId).lastInsertRowid);
        // C4: the receipt no. goes into the ledger narration, so the export carries it and the bridge's
        // day-book match can tell the member "receipt R is ready" (read through the existing txn fields).
        if (loanTxnId) st.setNarration.run(`${loanNarration} ${receiptNo(entryNo)}`, loanTxnId);
        return entryNo;
      });
      return store.entry(no);
    },

    entry(no) {
      const r = st.entry.get(Number(no));
      if (!r) return null;
      return { no: r.ENTRY_NO, receiptNo: receiptNo(r.ENTRY_NO), memberId: r.MEM_NO, kind: r.KIND, amount: rupees(r.AMOUNT), date: r.ENTRY_DT, postedAt: r.POSTED_AT, balanceAfter: rupees(r.BAL_AFTER) };
    },

    // ---- bulk (csv mode import / export) ----------------------------------------------------------
    dump() {
      return { members: st.dumpMembers.all(), loans: st.dumpLoans.all() };
    },
    /** Replace the member master and loan ledger in one transaction (csv mode import). Receipts stay. */
    replaceAll(members, loans) {
      const insM = db.prepare(`INSERT INTO MEMBER_MST (MEM_NO, MEM_NAME, MEM_NAME_EN, MOBILE, SB_ACNO, SB_BAL, LN_ACNO, LN_EMI, LN_ROI, LN_NEXT_DUE, LAST_UPD, LN_TENURE) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const insL = db.prepare(`INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES (?, ?, ?, ?, ?, ?)`);
      tx(() => {
        db.exec('DELETE FROM LOAN_LEDGER; DELETE FROM MEMBER_MST; UPDATE SL_ENTRY SET LOAN_TXN_ID = NULL;');
        for (const m of members) insM.run(m.MEM_NO, m.MEM_NAME, m.MEM_NAME_EN ?? null, m.MOBILE ?? null, m.SB_ACNO ?? null, m.SB_BAL ?? 0, m.LN_ACNO ?? null, m.LN_EMI ?? null, m.LN_ROI ?? null, m.LN_NEXT_DUE ?? null, m.LAST_UPD ?? null, m.LN_TENURE ?? null);
        for (const l of loans) insL.run(l.MEM_NO, l.LN_ACNO ?? '', l.TXN_DT, l.NARRATION ?? '', l.DR_AMT ?? 0, l.CR_AMT ?? 0);
      });
    },

    close() {
      db.close();
    },
  };
  return store;
}

export const receiptNo = (n) => `R-${String(n).padStart(6, '0')}`;
