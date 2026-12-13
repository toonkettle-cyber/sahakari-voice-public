// Prompt F — Sarvam speech in + out (ADR-09, boundary B5, threat T-17), with a MOCKED Sarvam:
// no test touches the network. F1 STT, F2 TTS, F3 /phone voice, F4 status/config, F5 speed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { LANG } from '../cloud/lang.js';
import { sttMode } from '../cloud/stt.js';
import { ttsMode, ttsKey, createTtsCache, hasNumbers, fixedPrompts, speechStatus, SPEECH_PACE } from '../cloud/tts.js';
import { SARVAM_BASE } from '../cloud/outbound.js';
import { SPEECH_RATES, ratePref, rateValue, defaultRateFor, ttsText, requestTts, transcribeClip, sttLangFor, fetchSpeechConfig, createSilenceDetector } from '../web/src/speechCore.js';
import { quiet, loginAs, postJson, seedMember } from './helpers.js';

const KEY = 'sk-test-SECRET-never-in-a-response';
const TENANTS = () =>
  createTenantStore([
    { societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: 'tok-a', lang: 'ml' },
    { societyId: 'C', nameMl: 'गोमती', nameEn: 'Gomti', tier: 'LITE', mode: 'RESILIENT', pairingToken: 'tok-c', lang: 'hi' },
  ]);

/** Mock Sarvam: records every call; `mode` picks the behaviour. */
function mockSarvam() {
  const m = { calls: [], mode: 'ok', transcript: 'ലോൺ എത്ര' };
  m.fetch = async (url, init) => {
    const call = { url, headers: init.headers, body: init.body };
    m.calls.push(call);
    if (m.mode === 'hang')
      return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason ?? Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    if (m.mode === 'fail') return new Response(JSON.stringify({ error: { message: 'boom', code: 'internal' } }), { status: 500 });
    if (url.endsWith('/speech-to-text')) return Response.json({ request_id: 'r1', transcript: m.transcript, language_code: 'ml-IN' });
    call.json = JSON.parse(init.body);
    return Response.json({ request_id: 'r2', audios: [Buffer.from('ID3-fake-mp3').toString('base64')] });
  };
  return m;
}

const logs = [];
const servers = [];
async function start(env, sarvam = mockSarvam(), extra = {}) {
  const cloud = createCloud({ tenants: TENANTS(), log: (l) => logs.push(l), env, speechFetch: sarvam.fetch, speechTimeoutMs: 80, ...extra });
  const { port } = await cloud.listen(0, '127.0.0.1');
  servers.push(cloud);
  return { cloud, base: `http://127.0.0.1:${port}`, sarvam };
}
after(async () => {
  for (const c of servers) await c.close();
});

const SARVAM_ENV = { STT_PROVIDER: 'sarvam', STT_API_KEY: KEY, TTS_PROVIDER: 'sarvam' };
const audio = (n = 2000) => new Uint8Array(n).fill(7);
async function postAudio(base, cookie, { lang = 'ml-IN', body = audio(), type = 'audio/webm' } = {}) {
  const headers = { 'content-type': type };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(`${base}/api/stt?lang=${lang}&ms=2100`, { method: 'POST', headers, body });
  const text = await r.text();
  return { status: r.status, text, json: JSON.parse(text || '{}'), headers: r.headers };
}
async function postTts(base, body, cookie) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(`${base}/api/tts`, { method: 'POST', headers, body: JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, type: r.headers.get('content-type') || '', cache: r.headers.get('x-speech-cache'), buf, headers: r.headers };
}
const noKey = (res) => {
  assert.ok(!res.buf?.toString('latin1').includes(KEY) && !res.text?.includes(KEY), 'key never in a response body');
  for (const [, v] of res.headers) assert.ok(!v.includes(KEY), 'key never in a response header');
};

// ---- F1 speech-to-text ----------------------------------------------------------------------------
test('F1/F4: no key -> browser speech; /api/speech says so and never carries a key', async () => {
  assert.equal(sttMode({ STT_PROVIDER: 'sarvam' }).status, 'key not set');
  assert.equal(sttMode({ STT_PROVIDER: 'sarvam', STT_API_KEY: KEY }).status, 'key set');
  assert.equal(sttMode({ STT_PROVIDER: 'wispr', STT_API_KEY: KEY }).status, 'key set (provider call not implemented in the demo)');
  const { base, sarvam } = await start({ STT_PROVIDER: 'sarvam' });
  const s = await (await fetch(`${base}/api/speech`)).json();
  assert.deepEqual([s.stt, s.tts, s.label], ['browser', 'browser', 'Speech: browser (key not set)']);
  const cookie = await loginAs(base, 'A', 'A1001');
  const r = await postAudio(base, cookie);
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'key not set');
  assert.equal(sarvam.calls.length, 0, 'no provider call without a key');
  // the app's client reads the same endpoint
  const cfg = await fetchSpeechConfig(async (u) => fetch(base + u));
  assert.deepEqual([cfg.stt, cfg.tts], ['browser', 'browser']);
});

test('F1: with the key, a member clip -> { transcript, languageCode }; the key stays server-side', async () => {
  const { base, sarvam } = await start(SARVAM_ENV);
  const s = await fetch(`${base}/api/speech`);
  const st = { text: await s.text(), headers: s.headers };
  noKey(st);
  assert.equal(JSON.parse(st.text).label, 'Speech: Sarvam');
  // no anonymous transcription
  const anon = await postAudio(base, null);
  assert.equal(anon.status, 401);
  assert.equal(sarvam.calls.length, 0);
  const cookie = await loginAs(base, 'A', 'A1001');
  logs.length = 0;
  const r = await postAudio(base, cookie, { lang: 'ml-IN' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { transcript: 'ലോൺ എത്ര', languageCode: 'ml-IN', provider: 'sarvam' });
  noKey(r);
  const call = sarvam.calls[0];
  assert.equal(call.url, `${SARVAM_BASE}/speech-to-text`);
  assert.equal(call.headers['api-subscription-key'], KEY);
  assert.equal(call.body.get('language_code'), 'ml-IN');
  assert.equal(call.body.get('model'), 'saaras:v3');
  assert.equal(call.body.get('file').size, 2000);
  // unknown hint -> auto-detect
  await postAudio(base, cookie, { lang: 'xx' });
  assert.equal(sarvam.calls[1].body.get('language_code'), 'unknown');
  // log: provider, duration, size, latency, outcome — never the transcript or the audio
  const line = logs.find((l) => l.startsWith('[stt]'));
  assert.match(line, /provider=sarvam ms=2100 bytes=2000 latencyMs=\d+ outcome=ok/);
  assert.ok(!logs.join('\n').includes('ലോൺ'), 'transcript not logged');
});

test('F1: timeout, provider error and oversize clips -> fallback answers (the app uses browser speech)', async () => {
  const { base, sarvam } = await start(SARVAM_ENV);
  const cookie = await loginAs(base, 'A', 'A1002');
  sarvam.mode = 'hang';
  const t = await postAudio(base, cookie);
  assert.equal(t.status, 504);
  assert.equal(t.json.fallback, 'browser');
  sarvam.mode = 'fail';
  const f = await postAudio(base, cookie);
  assert.equal(f.status, 502);
  assert.equal(f.json.fallback, 'browser');
  noKey(f);
  sarvam.mode = 'ok';
  const n = sarvam.calls.length;
  const big = await postAudio(base, cookie, { body: new Uint8Array(1024 * 1024 + 10) });
  assert.equal(big.status, 413);
  assert.equal(sarvam.calls.length, n, 'oversize clip never forwarded');
  // client helper throws on a failure, so the hook falls back
  await assert.rejects(transcribeClip({ fetchImpl: async () => new Response(JSON.stringify({ error: 'key not set' }), { status: 503 }), blob: new Blob([audio()], { type: 'audio/webm' }), lang: 'ml-IN' }), /key not set/);
});

test('F1 client: language hint, clip upload and the 1.5 s silence rule', async () => {
  assert.equal(sttLangFor('hi-IN'), 'hi-IN');
  assert.equal(sttLangFor('kn-IN'), 'kn-IN');
  assert.equal(sttLangFor(undefined), 'unknown');
  let seen;
  const out = await transcribeClip({
    fetchImpl: async (url, init) => ((seen = { url, init }), Response.json({ transcript: ' बचत कितनी ', languageCode: 'hi-IN' })),
    blob: new Blob([audio(10)], { type: 'audio/webm;codecs=opus' }),
    lang: 'hi-IN',
    ms: 1800,
  });
  assert.deepEqual(out, { transcript: 'बचत कितनी', languageCode: 'hi-IN' });
  assert.equal(seen.url, '/api/stt?lang=hi-IN&ms=1800');
  assert.equal(seen.init.headers['content-type'], 'audio/webm');
  assert.equal(seen.init.credentials, 'same-origin', 'sent with the session cookie');

  const d = createSilenceDetector();
  for (let t = 0; t < 300; t += 50) assert.equal(d.update(0.004, t), 'go'); // quiet room floor
  assert.equal(d.update(0.2, 400), 'speech');
  assert.equal(d.update(0.2, 900), 'go');
  assert.equal(d.update(0.001, 2300), 'go', 'not yet 1.5 s');
  assert.equal(d.update(0.001, 2400), 'stop');
  const noisy = createSilenceDetector();
  for (let t = 0; t < 300; t += 50) noisy.update(0.05, t); // noisy hall
  assert.equal(noisy.update(0.06, 400), 'go', 'hall noise is not speech');
  assert.equal(noisy.update(0.06, 7100), 'no-speech');
  assert.equal(createSilenceDetector().update(0.3, 15000), 'max', '15 s cap');
});

// ---- F2 text-to-speech ----------------------------------------------------------------------------
test('F2: TTS key absent -> browser; the STT key is reused when both are Sarvam', async () => {
  assert.deepEqual(ttsMode({}), { provider: 'browser', status: 'browser speech' });
  assert.equal(ttsMode({ TTS_PROVIDER: 'sarvam' }).status, 'key not set');
  assert.equal(ttsKey({ TTS_PROVIDER: 'sarvam', STT_PROVIDER: 'sarvam', STT_API_KEY: KEY }), KEY);
  assert.equal(ttsKey({ TTS_PROVIDER: 'sarvam', STT_PROVIDER: 'browser', STT_API_KEY: KEY }), '');
  const a = await start({});
  assert.equal((await postTts(a.base, { text: LANG.ml.ivr.menu, lang: 'ml' })).status, 501);
  const b = await start({ TTS_PROVIDER: 'sarvam' });
  const r = await postTts(b.base, { text: LANG.ml.ivr.menu, lang: 'ml' });
  assert.equal(r.status, 503);
  assert.equal(JSON.parse(r.buf).error, 'key not set');
  assert.equal(b.sarvam.calls.length, 0);
});

test('F2: an answer is spoken by Sarvam for her session; answers with numbers are never cached', async () => {
  const { base, sarvam, cloud } = await start(SARVAM_ENV);
  const answer = 'ലോണിൽ ഇനി ₹42,000 അടക്കാനുണ്ട്.';
  assert.equal((await postTts(base, { text: answer, lang: 'ml' })).status, 401, 'no anonymous answer speech');
  const cookie = await loginAs(base, 'A', 'A1003');
  const r1 = await postTts(base, { text: answer, lang: 'ml', rate: 'slow' }, cookie);
  assert.equal(r1.status, 200);
  assert.match(r1.type, /^audio\/mpeg/);
  assert.equal(r1.buf.toString(), 'ID3-fake-mp3');
  assert.equal(r1.cache, 'miss');
  noKey(r1);
  const body = sarvam.calls[0].json;
  assert.deepEqual([body.text, body.language_code, body.model, body.pace], [answer, 'ml-IN', 'bulbul:v3', 0.85]);
  assert.equal(sarvam.calls[0].headers['api-subscription-key'], KEY);
  const r2 = await postTts(base, { text: answer, lang: 'ml', rate: 'slow' }, cookie);
  assert.equal(r2.cache, 'miss', 'not served from a cache');
  assert.equal(sarvam.calls.length, 2, 'asked again: answers are never cached');
  assert.ok(!logs.join('\n').includes('42,000'), 'answer text not logged');
  // provider failure -> JSON fallback, the app speaks with speechSynthesis
  sarvam.mode = 'fail';
  const f = await postTts(base, { text: answer, lang: 'ml' }, cookie);
  assert.equal(f.status, 502);
  noKey(f);
  sarvam.mode = 'hang';
  assert.equal((await postTts(base, { text: answer, lang: 'ml' }, cookie)).status, 504);
  void cloud;
});

test('F2: fixed prompts are cached by language + rate (anonymous allowed only for them)', async () => {
  const { base, sarvam } = await start(SARVAM_ENV);
  const menu = LANG.ml.ivr.menu;
  const a = await postTts(base, { text: menu, lang: 'ml', rate: 'slow' });
  assert.equal(a.status, 200);
  assert.equal(a.cache, 'miss');
  const b = await postTts(base, { text: menu, lang: 'ml', rate: 'slow' });
  assert.equal(b.cache, 'hit');
  assert.equal(sarvam.calls.length, 1, 'served from memory');
  const c = await postTts(base, { text: menu, lang: 'ml', rate: 'normal' });
  assert.equal(c.cache, 'miss', 'another rate is another clip');
  assert.equal(sarvam.calls[1].json.pace, 1);
  assert.equal((await postTts(base, { text: 'read me every account', lang: 'en' })).status, 401, 'free text needs a session');
  assert.equal((await postTts(base, { text: menu, lang: 'xx' })).status, 400);
  assert.equal((await postTts(base, { text: 'x'.repeat(601), lang: 'en' })).status, 400);
});

test('F2: numbers never enter the TTS cache, even when a text looks fixed', () => {
  for (const t of ['₹12,000', 'Rs. 500', 'loan 42000', 'ലോൺ ൪൨', 'बचत १२', '05 Dec 2026']) assert.ok(hasNumbers(t), t);
  assert.ok(!hasNumbers(LANG.ml.ivr.menu), 'single menu digits are fine');
  const fixed = new Set(['Your loan is ₹42,000.', LANG.en.ivr.goodbye]);
  const cache = createTtsCache(10, fixed);
  assert.equal(cache.put('en', 'normal', 'Your loan is ₹42,000.', { audio: Buffer.from('x'), mime: 'audio/mpeg' }), false);
  assert.equal(cache.put('en', 'normal', 'Some answer 4500', { audio: Buffer.from('x'), mime: 'audio/mpeg' }), false);
  assert.equal(cache.put('en', 'normal', LANG.en.ivr.goodbye, { audio: Buffer.from('x'), mime: 'audio/mpeg' }), true);
  assert.deepEqual(cache.keys(), [`en|normal|${LANG.en.ivr.goodbye}`]);
  for (const k of cache.keys()) assert.ok(!/₹|\d{2}/.test(k));
  // every fixed prompt is a whole lang string without placeholders
  const all = fixedPrompts();
  assert.ok(all.has(LANG.ml.convo.followUp));
  assert.ok(![...all].some((s) => s.includes('{')));
});

// ---- F3 /phone ------------------------------------------------------------------------------------
test('F3: a live /phone call may use server voice for its prompts and answers; an ended call may not', async () => {
  const { base } = await start(SARVAM_ENV);
  const m = seedMember('A', 'A1001');
  const call = await postJson(base, '/api/ivr/sim/calls', { societyId: 'A', callerId: m.phone });
  assert.equal(call.status, 201);
  const prompt = 'ലക്ഷ്മി, നിങ്ങളുടെ 4 അക്ക പിൻ കീപാഡിൽ അമർത്തുക.'; // not a fixed prompt (has her name)
  assert.equal((await postTts(base, { text: prompt, lang: 'ml' })).status, 401);
  assert.equal((await postTts(base, { text: prompt, lang: 'ml', callId: 'nope' })).status, 401);
  assert.equal((await postTts(base, { text: prompt, lang: 'ml', callId: call.body.callId })).status, 200);
  await postJson(base, `/api/ivr/sim/calls/${call.body.callId}/events`, { type: 'HANGUP' });
  assert.equal((await postTts(base, { text: prompt, lang: 'ml', callId: call.body.callId })).status, 401);
  const phone = readFileSync(new URL('../web/src/Phone.jsx', import.meta.url), 'utf8');
  assert.match(phone, /callId: call\.callId/);
});

// ---- F5 speech speed ------------------------------------------------------------------------------
test('F5: slow 0.85 / normal 1.0; default slow for ml societies, normal otherwise', () => {
  assert.deepEqual(SPEECH_RATES, { slow: 0.85, normal: 1 });
  assert.deepEqual(SPEECH_PACE, SPEECH_RATES, 'server pace and browser rate use the same numbers');
  assert.equal(defaultRateFor('ml'), 'slow');
  assert.equal(defaultRateFor('hi'), 'normal');
  assert.equal(ratePref('', 'ml'), 'slow');
  assert.equal(ratePref('', 'hi'), 'normal');
  assert.equal(ratePref('normal', 'ml'), 'normal', 'her choice wins');
  assert.equal(ratePref('slow', 'hi'), 'slow');
  assert.equal(rateValue('', 'ml'), 0.85, 'browser speechSynthesis.rate');
  assert.equal(rateValue('', 'en'), 1);
});

test('F5: the rate reaches the server voice (pace) from the request, the session and the society default', async () => {
  const { base, sarvam } = await start(SARVAM_ENV);
  const text = 'ഉത്തരം ₹1,000';
  const lakshmi = await loginAs(base, 'A', 'A1001'); // Malayalam society
  await postTts(base, { text, lang: 'ml' }, lakshmi);
  assert.equal(sarvam.calls.at(-1).json.pace, 0.85, 'ml society default: slow');
  const sess = await (await fetch(`${base}/api/session`, { headers: { cookie: lakshmi } })).json();
  assert.equal(sess.prefs.speechRate, 'slow');
  assert.equal((await postJson(base, '/api/session/prefs', { speechRate: 'normal' }, lakshmi)).status, 200);
  assert.equal((await postJson(base, '/api/session/prefs', { speechRate: 'fast' }, lakshmi)).status, 400);
  await postTts(base, { text, lang: 'ml' }, lakshmi);
  assert.equal(sarvam.calls.at(-1).json.pace, 1, 'kept in the session');
  await postTts(base, { text, lang: 'ml', rate: 'slow' }, lakshmi);
  assert.equal(sarvam.calls.at(-1).json.pace, 0.85, 'the device choice sent with the request wins');
  const kamla = await loginAs(base, 'C', 'C3001'); // Hindi society
  await postTts(base, { text: 'बचत ₹2,000', lang: 'hi' }, kamla);
  assert.equal(sarvam.calls.at(-1).json.pace, 1, 'hi society default: normal');
  // client side: requestTts puts her rate in the body
  let sent;
  const blob = await requestTts({ fetchImpl: async (_u, init) => ((sent = JSON.parse(init.body)), new Response(Buffer.from('mp3'), { headers: { 'content-type': 'audio/mpeg' } })), text: 'x', lang: 'ml', rate: ratePref('', 'ml') });
  assert.equal(sent.rate, 'slow');
  assert.ok(blob.size > 0);
  assert.equal(await requestTts({ fetchImpl: async () => new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }), text: 'x', lang: 'ml', rate: 'slow' }), null, 'no key -> null -> speechSynthesis');
  // the browser path uses the same rate
  const speech = readFileSync(new URL('../web/src/speech.js', import.meta.url), 'utf8');
  assert.match(speech, /rate: typeof rate === 'number' \? rate : SPEECH_RATES\[pref\]/);
  assert.match(speech, /u\.rate = rate;/);
});

test('F2 client: the local text goes to the server voice (Sarvam has ml/hi voices), else English', () => {
  assert.deepEqual(ttsText({ textLocal: 'ലോൺ', textEn: 'Loan', lang: 'ml' }), { text: 'ലോൺ', lang: 'ml' });
  assert.deepEqual(ttsText({ textMl: 'ലോൺ', textEn: 'Loan' }), { text: 'ലോൺ', lang: 'ml' });
  assert.deepEqual(ttsText({ textEn: 'Loan', lang: 'ta' }), { text: 'Loan', lang: 'en' });
  assert.equal(ttsText({}), null);
});
