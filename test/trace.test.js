// A1 (S-M11, S-P1): "How Sahakari answered" — the answer trace. Shape per stage, no balances in it,
// never in the audit log, off in production unless asked for, on in the public demo, and the IVR
// "Behind the call" panel gets the same stages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { startBridge } from '../bridge/bridge.js';
import { TRACE_STAGES, sourceName } from '../cloud/trace.js';
import { createIvrSession } from '../cloud/ivr/session.js';
import { demoIdentity } from '../cloud/identity.js';
import { tempSeededDb, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

const TOKEN = 'test-token-a';
const MONEY_KEYS = /"(savings|loanOutstanding|emi|rate|lastTxns|nextDue|amount|before|after|interestSaved)"\s*:/;

async function startCloud(env) {
  const db = tempSeededDb();
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKEN }]);
  const cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1000, rateLimits: { perMember: 50, perPhone: 80 }, env });
  const { port } = await cloud.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const adapter = createSqlViewAdapter(db.path);
  const bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'A', token: TOKEN, tier: 'STANDARD', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('A'));
  const post = memberClient(() => base);
  return {
    cloud,
    ask: (transcript, extra = {}, memberId = 'A1001') => post('/api/ask', { societyId: 'A', memberId, transcript, ...extra }),
    async stop() {
      bridge.stop();
      adapter.close();
      await cloud.close();
      db.cleanup();
    },
  };
}

let prod, demo;
before(async () => {
  prod = await startCloud({});
  demo = await startCloud({ DEMO_PUBLIC: '1' });
});
after(async () => {
  await prod?.stop();
  await demo?.stop();
});

function assertStageShape(st) {
  assert.ok(TRACE_STAGES.includes(st.stage), st.stage);
  for (const k of ['label', 'labelEn', 'detail', 'detailEn']) assert.equal(typeof st[k], 'string', `${st.stage}.${k}`);
  assert.ok(st.label && st.labelEn, `${st.stage} has labels`);
  assert.ok(Number.isInteger(st.ms) && st.ms >= 0, `${st.stage}.ms`);
}

/** Every ₹ amount in the trace must also be in the answer the member sees. */
function assertNoHiddenFigures(body) {
  const json = JSON.stringify(body.trace);
  assert.ok(!MONEY_KEYS.test(json), `no balance fields in the trace: ${json}`);
  const shown = `${body.textLocal} ${body.textEn}`;
  for (const m of json.match(/₹\s?[\d,]+/g) || []) assert.ok(shown.includes(m), `${m} is not in the answer`);
}

test('production: no trace unless the request asks for it', async () => {
  const r = await prod.ask('loan balance');
  assert.equal(r.body.kind, 'answer');
  assert.equal(r.body.trace, undefined);
  const r2 = await prod.ask('what can I ask', {});
  assert.equal(r2.body.trace, undefined);
});

test('trace: true -> heard, understood, checked, asked, source, composed, total — in order, with ms', async () => {
  const r = await prod.ask('loan balance', { trace: true, recLang: 'en-IN' });
  assert.equal(r.body.outcome, 'OK');
  const stages = r.body.trace.map((s) => s.stage);
  assert.deepEqual(stages, TRACE_STAGES);
  r.body.trace.forEach(assertStageShape);
  const by = Object.fromEntries(r.body.trace.map((s) => [s.stage, s]));
  assert.match(by.heard.detailEn, /“loan balance” \(English\)/);
  assert.match(by.understood.detailEn, /loan balance · confidence \d\.\d\d · keyword match, no AI/);
  assert.match(by.checked.detailEn, /Signed in with PIN · \d+ questions left this hour, \d+ for this phone/);
  assert.match(by.asked.detailEn, /GET_LOAN → the accounts database \(read-only view\) via Bridge Box \(STANDARD\) · bridge online · internet broadband/);
  assert.match(by.source.detailEn, /Read just now/);
  assert.match(by.composed.detailEn, /answers\.GET_LOAN/);
  assert.ok(by.heard.detail && by.heard.label !== by.heard.labelEn, 'Malayalam labels for a Malayalam society');
  assertNoHiddenFigures(r.body);
});

test('the trace holds no balances, for every intent, and is never written to the audit log', async () => {
  for (const q of ['savings ethra', 'next due date', 'interest rate', 'last transactions', 'why did my loan go down', 'if I pay 5000 extra when will my loan finish', 'loan balance and next due']) {
    const r = await prod.ask(q, { trace: true });
    assert.equal(r.body.kind, 'answer', q);
    assertNoHiddenFigures(r.body);
  }
  const rows = JSON.stringify(prod.cloud.audit.all());
  assert.ok(!/trace|detail|label/.test(rows), 'no trace in audit rows');
});

test('a follow-up says it came from the previous question; a compound question shows both parts', async () => {
  await prod.ask('loan ethra', { trace: true }, 'A1003');
  const r = await prod.ask('ethra?', { trace: true }, 'A1003');
  const u = r.body.trace.find((s) => s.stage === 'understood');
  assert.match(u.detailEn, /from the previous question/);
  const c = await prod.ask('loan balance and next due', { trace: true }, 'A1003');
  assert.match(c.body.trace.find((s) => s.stage === 'understood').detailEn, /two questions in one: loan balance \+ next instalment/);
  assert.equal(c.body.trace.filter((s) => s.stage === 'asked').length, 2);
});

test('non-answers (not understood) carry a short trace: heard, understood, total', async () => {
  const r = await prod.ask('blah blah', { trace: true });
  assert.equal(r.body.kind, 'retry');
  assert.deepEqual(r.body.trace.map((s) => s.stage), ['heard', 'understood', 'total']);
  assert.match(r.body.trace[0].detailEn, /\(typed\)/);
});

test('DEMO_PUBLIC=1: the trace comes without asking, and STRICT offline shows in it', async () => {
  const r = await demo.ask('loan balance');
  assert.deepEqual(r.body.trace.map((s) => s.stage), TRACE_STAGES);
  await waitFor(async () => (await fetch(`http://127.0.0.1:${demo.cloud.server.address().port}/api/admin/societies/A/sim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ internet: 'offline' }) })).ok);
  await waitFor(() => !demo.cloud.hub.isOnline('A'));
  const off = await demo.ask('loan balance');
  const by = Object.fromEntries(off.body.trace.map((s) => [s.stage, s]));
  assert.match(by.asked.detailEn, /bridge offline · internet none/);
  assert.match(by.source.detailEn, /Society system offline/);
});

test('source names: SocietyLedger on the office PC (LITE), CSV export, Bridge Box', () => {
  assert.equal(sourceName('en', { tier: 'LITE', ledgerUrl: 'http://x' }, {}), 'SocietyLedger on the office PC, via Bridge (LITE)');
  assert.equal(sourceName('en', { tier: 'LITE' }, { adapter: 'csv' }), 'the nightly export of the accounts software on the office PC, via Bridge (LITE)');
  assert.equal(sourceName('en', { tier: 'STANDARD' }, {}), 'the accounts database (read-only view) via Bridge Box (STANDARD)');
});

test('IVR "Behind the call": the last answer keeps the same trace when trace is on, none when off', async () => {
  const identity = demoIdentity();
  const pending = [];
  const timers = { setTimeout: (fn) => (pending.push(fn), pending.length), clearTimeout: () => {} };
  const answerQuery = async ({ trace }) => ({ outcome: 'OK', textLocal: 'x', textEn: 'x', source: 'live', ...(trace ? { trace: [{ stage: 'checked', label: 'a', labelEn: 'a', detail: '', detailEn: '', ms: 0 }] } : {}) });
  const society = { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', lang: 'ml' };
  for (const on of [true, false]) {
    pending.length = 0;
    const s = createIvrSession({ society, callerId: '9847056647', identity, answerQuery, timers, trace: on });
    await s.send({ type: 'MISSED_CALL' });
    pending.shift()();
    await s.send({ type: 'ANSWER' });
    for (const d of '8251') await s.send({ type: 'DTMF', digit: d });
    const v = await s.send({ type: 'DTMF', digit: '1' });
    assert.equal(v.state, 'answer');
    if (on) {
      assert.deepEqual(v.lastTrace.map((x) => x.stage), ['heard', 'understood', 'checked', 'total']);
      assert.match(v.lastTrace[0].detailEn, /Key 1 pressed/);
      assert.match(v.lastTrace[1].detailEn, /keypad menu/);
    } else assert.equal(v.lastTrace, undefined);
    s.dispose();
  }
});
