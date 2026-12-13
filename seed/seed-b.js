// Writes Society B's simulated nightly export: <exportDir>/members.csv + loans.csv.
//
//   node seed/seed-b.js <exportDir> [--if-missing]

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from './society-b.js';
import * as D from './society-d.js';
import { tenureOf } from './plan.js';

const q = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells) => cells.map(q).join(',') + '\r\n';
const money = (n) => Number(n).toFixed(2);

export const MEMBER_HEADER = ['MEMBER_CODE', 'NAME_ML', 'NAME_EN', 'MOBILE', 'SB_ACCOUNT', 'SB_BALANCE', 'LOAN_ACCOUNT', 'EMI', 'INT_RATE', 'NEXT_DUE', 'LOAN_TENURE'];
export const LOAN_HEADER = ['MEMBER_CODE', 'LOAN_ACCOUNT', 'TXN_DATE', 'PARTICULARS', 'DEBIT', 'CREDIT'];

export function seedSocietyB(exportDir, opts = {}) {
  return seedStandardExport(B, exportDir, opts);
}

/** Society D (English, Bengaluru) uses the same vendor export as B. */
export function seedSocietyD(exportDir, opts = {}) {
  return seedStandardExport(D, exportDir, opts);
}

function seedStandardExport(S, exportDir, { overwrite = true } = {}) {
  const dir = resolve(exportDir);
  const files = { members: join(dir, 'members.csv'), loans: join(dir, 'loans.csv') };
  if (!overwrite && existsSync(files.members) && existsSync(files.loans)) return { dir, created: false };
  mkdirSync(dir, { recursive: true });

  // Excel-style export: UTF-8 with BOM, CRLF line endings.
  let members = '﻿' + line(MEMBER_HEADER);
  let loans = '﻿' + line(LOAN_HEADER);
  const sid = S.society.societyId;
  for (const m of S.members) {
    const n = m.memberId.slice(1);
    const loanAc = `MSL/${n}`;
    members += line([m.memberId, m.nameMl, m.nameEn, m.phone, `SB-${sid}-${n}`, money(m.savings), loanAc, money(m.emi), m.rate, S.NEXT_DUE, tenureOf(m)]);
    loans += line([m.memberId, loanAc, S.DISBURSAL_DATE, 'Loan disbursed, MSL scheme', money(m.sanction), money(0)]);
    for (const d of S.REPAYMENT_DATES) loans += line([m.memberId, loanAc, d, 'EMI recd', money(0), money(m.emi)]);
  }
  writeFileSync(files.members, members);
  writeFileSync(files.loans, loans);
  return { dir, created: true };
}

// (import.meta.url is undefined when bundled into a single executable: never a CLI run there)
if (process.argv[1] && import.meta.url && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] || 'data/society-b/export';
  const r = seedSocietyB(target, { overwrite: !process.argv.includes('--if-missing') });
  console.log(r.created ? `[seed] wrote ${r.dir}/members.csv + loans.csv` : `[seed] kept existing export in ${r.dir}`);
}
