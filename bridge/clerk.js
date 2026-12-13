// DEMO ONLY: simulates the counter clerk recording a repayment in the society's own
// legacy software, to prove that answers are live. It is deliberately separate from the
// adapters: the adapters (the query path) stay read-only and never write anything.
// Enabled only when DEMO_CLERK=1.
//
//   sqlite: inserts a LOAN_LEDGER credit row through its own short-lived read-write connection.
//   csv:    appends a credit row to the ORIGINAL export loans.csv (as the office software would);
//           the bridge then re-copies the export, as it does on its timer.
import { DatabaseSync } from 'node:sqlite';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidMemberId } from '@sahakari/shared';
import { csvRecords, parseCsv } from './adapters/csvExport.js';
import { csvProfile, toCanonical } from './adapters/csvProfiles.js';

export class ClerkError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Today in IST as DD/MM/YYYY (sep '/') or DD-MM-YYYY (sep '-'). */
export function istToday(sep, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(now).map((x) => [x.type, x.value]));
  return [p.day, p.month, p.year].join(sep);
}

function check(memberId, amount) {
  if (!isValidMemberId(memberId)) throw new ClerkError('BAD_MEMBER_ID');
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) throw new ClerkError('BAD_AMOUNT');
}

export function createSqliteClerk(dbPath, { now = () => new Date() } = {}) {
  return {
    kind: 'sqlite',
    recordRepayment(memberId, amount) {
      check(memberId, amount);
      const db = new DatabaseSync(dbPath);
      try {
        const m = db.prepare('SELECT LN_ACNO FROM MEMBER_MST WHERE MEM_NO = ?').get(memberId);
        if (!m) throw new ClerkError('MEMBER_NOT_FOUND');
        db.prepare(`INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES (?, ?, ?, 'EMI RECEIVED (COUNTER)', 0, ?)`).run(memberId, m.LN_ACNO, istToday('/', now()), amount);
      } finally {
        db.close();
      }
    },
  };
}

export function createCsvClerk(exportDir, { now = () => new Date(), profile = 'standard' } = {}) {
  const P = csvProfile(profile);
  return {
    kind: 'csv',
    recordRepayment(memberId, amount) {
      check(memberId, amount);
      const members = toCanonical(csvRecords(readFileSync(join(exportDir, 'members.csv'), 'utf8')), P.member);
      const m = members.find((r) => r.MEMBER_CODE === memberId);
      if (!m) throw new ClerkError('MEMBER_NOT_FOUND');
      const loanAc = /^[\w/.-]+$/.test(m.LOAN_ACCOUNT) ? m.LOAN_ACCOUNT : '';
      // Write the row in the vendor's own column order (read from the export's header line).
      const row = { MEMBER_CODE: memberId, LOAN_ACCOUNT: loanAc, TXN_DATE: istToday(P.dateSep, now()), PARTICULARS: P.counterNarration, DEBIT: '0.00', CREDIT: amount.toFixed(2) };
      const byVendor = Object.fromEntries(Object.entries(P.loan).map(([canon, vendor]) => [vendor, row[canon]]));
      const [header] = parseCsv(readFileSync(join(exportDir, 'loans.csv'), 'utf8'));
      appendFileSync(join(exportDir, 'loans.csv'), header.map((h) => byVendor[h.trim().toUpperCase()] ?? '').join(',') + '\r\n');
    },
  };
}
