// L2 L3 L4 L6 — the outbound gate, the guarded AI intent fallback and guarded speech out.
// Every provider is MOCKED: no test touches the network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { LANG } from '../cloud/lang.js';
import { createOutbound, createOutboundLog, aiStatus, guardTtsMode, SARVAM_CHAT_URL, SUBQ_URL, SUBQ_MODEL, SARVAM_BASE, SARVAM_LLM_MODEL } from '../cloud/outbound.js';
import { detectIntents, validateModelReply, wantsModel, HIGH_CONFIDENCE, MODEL_INTENTS } from '../cloud/intent.js';
import { keywordIntent } from '@sahakari/shared/intent';
import { loginAs, postJson, seedMember } from './helpers.js';

const SARVAM_KEY = 'sk_sarvam-SECRET-never-anywhere-1234';
const SUBQ_KEY = 'subq-SECRET-backup-never-anywhere-5678';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LAKSHMI = seedMember('A', 'A1001');

const TENANTS = () =>
  createTenantStore([
    { societyId: 'A', nameMl: 'നിള വനിതാ സഹകരണ സംഘം', nameEn: 'Nila Vanitha Co-operative Society', tier: 'STANDARD', mode: 'STRICT', pairingToken: 'tok-a', lang: 'ml' },
  ]);

/** Mock AI providers. behaviour per host: ok | hang | fail | bad | redirect. reply: the model's JSON text. */
function mockAi() {
  const m = { calls: [], sarvam: 'ok', subq: 'ok', reply: '{"intent":"GET_SAVINGS","amount":null,"confidence":0.9}' };
  m.fetch = async (url, init) => {
    const call = { url, headers: init.headers, redirect: init.redirect, raw: init.body };
    try {
      call.json = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    } catch {
      call.json = null;
    }
    m.calls.push(call);
    if (url.endsWith('/text-to-speech')) return Response.json({ request_id: 't', audios: [Buffer.from('ID3-fake').toString('base64')] });
    if (url.endsWith('/speech-to-text')) return Response.json({ request_id: 's', transcript: 'ലോൺ എത്ര', language_code: 'ml-IN' });
    const mode = url === SUBQ_URL ? m.subq : m.sarvam;
    if (mode === 'hang') return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason ?? Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    if (mode === 'fail') return new Response('{"error":"boom"}', { status: 500 });
    if (mode === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://evil.test/' } });
    if (mode === 'bad') return Response.json({ nope: true });
    return Response.json({ choices: [{ message: { content: typeof m.reply === 'function' ? m.reply(call) : m.reply } }] });
  };
  m.chat = () => m.calls.filter((c) => c.url === SARVAM_CHAT_URL || c.url === SUBQ_URL);
  return m;
}

const logs = [];
const servers = [];
async function start(env, ai = mockAi(), extra = {}) {
  const cloud = createCloud({ tenants: TENANTS(), log: (l) => logs.push(String(l)), env, speechFetch: ai.fetch, speechTimeoutMs: 200, ...extra });
  const { port } = await cloud.listen(0, '127.0.0.1');
  servers.push(cloud);
  const base = `http://127.0.0.1:${port}`;
  const cookie = await loginAs(base, 'A', 'A1001');
  const ask = async (transcript) => postJson(base, '/api/ask', { transcript, trace: true }, cookie);
  return { cloud, base, ai, cookie, ask };
}
after(async () => {
  for (const c of servers) await c.close();
});

const AI_ENV = { LLM_PROVIDER: 'sarvam', LLM_API_KEY: SARVAM_KEY, SUBQ_API_KEY: SUBQ_KEY };
// Words the keyword tables cannot place: only a model could.
const OFF_SCRIPT = 'എന്റെ കയ്യിൽ സംഘത്തിൽ എത്ര കാശ് കിടപ്പുണ്ട്';
const understood = (r) => r.body.trace.find((s) => s.stage === 'understood').detailEn;
const noSecrets = (s) => {
  for (const k of [SARVAM_KEY, SUBQ_KEY]) assert.ok(!String(s).includes(k), 'a key leaked');
};

test('L5: AI status line; no key -> keywords only; placeholder keys are not keys; GUARD_TTS default', () => {
  assert.equal(aiStatus({}).label, 'AI: keywords only (key not set)');
  assert.equal(aiStatus({ LLM_API_KEY: 'your-llm-api-key-here' }).label, 'AI: keywords only (key not set)');
  assert.equal(aiStatus({ LLM_API_KEY: SARVAM_KEY }).label, 'AI: Sarvam (guarded)');
  assert.equal(aiStatus({ STT_PROVIDER: 'sarvam', STT_API_KEY: SARVAM_KEY, SUBQ_API_KEY: SUBQ_KEY }).label, 'AI: Sarvam (guarded) · backup SubQ', 'falls back to the Sarvam STT key');
  assert.equal(aiStatus({ STT_PROVIDER: 'browser', STT_API_KEY: SARVAM_KEY }).label, 'AI: keywords only (key not set)');
  assert.equal(aiStatus({ LLM_PROVIDER: 'subq', SUBQ_API_KEY: SUBQ_KEY }).label, 'AI: SubQ (guarded)');
  assert.equal(aiStatus({ LLM_PROVIDER: 'none', LLM_API_KEY: SARVAM_KEY }).label, 'AI: keywords only (LLM_PROVIDER=none)');
  assert.equal(aiStatus({ SUBQ_API_KEY: SUBQ_KEY }).provider, 'none', 'default is sarvam only when a Sarvam key exists');
  noSecrets(JSON.stringify([aiStatus(AI_ENV), aiStatus({ LLM_PROVIDER: 'subq', SUBQ_API_KEY: SUBQ_KEY })]));
  assert.equal(guardTtsMode({}), 'deidentified');
  assert.equal(guardTtsMode({ GUARD_TTS: 'nonsense' }), 'deidentified');
  assert.equal(guardTtsMode({ GUARD_TTS: 'browser' }), 'browser');
});

test('L3: when the model is asked at all', () => {
  assert.equal(wantsModel({ intent: 'GET_LOAN', confidence: 1 }), false, 'keyword-confident');
  assert.equal(wantsModel({ intent: 'GET_LOAN', confidence: HIGH_CONFIDENCE - 0.01 }), true);
  assert.equal(wantsModel({ intent: null, confidence: 0 }), true);
  assert.equal(wantsModel({ intent: 'END', confidence: 0.6 }), false);
  assert.equal(wantsModel({ intent: 'CAPABILITIES', confidence: 0.6 }), false);
  assert.equal(wantsModel({ intent: 'GET_NEXT_DUE', confidence: 0.55, viaContext: true }), false, 'the model never sees the conversation');
  assert.equal(wantsModel({ intent: 'GET_LOAN', confidence: 0.6, compound: true }), false);
  assert.ok(!MODEL_INTENTS.includes('END'), 'only her own words end the session');
});

test('L3: model replies are validated hard', () => {
  assert.deepEqual(validateModelReply('{"intent":"GET_LOAN","amount":null,"confidence":0.8}'), { intent: 'GET_LOAN', amount: null, confidence: 0.8 });
  assert.deepEqual(validateModelReply('{"intent":"WHAT_IF_EXTRA","amount":5000,"confidence":0.9}'), { intent: 'WHAT_IF_EXTRA', amount: 5000, confidence: 0.9 });
  assert.equal(validateModelReply('{"intent":"GET_LOAN","amount":5000,"confidence":0.9}').amount, null, 'an amount only for what-if / deposit');
  for (const bad of [
    'not json',
    '["GET_LOAN"]',
    '{"intent":"DROP_TABLE","amount":null,"confidence":0.9}',
    '{"intent":"END","amount":null,"confidence":0.9}',
    '{"intent":"WHAT_IF_EXTRA","amount":1000001,"confidence":0.9}',
    '{"intent":"WHAT_IF_EXTRA","amount":-5,"confidence":0.9}',
    '{"intent":"WHAT_IF_EXTRA","amount":"5000","confidence":0.9}',
    '{"intent":"GET_LOAN","amount":null,"confidence":1.5}',
    '{"intent":"GET_LOAN","amount":null}',
    '{"intent":"GET_LOAN","amount":null,"confidence":0.9,"sql":"SELECT *"}',
  ])
    assert.equal(validateModelReply(bad), null, bad);
});

test('L6: keyword-confident -> no model call', async () => {
  const { ask, ai } = await start(AI_ENV);
  assert.ok(keywordIntent('loan ethra').confidence >= HIGH_CONFIDENCE);
  const r = await ask('loan ethra');
  assert.equal(r.status, 200);
  assert.equal(r.body.intent, 'GET_LOAN');
  assert.equal(ai.chat().length, 0);
  assert.match(understood(r), /keyword match, no AI/);
});

test('L6: low confidence -> Sarvam called with masked text only; the answer uses the model intent', async () => {
  const { ask, ai, cloud } = await start(AI_ENV);
  assert.equal(keywordIntent(OFF_SCRIPT).intent, null, 'keywords alone cannot place it');
  const said = `${OFF_SCRIPT} ലക്ഷ്മി Lakshmi 9847012041`;
  const r = await ask(said);
  assert.equal(r.status, 200);
  assert.equal(r.body.intent, 'GET_SAVINGS');
  const [call, ...rest] = ai.chat();
  assert.equal(rest.length, 0, 'Sarvam answered: no backup call');
  assert.equal(call.url, SARVAM_CHAT_URL);
  assert.equal(call.redirect, 'manual');
  assert.equal(call.headers['api-subscription-key'], SARVAM_KEY);
  const user = call.json.messages.find((m) => m.role === 'user').content;
  for (const secret of ['ലക്ഷ്മി', 'Lakshmi', '9847012041']) assert.ok(!user.includes(secret), `${secret} left the cloud`);
  assert.match(user, /\[PRIVATE_1_[0-9a-f]{4}\]/);
  assert.match(user, /\[NUMBER_1_[0-9a-f]{4}\]/);
  assert.ok(user.includes('കാശ്'), 'the question itself went');
  const sent = JSON.stringify(call.json);
  for (const leak of ['18500', 'A1001', '4826', 'Nila Vanitha']) assert.ok(!sent.includes(leak), `${leak} in the request`);
  assert.equal(call.json.messages.length, 2, 'system + the guarded transcript: no records, no history');
  assert.match(understood(r), /AI model \(text only\).*Sarvam · \d+ ms · Shadow Guard hid 3/);
  const row = cloud.outboundLog.all().at(-1);
  assert.deepEqual([row.kind, row.provider, row.outcome, row.blocked, row.societyId], ['intent', 'sarvam', 'ok', null, 'A']);
  assert.deepEqual(row.redacted, { PRIVATE: 2, NUMBER: 1 }, 'ലക്ഷ്മി and Lakshmi: two values, one phone');
});

test('Sarvam chat: default model sarvam-105b with thinking off (reasoning_effort: null); sarvam-m is retired', async () => {
  assert.equal(SARVAM_LLM_MODEL, 'sarvam-105b');
  const { ask, ai } = await start(AI_ENV);
  const r = await ask(OFF_SCRIPT);
  assert.equal(r.status, 200);
  const [call] = ai.chat();
  assert.equal(call.url, SARVAM_CHAT_URL);
  assert.equal(call.json.model, 'sarvam-105b');
  assert.ok('reasoning_effort' in call.json, 'the body must name reasoning_effort');
  assert.equal(call.json.reasoning_effort, null, 'thinking on returns an empty answer');
});

test('Sarvam chat: SARVAM_LLM_MODEL env still overrides the model (never the host)', async () => {
  const { ask, ai } = await start({ ...AI_ENV, SARVAM_LLM_MODEL: 'sarvam-30b' });
  await ask(OFF_SCRIPT);
  const [call] = ai.chat();
  assert.equal(call.url, SARVAM_CHAT_URL);
  assert.equal(call.json.model, 'sarvam-30b');
  assert.equal(call.json.reasoning_effort, null);
});

test('L6: Sarvam timeout -> SubQ, within the budget', async () => {
  const ai = mockAi();
  ai.sarvam = 'hang';
  ai.reply = (call) => (call.url === SUBQ_URL ? '<think>hmm</think>{"intent":"GET_LOAN","amount":null,"confidence":0.8}' : '');
  const { ask, cloud } = await start(AI_ENV, ai);
  const t0 = Date.now();
  const r = await ask(OFF_SCRIPT);
  assert.ok(Date.now() - t0 < 2500 + 1500, 'stays near the 2.5 s budget');
  assert.equal(r.body.intent, 'GET_LOAN');
  assert.deepEqual(ai.chat().map((c) => c.url), [SARVAM_CHAT_URL, SUBQ_URL]);
  const subq = ai.chat()[1];
  assert.equal(subq.json.model, SUBQ_MODEL);
  assert.ok(subq.json.max_tokens >= 4000, 'a reasoning model needs room or it answers empty');
  assert.equal(subq.headers.authorization, `Bearer ${SUBQ_KEY}`);
  assert.equal(subq.redirect, 'manual');
  assert.match(understood(r), /SubQ · \d+ ms .*fell back to: SubQ/);
  assert.deepEqual(cloud.outboundLog.all().slice(-2).map((x) => [x.provider, x.outcome]), [['sarvam', 'timeout'], ['subq', 'ok']]);
});

test('L6: both fail -> the keyword / low-confidence flow', async () => {
  const ai = mockAi();
  ai.sarvam = 'fail';
  ai.subq = 'redirect';
  const { ask } = await start(AI_ENV, ai);
  const r = await ask(OFF_SCRIPT);
  assert.equal(r.body.kind, 'retry');
  assert.equal(r.body.textLocal, LANG.ml.retry);
  assert.equal(ai.chat().length, 2);
  assert.match(understood(r), /fell back to: keyword match/);
  // a low-confidence keyword answer survives a failed model too
  const kw = 'ലോൺ';
  if (keywordIntent(kw).intent && keywordIntent(kw).confidence < HIGH_CONFIDENCE) assert.equal((await ask(kw)).body.intent, keywordIntent(kw).intent);
});

test('L6: bad JSON / unknown intent / huge amount -> discarded, keyword path', async () => {
  for (const reply of ['sure! savings', '{"intent":"DELETE_ALL","amount":null,"confidence":0.99}', '{"intent":"WHAT_IF_EXTRA","amount":99999999,"confidence":0.99}', '{"intent":"END","amount":null,"confidence":0.99}']) {
    const ai = mockAi();
    ai.reply = reply;
    const { ask } = await start(AI_ENV, ai);
    const r = await ask(OFF_SCRIPT);
    assert.equal(ai.chat().length, 1);
    assert.equal(r.body.kind, 'retry', reply);
    assert.ok(!r.body.loggedOut);
    assert.match(understood(r), /fell back to: keyword match/);
  }
});

test('L6: PIN spoken -> blocked, nothing sent, member warned (ml / hi / en)', async () => {
  const { ask, ai, cloud } = await start(AI_ENV);
  const r = await ask('എന്റെ പിൻ 4826 ആണ്');
  assert.equal(ai.chat().length, 0, 'nothing sent');
  assert.equal(r.body.kind, 'info');
  assert.equal(r.body.guard, true);
  assert.equal(r.body.textLocal, 'ദയവായി PIN-ഓ കാർഡ് നമ്പറോ ഉറക്കെ പറയരുത്. ഞാൻ അത് എവിടേക്കും അയച്ചിട്ടില്ല.');
  assert.ok(LANG.hi.guardWarning && LANG.en.guardWarning);
  assert.ok(!JSON.stringify(r.body).includes('4826'), 'the PIN is not echoed back');
  const row = cloud.outboundLog.all().at(-1);
  assert.deepEqual([row.kind, row.blocked, row.outcome], ['intent', 'pin', 'blocked']);
  assert.equal(cloud.audit.all().at(-1).outcome, 'GUARD_BLOCKED');
  // a card number said aloud: also warned
  const card = await ask('എന്റെ കാർഡ് 4111 1111 1111 1111');
  assert.equal(card.body.guard, true);
  assert.equal(ai.chat().length, 0);
});

test('L6: Guard internal error -> nothing sent, keyword flow; missing terms -> nothing sent', async () => {
  const broken = () => ({
    strict() {
      throw new TypeError('guard broke');
    },
    lenient: (s) => s,
    counts: () => ({}),
    restore: (s) => s,
    restoreArgs: (_t, x) => x,
  });
  const { ask, ai, cloud } = await start(AI_ENV, mockAi(), { outboundMakeGuard: broken });
  const r = await ask(OFF_SCRIPT);
  assert.equal(ai.chat().length, 0);
  assert.equal(r.body.kind, 'retry');
  assert.equal(cloud.outboundLog.all().at(-1).outcome, 'guard_error');
  const ctor = await start(AI_ENV, mockAi(), {
    outboundMakeGuard: () => {
      throw new Error('cannot build');
    },
  });
  await ctor.ask(OFF_SCRIPT);
  assert.equal(ctor.ai.chat().length, 0);

  const gate = createOutbound({ env: AI_ENV, fetchImpl: mockAi().fetch, record: createOutboundLog() });
  const res = await gate.chatJson({ system: 'x', text: OFF_SCRIPT, terms: undefined });
  assert.deepEqual([res.ok, res.reason], [false, 'terms_missing']);
  await assert.rejects(gate.speak({ key: SARVAM_KEY, text: 'ലോൺ ₹45,000', lang: 'ml', terms: undefined }), (e) => e.reason === 'terms_missing');
});

test('L6: no provider key -> no model call, keyword flow, "key not set"', async () => {
  const { ask, ai } = await start({ LLM_API_KEY: 'your-llm-api-key-here' });
  const r = await ask(OFF_SCRIPT);
  assert.equal(r.body.kind, 'retry');
  assert.equal(ai.calls.length, 0);
});

test('L6: TTS text has no member name in deidentified mode; amounts and dates stay', async () => {
  const env = { ...AI_ENV, TTS_PROVIDER: 'sarvam', TTS_API_KEY: SARVAM_KEY };
  const { base, cookie, ai, cloud } = await start(env);
  const answer = `${LAKSHMI.nameMl}, നിങ്ങളുടെ ലോൺ ബാക്കി ₹45,000 ആണ്. അടുത്ത അടവ് 10 ഡിസംബർ.`;
  const r = await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ text: answer, lang: 'ml' }) });
  assert.equal(r.status, 200);
  const sent = ai.calls.at(-1).json.text;
  assert.ok(!sent.includes(LAKSHMI.nameMl), sent);
  assert.ok(sent.includes('₹45,000') && sent.includes('10 ഡിസംബർ'));
  const en = `${LAKSHMI.nameEn} (member A1001) of Nila Vanitha Co-operative Society: loan ₹45,000.`;
  await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ text: en, lang: 'en' }) });
  const sentEn = ai.calls.at(-1).json.text;
  for (const bad of ['Lakshmi', 'A1001', 'Nila']) assert.ok(!sentEn.includes(bad), `${bad} in ${sentEn}`);
  const row = cloud.outboundLog.all().at(-1);
  assert.equal(row.kind, 'tts');
  assert.ok(row.redacted.DEIDENTIFIED === 1);
});

test('L4: GUARD_TTS=browser -> answers spoken by the phone, fixed prompts by Sarvam; full -> as written', async () => {
  const env = { TTS_PROVIDER: 'sarvam', TTS_API_KEY: SARVAM_KEY, GUARD_TTS: 'browser' };
  const { base, cookie, ai } = await start(env);
  const post = (text) => fetch(`${base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ text, lang: 'ml' }) });
  const a = await post('ലോൺ ബാക്കി ₹45,000 ആണ്.');
  assert.equal(a.status, 501);
  assert.equal((await a.json()).fallback, 'browser');
  assert.equal(ai.calls.length, 0);
  assert.equal((await post(LANG.ml.retry)).status, 200, 'a fixed prompt still goes');
  assert.equal(ai.calls.length, 1);
  const full = await start({ TTS_PROVIDER: 'sarvam', TTS_API_KEY: SARVAM_KEY, GUARD_TTS: 'full' });
  const text = `${LAKSHMI.nameMl}, ലോൺ ബാക്കി ₹45,000.`;
  await fetch(`${full.base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: full.cookie }, body: JSON.stringify({ text, lang: 'ml' }) });
  assert.equal(full.ai.calls.at(-1).json.text, text);
  // a PIN in text to be spoken is never sent, in any mode
  const pin = await fetch(`${full.base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: full.cookie }, body: JSON.stringify({ text: 'നിങ്ങളുടെ പിൻ 4826', lang: 'ml' }) });
  assert.equal(pin.status, 422);
  assert.equal(full.ai.calls.length, 1);
});

test('L4: STT request carries audio + language code + model only', async () => {
  const env = { STT_PROVIDER: 'sarvam', STT_API_KEY: SARVAM_KEY };
  const { base, cookie, ai, cloud } = await start(env);
  const r = await fetch(`${base}/api/stt?lang=ml-IN&ms=1200`, { method: 'POST', headers: { 'content-type': 'audio/webm', cookie }, body: Buffer.alloc(1500, 1) });
  assert.equal(r.status, 200);
  const call = ai.calls.at(-1);
  assert.equal(call.url, `${SARVAM_BASE}/speech-to-text`);
  assert.equal(call.redirect, 'manual');
  assert.deepEqual([...call.raw.keys()].sort(), ['file', 'language_code', 'model']);
  assert.equal(call.raw.get('file').name, 'clip.webm', 'no member id in the file name');
  const sent = JSON.stringify(Object.fromEntries([...call.raw.entries()].filter(([k]) => k !== 'file')));
  for (const bad of ['A1001', LAKSHMI.phone, 'sahakari_sid', LAKSHMI.nameEn]) assert.ok(!sent.includes(bad));
  const row = cloud.outboundLog.all().at(-1);
  assert.deepEqual([row.kind, row.provider, row.bytes, row.outcome], ['stt', 'sarvam', 1500, 'ok']);
});

test('L6: keys never in any response or log; outbound and audit rows hold no content', async () => {
  logs.length = 0;
  const env = { ...AI_ENV, TTS_PROVIDER: 'sarvam', STT_PROVIDER: 'sarvam', STT_API_KEY: SARVAM_KEY };
  const { base, cookie, ask, cloud } = await start(env);
  const bodies = [];
  for (const t of [OFF_SCRIPT, 'loan ethra', 'എന്റെ പിൻ 4826 ആണ്', `${OFF_SCRIPT} 9847012041`]) bodies.push(JSON.stringify((await ask(t)).body));
  await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ text: 'ലോൺ ₹45,000', lang: 'ml' }) });
  for (const path of ['/api/speech', '/api/admin/state', '/api/admin/outbound', '/api/societies', '/api/health']) bodies.push(await (await fetch(base + path)).text());
  for (const b of bodies) noSecrets(b);
  for (const l of logs) noSecrets(l);
  const out = await (await fetch(`${base}/api/admin/outbound`)).json();
  assert.equal(out.ai.label, 'AI: Sarvam (guarded) · backup SubQ');
  assert.ok(out.rows.length >= 3);
  for (const row of out.rows) {
    assert.deepEqual(Object.keys(row).sort(), ['blocked', 'bytes', 'chars', 'kind', 'latencyMs', 'outcome', 'provider', 'redacted', 'societyId', 'ts']);
    const s = JSON.stringify(row);
    for (const content of ['കാശ്', '4826', '9847012041', '45,000', 'ലക്ഷ്മി', 'Lakshmi']) assert.ok(!s.includes(content), `${content} in an outbound row`);
  }
  for (const row of cloud.audit.all()) for (const content of ['കാശ്', '4826', '45,000']) assert.ok(!JSON.stringify(row).includes(content));
  const state = await (await fetch(`${base}/api/admin/state`)).json();
  assert.equal(state.ai.label, 'AI: Sarvam (guarded) · backup SubQ');
  assert.equal(state.ai.guardTts, 'deidentified');
});

test('L6: detectIntents without a gate is the keyword path, unchanged', async () => {
  const a = await detectIntents(OFF_SCRIPT, null);
  assert.equal(a.intent, null);
  assert.equal(a.llm, undefined);
  const b = await detectIntents('loan ethra', null, { outbound: { chain: () => ['sarvam'], chatJson: () => assert.fail('no model for a confident keyword') }, terms: [] });
  assert.equal(b.intent, 'GET_LOAN');
});

// ---- L2: one outbound gate ------------------------------------------------------------------------
const SCAN_DIRS = ['cloud', 'shared', 'bridge', 'web/src', 'web/public', 'apps', 'scripts', 'seed', 'packaging', 'deploy', 'test'];
const SCAN_FILES = ['docker-compose.yml', 'docker-compose.coolify.yml', 'Dockerfile.cloud', '.env.example', 'package.json'];
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.git')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

test('L2: source scan - only cloud/outbound.js names the AI provider hosts', () => {
  const hosts = ['api.' + 'sarvam.ai', 'api.' + 'subq.ai'];
  const offenders = [];
  const files = [...SCAN_DIRS.flatMap((d) => { try { return [...walk(join(ROOT, d))]; } catch { return []; } }), ...SCAN_FILES.map((f) => join(ROOT, f))];
  for (const f of files) {
    if (!/\.(m?js|cjs|jsx|ts|json|ya?ml|ps1|sh|html|env|example)$|Dockerfile/.test(f)) continue;
    let text;
    try {
      text = readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    const rel = relative(ROOT, f).split(sep).join('/');
    if (rel === 'cloud/outbound.js') continue;
    if (hosts.some((h) => text.includes(h))) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], `provider hosts outside cloud/outbound.js: ${offenders.join(', ')}`);
  const gate = readFileSync(join(ROOT, 'cloud/outbound.js'), 'utf8');
  assert.ok(hosts.every((h) => gate.includes(h)));
  assert.ok(!/process\.env\.[A-Z_]*(URL|HOST|BASE)/.test(gate), 'provider URLs are constants, not env');
  assert.ok(gate.includes("redirect: 'manual'"));
});
