// Step A end to end: one logged-in session, several turns: loan -> follow-up due date -> "ethra?" -> END.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from '../cloud/app.js';
import { createSessionStore } from '../cloud/sessions.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

let cloud, base, db, adapter, bridge;
const TOKEN = 'test-token-a';

before(async () => {
  db = tempSeededDb();
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKEN }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1000, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createSqlViewAdapter(db.path);
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'A', token: TOKEN, tier: 'STANDARD', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('A'));
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  db?.cleanup();
});

const memberPost = memberClient(() => base);
const say = (transcript, memberId = 'A1001') => memberPost('/api/ask', { societyId: 'A', memberId, transcript });

test('3+ turns in one session: loan, follow-up due date, "ethra?" from context, then END', async () => {
  let r = await say('ലോണിൽ ഇനി എത്ര അടക്കണം?');
  assert.equal(r.status, 200);
  assert.equal(r.body.kind, 'answer');
  assert.equal(r.body.intent, 'GET_LOAN');
  assert.equal(r.body.source, 'live');

  r = await say('അത് എന്നാണ് അടക്കേണ്ടത്?');
  assert.equal(r.body.intent, 'GET_NEXT_DUE');
  assert.ok(r.body.numbers.nextDue);

  r = await say('ethra?');
  assert.equal(r.body.kind, 'answer', 'a bare "how much?" is answered from the conversation context');
  assert.equal(r.body.intent, 'GET_NEXT_DUE');
  assert.equal(r.body.viaContext, true);

  r = await say('മതി');
  assert.equal(r.body.kind, 'end');
  assert.equal(r.body.intent, 'END');
  assert.ok(r.body.textMl && r.body.textEn);

  r = await say('ethra?');
  assert.equal(r.body.kind, 'retry', 'after END the context starts over');
});

test('a compound question is answered in one reply and counts once per intent', async () => {
  const before = cloud.audit.all().length;
  const r = await say('loan balance-um adutha adavum', 'A1002');
  assert.equal(r.body.kind, 'answer');
  assert.deepEqual(r.body.intents, ['GET_LOAN', 'GET_NEXT_DUE']);
  assert.ok('loanOutstanding' in r.body.numbers && 'nextDue' in r.body.numbers);
  const rows = cloud.audit.all().slice(before);
  assert.deepEqual(rows.map((x) => x.intent), ['GET_LOAN', 'GET_NEXT_DUE']);
});

test('CAPABILITIES lists what she can ask; conversation state holds no balances', async () => {
  const r = await say('എന്തൊക്കെ ചോദിക്കാം?', 'A1003');
  assert.equal(r.body.kind, 'info');
  assert.equal(r.body.intent, 'CAPABILITIES');
  await say('loan ethra', 'A1003');
  const s = createSessionStore();
  const convo = s.get(s.create({ societyId: 'A', memberId: 'A1003', phone: '9000000000' })).convo;
  assert.deepEqual(Object.keys(convo).sort(), ['lastIntent', 'lastTopic', 'misses', 'startedAt', 'turns'], 'topic words and a miss count only');
});

// ---- Step B over HTTP ---------------------------------------------------------------------------
import { DatabaseSync } from 'node:sqlite';

test('what-if: "aayiram roopa kooduthal adachaal loan eppo theerum" for A1001 gives a sensible estimate', async () => {
  const r = await say('aayiram roopa kooduthal adachaal loan eppo theerum', 'A1004');
  assert.equal(r.body.kind, 'answer');
  assert.equal(r.body.intent, 'WHAT_IF_EXTRA');
  const w = r.body.numbers.whatIf;
  assert.equal(w.kind, 'RESULT');
  assert.equal(w.extra, 1000);
  assert.ok(w.newMonths <= w.baseMonths && w.monthsSaved >= 0);
  assert.match(r.body.textMl, /ഏകദേശ കണക്കാണ്/);
  assert.match(r.body.textEn, /estimate/);
  const [row] = cloud.audit.recent(1);
  assert.equal(row.intent, 'WHAT_IF_EXTRA');
  assert.ok(!('numbers' in row) && !JSON.stringify(row).includes('1000'), 'audit holds no amounts');
});

test('explain: after a clerk repayment, "എന്തുകൊണ്ട് കുറഞ്ഞു?" explains it from the ledger', async () => {
  const clerk = new DatabaseSync(db.path);
  clerk.prepare(`INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES ('A1005','JLG01005','30/11/2026','EMI RECEIVED',0,2500)`).run();
  clerk.close();
  const r = await say('എന്റെ ലോൺ ബാക്കി എന്തുകൊണ്ട് കുറഞ്ഞു?', 'A1005');
  assert.equal(r.body.intent, 'EXPLAIN_CHANGE');
  const e = r.body.numbers;
  assert.equal(e.kind, 'CR');
  assert.equal(e.amount, 2500);
  assert.equal(e.before, e.after + 2500);
  assert.match(r.body.textEn, /you paid ₹2,500/);
});
