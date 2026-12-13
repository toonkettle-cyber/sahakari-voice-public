// C4 — voice counter slip + day book (S-O4, S-O8; O-SLIP-01/02, O-DAYBOOK-01..03, M-INBOX-02;
// T-09, T-13, T-14; ADR-05). Parser; append-only + void; match / flag; cash tally; the member's inbox
// message only after a match; nothing sent to the cloud except that member's own inbox message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSlip, parseAmount, slipReadBack, SLIP_QUESTIONS } from '../shared/slipParser.js';
import { createDayBook, nextBusinessDay } from '../bridge/office/dayBook.js';
import { createOfficeDesk } from '../bridge/office/desk.js';
import { createCsvClerk } from '../bridge/clerk.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { cleanReceiptReady } from '../cloud/bridgeHub.js';
import { receiptText } from '../cloud/notices.js';
import { MSG } from '../shared/protocol.js';
import { tempSocietyBExport, waitFor, quiet, loginAs, NO_LIMITS } from './helpers.js';
import { startOfficeHarness } from './officeHarness.js';

const S = (name, kind, amount, mode) => ({ name, kind, amount, mode });
const CASES = [
  ['Janaki, loan repayment, four thousand five hundred, cash', S('janaki', 'LOAN_REPAYMENT', 4500, 'cash')],
  ['Ramya savings deposit 2000 UPI', S('ramya', 'SAVINGS_DEPOSIT', 2000, 'upi')],
  ['Sumathi loan Rs 2k gpay', S('sumathi', 'LOAN_REPAYMENT', 2000, 'upi')],
  ['Omana loan 1200 by cheque', S('omana', 'LOAN_REPAYMENT', 1200, 'cheque')],
  ['Leela savings ten thousand online', S('leela', 'SAVINGS_DEPOSIT', 10000, 'upi')],
  ['Ayisha deposit one lakh cash', S('ayisha', 'SAVINGS_DEPOSIT', 100000, 'cash')],
  ['Shiny emi ₹3,000 cash', S('shiny', 'LOAN_REPAYMENT', 3000, 'cash')],
  ['Soumya instalment fifteen hundred cash', S('soumya', 'LOAN_REPAYMENT', 1500, 'cash')],
  ['Khadeeja loan two thousand three hundred and fifty phonepe', S('khadeeja', 'LOAN_REPAYMENT', 2350, 'upi')],
  ["Sheeba's repayment 2500 cheque", S('sheeba', 'LOAN_REPAYMENT', 2500, 'cheque')],
  ['Janaki loan 4.5 thousand cash', S('janaki', 'LOAN_REPAYMENT', 4500, 'cash')],
  ['Ramya saving five hundred google pay', S('ramya', 'SAVINGS_DEPOSIT', 500, 'upi')],
  ['ജാനകി ലോൺ അടവ് നാലായിരത്തി അഞ്ഞൂറ് രൂപ കാശ്', S('ജാനകി', 'LOAN_REPAYMENT', 4500, 'cash')],
  ['രമ്യ സമ്പാദ്യം രണ്ടായിരം യുപിഐ', S('രമ്യ', 'SAVINGS_DEPOSIT', 2000, 'upi')],
  ['ലക്ഷ്മി ലോൺ ആയിരത്തി അഞ്ഞൂറ്റി അമ്പത് കാശ്', S('ലക്ഷ്മി', 'LOAN_REPAYMENT', 1550, 'cash')],
  ['സുമതി നിക്ഷേപം അഞ്ഞൂറ് പണം', S('സുമതി', 'SAVINGS_DEPOSIT', 500, 'cash')],
  ['ഓമന തിരിച്ചടവ് മൂവായിരം ചെക്ക്', S('ഓമന', 'LOAN_REPAYMENT', 3000, 'cheque')],
  ['ആയിഷ സമ്പാദ്യം പതിനായിരം കാശ്', S('ആയിഷ', 'SAVINGS_DEPOSIT', 10000, 'cash')],
  ['ഷൈനി ലോൺ ഒരു ലക്ഷം കാശ്', S('ഷൈനി', 'LOAN_REPAYMENT', 100000, 'cash')],
  ['ലീല ലോൺ ഇരുന്നൂറ് യുപിഐ', S('ലീല', 'LOAN_REPAYMENT', 200, 'upi')],
  ['जानकी लोन किस्त साढ़े चार हज़ार नकद', S('जानकी', 'LOAN_REPAYMENT', 4500, 'cash')],
  ['कमला बचत पांच सौ चेक', S('कमला', 'SAVINGS_DEPOSIT', 500, 'cheque')],
  ['पूजा किस्त दो हज़ार नकद', S('पूजा', 'LOAN_REPAYMENT', 2000, 'cash')],
  ['सुनीता बचत डेढ़ हज़ार यूपीआई', S('सुनीता', 'SAVINGS_DEPOSIT', 1500, 'upi')],
  ['रानी लोन एक लाख नकद', S('रानी', 'LOAN_REPAYMENT', 100000, 'cash')],
  ['गीता किस्त ढाई हज़ार चेक', S('गीता', 'LOAN_REPAYMENT', 2500, 'cheque')],
  ['Kamla bachat 700 cash', S('kamla', 'SAVINGS_DEPOSIT', 700, 'cash')],
  ['Janaki kisht do hazaar nakad', S('janaki', 'LOAN_REPAYMENT', 2000, 'cash')],
];

test(`C4 slip parser: ${CASES.length + 4} cases (en + ml + hi number words; >= 30)`, () => {
  const misses = [];
  for (const [text, want] of CASES) {
    const got = parseSlip(text);
    const pick = { name: got.name, kind: got.kind, amount: got.amount, mode: got.mode };
    try {
      assert.deepEqual(pick, want);
      assert.deepEqual(got.missing, []);
    } catch {
      misses.push(`"${text}" -> ${JSON.stringify(pick)} missing ${got.missing}`);
    }
  }
  assert.deepEqual(misses, []);
  const id = parseSlip('B2003 emi 1,500 cheque');
  assert.equal(id.memberId, 'B2003');
  assert.equal(id.amount, 1500);
  assert.equal(parseAmount('ഒരു ലക്ഷം'), 100000);
  assert.equal(parseAmount('four thousand five hundred'), 4500);
  assert.ok(CASES.length + 4 >= 30);
});

test('O-SLIP-02: a missing field is asked for alone; the answer fills only that field', () => {
  const a = parseSlip('Janaki two thousand');
  assert.deepEqual(a.missing, ['kind', 'mode']);
  assert.equal(a.ask, SLIP_QUESTIONS.kind);
  const b = parseSlip('loan', a, 'kind');
  assert.equal(b.kind, 'LOAN_REPAYMENT');
  assert.equal(b.ask, 'Cash, UPI or cheque?');
  const c = parseSlip('UPI', b, 'mode');
  assert.deepEqual(c.missing, []);
  assert.equal(c.name, 'janaki');
  assert.equal(c.amount, 2000, 'an answer to "Cash or UPI?" never changes the amount');
  assert.ok(parseSlip('Janaki loan 150000 cash').problems.includes('over_cap'), 'T-09 amount cap ₹1,00,000');
  assert.equal(slipReadBack({ kind: 'LOAN_REPAYMENT', amount: 4500, mode: 'cash' }, 'Janaki (B2001)'), 'Janaki (B2001), loan repayment, ₹4,500, cash. Is that right?');
});

test('T-14 day book: append-only, edits make versions, void needs a reason, nothing is deleted; cash tally', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-db-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const book = createDayBook({ dataDir: dir, now: () => new Date('2026-12-12T05:00:00Z') });
  const e1 = book.add({ memberId: 'B2001', memberName: 'Janaki', kind: 'LOAN_REPAYMENT', amount: 4500, mode: 'cash' }, 'Bindu · Clerk');
  const e2 = book.add({ memberId: 'B2002', memberName: 'Ramya', kind: 'SAVINGS_DEPOSIT', amount: 500, mode: 'upi' }, 'Bindu · Clerk');
  assert.equal(e1.id, 'D-20261212-001');
  assert.equal(e1.status, 'draft');
  assert.throws(() => book.add({ memberId: 'B2001', kind: 'LOAN_REPAYMENT', amount: 100001, mode: 'cash' }, 'x'), /1,00,000/);
  const lines = () => readFileSync(join(dir, 'daybook.jsonl'), 'utf8').trim().split('\n').length;
  const n0 = lines();
  const v2 = book.edit(e1.id, { amount: 4000 }, 'Bindu · Clerk');
  assert.equal(v2.v, 2);
  assert.equal(v2.amount, 4000);
  assert.equal(lines(), n0 + 1, 'an edit appends, never rewrites');
  assert.throws(() => book.void(e2.id, '  ', 'x'), /reason/);
  const vd = book.void(e2.id, 'entered twice', 'Bindu · Clerk');
  assert.equal(vd.status, 'void');
  const day = book.day('2026-12-12');
  assert.equal(day.entries.length, 2, 'the void entry is still there');
  assert.equal(day.total, 4000, 'void does not count');
  assert.ok(readFileSync(join(dir, 'daybook.jsonl'), 'utf8').includes('"amount":4500'), 'the first version is kept');
  book.check(e1.id, 'Bindu · Clerk');
  const ap = book.approveDay({ counted: 3900, date: '2026-12-12' }, 'Mercy · Secretary', () => 0);
  assert.equal(ap.approved, 1);
  assert.deepEqual({ recorded: ap.tally.recorded, counted: ap.tally.counted }, { recorded: 4000, counted: 3900 });
  assert.throws(() => book.edit(e1.id, { amount: 1 }, 'x'), /void it/i, 'an approved entry is not edited');
  assert.equal(nextBusinessDay('2026-12-12'), '2026-12-14', 'Saturday -> Monday (Sunday is a holiday)');
});

test('O-DAYBOOK-03 / T-13 match: in books (with receipt no.) or flagged after the next business day', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-dbm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let clock = new Date('2026-12-10T05:00:00Z'); // Thursday
  const book = createDayBook({ dataDir: dir, now: () => clock });
  const a = book.add({ memberId: 'B2001', memberName: 'Janaki', kind: 'LOAN_REPAYMENT', amount: 4500, mode: 'cash' }, 'b');
  const b = book.add({ memberId: 'B2002', memberName: 'Ramya', kind: 'LOAN_REPAYMENT', amount: 2500, mode: 'cash' }, 'b');
  const c = book.add({ memberId: 'B2003', memberName: 'Sumathi', kind: 'SAVINGS_DEPOSIT', amount: 500, mode: 'cash' }, 'b');
  for (const e of [a, b, c]) book.check(e.id, 'b');
  book.approveDay({ counted: 7500 }, 'Mercy · Secretary', () => 1000);
  const books = {
    B2001: { savings: 0, lastTxns: [{ date: '2026-12-10', kind: 'CR', amount: 4500, narration: 'EMI recd at counter R-000123' }] },
    B2002: { savings: 0, lastTxns: [] },
    B2003: { savings: 1500, lastTxns: [] },
  };
  const first = book.match((id) => books[id]);
  assert.deepEqual(first.map((e) => [e.id, e.receiptNo]).sort(), [[a.id, 'R-000123'], [c.id, null]].sort());
  assert.equal(book.match((id) => books[id]).length, 0, 'a books row is matched once');
  clock = new Date('2026-12-11T05:00:00Z'); // next business day: not flagged yet
  book.match((id) => books[id]);
  assert.equal(book.day('2026-12-10').entries.find((e) => e.id === b.id).status, 'approved');
  clock = new Date('2026-12-12T05:00:00Z');
  book.match((id) => books[id]);
  assert.equal(book.day('2026-12-10').entries.find((e) => e.id === b.id).status, 'flagged');
  assert.deepEqual(book.openFromEarlier('2026-12-12').map((e) => e.id), [b.id], "yesterday's flagged item shows on the day book");
  books.B2002.lastTxns.push({ date: '2026-12-12', kind: 'CR', amount: 2500, narration: 'late keying' });
  assert.equal(book.match((id) => books[id])[0].id, b.id, 'a flagged entry still matches when it is keyed later');
});

test('O-DAYBOOK-02: approval needs the SECRETARY staff PIN (a clerk PIN is refused)', async (t) => {
  const h = await startOfficeHarness({ now: () => new Date('2026-12-12T05:00:00Z') });
  t.after(h.cleanup);
  const sid = await h.signIn();
  const p = await h.api('/api/office/slip/parse', { text: 'Janaki, loan repayment, two thousand, cash' }, sid);
  assert.equal(p.body.slip.memberId, 'B2001');
  assert.equal(p.body.readBack, 'Janaki (B2001), loan repayment, ₹2,000, cash. Is that right?');
  const add = await h.api('/api/office/daybook/add', { memberId: 'B2001', memberName: 'Janaki', kind: 'LOAN_REPAYMENT', amount: 2000, mode: 'cash' }, sid);
  assert.equal(add.status, 200);
  await h.api('/api/office/daybook/check', { id: add.body.entry.id }, sid);
  assert.equal((await h.api('/api/office/daybook/approve', { counted: 2000, secretaryId: 'bindu', pin: '2580' }, sid)).status, 403);
  assert.equal((await h.api('/api/office/daybook/approve', { counted: 2000, secretaryId: 'mercy', pin: '0000' }, sid)).status, 403);
  const ok = await h.api('/api/office/daybook/approve', { counted: 2000, secretaryId: 'mercy', pin: '1470' }, sid);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.approved, 1);
  const rows = h.desk.audit.all();
  assert.ok(rows.some((r) => r.intent === 'O-SLIP-01' && r.amount === 2000), 'amounts only for posted slips');
  assert.ok(rows.filter((r) => r.intent.startsWith('MEMBER') || r.intent.endsWith('LIST')).every((r) => !('amount' in r)));
  assert.ok(!h.cloud.types().includes(MSG.RECEIPT_READY), 'nothing for the member before the books have it');
});

test('M-INBOX-02 end to end: after the match ONLY that member gets "your ₹N payment is in the books"; nothing else leaves the office', async (t) => {
  const exp = tempSocietyBExport();
  const TOKEN = 'test-token-b-office';
  const NOW = new Date('2026-12-12T05:00:00Z');
  const tenants = createTenantStore([{ societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: TOKEN }]);
  const cloud = createCloud({ tenants, log: quiet, env: {}, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const adapter = createCsvExportAdapter({ exportDir: exp.exportDir, copyDir: exp.copyDir, refreshMs: 0, log: quiet });
  const bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'B', token: TOKEN, tier: 'LITE', adapter, log: quiet });
  const dataDir = mkdtempSync(join(tmpdir(), 'sahakari-inbox-'));
  // spy on the bridge's cloud socket: every frame the bridge sends
  const sent = [];
  const realSend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) {
    sent.push(String(d));
    return realSend.call(this, d);
  };
  const desk = createOfficeDesk({ dataDir, getAdapter: () => adapter, now: () => NOW, notifyMember: (r) => bridge.receiptReady(r), matchEveryMs: 0 });
  t.after(async () => {
    WebSocket.prototype.send = realSend;
    desk.stop();
    bridge.stop();
    adapter.close();
    await cloud.close();
    exp.cleanup();
    rmSync(dataDir, { recursive: true, force: true });
  });
  await waitFor(() => cloud.hub.isOnline('B'));
  const sid = desk.staff.signIn('bindu', '2580').session;
  const add = await desk.handle('/api/office/daybook/add', { memberId: 'B2002', memberName: 'Ramya', kind: 'LOAN_REPAYMENT', amount: 2000, mode: 'cash' }, sid);
  await desk.handle('/api/office/daybook/check', { id: add.body.entry.id }, sid);
  await desk.handle('/api/office/daybook/approve', { counted: 2000, secretaryId: 'mercy', pin: '1470' }, sid);
  await desk.handle('/api/office/ask', { text: 'who is overdue' }, sid);
  await desk.handle('/api/office/daybook/day', {}, sid);
  const ramya = await loginAs(base, 'B', 'B2002');
  const janaki = await loginAs(base, 'B', 'B2001');
  const inbox = async (cookie) => (await (await fetch(`${base}/api/inbox`, { headers: { cookie } })).json()).items;
  assert.equal((await inbox(ramya)).filter((i) => i.kind === 'receipt').length, 0, 'not before the books have it');
  // the clerk keys it into the accounts software; the bridge reads the books again
  createCsvClerk(exp.exportDir).recordRepayment('B2002', 2000);
  adapter.refresh();
  await desk.handle('/api/office/daybook/day', {}, sid);
  await waitFor(async () => (await inbox(ramya)).some((i) => i.kind === 'receipt'));
  const msg = (await inbox(ramya)).find((i) => i.kind === 'receipt');
  assert.match(msg.textEn, /^Ramya, your ₹2,000 payment is in the society's books\./);
  assert.match(msg.textLocal, /^രമ്യ, /);
  assert.equal((await inbox(janaki)).filter((i) => i.kind === 'receipt').length, 0, 'never to the relative on the same phone');
  const types = sent.map((f) => JSON.parse(f).type);
  assert.deepEqual([...new Set(types)].sort(), ['hello', 'receipt_ready', 'status'].sort(), `only these left the office: ${[...new Set(types)]}`);
  const rr = sent.map((f) => JSON.parse(f)).filter((m) => m.type === 'receipt_ready');
  assert.equal(rr.length, 1);
  assert.deepEqual(Object.keys(rr[0]).sort(), ['amount', 'memberId', 'receiptNo', 'type']);
  for (const f of sent) assert.ok(!/OVERDUE|D-2026|Mercy|Bindu|daybook/.test(f), `no office data on the socket: ${f}`);
  // the cloud audit row for it has no amount
  const row = cloud.audit.all().find((r) => r.intent === 'RECEIPT');
  assert.ok(row && !JSON.stringify(row).includes('2000'));
});

test('M-INBOX-02 cloud side: only { memberId, amount, receiptNo } is accepted; text is first name + amount + receipt no.', () => {
  assert.deepEqual(cleanReceiptReady({ type: 'receipt_ready', memberId: 'B2001', amount: 4500, receiptNo: 'R-010482', name: 'x', balance: 9 }), { memberId: 'B2001', amount: 4500, receiptNo: 'R-010482' });
  assert.equal(cleanReceiptReady({ memberId: 'B2001', amount: 4500, receiptNo: '<script>' }), null);
  assert.equal(cleanReceiptReady({ memberId: 'B2001', amount: 999999 }), null);
  const r = receiptText({ lang: 'ml', member: { nameMl: 'ജാനകി അമ്മ', nameEn: 'Janaki Amma' }, amount: 4500, receiptNo: 'R-010482' });
  assert.equal(r.textEn, "Janaki, your ₹4,500 payment is in the society's books. Receipt R-010482 is ready at the office.");
  assert.match(r.text, /^ജാനകി, .*4,500.*R-010482/);
});

test('H2 O-CASH-01: count the cash by voice on the desk (local, saves nothing)', async (t) => {
  const h = await startOfficeHarness({ now: () => new Date('2026-12-12T05:00:00Z') });
  t.after(h.cleanup);
  const sid = await h.signIn();
  const add = await h.api('/api/office/daybook/add', { memberId: 'B2001', memberName: 'Janaki', kind: 'LOAN_REPAYMENT', amount: 2000, mode: 'cash' }, sid);
  assert.equal(add.status, 200);
  let r = await h.api('/api/office/cash/parse', { text: 'അഞ്ഞൂറിന്റെ മൂന്ന്' }, sid);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.rows, { 500: 3 });
  assert.equal(r.body.recorded, 2000);
  assert.equal(r.body.verdict.text, 'Short by ₹500.');
  r = await h.api('/api/office/cash/parse', { text: 'hundred times 5', rows: r.body.rows }, sid);
  assert.deepEqual(r.body.rows, { 500: 3, 100: 5 });
  assert.equal(r.body.total, 2000);
  assert.equal(r.body.readBack, '500 times 3, 100 times 5. Total ₹2,000. Matches the day book.');
  assert.deepEqual(r.body.last, ['100']);
  r = await h.api('/api/office/cash/parse', { text: 'clear', rows: r.body.rows }, sid);
  assert.deepEqual(r.body.rows, {});
  const junk = await h.api('/api/office/cash/parse', { text: '500 times 1', rows: { 500: -4, 999: 3, coins: 'x' } }, sid);
  assert.deepEqual(junk.body.rows, { 500: 1 }, 'rows from the page are re-checked');
  assert.equal((await h.api('/api/office/daybook/day', {}, sid)).body.tally, null, 'counting saves nothing');
});
