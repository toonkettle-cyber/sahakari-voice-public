import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCsvExportAdapter, parseCsv, csvRecords, legacyDateToIso, mapExport } from '../bridge/adapters/csvExport.js';
import { handleQuery } from '../bridge/handler.js';
import { validateMemberSummary } from '@sahakari/shared';
import { tempSocietyBExport, quiet } from './helpers.js';

const open = (t, extra = {}) => createCsvExportAdapter({ exportDir: t.exportDir, copyDir: t.copyDir, refreshMs: 0, log: quiet, ...extra });

test('CSV parser: BOM, CRLF, quotes, "" escapes, commas and newlines inside quotes', () => {
  const text = '﻿A,B,C\r\n1,"x, y","say ""hi"""\r\n2,"multi\nline",\r\n\r\n';
  assert.deepEqual(parseCsv(text), [
    ['A', 'B', 'C'],
    ['1', 'x, y', 'say "hi"'],
    ['2', 'multi\nline', ''],
  ]);
  assert.deepEqual(csvRecords(' member_code ,Name\nB1,  x \n'), [{ MEMBER_CODE: 'B1', NAME: 'x' }]);
});

test('legacy dates DD-MM-YYYY and DD/MM/YYYY -> ISO; junk -> null', () => {
  assert.equal(legacyDateToIso('05-12-2026'), '2026-12-05');
  assert.equal(legacyDateToIso('5/1/2026'), '2026-01-05');
  for (const bad of ['', '2026-12-05', '32-13-2026x', null, 'tomorrow']) assert.equal(legacyDateToIso(bad), null, String(bad));
});

test('csv adapter maps the export to MemberSummary', () => {
  const t = tempSocietyBExport();
  const a = open(t);
  try {
    const s = a.getSummary('B2001');
    assert.deepEqual(validateMemberSummary(s), []);
    assert.equal(s.memberId, 'B2001');
    assert.equal(s.name, 'ജാനകി');
    assert.equal(s.phone, '9846112233');
    assert.equal(s.savings, 27500);
    assert.equal(s.loanOutstanding, 37000); // 45000 - 4 × 2000
    assert.equal(s.emi, 2000);
    assert.equal(s.rate, 10);
    assert.equal(s.nextDue, '2026-12-05');
    assert.equal(s.lastTxns.length, 5);
    assert.deepEqual(s.lastTxns[0], { date: '2026-11-05', kind: 'CR', amount: 2000, narration: 'EMI recd' });
    assert.deepEqual(s.lastTxns[4], { date: '2026-07-05', kind: 'DR', amount: 45000, narration: 'Loan disbursed, MSL scheme' });
    assert.equal(s.asOf, a.copiedAt);
    for (let n = 2001; n <= 2010; n++) assert.deepEqual(validateMemberSummary(a.getSummary(`B${n}`)), [], `B${n}`);
    assert.equal(a.getSummary('B9999'), null);
    assert.equal(a.getSummary('A1001'), null, 'a Society A member is not in B');
    assert.equal(a.getSummary("B2001' OR 1=1"), null);
    // callers cannot mutate the adapter's data
    s.lastTxns[0].amount = 1;
    assert.equal(a.getSummary('B2001').lastTxns[0].amount, 2000);
  } finally {
    a.close();
    t.cleanup();
  }
});

test('mapping: same-day rows keep export order (latest row first), outstanding never negative, bad amounts count as 0', () => {
  const members = [{ MEMBER_CODE: 'B1', NAME_ML: 'x', MOBILE: '', SB_BALANCE: '1,200.50', EMI: '100', INT_RATE: '10', NEXT_DUE: '01-12-2026' }];
  const loans = [
    { MEMBER_CODE: 'B1', TXN_DATE: '01-11-2026', PARTICULARS: 'first', DEBIT: '500', CREDIT: '0' },
    { MEMBER_CODE: 'B1', TXN_DATE: '01-11-2026', PARTICULARS: 'second', DEBIT: '0', CREDIT: '900' },
    { MEMBER_CODE: 'B1', TXN_DATE: 'bad', PARTICULARS: 'junk', DEBIT: 'abc', CREDIT: '' },
    { MEMBER_CODE: 'not an id', TXN_DATE: '01-11-2026', DEBIT: '1', CREDIT: '0' },
  ];
  const s = mapExport(members, loans).get('B1');
  assert.equal(s.savings, 1201);
  assert.equal(s.phone, null);
  assert.equal(s.loanOutstanding, 0);
  assert.deepEqual(s.lastTxns.map((x) => x.narration), ['second', 'first']);
});

test('the adapter reads only its COPY: edits to the originals show up after the next copy, not before', () => {
  const t = tempSocietyBExport();
  const a = open(t);
  try {
    assert.ok(existsSync(join(t.copyDir, 'members.csv')) && existsSync(join(t.copyDir, 'loans.csv')));
    assert.ok(!existsSync(join(t.copyDir, 'members.csv.tmp')), 'no half-written copy left behind');
    // the clerk records a repayment in the office software -> original export changes
    appendFileSync(join(t.exportDir, 'loans.csv'), 'B2001,MSL/2001,20-11-2026,EMI recd,0.00,5000.00\r\n');
    assert.equal(a.getSummary('B2001').loanOutstanding, 37000, 'still the old copy');
    assert.equal(a.refresh(), true);
    assert.equal(a.getSummary('B2001').loanOutstanding, 32000);
    assert.equal(a.getSummary('B2001').lastTxns[0].date, '2026-11-20');
    assert.equal(readFileSync(join(t.copyDir, 'loans.csv'), 'utf8'), readFileSync(join(t.exportDir, 'loans.csv'), 'utf8'));
  } finally {
    a.close();
    t.cleanup();
  }
});

test('if the export disappears or is broken, the last good copy keeps answering', () => {
  const t = tempSocietyBExport();
  const logs = [];
  const a = open(t, { log: (m) => logs.push(m) });
  try {
    rmSync(join(t.exportDir, 'members.csv'));
    assert.equal(a.refresh(), false);
    assert.equal(a.getSummary('B2002').loanOutstanding, 65000);
    writeFileSync(join(t.exportDir, 'members.csv'), 'MEMBER_CODE\r\n'); // header only
    assert.equal(a.refresh(), false);
    assert.equal(a.getSummary('B2002').savings, 6200);
    assert.equal(logs.length, 2);
  } finally {
    a.close();
    t.cleanup();
  }
});

test('no export at startup -> clear error; refresh timer re-copies on its own', async () => {
  const t = tempSocietyBExport();
  try {
    assert.throws(() => createCsvExportAdapter({ exportDir: join(t.dir, 'nope'), copyDir: t.copyDir, refreshMs: 0, log: quiet }), /export file missing/);
    const a = open(t, { refreshMs: 30 });
    appendFileSync(join(t.exportDir, 'loans.csv'), 'B2003,MSL/2003,20-11-2026,EMI recd,0.00,1500.00\r\n');
    const end = Date.now() + 2000;
    while (a.getSummary('B2003').loanOutstanding !== 22500 && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    a.close();
    assert.equal(a.getSummary('B2003').loanOutstanding, 22500);
  } finally {
    t.cleanup();
  }
});

test('handler + csv adapter: allowlisted query types only', () => {
  const t = tempSocietyBExport();
  const a = open(t);
  try {
    assert.equal(handleQuery(a, { reqId: 'r1', queryType: 'GET_LOAN', memberId: 'B2002' }).summary.loanOutstanding, 65000);
    for (const queryType of ['SELECT * FROM members', 'READ_FILE', 'get_loan', undefined]) {
      assert.equal(handleQuery(a, { reqId: 'r2', queryType, memberId: 'B2002' }).error, 'QUERY_TYPE_NOT_ALLOWED', String(queryType));
    }
    assert.equal(handleQuery(a, { reqId: 'r3', queryType: 'GET_LOAN', memberId: '../../etc/passwd' }).error, 'BAD_MEMBER_ID');
  } finally {
    a.close();
    t.cleanup();
  }
});
