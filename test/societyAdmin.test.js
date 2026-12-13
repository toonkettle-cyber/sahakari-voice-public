// G2 / S-A1: the society admin is the client view. No demo levers in it; its overview holds no
// names, phones or amounts; mode is two plain-language choices through the existing mode path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { plainQuestion, societyOverview } from '../cloud/admin.js';
import { quiet, NO_LIMITS } from './helpers.js';

const src = readFileSync(new URL('../web/src/Admin.jsx', import.meta.url), 'utf8');

test('S-A1 has Overview, Notices, Members & phones, Settings and plain-language mode choices', () => {
  for (const s of ['Overview', 'Notices', 'Members & phones', 'Settings', 'SERVICE HEALTH', 'Recent member questions', 'No names or amounts are kept', 'Keep answering from saved figures', 'Only answer live', 'Office hours', 'Due reminders', 'Languages']) assert.ok(src.includes(s), s);
});

test('T-15: no demo levers on the society admin (they are in the operator console)', () => {
  const code = src.replace(/^\s*\/\/.*$/gm, ''); // comments may say where the levers went
  for (const s of ['/sim', '/reset', 'pairing', 'Pairing', 'drill', 'Drill', 'Suggested demo', 'repayment', 'Reset demo', 'serverPower:', '/operator', 'enroll']) assert.ok(!code.includes(s), s);
});

test('recent questions in plain words: channel, topic, source only', () => {
  const r = plainQuestion({ ts: '2026-12-14T06:12:00Z', societyId: 'B', memberId: 'B2001', phone: '9847000000', channel: 'ivr', intent: 'GET_NEXT_DUE', source: 'live', latencyMs: 9, outcome: 'OK' });
  assert.deepEqual(r, { ts: '2026-12-14T06:12:00Z', channel: 'Missed call', asked: 'Next due date', from: 'Live records' });
  assert.equal(plainQuestion({ channel: 'app', intent: 'OUT_OF_SCOPE', source: 'none', outcome: 'OUT_OF_SCOPE' }).from, 'Explained: not possible by voice');
  assert.equal(plainQuestion({ channel: 'app', intent: 'GET_LOAN', source: 'cache', outcome: 'OK' }).from, 'Saved figures');
  assert.equal(plainQuestion({ channel: 'app', intent: 'GET_LOAN', source: 'snapshot', outcome: 'OK' }).from, "Today's close");
});

test('overview counts: helped today by channel, visits avoided, notices heard this week', () => {
  const now = Date.parse('2026-12-14T08:00:00Z');
  const rows = [
    { ts: '2026-12-10T05:00:00Z', societyId: 'A', channel: 'app', intent: 'GET_LOAN', source: 'live', outcome: 'OK' },
    { ts: '2026-12-14T05:00:00Z', societyId: 'A', channel: 'app', intent: 'GET_LOAN', source: 'live', outcome: 'OK' },
    { ts: '2026-12-14T05:01:00Z', societyId: 'A', channel: 'ivr', intent: 'GET_SAVINGS', source: 'live', outcome: 'OK' },
    { ts: '2026-12-14T05:02:00Z', societyId: 'A', channel: 'app', intent: 'UNKNOWN', source: 'none', outcome: 'LOW_CONFIDENCE' },
    { ts: '2026-12-13T05:00:00Z', societyId: 'A', channel: 'notice', intent: 'NOTICE', source: 'none', outcome: 'HEARD' },
    { ts: '2026-12-14T05:00:00Z', societyId: 'B', channel: 'app', intent: 'GET_LOAN', source: 'live', outcome: 'OK' },
  ];
  const o = societyOverview(rows, 'A', now);
  assert.deepEqual(o.today, { answered: 2, app: 1, ivr: 1, asked: 3 });
  assert.equal(o.visitsAvoided, 3);
  assert.equal(o.noticesHeardWeek, 1);
  assert.equal(o.recent.length, 4);
  assert.equal(o.recent[0].asked, 'Not understood');
});

test('GET /api/admin/societies/:id/overview: no member ids, phones or amounts', async (t) => {
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: 'tok-aaaaaaaa' }]);
  const cloud = createCloud({ tenants, log: quiet, cacheKey: 'k', env: {}, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  t.after(() => cloud.close());
  cloud.audit.add({ societyId: 'A', memberId: 'A1001', phone: '9847012345', channel: 'app', intent: 'GET_LOAN', source: 'offline', latencyMs: 3, outcome: 'OFFLINE' });
  const r = await fetch(`http://127.0.0.1:${port}/api/admin/societies/A/overview`);
  assert.equal(r.status, 200);
  const text = await r.text();
  const o = JSON.parse(text);
  assert.equal(o.society.mode, 'STRICT');
  assert.equal(o.recent[0].from, 'Office hours message');
  assert.ok(!/A1001|9847012345|memberId|"phone"/.test(text), text);
});
