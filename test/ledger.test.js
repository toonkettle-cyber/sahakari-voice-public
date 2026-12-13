// SocietyLedger (demo core-banking app): balances, day close, atomic CSV export that round-trips
// through the LITE bridge's CSV adapter, sql mode read live by the STANDARD bridge's adapter,
// and the web app's guards (form token, host check, DEMO banner).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLedgerStore, LedgerError, KINDS } from '../apps/ledger/store.js';
import { createCsvSync, writeFileAtomic, renderExport, parseExport } from '../apps/ledger/csvSync.js';
import { createLedgerApp } from '../apps/ledger/app.js';
import { ledgerConfig, startLedger } from '../apps/ledger/server.js';
import { BANNER } from '../apps/ledger/views.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createCsvClerk } from '../bridge/clerk.js';
import { seedSocietyA, seedSocietyB, seedSocietyC } from '../seed/seed.js';
import { society as socB } from '../seed/society-b.js';
import { quiet } from './helpers.js';

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-ledger-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
};

/** csv-mode ledger over a fresh demo export. */
function csvLedger(dir, { society = 'B', profile = 'standard', seed = seedSocietyB } = {}) {
  const exportDir = join(dir, 'export');
  const store = openLedgerStore({ dbPath: join(dir, 'ledger', `ledger-${society}.sqlite`), loanNarration: 'EMI recd at counter' });
  const sync = createCsvSync({ store, exportDir, profile, seedExport: seed });
  sync.init();
  return { store, sync, exportDir };
}

const bridgeView = (exportDir, copyDir, profile = 'standard') => createCsvExportAdapter({ exportDir, copyDir, refreshMs: 0, log: quiet, profile });

describe('SocietyLedger store', () => {
  test('loan repayment lowers the outstanding; savings deposit raises the balance; receipts are numbered', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store } = csvLedger(dir);
    const before = store.getMember('B2001');
    const r1 = store.post({ memberId: 'B2001', kind: KINDS.LOAN_REPAYMENT, amount: 2000 });
    const r2 = store.post({ memberId: 'B2001', kind: KINDS.SAVINGS_DEPOSIT, amount: 500 });
    const after = store.getMember('B2001');
    assert.equal(after.loanOutstanding, before.loanOutstanding - 2000);
    assert.equal(after.savings, before.savings + 500);
    assert.equal(r1.receiptNo, 'R-000001');
    assert.equal(r1.balanceAfter, after.loanOutstanding);
    assert.equal(r2.balanceAfter, after.savings);
    const h = store.history('B2001', 10);
    assert.equal(h[0].account, 'Savings');
    assert.ok(h.some((x) => x.account === 'Loan' && x.credit === 2000));
    store.close();
  });

  test('rejects bad entries: amount, kind, unknown member, more than outstanding', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store } = csvLedger(dir);
    const code = (fn) => {
      try {
        fn();
      } catch (e) {
        assert.ok(e instanceof LedgerError, e.message);
        return e.code;
      }
      assert.fail('expected a LedgerError');
    };
    assert.equal(code(() => store.post({ memberId: 'B2001', kind: KINDS.LOAN_REPAYMENT, amount: 0 })), 'BAD_AMOUNT');
    assert.equal(code(() => store.post({ memberId: 'B2001', kind: KINDS.LOAN_REPAYMENT, amount: 12.5 })), 'BAD_AMOUNT');
    assert.equal(code(() => store.post({ memberId: 'B2001', kind: 'WITHDRAWAL', amount: 10 })), 'BAD_KIND');
    assert.equal(code(() => store.post({ memberId: 'B9999', kind: KINDS.SAVINGS_DEPOSIT, amount: 10 })), 'MEMBER_NOT_FOUND');
    assert.equal(code(() => store.post({ memberId: "B2001' OR 1=1", kind: KINDS.SAVINGS_DEPOSIT, amount: 10 })), 'BAD_MEMBER');
    const out = store.getMember('B2001').loanOutstanding;
    assert.equal(code(() => store.post({ memberId: 'B2001', kind: KINDS.LOAN_REPAYMENT, amount: out + 1 })), 'EXCEEDS_OUTSTANDING');
    store.close();
  });

  test('Close day blocks entries until Open day', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store } = csvLedger(dir);
    store.closeDay();
    assert.equal(store.day().open, false);
    assert.throws(() => store.post({ memberId: 'B2002', kind: KINDS.SAVINGS_DEPOSIT, amount: 100 }), (e) => e.code === 'DAY_CLOSED');
    assert.throws(() => store.closeDay(), (e) => e.code === 'DAY_CLOSED');
    store.openDay();
    assert.equal(store.post({ memberId: 'B2002', kind: KINDS.SAVINGS_DEPOSIT, amount: 100 }).amount, 100);
    store.close();
  });

  test('search by member no., English or Malayalam name, or last 4 of phone', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store } = csvLedger(dir);
    assert.deepEqual(store.listMembers('B2003').map((m) => m.memberId), ['B2003']);
    assert.deepEqual(store.listMembers('ramya').map((m) => m.memberId), ['B2002']);
    assert.deepEqual(store.listMembers('സുമതി').map((m) => m.memberId), ['B2003']);
    assert.deepEqual(store.listMembers('2233').map((m) => m.memberId), ['B2001', 'B2002']); // shared family phone
    assert.equal(store.listMembers('%').length, 0); // LIKE wildcards are literal
    assert.equal(store.listMembers('').length, 10);
    store.close();
  });
});

describe('SocietyLedger csv mode: export the LITE bridge reads', () => {
  test('a fresh import + export round-trips to exactly what the bridge read from the original export', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    // what the bridge reads from the demo export as seeded
    const orig = join(dir, 'orig');
    seedSocietyB(orig);
    const a1 = bridgeView(orig, join(dir, 'copy1'));
    // ledger imports that export and writes its own
    const { store, sync, exportDir } = csvLedger(dir);
    sync.exportNow();
    const a2 = bridgeView(exportDir, join(dir, 'copy2'));
    assert.deepEqual(a2.listMemberIds(), a1.listMemberIds());
    for (const id of a1.listMemberIds()) {
      const { asOf: _x, ...s1 } = a1.getSummary(id);
      const { asOf: _y, ...s2 } = a2.getSummary(id);
      assert.deepEqual(s2, s1, id);
    }
    store.close();
  });

  test('a counter entry is visible to the bridge after its next copy (export on entry)', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store, sync, exportDir } = csvLedger(dir);
    const bridge = bridgeView(exportDir, join(dir, 'bridge-copy'));
    const before = bridge.getSummary('B2002');
    store.post({ memberId: 'B2002', kind: KINDS.LOAN_REPAYMENT, amount: 2000 });
    store.post({ memberId: 'B2002', kind: KINDS.SAVINGS_DEPOSIT, amount: 750 });
    sync.exportNow();
    bridge.refresh();
    const after = bridge.getSummary('B2002');
    assert.equal(after.loanOutstanding, before.loanOutstanding - 2000);
    assert.equal(after.savings, before.savings + 750);
    assert.deepEqual(after.lastTxns[0], { date: after.lastTxns[0].date, kind: 'CR', amount: 2000, narration: after.lastTxns[0].narration });
    assert.match(after.lastTxns[0].narration, /^EMI recd at counter R-\d{6}$/, 'C4: the receipt no. is in the narration');
    store.close();
  });

  test('Hindi-vendor profile (gomti): same round trip with the vendor column names and DD.MM.YYYY', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store, sync, exportDir } = csvLedger(dir, { society: 'C', profile: 'gomti', seed: seedSocietyC });
    store.post({ memberId: 'C3001', kind: KINDS.LOAN_REPAYMENT, amount: 1000 });
    const bridge0 = bridgeView(exportDir, join(dir, 'c0'), 'gomti');
    const old = bridge0.getSummary('C3001').loanOutstanding;
    sync.exportNow();
    const header = readFileSync(join(exportDir, 'loans.csv'), 'utf8').split('\r\n')[0];
    assert.equal(header.replace(/^﻿/, ''), 'SADASYA_KOD,RIN_KHATA,TITHI,VIVARAN,NAAM,JAMA');
    assert.match(readFileSync(join(exportDir, 'members.csv'), 'utf8'), /\d{2}\.\d{2}\.\d{4}/);
    const bridge = bridgeView(exportDir, join(dir, 'c1'), 'gomti');
    assert.equal(bridge.getSummary('C3001').loanOutstanding, old - 1000);
    store.close();
  });

  test('the export is written atomically: tmp file + rename, nothing half-written left behind', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const f = join(dir, 'members.csv');
    writeFileSync(f, 'old');
    writeFileSync(f + '.tmp', 'stale half-written'); // a crash left this behind earlier
    writeFileAtomic(f, 'new contents');
    assert.equal(readFileSync(f, 'utf8'), 'new contents');
    assert.deepEqual(readdirSync(dir), ['members.csv']);
    const { store, sync, exportDir } = csvLedger(dir);
    sync.exportNow();
    assert.deepEqual(readdirSync(exportDir).sort(), ['loans.csv', 'members.csv']);
    store.close();
  });

  test('render/parse are inverse (BOM, CRLF, quotes, commas in narration)', () => {
    const members = [{ MEM_NO: 'B2001', MEM_NAME: 'ജാനകി', MEM_NAME_EN: 'Janaki, "Amma"', MOBILE: '9846112233', SB_ACNO: 'SB-1', SB_BAL: 100, LN_ACNO: 'MSL/2001', LN_EMI: 2000, LN_ROI: 10, LN_NEXT_DUE: '05/12/2026', LAST_UPD: null }];
    const loans = [{ MEM_NO: 'B2001', LN_ACNO: 'MSL/2001', TXN_DT: '05/07/2026', NARRATION: 'Loan disbursed, MSL scheme', DR_AMT: 45000, CR_AMT: 0 }];
    const text = renderExport({ members, loans });
    assert.ok(text.members.startsWith('﻿') && text.members.includes('\r\n'));
    const back = parseExport(text);
    assert.equal(back.members[0].MEM_NAME_EN, 'Janaki, "Amma"');
    assert.equal(back.members[0].LN_NEXT_DUE, '05/12/2026');
    assert.equal(back.loans[0].NARRATION, 'Loan disbursed, MSL scheme');
    assert.equal(back.loans[0].DR_AMT, 45000);
  });

  test('outside changes to the export (old demo clerk, Reset demo) are re-imported', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const { store, sync, exportDir } = csvLedger(dir);
    const before = store.getMember('B2003').loanOutstanding;
    assert.equal(sync.checkExternal(), false);
    createCsvClerk(exportDir).recordRepayment('B2003', 1500); // admin's old "edit repayment" control
    assert.equal(sync.checkExternal(), true);
    assert.equal(store.getMember('B2003').loanOutstanding, before - 1500);
    seedSocietyB(exportDir); // Reset demo rewrites the export
    sync.checkExternal();
    assert.equal(store.getMember('B2003').loanOutstanding, before);
    store.close();
  });
});

describe('SocietyLedger sql mode: the legacy DB the STANDARD bridge reads', () => {
  test('a repayment posted in the ledger is the live figure through the read-only SQL view adapter', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const dbPath = join(dir, 'legacy-a.sqlite');
    seedSocietyA(dbPath);
    const bridge = createSqlViewAdapter(dbPath); // read-only connection, open the whole time
    const store = openLedgerStore({ dbPath });
    const before = bridge.getSummary('A1001');
    assert.equal(store.getMember('A1001').loanOutstanding, before.loanOutstanding);
    store.post({ memberId: 'A1001', kind: KINDS.LOAN_REPAYMENT, amount: 2000 });
    store.post({ memberId: 'A1001', kind: KINDS.SAVINGS_DEPOSIT, amount: 300 });
    const after = bridge.getSummary('A1001');
    assert.equal(after.loanOutstanding, before.loanOutstanding - 2000);
    assert.equal(after.savings, before.savings + 300);
    assert.equal(after.lastTxns[0].amount, 2000);
    assert.match(after.lastTxns[0].narration, /^EMI RECEIVED \(COUNTER\) R-\d{6}$/);
    store.close();
    bridge.close();
  });
});

describe('SocietyLedger web app', () => {
  async function serve(t, mode = 'csv') {
    const { dir, cleanup } = tmp();
    const cfg = ledgerConfig({}, [`--mode=${mode}`, `--society=${mode === 'sql' ? 'A' : 'B'}`, '--port=0', `--db=${join(dir, 'l.sqlite')}`, `--export-dir=${join(dir, 'export')}`]);
    const L = startLedger(cfg, { log: quiet });
    await new Promise((r) => (L.server.listening ? r() : L.server.once('listening', r)));
    t.after(async () => {
      await L.close();
      cleanup();
    });
    const base = `http://127.0.0.1:${L.server.address().port}`;
    const token = async () => /name="_csrf" value="([^"]+)"/.exec(await (await fetch(base + '/entry')).text())[1];
    const post = (path, fields) => fetch(base + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
    return { base, token, post, L, dir };
  }

  test('every page carries the DEMO banner; health check has no data', async (t) => {
    const { base } = await serve(t);
    for (const p of ['/members', '/members/B2001', '/entry', '/day', '/nope']) {
      assert.ok((await (await fetch(base + p)).text()).includes(BANNER), p);
    }
    assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true, app: 'societyledger-demo', mode: 'csv' });
  });

  test('members table masks phones to the last 4', async (t) => {
    const { base } = await serve(t);
    const html = await (await fetch(base + '/members')).text();
    assert.ok(html.includes('••••••2233'));
    assert.ok(!html.includes('9846112233'));
    assert.ok(html.includes(socB.nameEn));
  });

  test('counter entry -> 303 to a receipt; the export changes; day close blocks the next entry (409)', async (t) => {
    const { base, token, post, dir } = await serve(t);
    const csrf = await token();
    const r = await post('/entry', { _csrf: csrf, memberId: 'B2001', kind: 'LOAN_REPAYMENT', amount: '2000' });
    assert.equal(r.status, 303);
    const receipt = await (await fetch(base + r.headers.get('location'))).text();
    assert.match(receipt, /R-000001/);
    assert.match(receipt, /DEMO RECEIPT/);
    assert.match(readFileSync(join(dir, 'export', 'loans.csv'), 'utf8'), /B2001,MSL\/2001,\d{2}-\d{2}-\d{4},EMI recd at counter R-\d{6},0\.00,2000\.00/);

    assert.equal((await post('/day/close', { _csrf: csrf })).status, 200);
    const blocked = await post('/entry', { _csrf: csrf, memberId: 'B2001', kind: 'SAVINGS_DEPOSIT', amount: '100' });
    assert.equal(blocked.status, 409);
    assert.match(await blocked.text(), /day is closed/i);
    assert.equal((await post('/day/open', { _csrf: csrf })).status, 200);
    assert.equal((await post('/entry', { _csrf: csrf, memberId: 'B2001', kind: 'SAVINGS_DEPOSIT', amount: '100' })).status, 303);
  });

  test('POST without the form token is refused and changes nothing', async (t) => {
    const { post, L } = await serve(t);
    const before = L.store.getMember('B2001').loanOutstanding;
    assert.equal((await post('/entry', { memberId: 'B2001', kind: 'LOAN_REPAYMENT', amount: '2000' })).status, 403);
    assert.equal((await post('/entry', { _csrf: 'x'.repeat(32), memberId: 'B2001', kind: 'LOAN_REPAYMENT', amount: '2000' })).status, 403);
    assert.equal((await post('/day/close', {})).status, 403);
    assert.equal(L.store.getMember('B2001').loanOutstanding, before);
    assert.equal(L.store.day().open, true);
  });

  test('a request naming a foreign host is refused (DNS rebinding)', async (t) => {
    const { base } = await serve(t);
    const { request } = await import('node:http');
    const u = new URL(base);
    const status = await new Promise((done, fail) => {
      const req = request({ host: u.hostname, port: u.port, path: '/members', headers: { host: 'evil.example:7171' } }, (res) => (res.resume(), done(res.statusCode)));
      req.on('error', fail).end();
    });
    assert.equal(status, 403);
  });

  test('bad amount is shown as an error on the form, not posted', async (t) => {
    const { token, post, L } = await serve(t, 'sql');
    const r = await post('/entry', { _csrf: await token(), memberId: 'A1001', kind: 'LOAN_REPAYMENT', amount: '12abc' });
    assert.equal(r.status, 400);
    assert.match(await r.text(), /whole rupees/);
    assert.equal(L.store.entry(1), null);
  });

  test('serves its print script (no files needed next to the .exe)', async (t) => {
    const { base } = await serve(t);
    const r = await fetch(base + '/static/ledger.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    assert.match(await r.text(), /window\.print/);
    assert.equal(typeof createLedgerApp, 'function');
  });
});
