// Writes Society C's simulated nightly export (Hindi vendor column names, DD.MM.YYYY dates):
// <exportDir>/members.csv + loans.csv.
//
//   node seed/seed-c.js <exportDir> [--if-missing]

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from './society-c.js';
import { tenureOf } from './plan.js';

const q = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells) => cells.map(q).join(',') + '\r\n';
const money = (n) => Number(n).toFixed(2);

export const MEMBER_HEADER_C = ['SADASYA_KOD', 'NAAM_HINDI', 'NAAM_ANGREZI', 'MOBILE_NO', 'BACHAT_KHATA', 'BACHAT_SHESH', 'RIN_KHATA', 'MASIK_KISHT', 'BYAJ_DAR', 'AGLI_KISHT_TITHI', 'KUL_KISHT'];
export const LOAN_HEADER_C = ['SADASYA_KOD', 'RIN_KHATA', 'TITHI', 'VIVARAN', 'NAAM', 'JAMA'];

export function seedSocietyC(exportDir, { overwrite = true } = {}) {
  const dir = resolve(exportDir);
  const files = { members: join(dir, 'members.csv'), loans: join(dir, 'loans.csv') };
  if (!overwrite && existsSync(files.members) && existsSync(files.loans)) return { dir, created: false };
  mkdirSync(dir, { recursive: true });

  let members = '﻿' + line(MEMBER_HEADER_C);
  let loans = '﻿' + line(LOAN_HEADER_C);
  for (const m of C.members) {
    const n = m.memberId.slice(1);
    const loanAc = `GMS/${n}`;
    members += line([m.memberId, m.nameMl, m.nameEn, m.phone, `BK-C-${n}`, money(m.savings), loanAc, money(m.emi), m.rate, C.NEXT_DUE, tenureOf(m)]);
    loans += line([m.memberId, loanAc, C.DISBURSAL_DATE, 'Rin vitaran (SHG yojana)', money(m.sanction), money(0)]);
    for (const d of C.REPAYMENT_DATES) loans += line([m.memberId, loanAc, d, 'Kisht jama', money(0), money(m.emi)]);
  }
  writeFileSync(files.members, members);
  writeFileSync(files.loans, loans);
  return { dir, created: true };
}

// (import.meta.url is undefined when bundled into a single executable: never a CLI run there)
if (process.argv[1] && import.meta.url && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] || 'data/society-c/export';
  const r = seedSocietyC(target, { overwrite: !process.argv.includes('--if-missing') });
  console.log(r.created ? `[seed] wrote ${r.dir}/members.csv + loans.csv` : `[seed] kept existing export in ${r.dir}`);
}
