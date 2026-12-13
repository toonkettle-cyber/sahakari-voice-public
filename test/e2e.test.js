// End to end: real cloud (HTTP + WS hub) + real bridge + real seeded legacy DB.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createSqlViewAdapter } from '../bridge/adapters/sqlView.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSeededDb, waitFor, quiet, memberClient, NO_LIMITS } from './helpers.js';

let cloud, base, wsUrl, db, adapter, bridge;
const TOKEN = 'test-token-a';

before(async () => {
  db = tempSeededDb();
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKEN }]);
  cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 1000, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/bridge`;
  adapter = createSqlViewAdapter(db.path);
  bridge = startBridge({ cloudUrl: wsUrl, societyId: 'A', token: TOKEN, tier: 'STANDARD', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('A'), { timeoutMs: 10000 }); // 3 s flaked under full-suite load (13 Dec)
});

after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  db?.cleanup();
});

const memberPost = memberClient(() => base);
const ask = (body) => memberPost('/api/query', body);

test('main screen and societies list are served', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /സഹകാരി/);
  const list = await (await fetch(base + '/api/societies')).json();
  assert.equal(list[0].societyId, 'A');
  assert.equal(list[0].bridge.online, true);
  assert.equal(list[0].tier, 'STANDARD');
  assert.ok(!('tokenHash' in list[0]), 'token hash is never exposed');
});

test('GET_LOAN over HTTP -> cloud -> WS -> bridge -> legacy DB -> live Malayalam answer < 3s', async () => {
  const t0 = performance.now();
  const { status, body } = await ask({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  const ms = performance.now() - t0;
  assert.equal(status, 200);
  assert.equal(body.source, 'live');
  assert.equal(body.numbers.loanOutstanding, 50000);
  assert.match(body.textMl, /50,000 രൂപ/);
  assert.ok(ms < 3000, `took ${ms}ms`);
  const [row] = cloud.audit.recent(1);
  assert.equal(row.outcome, 'OK');
  assert.equal(row.channel, 'app');
});

test('answers are live: a clerk repayment written to the legacy DB changes the next answer', async () => {
  const clerk = new DatabaseSync(db.path);
  clerk.prepare(`INSERT INTO LOAN_LEDGER (MEM_NO, LN_ACNO, TXN_DT, NARRATION, DR_AMT, CR_AMT) VALUES ('A1001','JLG01001','27/11/2026','EMI RECEIVED',0,5000)`).run();
  clerk.close();
  const { body } = await ask({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(body.numbers.loanOutstanding, 45000);
  assert.match(body.textMl, /45,000 രൂപ/);
});

test('bad input is rejected with 400; unknown member gets a friendly answer', async () => {
  assert.equal((await ask({ societyId: 'A', memberId: 'A1001', intent: 'DROP TABLE' })).status, 400);
  // no session for an unknown member over HTTP; the core still answers politely
  assert.equal((await ask({ societyId: 'A', memberId: 'A9999', intent: 'GET_LOAN' })).status, 401);
  const r = await cloud.answerQuery({ societyId: 'A', memberId: 'A9999', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(r.outcome, 'MEMBER_NOT_FOUND');
});

const askText = (transcript) => memberPost('/api/ask', { societyId: 'A', memberId: 'A1001', transcript });

test('/ serves the member app (SPA); /test is off unless DEMO_TEST=1', async () => {
  const app = await fetch(base + '/');
  const html = await app.text();
  assert.match(html, /<div id="root">/);
  assert.match(html, /manifest\.webmanifest/);
  assert.equal(app.headers.get('cache-control'), 'no-cache');
  const hidden = await fetch(base + '/test', { headers: { accept: 'text/html' } });
  assert.equal(hidden.status, 404);
  assert.doesNotMatch(await hidden.text(), /Build step 1 test screen|<div id="root">/);
  // SPA fallback for future client routes, but never for /api
  assert.match(await (await fetch(base + '/some/route', { headers: { accept: 'text/html' } })).text(), /<div id="root">/);
  assert.equal((await fetch(base + '/api/nope')).status, 404);
});

test('DEMO_TEST=1 serves the step 1 test page at /test', async () => {
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: TOKEN }]);
  const dev = createCloud({ tenants, log: quiet, env: { DEMO_TEST: '1' } });
  const { port } = await dev.listen(0, '127.0.0.1');
  try {
    const res = await fetch(`http://127.0.0.1:${port}/test`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Build step 1 test screen/);
  } finally {
    await dev.close();
  }
});

test('PWA files are served with the right headers', async () => {
  const m = await fetch(base + '/manifest.webmanifest');
  assert.equal(m.status, 200);
  assert.match(m.headers.get('content-type'), /application\/manifest\+json/);
  assert.equal((await m.json()).short_name, 'Sahakari');
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
  assert.equal((await fetch(base + '/icons/icon-512.png')).headers.get('content-type'), 'image/png');
});

test('every /api response is marked no-store', async () => {
  for (const path of ['/api/health', '/api/societies']) {
    assert.equal((await fetch(base + path)).headers.get('cache-control'), 'no-store', path);
  }
  const { headers } = await askText('loan balance');
  assert.equal(headers.get('cache-control'), 'no-store');
});

test('/api/ask: spoken Malayalam -> keyword intent -> live loan answer', async () => {
  const { status, body } = await askText('ലോണിൽ ഇനി എത്ര അടക്കണം?');
  assert.equal(status, 200);
  assert.equal(body.kind, 'answer');
  assert.equal(body.intent, 'GET_LOAN');
  assert.equal(body.source, 'live');
  assert.equal(body.numbers.loanOutstanding, 45000); // after the clerk repayment test above
  assert.match(body.textMl, /45,000 രൂപ/);
  const [row] = cloud.audit.recent(1);
  assert.equal(row.channel, 'app');
  assert.equal(row.intent, 'GET_LOAN');
});

test('/api/ask: speech it cannot place asks again with 3 tappable examples; off-topic gets the boundary', async () => {
  const weather = await askText('ഇന്ന് മഴ പെയ്യുമോ');
  assert.equal(weather.body.kind, 'boundary', 'A3: off-topic is a calm boundary answer');
  assert.equal(cloud.audit.recent(1)[0].outcome, 'OUT_OF_SCOPE');
  const { body } = await askText('ഹലോ ഹലോ');
  assert.equal(body.kind, 'retry');
  assert.equal(body.textMl, 'ഒന്നുകൂടി പറയാമോ?');
  assert.equal(body.examples.length, 3);
  for (const ex of body.examples) assert.ok(ex.ml && ex.en);
  assert.equal(cloud.audit.recent(1)[0].outcome, 'LOW_CONFIDENCE');
});

test('/api/ask: a deposit is only acknowledged (demo), no money moves', async () => {
  const { body } = await askText('500 രൂപ അടയ്ക്കണം');
  assert.equal(body.kind, 'info');
  assert.equal(body.intent, 'DEPOSIT');
  assert.equal(body.amount, 500);
  assert.match(body.textEn, /No money has moved/);
});

test('/api/ask rejects bad input with 400', async () => {
  assert.equal((await askText('x'.repeat(301))).status, 400);
  assert.equal((await askText(42)).status, 400);
  assert.equal((await askText('   ')).status, 400);
});

test('a bridge with the wrong pairing token is refused', async () => {
  const states = [];
  const bad = startBridge({ cloudUrl: wsUrl, societyId: 'A', token: 'wrong', tier: 'STANDARD', adapter, log: quiet, minBackoffMs: 5000 });
  bad.onState((s) => states.push(s));
  await waitFor(() => states.includes('offline'));
  bad.stop();
  assert.ok(!states.includes('online'));
  // the genuine bridge is untouched
  assert.equal(cloud.hub.isOnline('A'), true);
});

test('bridge stops -> cloud answers with the offline message', async () => {
  bridge.stop();
  await waitFor(() => !cloud.hub.isOnline('A'));
  const { body } = await ask({ societyId: 'A', memberId: 'A1001', intent: 'GET_LOAN', channel: 'app' });
  assert.equal(body.source, 'offline');
  assert.match(body.textEn, /offline/);
});
