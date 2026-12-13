// B9.4 · S-M13 loan journey: two OPTIONAL MemberSummary fields (instalmentsTotal, instalmentsPaid)
// read by every adapter when the society's system has them, tolerated when it does not; the
// journey view on the client; "how far is my loan" -> GET_LOAN with view 'journey'.
// QUERY_TYPES does not grow and the cloud cache never holds the new fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvExportAdapter, mapExport } from '../bridge/adapters/csvExport.js';
import { resetSocietyA } from '../seed/seed.js';
import { QUERY_TYPES, validateMemberSummary } from '@sahakari/shared';
import { keywordIntent, loanView } from '@sahakari/shared/intent';
import { createCloudCache } from '../cloud/cache.js';
import { journeyView, DOTS_PER_ROW } from '../web/src/loanJourney.js';
import { monthsToClear, monthlyRate } from '../cloud/derived.js';
import { tempSeededDb, tempSocietyBExport, tempSocietyCExport, quiet } from './helpers.js';

const OLD_VIEW = `CREATE VIEW V_MEMBER_SUMMARY AS
SELECT m.MEM_NO, m.MEM_NAME, m.MOBILE, m.SB_BAL, m.LN_EMI, m.LN_ROI,
       substr(m.LN_NEXT_DUE, 7, 4) || '-' || substr(m.LN_NEXT_DUE, 4, 2) || '-' || substr(m.LN_NEXT_DUE, 1, 2) AS NEXT_DUE_ISO,
       COALESCE((SELECT SUM(l.DR_AMT) - SUM(l.CR_AMT) FROM LOAN_LEDGER l WHERE l.MEM_NO = m.MEM_NO), 0) AS LN_OUTSTANDING
FROM MEMBER_MST m;`;

/** Turn a freshly seeded Society A DB into one made before B9.4 (no LN_TENURE, old view). */
function makeOld(path) {
  const db = new DatabaseSync(path);
  db.exec(`DROP VIEW V_MEMBER_SUMMARY; ALTER TABLE MEMBER_MST DROP COLUMN LN_TENURE; ${OLD_VIEW}`);
  db.close();
}

test('QUERY_TYPES does not grow (B9.4 adds fields, not queries)', () => {
  assert.deepEqual([...QUERY_TYPES].sort(), ['GET_INTEREST', 'GET_LOAN', 'GET_NEXT_DUE', 'GET_RECENT_TXNS', 'GET_SAVINGS']);
});

test('SQL view (Society A / SocietyLedger sql mode): tenure from the loan master, paid = repayment rows', (t) => {
  const db = tempSeededDb();
  t.after(db.cleanup);
  const a = createSqlViewAdapter(db.path);
  const s = a.getSummary('A1001'); // Lakshmi: 60,000 ÷ 2,500 = 24 instalments, 4 repaid
  a.close();
  assert.equal(s.instalmentsTotal, 24);
  assert.equal(s.instalmentsPaid, 4);
  assert.deepEqual(validateMemberSummary(s), []);
});

test('SQL view: an older legacy DB without the column still answers, just without the journey fields', (t) => {
  const db = tempSeededDb();
  t.after(db.cleanup);
  makeOld(db.path);
  const a = createSqlViewAdapter(db.path);
  const s = a.getSummary('A1001');
  a.close();
  assert.equal(s.loanOutstanding, 50000);
  assert.equal('instalmentsTotal' in s, false);
  assert.equal('instalmentsPaid' in s, false);
  assert.deepEqual(validateMemberSummary(s), []);
});

test('Reset demo upgrades an older Society A DB in place (column + view), then the fields appear', (t) => {
  const db = tempSeededDb();
  t.after(db.cleanup);
  makeOld(db.path);
  resetSocietyA(db.path);
  const a = createSqlViewAdapter(db.path);
  const s = a.getSummary('A1001');
  a.close();
  assert.deepEqual([s.instalmentsTotal, s.instalmentsPaid], [24, 4]);
});

test('CSV export (Society B, standard profile): LOAN_TENURE read; a counter repayment adds one paid', async (t) => {
  const b = tempSocietyBExport();
  t.after(b.cleanup);
  const adapter = createCsvExportAdapter({ exportDir: b.exportDir, copyDir: b.copyDir, log: quiet });
  const s = adapter.getSummary('B2001');
  assert.ok(s.instalmentsTotal > 0, 'tenure present');
  assert.equal(s.instalmentsPaid, 4);
  assert.deepEqual(validateMemberSummary(s), []);
  appendFileSync(join(b.exportDir, 'loans.csv'), `B2001,MSL/2001,05-12-2026,EMI recd at counter,0.00,${s.emi}.00\r\n`);
  adapter.refresh?.();
  adapter.close?.();
  const again = createCsvExportAdapter({ exportDir: b.exportDir, copyDir: b.copyDir + '-2', log: quiet });
  assert.equal(again.getSummary('B2001').instalmentsPaid, 5);
  again.close?.();
});

test('CSV export (Society C, gomti profile): the Hindi vendor column KUL_KISHT maps to the tenure', (t) => {
  const c = tempSocietyCExport();
  t.after(c.cleanup);
  const adapter = createCsvExportAdapter({ exportDir: c.exportDir, copyDir: c.copyDir, log: quiet, profile: 'gomti' });
  const s = adapter.getSummary('C3001');
  adapter.close?.();
  assert.ok(s.instalmentsTotal > 0);
  assert.equal(s.instalmentsPaid, 4);
});

test('CSV export without the tenure column: no journey fields (adapter tolerates it)', () => {
  const m = mapExport(
    [{ MEMBER_CODE: 'B2001', NAME_ML: 'x', SB_BALANCE: '10', EMI: '1000', INT_RATE: '10', NEXT_DUE: '10-12-2026', LOAN_TENURE: '' }],
    [{ MEMBER_CODE: 'B2001', TXN_DATE: '10-07-2026', DEBIT: '20000', CREDIT: '0' }, { MEMBER_CODE: 'B2001', TXN_DATE: '10-08-2026', DEBIT: '0', CREDIT: '1000' }],
  ).get('B2001');
  assert.equal('instalmentsTotal' in m, false);
  assert.equal(m.loanOutstanding, 19000);
});

test('protocol: the optional fields are validated only when present', () => {
  const base = { memberId: 'A1001', name: 'x', phone: null, savings: 1, loanOutstanding: 1, emi: 1, nextDue: null, rate: 10, lastTxns: [], asOf: new Date().toISOString() };
  assert.deepEqual(validateMemberSummary(base), []);
  assert.deepEqual(validateMemberSummary({ ...base, instalmentsTotal: 24, instalmentsPaid: 4 }), []);
  assert.deepEqual(validateMemberSummary({ ...base, instalmentsTotal: 0 }), ['instalmentsTotal']);
  assert.deepEqual(validateMemberSummary({ ...base, instalmentsTotal: 4, instalmentsPaid: 5 }), ['instalmentsPaid']);
});

test('cloud cache never stores the journey fields (only savings, loanOutstanding, nextDue)', () => {
  const cache = createCloudCache();
  cache.put('A', 'A1001', { savings: 1, loanOutstanding: 2, nextDue: null, asOf: new Date().toISOString(), instalmentsTotal: 24, instalmentsPaid: 4 });
  const got = cache.get('A', 'A1001');
  assert.ok(got);
  assert.equal('instalmentsTotal' in got, false);
  assert.equal('instalmentsPaid' in got, false);
});

test('intent words: "ലോൺ എവിടെ എത്തി", "how far is my loan", "कहाँ तक" -> GET_LOAN, view journey', () => {
  for (const q of ['ലോൺ എവിടെ എത്തി?', 'how far is my loan', 'मेरा लोन कहाँ तक पहुँचा', 'loan evide ethi']) {
    assert.equal(keywordIntent(q).intent, 'GET_LOAN', q);
    assert.equal(loanView(q), 'journey', q);
  }
  assert.equal(loanView('ലോണിൽ ഇനി എത്ര അടക്കണം?'), null, 'the plain loan question keeps the plain card');
});

test('journey view: 24 dots in rows of 12, paid filled, the next one ringed; paid vs left', () => {
  const v = journeyView({ loanOutstanding: 50000, emi: 2500, rate: 10.5, instalmentsTotal: 24, instalmentsPaid: 4 });
  assert.equal(v.mode, 'dots');
  assert.equal(v.rows.length, 2);
  assert.equal(v.rows[0].length, DOTS_PER_ROW);
  assert.deepEqual(v.rows[0].slice(0, 6), ['paid', 'paid', 'paid', 'paid', 'next', 'todo']);
  assert.equal(v.paidAmount, 10000);
  assert.equal(v.left, 50000);
  const done = journeyView({ loanOutstanding: 0, emi: 2500, instalmentsTotal: 3, instalmentsPaid: 3 });
  assert.deepEqual(done.rows[0], ['paid', 'paid', 'paid'], 'all paid: no ringed dot');
});

test('journey view without the fields: only "K instalments to go", K from the payoff formula', () => {
  const v = journeyView({ loanOutstanding: 50000, emi: 2500, rate: 10.5 });
  assert.equal(v.mode, 'left');
  assert.equal(v.k, monthsToClear(50000, 2500, monthlyRate(10.5)));
  assert.equal(journeyView({ loanOutstanding: 50000, emi: 0, rate: 10 }).k, null, 'no EMI: K unknown, never guessed');
});
