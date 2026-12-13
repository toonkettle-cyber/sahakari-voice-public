import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnswerQuery, AnswerInputError } from '../cloud/answerQuery.js';
import { createAuditLog } from '../cloud/audit.js';
import { defaultTenants } from '../cloud/tenants.js';
import { HubError } from '../cloud/bridgeHub.js';

const summary = {
  memberId: 'A1001', name: 'ലക്ഷ്മി', phone: '9847012041', savings: 18500, loanOutstanding: 50000,
  emi: 2500, nextDue: '2026-12-10', rate: 10.5, asOf: '2026-11-27T10:00:00.000Z',
  lastTxns: [{ date: '2026-11-10', kind: 'CR', amount: 2500, narration: 'EMI RECEIVED' }],
};
const fakeHub = (impl) => ({ request: async (...a) => ({ summary: await impl(...a), source: 'live' }) });
const setup = (impl) => {
  const audit = createAuditLog();
  return { audit, answerQuery: createAnswerQuery({ hub: fakeHub(impl), tenants: defaultTenants({}), audit }) };
};

test('GET_LOAN renders Malayalam + English from live numbers', async () => {
  const { answerQuery } = setup(async () => summary);
  const a = await answerQuery({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(a.textMl, 'ലക്ഷ്മി, നിങ്ങളുടെ ലോണിൽ ഇനി 50,000 രൂപ അടയ്ക്കാനുണ്ട്. മാസ അടവ് 2,500 രൂപ.');
  assert.match(a.textEn, /₹50,000/);
  // B9.4: next due + rate feed the loan-journey card (instalment counts only when the society has them)
  assert.deepEqual(a.numbers, { loanOutstanding: 50000, emi: 2500, nextDue: '2026-12-10', rate: 10.5 });
  assert.equal(a.source, 'live');
  assert.equal(a.asOf, summary.asOf);
});

test('every allowlisted intent renders with no leftover placeholders', async () => {
  const { answerQuery } = setup(async () => summary);
  for (const intent of ['GET_SAVINGS', 'GET_LOAN', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS']) {
    const a = await answerQuery({ societyId: 'A', memberId: 'A1001', intent, channel: 'ivr' });
    assert.doesNotMatch(a.textMl + a.textEn, /\{\w+\}/, intent);
  }
});

test('bridge offline -> office-hours message, source offline', async () => {
  const { answerQuery } = setup(async () => { throw new HubError('OFFLINE'); });
  const a = await answerQuery({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(a.source, 'offline');
  assert.match(a.textMl, /10 മുതൽ വൈകിട്ട് 5/);
  assert.deepEqual(a.numbers, {});
});

test('rejects bad intent / channel / memberId before touching the bridge', async () => {
  let calls = 0;
  const { answerQuery } = setup(async () => { calls++; return summary; });
  const base = { societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' };
  for (const bad of [{ intent: 'RUN_SQL' }, { channel: 'sms' }, { memberId: "x' OR 1" }]) {
    await assert.rejects(answerQuery({ ...base, ...bad }), AnswerInputError);
  }
  assert.equal(calls, 0);
});

test('audit row has the brief fields and no balances', async () => {
  const { answerQuery, audit } = setup(async () => summary);
  await answerQuery({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  const [row] = audit.all();
  assert.deepEqual(Object.keys(row).sort(), ['channel', 'intent', 'latencyMs', 'memberId', 'outcome', 'phone', 'societyId', 'source', 'ts'].sort());
  assert.equal(row.channel, 'app');
  assert.equal(row.source, 'live');
  const s = JSON.stringify(row);
  for (const n of ['50000', '18500', '2500']) assert.ok(!s.includes(n), `audit leaks ${n}`);
});
