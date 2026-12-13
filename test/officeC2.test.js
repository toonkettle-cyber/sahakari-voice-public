// C2 — Office product architecture (ADR-04, B3, T-07, O-LOGIN-01): a second, separate allowlist
// OFFICE_QUERY_TYPES served LOCALLY by the bridge; QUERY_TYPES does not grow; office queries are never
// answerable for the cloud; nothing from the office desk goes over the cloud socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUERY_TYPES, MSG } from '../shared/protocol.js';
import { OFFICE_QUERY_TYPES, validateOfficeQuery, isOfficeQueryType } from '../shared/officeProtocol.js';
import { handleQuery } from '../bridge/handler.js';
import { createStaffStore, LOCK_MS, IDLE_MS } from '../bridge/office/staff.js';
import { createOfficeReader, nameMatches } from '../bridge/office/reader.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { createLocalLog } from '../bridge/office/localLog.js';
import { tempSeededDb } from './helpers.js';
import { startOfficeHarness, raw } from './officeHarness.js';

test('C2 ADR-04: OFFICE_QUERY_TYPES is the one approved list, frozen; QUERY_TYPES does not grow', () => {
  assert.deepEqual([...OFFICE_QUERY_TYPES], ['MEMBER_LOOKUP', 'MEMBER_SUMMARY', 'COLLECTIONS_TODAY', 'OVERDUE_LIST', 'DUES_NEXT_DAYS', 'MEMBER_LAST_TXNS']);
  assert.ok(Object.isFrozen(OFFICE_QUERY_TYPES));
  assert.deepEqual([...QUERY_TYPES], ['GET_SAVINGS', 'GET_LOAN', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS']);
  for (const t of OFFICE_QUERY_TYPES) assert.ok(!QUERY_TYPES.includes(t));
  // no message type carries office queries over the cloud link
  assert.ok(!Object.values(MSG).some((m) => /office/i.test(m)));
});

test('C2: the office validator rejects anything not on its list, and free-form input', () => {
  assert.equal(validateOfficeQuery({ type: 'GET_LOAN', memberId: 'B2001' }), null);
  assert.equal(validateOfficeQuery({ type: 'ALL_MEMBERS' }), null);
  assert.equal(validateOfficeQuery({ type: 'MEMBER_SUMMARY', memberId: "B2001' OR 1=1" }), null);
  assert.equal(validateOfficeQuery({ type: 'MEMBER_LOOKUP', name: 'x; DROP TABLE MEMBER_MST' }), null);
  assert.equal(validateOfficeQuery({ type: 'DUES_NEXT_DAYS', days: 365 }), null);
  assert.deepEqual(validateOfficeQuery({ type: 'DUES_NEXT_DAYS' }), { type: 'DUES_NEXT_DAYS', days: 10 });
  assert.deepEqual(validateOfficeQuery({ type: 'MEMBER_SUMMARY', memberId: 'B2002', sql: 'SELECT 1' }), { type: 'MEMBER_SUMMARY', memberId: 'B2002' });
  assert.ok(isOfficeQueryType('OVERDUE_LIST') && !isOfficeQueryType('GET_SAVINGS'));
});

test('C2: the bridge cloud handler rejects every office query type (never answerable from the cloud)', () => {
  const adapter = { getSummary: () => { throw new Error('must not be read'); } };
  for (const t of OFFICE_QUERY_TYPES) {
    const r = handleQuery(adapter, { type: 'query', reqId: 'r1', queryType: t, memberId: 'B2001' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'OFFICE_QUERY_LOCAL_ONLY');
  }
});

test('C2: office reader on the SQL view (Society A) and name matching', (t) => {
  const db = tempSeededDb();
  const a = createSqlViewAdapter(db.path);
  t.after(() => {
    a.close();
    db.cleanup();
  });
  const r = createOfficeReader({ getAdapter: () => a, now: () => new Date('2026-12-15T06:00:00Z') });
  const found = r.run({ type: 'MEMBER_LOOKUP', name: 'Lakshmi' });
  assert.deepEqual(found.matches.map((m) => m.memberId), ['A1001']);
  assert.match(found.matches[0].phoneMasked, /^••••••\d{4}$/);
  assert.deepEqual(r.run({ type: 'MEMBER_LOOKUP', name: 'ലക്ഷ്മി' }).matches.map((m) => m.memberId), ['A1001']);
  assert.deepEqual(r.run({ type: 'MEMBER_LOOKUP', name: 'laxmi' }).matches.map((m) => m.memberId), ['A1001']);
  const s = r.run({ type: 'MEMBER_SUMMARY', memberId: 'A1001' });
  assert.equal(s.nameEn, 'Lakshmi');
  assert.ok(Number.isInteger(s.loanOutstanding));
  const dues = r.run({ type: 'DUES_NEXT_DAYS', days: 10 });
  assert.equal(dues.count, 10, 'every A member is due on 20 Dec');
  assert.equal(dues.total, dues.rows.reduce((x, y) => x + y.amount, 0));
  const overdue = createOfficeReader({ getAdapter: () => a, now: () => new Date('2026-12-22T06:00:00Z') }).run({ type: 'OVERDUE_LIST' });
  assert.equal(overdue.count, 10);
  assert.equal(overdue.rows[0].days, 2);
  assert.ok(nameMatches('Shantha', { memberId: 'A1006', name: 'ശാന്ത', nameEn: 'Shantha' }));
  assert.ok(nameMatches('santha', { memberId: 'A1006', name: 'ശാന്ത', nameEn: 'Shantha' }));
  assert.ok(!nameMatches('Sha', { memberId: 'A1006', name: 'ശാന്ത', nameEn: 'Shantha' }));
});

test('O-LOGIN-01: staff PINs are scrypt hashes; 3 failures lock for 5 minutes; idle lock after 5 minutes', (t) => {
  let clock = Date.parse('2026-12-12T10:00:00Z');
  const dir = join(process.env.TEMP || '/tmp', `sahakari-staff-${process.pid}-${Date.now()}`);
  const file = join(dir, 'office-staff.json');
  const s = createStaffStore({ file, now: () => clock });
  t.after(() => import('node:fs').then((fs) => fs.rmSync(dir, { recursive: true, force: true })));
  const text = readFileSync(file, 'utf8');
  assert.ok(!text.includes('2580') && !text.includes('1470'), 'no PIN in clear');
  assert.match(text, /"hash"/);
  assert.deepEqual(s.list().map((x) => x.label), ['Bindu · Clerk', 'Mercy · Secretary']);
  assert.equal(s.signIn('bindu', '0000').left, 2);
  assert.equal(s.signIn('bindu', '0000').left, 1);
  assert.equal(s.signIn('bindu', '0000').error, 'LOCKED');
  assert.equal(s.signIn('bindu', '2580').error, 'LOCKED', 'right PIN still refused while locked');
  assert.ok(s.signIn('mercy', '1470').ok, 'the lock is per staff member');
  clock += LOCK_MS + 1;
  const ok = s.signIn('bindu', '2580');
  assert.ok(ok.ok);
  assert.ok(s.session(ok.session));
  clock += IDLE_MS + 1;
  assert.equal(s.session(ok.session), null, 'idle lock');
});

test('local logs are append-only JSONL with 90-day retention', (t) => {
  let clock = new Date('2026-09-01T00:00:00Z');
  const dir = join(process.env.TEMP || '/tmp', `sahakari-log-${process.pid}-${Date.now()}`);
  t.after(() => import('node:fs').then((fs) => fs.rmSync(dir, { recursive: true, force: true })));
  const log = createLocalLog(join(dir, 'x.jsonl'), { now: () => clock });
  log.append({ intent: 'old' });
  clock = new Date('2026-12-12T00:00:00Z');
  log.append({ intent: 'new' });
  assert.deepEqual(log.all().map((r) => r.intent), ['new']);
});

test('C2 T-07: the Office desk refuses a foreign Host header; needs a staff session; queries stay off the cloud socket', async (t) => {
  const h = await startOfficeHarness();
  t.after(h.cleanup);
  const { port } = h;
  // foreign Host (DNS rebinding) is refused for the page and the API
  for (const path of ['/office', '/office/assets/x.js']) assert.equal((await raw(port, { path, headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await raw(port, { method: 'POST', path: '/api/office/staff', body: '{}', headers: { host: 'evil.example:7070', 'content-type': 'application/json' } })).status, 403);
  // without the console token: refused
  assert.equal((await h.api('/api/office/staff', {}, null, { 'x-console-token': 'nope' })).status, 403);
  // the page is served locally (when built)
  const page = await raw(port, { path: '/office', headers: { host: `127.0.0.1:${port}` } });
  assert.ok([200, 503].includes(page.status));
  // a query needs a session
  assert.equal((await h.api('/api/office/query', { type: 'OVERDUE_LIST' })).status, 401);
  const staff = (await h.api('/api/office/staff')).body.staff;
  assert.deepEqual(staff.map((s) => s.label), ['Bindu · Clerk', 'Mercy · Secretary']);
  assert.equal((await h.api('/api/office/signin', { id: 'bindu', pin: '9999' })).status, 401);
  const sid = await h.signIn();
  assert.ok(sid);
  const before = h.cloud.frames.length;
  for (const q of [{ type: 'MEMBER_LOOKUP', name: 'Janaki' }, { type: 'MEMBER_SUMMARY', memberId: 'B2001' }, { type: 'COLLECTIONS_TODAY' }, { type: 'OVERDUE_LIST' }, { type: 'DUES_NEXT_DAYS', days: 10 }, { type: 'MEMBER_LAST_TXNS', memberId: 'B2002' }]) {
    const r = await h.api('/api/office/query', q, sid);
    assert.equal(r.status, 200, `${q.type}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.result.type, q.type);
  }
  assert.equal((await h.api('/api/office/query', { type: 'GET_LOAN', memberId: 'B2001' }, sid)).status, 400, 'member query types are not office queries');
  await new Promise((r) => setTimeout(r, 100));
  const after = h.cloud.frames.slice(before);
  assert.deepEqual(after, [], `nothing went over the cloud socket: ${after.join(' | ')}`);
  for (const f of h.cloud.frames) assert.ok(!/Janaki|ജാനകി|OVERDUE|MEMBER_LOOKUP/.test(f));
  // local audit holds staff + intent + outcome, no amounts
  const rows = h.desk.audit.all();
  assert.ok(rows.some((r) => r.intent === 'OVERDUE_LIST' && r.staff === 'Bindu · Clerk' && r.outcome === 'ok'));
  assert.ok(existsSync(join(h.dataDir, 'office-audit.jsonl')));
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ['intent', 'outcome', 'staff', 'ts']);
});
