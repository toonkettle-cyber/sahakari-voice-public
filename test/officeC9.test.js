// C9 — What left the office (S-O10, O-OUT-01): outbound.jsonl gets exactly one row per RESULT the bridge
// sends to the cloud (written in the same code path, spy test), with no amount and no name; office queries
// never appear; the page is refused with a foreign Host header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { OFFICE_QUERY_TYPES } from '../shared/officeProtocol.js';
import { QUERY_TYPES } from '../shared/protocol.js';
import { countFields } from '../bridge/bridge.js';
import { createLocalLog } from '../bridge/office/localLog.js';
import { startOfficeHarness, raw } from './officeHarness.js';
import { waitFor } from './helpers.js';

test('C9 O-OUT-01: a GET_LOAN round trip appends exactly one row with no amount; office queries never appear', async (t) => {
  let out;
  const h = await startOfficeHarness({
    extraDeskOpts: {
      bridgeOpts: { onSent: (row) => out.append(row) },
    },
  });
  t.after(h.cleanup);
  out = createLocalLog(join(h.dataDir, 'outbound.jsonl'));
  const sid = await h.signIn();
  // office questions first: nothing may be written
  for (const text of ['who is overdue', "Janaki's loan balance", "today's collection"]) await h.api('/api/office/ask', { text }, sid);
  assert.ok(!existsSync(join(h.dataDir, 'outbound.jsonl')) || readFileSync(join(h.dataDir, 'outbound.jsonl'), 'utf8') === '');
  // the cloud asks one member question
  const before = h.cloud.frames.length;
  h.cloud.sendToBridge({ type: 'query', reqId: 'q1', queryType: 'GET_LOAN', memberId: 'B2002' });
  await waitFor(() => h.cloud.frames.slice(before).some((f) => JSON.parse(f).type === 'result'));
  const sentResult = JSON.parse(h.cloud.frames.slice(before).find((f) => JSON.parse(f).type === 'result'));
  const rows = out.all();
  assert.equal(rows.length, 1, 'exactly one row per RESULT');
  const r = rows[0];
  assert.deepEqual(Object.keys(r).sort(), ['fields', 'kind', 'memberMasked', 'queryType', 'source', 'ts']);
  assert.equal(r.memberMasked, '••2002');
  assert.equal(r.queryType, 'GET_LOAN');
  assert.equal(r.source, 'live');
  assert.equal(r.fields, countFields(sentResult.summary));
  const text = JSON.stringify(r);
  for (const v of [sentResult.summary.loanOutstanding, sentResult.summary.savings]) assert.ok(!text.includes(String(v)), 'no amount');
  assert.ok(!/രമ്യ|Ramya/.test(text), 'no name');
  // a refused office query on the cloud link writes nothing either
  h.cloud.sendToBridge({ type: 'query', reqId: 'q2', queryType: 'OVERDUE_LIST', memberId: 'B2002' });
  await waitFor(() => h.cloud.frames.some((f) => JSON.parse(f).reqId === 'q2'));
  assert.equal(out.all().length, 1);
  for (const row of out.all()) assert.ok(QUERY_TYPES.includes(row.queryType) && !OFFICE_QUERY_TYPES.includes(row.queryType));
  // the page shows it
  const page = await h.api('/api/office/out', {}, sid);
  assert.equal(page.status, 200);
  assert.equal(page.body.counters.answers, 1);
  assert.equal(page.body.counters.lists, 0);
  assert.equal(page.body.counters.ledgers, 0);
  assert.equal(page.body.latest.length, 1);
  assert.match(page.body.why.lists, /no message type/);
});

test('C9: /office/out is refused with a foreign Host header and needs a staff session', async (t) => {
  const h = await startOfficeHarness({ withBridge: false });
  t.after(h.cleanup);
  assert.equal((await raw(h.port, { path: '/office/out', headers: { host: 'sahakari.evil.example' } })).status, 403);
  assert.equal((await raw(h.port, { method: 'POST', path: '/api/office/out', body: '{}', headers: { host: '192.168.1.5:7070', 'content-type': 'application/json' } })).status, 403);
  assert.equal((await h.api('/api/office/out', {})).status, 401);
});

test('C9 countFields counts numbers and dates, never reads names', () => {
  assert.equal(countFields({ name: 'x', savings: 1, loanOutstanding: 2, emi: 3, rate: 10, nextDue: '2026-12-10', lastTxns: [{ date: '2026-12-01', amount: 5, kind: 'CR' }] }), 7);
  assert.equal(countFields(null), 0);
});
