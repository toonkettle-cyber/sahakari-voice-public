// Creates the simulated legacy database for Society A (tables MEMBER_MST, LOAN_LEDGER)
// plus the restricted views the bridge is allowed to read.
//
//   node seed/seed.js <path/to/legacy-a.sqlite> [--if-missing]

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from './society-a.js';
import { tenureOf } from './plan.js';

const SCHEMA = `
CREATE TABLE MEMBER_MST (
  MEM_NO       TEXT PRIMARY KEY,
  MEM_NAME     TEXT NOT NULL,      -- Malayalam name
  MEM_NAME_EN  TEXT,
  MOBILE       TEXT,
  SB_ACNO      TEXT,
  SB_BAL       REAL NOT NULL DEFAULT 0,
  LN_ACNO      TEXT,
  LN_EMI       REAL,
  LN_ROI       REAL,
  LN_NEXT_DUE  TEXT,               -- DD/MM/YYYY (legacy format)
  LN_TENURE    INTEGER,            -- instalments the loan was sanctioned for (optional)
  LAST_UPD     TEXT
);
CREATE TABLE LOAN_LEDGER (
  TXN_ID     INTEGER PRIMARY KEY AUTOINCREMENT,
  MEM_NO     TEXT NOT NULL REFERENCES MEMBER_MST(MEM_NO),
  LN_ACNO    TEXT NOT NULL,
  TXN_DT     TEXT NOT NULL,        -- DD/MM/YYYY
  NARRATION  TEXT,
  DR_AMT     REAL NOT NULL DEFAULT 0,
  CR_AMT     REAL NOT NULL DEFAULT 0
);
CREATE INDEX IX_LEDGER_MEM ON LOAN_LEDGER(MEM_NO);

-- Restricted views: the only objects the bridge reads.
CREATE VIEW V_MEMBER_SUMMARY AS
SELECT m.MEM_NO, m.MEM_NAME, m.MOBILE, m.SB_BAL, m.LN_EMI, m.LN_ROI,
       substr(m.LN_NEXT_DUE, 7, 4) || '-' || substr(m.LN_NEXT_DUE, 4, 2) || '-' || substr(m.LN_NEXT_DUE, 1, 2) AS NEXT_DUE_ISO,
       COALESCE((SELECT SUM(l.DR_AMT) - SUM(l.CR_AMT) FROM LOAN_LEDGER l WHERE l.MEM_NO = m.MEM_NO), 0) AS LN_OUTSTANDING,
       m.LN_TENURE,
       (SELECT COUNT(*) FROM LOAN_LEDGER l WHERE l.MEM_NO = m.MEM_NO AND l.CR_AMT > 0) AS LN_PAID_COUNT
FROM MEMBER_MST m;

CREATE VIEW V_LOAN_TXNS AS
SELECT l.TXN_ID, l.MEM_NO,
       substr(l.TXN_DT, 7, 4) || '-' || substr(l.TXN_DT, 4, 2) || '-' || substr(l.TXN_DT, 1, 2) AS TXN_DT_ISO,
       l.NARRATION, l.DR_AMT, l.CR_AMT
FROM LOAN_LEDGER l;

-- ADR-04 (Office desk, local only): member names for "Lakshmi's loan balance". No amounts.
CREATE VIEW IF NOT EXISTS V_MEMBER_NAMES AS
SELECT m.MEM_NO, m.MEM_NAME, m.MEM_NAME_EN, m.MOBILE FROM MEMBER_MST m;
`;

/** B9.4: a legacy DB seeded before the loan plan gets the optional column and the newer view, in place. */
function upgradeLoanPlan(db) {
  // C2: the office desk's name view, added in place to a DB seeded before it existed.
  db.exec('CREATE VIEW IF NOT EXISTS V_MEMBER_NAMES AS SELECT m.MEM_NO, m.MEM_NAME, m.MEM_NAME_EN, m.MOBILE FROM MEMBER_MST m;');
  if (db.prepare('PRAGMA table_info(MEMBER_MST)').all().some((c) => c.name === 'LN_TENURE')) return;
  db.exec('ALTER TABLE MEMBER_MST ADD COLUMN LN_TENURE INTEGER; DROP VIEW IF EXISTS V_MEMBER_SUMMARY;');
  db.exec(SCHEMA.slice(SCHEMA.indexOf('CREATE VIEW V_MEMBER_SUMMARY'), SCHEMA.indexOf('CREATE VIEW V_LOAN_TXNS')));
}

export function seedSocietyA(dbPath, { overwrite = true } = {}) {
  const path = resolve(dbPath);
  if (existsSync(path)) {
    if (!overwrite) return { path, created: false };
    rmSync(path);
  }
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec(SCHEMA);
    insertSeedA(db);
  } finally {
    db.close();
  }
  return { path, created: true };
}

/**
 * Demo reset ("Reset demo" on /admin): put Society A's legacy DB back to the seed IN PLACE, through
 * a short-lived read-write connection, so the bridge's open read-only connection sees the change.
 */
export function resetSocietyA(dbPath) {
  const path = resolve(dbPath);
  if (!existsSync(path)) return seedSocietyA(path);
  const db = new DatabaseSync(path);
  try {
    insertSeedA(db, { wipe: true }); // one transaction: the bridge never sees an empty ledger
  } finally {
    db.close();
  }
  return { path, created: true };
}

function insertSeedA(db, { wipe = false } = {}) {
  upgradeLoanPlan(db);
  {
    const insM = db.prepare(
      `INSERT INTO MEMBER_MST (MEM_NO, MEM_NAME, MEM_NAME_EN, MOBILE, SB_ACNO, SB_BAL, LN_ACNO, LN_EMI, LN_ROI, LN_NEXT_DUE, LAST_UPD, LN_TENURE)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insL = db.prepare(
      `INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    db.exec('BEGIN');
    if (wipe) db.exec('DELETE FROM LOAN_LEDGER; DELETE FROM MEMBER_MST;');
    for (const m of A.members) {
      const n = m.memberId.slice(1);
      const sbAcno = `SB0010${n}`;
      const lnAcno = `JLG0${n}`;
      insM.run(m.memberId, m.nameMl, m.nameEn, m.phone, sbAcno, m.savings, lnAcno, m.emi, m.rate, A.NEXT_DUE, A.REPAYMENT_DATES.at(-1), tenureOf(m));
      insL.run(m.memberId, lnAcno, A.DISBURSAL_DATE, 'LOAN DISBURSED', m.sanction, 0);
      for (const d of A.REPAYMENT_DATES) insL.run(m.memberId, lnAcno, d, 'EMI RECEIVED', 0, m.emi);
    }
    db.exec('COMMIT');
  }
}

// CLI
// (import.meta.url is undefined when bundled into a single executable: never a CLI run there)
if (process.argv[1] && import.meta.url && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] || 'data/society-a/legacy-a.sqlite';
  const ifMissing = process.argv.includes('--if-missing');
  const r = seedSocietyA(target, { overwrite: !ifMissing });
  console.log(r.created ? `[seed] created ${r.path}` : `[seed] kept existing ${r.path}`);
}

export { seedSocietyB, seedSocietyD } from './seed-b.js';
export { seedSocietyC } from './seed-c.js';
