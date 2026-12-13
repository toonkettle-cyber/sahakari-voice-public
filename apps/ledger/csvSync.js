// csv mode: SocietyLedger keeps its own SQLite file and publishes a CSV export (members.csv +
// loans.csv) in the vendor column layout the LITE bridge's CSV adapter reads (CSV_PROFILE).
//
// Writes are atomic: each file is written to <name>.tmp in the same folder and then renamed over
// the original, so the bridge never copies a half-written file.
//
// If the export changes underneath us (the old demo clerk appends a row, or "Reset demo" rewrites
// the export), the next request re-imports it, so the ledger and the export never disagree.
import { existsSync, readFileSync, renameSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { csvRecords, legacyDateToIso, EXPORT_FILES } from '@sahakari/bridge/adapters/csvExport.js';
import { csvProfile, toCanonical, CANONICAL_MEMBER, CANONICAL_LOAN } from '@sahakari/bridge/adapters/csvProfiles.js';

const q = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells) => cells.map(q).join(',') + '\r\n';
const money = (n) => (Number(n) || 0).toFixed(2);
const num = (v) => Number(String(v ?? '').replace(/,/g, '')) || 0;

/** 'DD/MM/YYYY' (ledger) -> vendor date with the profile's separator. */
const toVendorDate = (dmy, sep) => (dmy ? String(dmy).split('/').join(sep) : '');
/** Any legacy date ('05-12-2026', '05.12.2026', '05/12/2026') -> 'DD/MM/YYYY'. */
const toLedgerDate = (d) => {
  const iso = legacyDateToIso(d);
  return iso ? iso.split('-').reverse().join('/') : null;
};

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Write `text` to `file` atomically (tmp + rename). Retries briefly if Windows has the file open. */
export function writeFileAtomic(file, text) {
  const tmp = file + '.tmp';
  writeFileSync(tmp, text);
  for (let i = 0; ; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || i >= 20) {
        rmSync(tmp, { force: true });
        throw e;
      }
      sleepSync(50); // the bridge copies the file for a few ms; try again
    }
  }
}

/** The ledger's tables -> { members, loans } CSV text in the vendor's layout. */
export function renderExport({ members, loans }, profileName = 'standard') {
  const P = csvProfile(profileName);
  const memberHeader = CANONICAL_MEMBER.map((c) => P.member[c]);
  const loanHeader = CANONICAL_LOAN.map((c) => P.loan[c]);
  // Excel-style export, like the society's existing package: UTF-8 with BOM, CRLF line endings.
  let m = '﻿' + line(memberHeader);
  for (const r of members) {
    const row = { MEMBER_CODE: r.MEM_NO, NAME_ML: r.MEM_NAME, NAME_EN: r.MEM_NAME_EN, MOBILE: r.MOBILE, SB_ACCOUNT: r.SB_ACNO, SB_BALANCE: money(r.SB_BAL), LOAN_ACCOUNT: r.LN_ACNO, EMI: money(r.LN_EMI), INT_RATE: r.LN_ROI ?? '', NEXT_DUE: toVendorDate(r.LN_NEXT_DUE, P.dateSep), LOAN_TENURE: r.LN_TENURE ?? '' };
    m += line(CANONICAL_MEMBER.map((c) => row[c]));
  }
  let l = '﻿' + line(loanHeader);
  for (const r of loans) {
    const row = { MEMBER_CODE: r.MEM_NO, LOAN_ACCOUNT: r.LN_ACNO, TXN_DATE: toVendorDate(r.TXN_DT, P.dateSep), PARTICULARS: r.NARRATION, DEBIT: money(r.DR_AMT), CREDIT: money(r.CR_AMT) };
    l += line(CANONICAL_LOAN.map((c) => row[c]));
  }
  return { members: m, loans: l };
}

/** Vendor CSV text -> rows for store.replaceAll(). */
export function parseExport({ members, loans }, profileName = 'standard') {
  const P = csvProfile(profileName);
  const mRows = toCanonical(csvRecords(members), P.member).filter((r) => r.MEMBER_CODE);
  const lRows = toCanonical(csvRecords(loans), P.loan).filter((r) => r.MEMBER_CODE);
  return {
    members: mRows.map((r) => ({
      MEM_NO: r.MEMBER_CODE,
      MEM_NAME: r.NAME_ML || r.NAME_EN || r.MEMBER_CODE,
      MEM_NAME_EN: r.NAME_EN || null,
      MOBILE: r.MOBILE || null,
      SB_ACNO: r.SB_ACCOUNT || null,
      SB_BAL: num(r.SB_BALANCE),
      LN_ACNO: r.LOAN_ACCOUNT || null,
      LN_EMI: num(r.EMI),
      LN_ROI: num(r.INT_RATE),
      LN_NEXT_DUE: toLedgerDate(r.NEXT_DUE),
      LAST_UPD: null,
      LN_TENURE: Number.isInteger(Number(r.LOAN_TENURE)) && Number(r.LOAN_TENURE) > 0 ? Number(r.LOAN_TENURE) : null,
    })),
    loans: lRows
      .map((r) => ({ MEM_NO: r.MEMBER_CODE, LN_ACNO: r.LOAN_ACCOUNT || '', TXN_DT: toLedgerDate(r.TXN_DATE), NARRATION: r.PARTICULARS || '', DR_AMT: num(r.DEBIT), CR_AMT: num(r.CREDIT) }))
      .filter((r) => r.TXN_DT),
  };
}

/**
 * @param {object} o
 * @param {ReturnType<import('./store.js').openLedgerStore>} o.store
 * @param {string} o.exportDir
 * @param {string} [o.profile]       CSV column profile (standard | gomti)
 * @param {(dir: string) => void} [o.seedExport]  writes a demo export when there is none
 */
export function createCsvSync({ store, exportDir, profile = 'standard', seedExport = null, log = () => {} }) {
  const dir = resolve(exportDir);
  const files = Object.fromEntries(EXPORT_FILES.map((f) => [f, join(dir, f)]));
  const present = () => EXPORT_FILES.every((f) => existsSync(files[f]));
  const signature = () => (present() ? EXPORT_FILES.map((f) => { const s = statSync(files[f]); return `${s.size}:${s.mtimeMs}`; }).join('|') : null);

  function importNow(reason) {
    const parsed = parseExport({ members: readFileSync(files['members.csv'], 'utf8'), loans: readFileSync(files['loans.csv'], 'utf8') }, profile);
    if (!parsed.members.length) throw new Error(`no members in ${files['members.csv']}`);
    store.replaceAll(parsed.members, parsed.loans);
    store.meta.set('export_sig', signature());
    log(`imported ${parsed.members.length} members from the export (${reason})`);
  }

  const sync = {
    exportDir: dir,
    profile,
    /** Write members.csv + loans.csv from the ledger (atomic per file). */
    exportNow() {
      mkdirSync(dir, { recursive: true });
      const out = renderExport(store.dump(), profile);
      writeFileAtomic(files['loans.csv'], out.loans);
      writeFileAtomic(files['members.csv'], out.members);
      store.meta.set('export_sig', signature());
      store.meta.set('export_at', new Date().toISOString());
      return store.meta.get('export_at');
    },
    /** Someone else changed the export (demo clerk / Reset demo): take it in. Returns true if re-imported. */
    checkExternal() {
      const sig = signature();
      if (!sig || sig === store.meta.get('export_sig')) return false;
      importNow('the export changed outside SocietyLedger');
      return true;
    },
    /** First start: take the members from the existing export, or write the demo export first. */
    init() {
      if (store.memberCount() > 0) {
        if (!present()) sync.exportNow();
        else sync.checkExternal();
        return;
      }
      if (!present()) {
        if (!seedExport) throw new Error(`no export in ${dir} and no demo seed configured`);
        seedExport(dir);
        log(`wrote the demo export to ${dir}`);
      }
      importNow('first start');
    },
    lastExportAt: () => store.meta.get('export_at'),
  };
  return sync;
}
