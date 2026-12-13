// CSV-export adapter (LITE tier, file-DB societies).
//
// The society's accounting package writes a nightly export: members.csv + loans.csv.
// This adapter NEVER parses the originals. On startup and then on a timer it copies
// them into its own folder (copy to *.tmp, then rename, so a half-written copy is never
// read) and parses only that copy. If a later copy fails, the last good copy stays in use.
// Rows are mapped to the common MemberSummary shape. There is no query language here:
// the only lookup is by memberId in an in-memory map.

import { copyFileSync, mkdirSync, readFileSync, renameSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isValidMemberId } from '@sahakari/shared';
import { csvProfile, toCanonical } from './csvProfiles.js';
import { loanPlan } from './sqlView.js';

export const EXPORT_FILES = Object.freeze(['members.csv', 'loans.csv']);

/** RFC 4180 CSV -> array of row arrays. Handles quotes, "" escapes, commas/newlines in quotes, CRLF, BOM. */
export function parseCsv(text) {
  const s = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

/** CSV text -> array of objects keyed by UPPERCASE trimmed header. */
export function csvRecords(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const keys = header.map((h) => h.trim().toUpperCase());
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** "05-12-2026", "05/12/2026" or "05.12.2026" -> "2026-12-05"; anything else -> null */
export function legacyDateToIso(d) {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(String(d || '').trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const iso = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

const rupees = (v) => Math.round(Number(String(v ?? '').replace(/,/g, '')) || 0);

/** Build memberId -> MemberSummary (without asOf) from the parsed export. */
export function mapExport(memberRows, loanRows) {
  const ledger = new Map();
  loanRows.forEach((r, idx) => {
    const id = r.MEMBER_CODE;
    if (!isValidMemberId(id)) return;
    if (!ledger.has(id)) ledger.set(id, []);
    ledger.get(id).push({ ...r, _idx: idx });
  });

  const out = new Map();
  for (const m of memberRows) {
    const id = m.MEMBER_CODE;
    if (!isValidMemberId(id)) continue;
    const rows = ledger.get(id) || [];
    let dr = 0;
    let cr = 0;
    let repaid = 0;
    const txns = [];
    for (const r of rows) {
      const debit = rupees(r.DEBIT);
      const credit = rupees(r.CREDIT);
      dr += debit;
      cr += credit;
      if (credit > 0) repaid += 1;
      const date = legacyDateToIso(r.TXN_DATE);
      if (date) txns.push({ date, kind: debit > 0 ? 'DR' : 'CR', amount: debit > 0 ? debit : credit, narration: r.PARTICULARS || '', _idx: r._idx });
    }
    txns.sort((a, b) => (a.date === b.date ? b._idx - a._idx : a.date < b.date ? 1 : -1));
    out.set(id, {
      memberId: id,
      name: m.NAME_ML || m.NAME_EN || id,
      phone: m.MOBILE || null,
      savings: rupees(m.SB_BALANCE),
      loanOutstanding: Math.max(0, dr - cr),
      emi: rupees(m.EMI),
      nextDue: legacyDateToIso(m.NEXT_DUE),
      rate: Number(m.INT_RATE) || 0,
      lastTxns: txns.slice(0, 5).map(({ _idx, ...t }) => t),
      ...loanPlan(m.LOAN_TENURE === '' ? null : m.LOAN_TENURE, repaid),
    });
  }
  return out;
}

export function createCsvExportAdapter({ exportDir, copyDir, refreshMs = 15000, log = console.log, now = () => new Date(), profile = 'standard' }) {
  const P = csvProfile(profile);
  if (!exportDir || !copyDir) throw new Error('csv adapter needs exportDir and copyDir');
  mkdirSync(copyDir, { recursive: true });

  let data = null; // Map memberId -> summary (from the copy)
  let names = []; // office desk only: [{ memberId, name, nameEn, phone }]
  let copiedAt = null;

  function copyExport() {
    for (const f of EXPORT_FILES) {
      const src = join(exportDir, f);
      if (!existsSync(src) || !statSync(src).isFile()) throw new Error(`export file missing: ${src}`);
    }
    for (const f of EXPORT_FILES) {
      const tmp = join(copyDir, f + '.tmp');
      copyFileSync(join(exportDir, f), tmp);
      renameSync(tmp, join(copyDir, f));
    }
  }

  function loadCopy() {
    const members = toCanonical(csvRecords(readFileSync(join(copyDir, 'members.csv'), 'utf8')), P.member);
    const loans = toCanonical(csvRecords(readFileSync(join(copyDir, 'loans.csv'), 'utf8')), P.loan);
    if (!members.length) throw new Error('members.csv copy has no rows');
    return { map: mapExport(members, loans), names: members.filter((m) => isValidMemberId(m.MEMBER_CODE)).map((m) => ({ memberId: m.MEMBER_CODE, name: m.NAME_ML || m.NAME_EN, nameEn: m.NAME_EN || '', phone: m.MOBILE || null })) };
  }

  /** Copy the export and reload from the copy. Keeps the last good copy on failure. */
  function refresh() {
    try {
      copyExport();
      const loaded = loadCopy();
      data = loaded.map;
      names = loaded.names;
      copiedAt = now().toISOString();
      return true;
    } catch (e) {
      if (!data) throw e;
      log(`[csv] refresh failed, keeping copy from ${copiedAt}: ${e.message}`);
      return false;
    }
  }

  refresh(); // throws if there is no usable export at startup
  const timer = refreshMs > 0 ? setInterval(refresh, refreshMs) : null;
  timer?.unref?.();

  return {
    kind: 'csv',
    refresh,
    get copiedAt() {
      return copiedAt;
    },
    /** @returns MemberSummary | null. asOf = when the export copy was taken. */
    getSummary(memberId) {
      if (!isValidMemberId(memberId)) return null;
      const s = data.get(memberId);
      if (!s) return null;
      return { ...s, lastTxns: s.lastTxns.map((t) => ({ ...t })), asOf: copiedAt };
    },
    /** Every member id (used to take the closing snapshot). */
    listMemberIds() {
      return [...data.keys()].sort();
    },
    /** Office desk only (never sent to the cloud): [{ memberId, name, nameEn, phone }]. */
    officeIndex() {
      return names.map((n) => ({ ...n }));
    },
    close() {
      if (timer) clearInterval(timer);
    },
  };
}
