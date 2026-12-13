// L2 — the one outbound gate (ADR-11, boundary B5, threats T-04 and T-17).
//
// This is the ONLY module that may call an external AI host. Speech-to-text, text-to-speech and
// the intent fallback all come through here, and every byte that leaves passes Shadow Guard first
// (shared/shadowGuard.js, ported from Sentinel). Fixed rules only - no AI decides.
//
//   every call: build a Guard -> guard the payload -> call -> restore -> return
//
// Fails closed: if the Guard throws anything other than Blocked, or the private-terms source is
// missing, nothing is sent and the caller falls back (browser speech / keyword intent).
//
// Provider URLs are constants here, never env: configuration must not be able to redirect a key
// (as in Sentinel's subq.py). Redirects are not followed (redirect: 'manual').
//
// One row per provider call goes to the outbound log (createOutboundLog):
//   { ts, societyId, kind: 'intent'|'stt'|'tts', provider, chars, bytes, redacted: { NUMBER: 1 },
//     blocked: rule|null, latencyMs, outcome }
// Never content, never balances, never a key.
//
// Provider shapes, checked against https://docs.sarvam.ai on 12 Dec 2026 (chat: OpenAI-compatible):
//   STT   POST {SARVAM}/speech-to-text      multipart: file, model, language_code ('unknown' = detect)
//         200 -> { request_id, transcript, language_code }
//   TTS   POST {SARVAM}/text-to-speech      JSON: text (<= 2500), language_code, model, speaker, pace,
//         speech_sample_rate, output_audio_codec  200 -> { request_id, audios: [base64] }
//   Chat  POST {SARVAM}/v1/chat/completions JSON: model, messages, temperature, max_tokens
//         200 -> { choices: [{ message: { content } }] }
//   Auth: api-subscription-key (server-side only; never sent to the browser).
//   SubQ  POST https://api.subq.ai/v1/chat/completions (Bearer), model subq-savant-1.4, a reasoning
//         model: max_tokens must leave room for the reasoning or the answer comes back empty.
// fetchImpl is injected so tests never touch the network.
import { Guard, Blocked, check, normalise, deidentify, TOKEN } from '@sahakari/shared/shadowGuard';

export const SARVAM_BASE = 'https://api.sarvam.ai';
export const SARVAM_CHAT_URL = `${SARVAM_BASE}/v1/chat/completions`;
export const SUBQ_URL = 'https://api.subq.ai/v1/chat/completions';
export const SUBQ_MODEL = 'subq-savant-1.4';
export const SUBQ_MAX_TOKENS = 16000; // reasoning counts against this (Sentinel subq.py)
export const SARVAM_LLM_MODEL = 'sarvam-105b'; // SARVAM_LLM_MODEL env overrides (the model, never the host). sarvam-m was retired (checked live 13 Dec 2026)
export const SARVAM_STT_MODEL = 'saaras:v3'; // ADR-09 names Saaras v3; SARVAM_STT_MODEL env can pick saaras:v4
export const SARVAM_TTS_MODEL = 'bulbul:v3';
export const SARVAM_TTS_SPEAKER = 'priya'; // a bulbul:v3 speaker; SARVAM_TTS_SPEAKER env overrides
export const STT_LANGS = Object.freeze(['ml-IN', 'hi-IN', 'kn-IN', 'en-IN', 'unknown']);
export const TTS_LANGS = Object.freeze({ ml: 'ml-IN', hi: 'hi-IN', kn: 'kn-IN', en: 'en-IN' });
export const TTS_MAX_CHARS = 2500;
/** L3 budgets: the whole model step, and Sarvam's share of it. */
export const LLM_BUDGET_MS = 2500;
export const SARVAM_LLM_TIMEOUT_MS = 1500;
export const LLM_PROVIDERS = Object.freeze(['sarvam', 'subq', 'none']);
export const GUARD_TTS_MODES = Object.freeze(['deidentified', 'browser', 'full']);
export const OUTBOUND_KINDS = Object.freeze(['intent', 'stt', 'tts']);

export class SarvamError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // 'timeout' | 'http' | 'bad-response'
  }
}
/** The gate refused before anything was sent (reason: a rule name, 'guard_error', 'terms_missing', 'browser-mode'). */
export class OutboundRefused extends Error {
  constructor(reason, blocked = null) {
    super(reason);
    this.reason = reason;
    this.blocked = blocked;
  }
}

/** A value copied from .env.example ("your-llm-api-key-here") is not a key. */
const realKey = (k) => (typeof k === 'string' && k.trim() && !/^your-.*-here$/i.test(k.trim()) ? k.trim() : '');

/**
 * LLM_PROVIDER = sarvam | subq | none (default: sarvam when a Sarvam key exists, else none).
 * Sarvam key: LLM_API_KEY, else the Sarvam STT key (STT_API_KEY with STT_PROVIDER=sarvam).
 * SUBQ_API_KEY: the backup (or the only provider with LLM_PROVIDER=subq).
 * chain: the providers to try, in order. Keys are never returned outside this module.
 */
function llmKeys(env) {
  const sarvam = realKey(env.LLM_API_KEY) || (env.STT_PROVIDER === 'sarvam' ? realKey(env.STT_API_KEY) : '');
  const subq = realKey(env.SUBQ_API_KEY);
  const provider = LLM_PROVIDERS.includes(env.LLM_PROVIDER) ? env.LLM_PROVIDER : sarvam ? 'sarvam' : 'none';
  const chain = provider === 'sarvam' ? [sarvam && 'sarvam', subq && 'subq'].filter(Boolean) : provider === 'subq' && subq ? ['subq'] : [];
  return { provider, chain, keys: { sarvam, subq } };
}

/** { provider, chain, label } for admin/operator screens and the app. No key, ever. */
export function aiStatus(env = process.env) {
  const { provider, chain } = llmKeys(env);
  const name = { sarvam: 'Sarvam', subq: 'SubQ' };
  let label;
  if (provider === 'none' && LLM_PROVIDERS.includes(env.LLM_PROVIDER)) label = 'AI: keywords only (LLM_PROVIDER=none)';
  else if (!chain.length) label = 'AI: keywords only (key not set)';
  else label = `AI: ${name[chain[0]]} (guarded)${chain[1] ? ` · backup ${name[chain[1]]}` : ''}`;
  return { provider, chain, label, guardTts: guardTtsMode(env) };
}

/** GUARD_TTS = deidentified (default) | browser | full. */
export const guardTtsMode = (env = process.env) => (GUARD_TTS_MODES.includes(env.GUARD_TTS) ? env.GUARD_TTS : 'deidentified');

// ---- outbound log ------------------------------------------------------------------------------

const ROW_FIELDS = ['ts', 'societyId', 'kind', 'provider', 'chars', 'bytes', 'redacted', 'blocked', 'latencyMs', 'outcome'];

/** In-memory, capped. Fixed fields only: whatever else a caller passes is dropped. */
export function createOutboundLog({ max = 2000, now = () => Date.now() } = {}) {
  const rows = [];
  return {
    add(row) {
      const clean = {};
      for (const f of ROW_FIELDS) clean[f] = row[f] ?? null;
      clean.ts = clean.ts || new Date(now()).toISOString();
      clean.kind = OUTBOUND_KINDS.includes(clean.kind) ? clean.kind : null;
      clean.redacted = Object.fromEntries(Object.entries(row.redacted || {}).filter(([k, v]) => /^[A-Z]+$/.test(k) && Number.isInteger(v)));
      for (const f of ['chars', 'bytes', 'latencyMs']) clean[f] = Number.isFinite(clean[f]) ? Math.round(clean[f]) : null;
      rows.push(clean);
      if (rows.length > max) rows.shift();
      return clean;
    },
    recent(n = 50) {
      return rows.slice(-n).reverse();
    },
    all() {
      return rows.slice();
    },
  };
}

// ---- provider calls (private: only the gate below uses them) -------------------------------------

async function send(fetchImpl, url, init, timeoutMs) {
  let r;
  try {
    r = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, timeoutMs)) });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new SarvamError('timeout', 'provider timed out');
    throw new SarvamError('http', 'provider unreachable');
  }
  if (r.status >= 300 && r.status < 400) throw new SarvamError('http', 'provider redirected (not followed)');
  if (!r.ok) throw new SarvamError('http', `provider answered ${r.status}`);
  return r;
}

async function sarvamTranscribe({ fetchImpl, key, audio, mime, languageCode, model, timeoutMs }) {
  const form = new FormData();
  const type = String(mime || 'audio/webm').split(';')[0] || 'audio/webm';
  const ext = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' }[type] || 'webm';
  // audio + model + language code only: no member id, phone or session data (T-17)
  form.append('file', new Blob([audio], { type }), `clip.${ext}`);
  form.append('model', model);
  form.append('language_code', languageCode);
  const r = await send(fetchImpl, `${SARVAM_BASE}/speech-to-text`, { method: 'POST', headers: { 'api-subscription-key': key }, body: form }, timeoutMs);
  const body = await r.json().catch(() => null);
  if (!body || typeof body.transcript !== 'string') throw new SarvamError('bad-response', 'no transcript in the provider answer');
  return { transcript: body.transcript.trim(), languageCode: typeof body.language_code === 'string' ? body.language_code : null };
}

async function sarvamSpeak({ fetchImpl, key, text, lang, pace, model, speaker, timeoutMs }) {
  const body = {
    text: String(text).slice(0, TTS_MAX_CHARS),
    language_code: TTS_LANGS[lang] || 'en-IN',
    model,
    speaker,
    pace: Math.min(2, Math.max(0.5, Number(pace) || 1)),
    speech_sample_rate: 22050,
    output_audio_codec: 'mp3',
  };
  const r = await send(fetchImpl, `${SARVAM_BASE}/text-to-speech`, { method: 'POST', headers: { 'api-subscription-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs);
  const out = await r.json().catch(() => null);
  const b64 = Array.isArray(out?.audios) ? out.audios[0] : null;
  if (typeof b64 !== 'string' || !b64) throw new SarvamError('bad-response', 'no audio in the provider answer');
  return { audio: Buffer.from(b64, 'base64'), mime: 'audio/mpeg' };
}

async function chatCall({ fetchImpl, provider, key, model, messages, timeoutMs, schema }) {
  const sarvam = provider === 'sarvam';
  const body = sarvam
    ? { model, messages, temperature: 0, max_tokens: 400, reasoning_effort: null } // thinking off: sarvam-105b thinks by default and the answer came back empty
    : { model: SUBQ_MODEL, messages, reasoning_effort: 'low', max_tokens: SUBQ_MAX_TOKENS, ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema } } } : {}) };
  const headers = sarvam ? { 'api-subscription-key': key, authorization: `Bearer ${key}`, 'content-type': 'application/json' } : { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const r = await send(fetchImpl, sarvam ? SARVAM_CHAT_URL : SUBQ_URL, { method: 'POST', headers, body: JSON.stringify(body) }, timeoutMs);
  const out = await r.json().catch(() => null);
  const content = out?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new SarvamError('bad-response', 'no answer in the provider reply');
  return content;
}

/** Restore inside the parsed values, so a real value with a quote can't break the JSON (Sentinel). */
function restoreJson(text, guard) {
  try {
    return JSON.stringify(guard.restoreArgs('', JSON.parse(text)));
  } catch {
    return guard.restore(text);
  }
}

/** Reasoning models may wrap the answer: drop <think>…</think> and ```json fences, keep the rest. */
export const stripWrapping = (s) =>
  String(s)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

// ---- the gate ------------------------------------------------------------------------------------

/**
 * createOutbound({ env, fetchImpl, record, log, now, makeGuard })
 *   record:    an outbound log (createOutboundLog) or null
 *   makeGuard: (terms) -> Guard (tests inject a broken one to prove the gate fails closed)
 */
export function createOutbound({ env = process.env, fetchImpl = globalThis.fetch, record = null, log = () => {}, now = () => Date.now(), makeGuard = (terms) => new Guard({ terms }) } = {}) {
  const note = (row) => {
    const clean = record?.add?.(row) || row;
    log(`[outbound] kind=${row.kind} provider=${row.provider} outcome=${row.outcome}${row.blocked ? ` blocked=${row.blocked}` : ''} latencyMs=${row.latencyMs ?? 0}`);
    return clean;
  };
  /** Build a Guard; never throws: a failure means nothing may be sent. */
  const guardFor = (terms) => {
    if (!Array.isArray(terms)) throw new OutboundRefused('terms_missing');
    try {
      return makeGuard(terms.filter((t) => typeof t === 'string'));
    } catch {
      throw new OutboundRefused('guard_error');
    }
  };
  /** Run a guard step: Blocked -> refused with the rule; anything else -> refused, fail closed. */
  const guarded = (fn) => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof Blocked) throw new OutboundRefused('blocked', e.rule);
      throw new OutboundRefused('guard_error');
    }
  };
  const refuse = (kind, provider, e, extra = {}) => {
    note({ societyId: extra.societyId, kind, provider, chars: extra.chars ?? null, bytes: extra.bytes ?? null, redacted: {}, blocked: e.blocked, latencyMs: 0, outcome: e.blocked ? 'blocked' : e.reason });
    throw e;
  };

  return {
    /** STT: audio + language code only. -> { transcript, languageCode } */
    async transcribe({ societyId = null, key, audio, mime, languageCode = 'unknown', model = SARVAM_STT_MODEL, timeoutMs = 8000 }) {
      const lang = STT_LANGS.includes(languageCode) ? languageCode : 'unknown';
      try {
        guardFor([]);
        guarded(() => check(normalise(`${model} ${lang}`))); // the only text in the request
      } catch (e) {
        if (e instanceof OutboundRefused) refuse('stt', 'sarvam', e, { societyId, bytes: audio?.length });
        throw e;
      }
      const t0 = now();
      let outcome = 'ok';
      try {
        const out = await sarvamTranscribe({ fetchImpl, key, audio, mime, languageCode: lang, model, timeoutMs });
        if (!out.transcript) outcome = 'empty';
        return out;
      } catch (e) {
        outcome = e instanceof SarvamError ? e.kind : 'error';
        throw e;
      } finally {
        note({ societyId, kind: 'stt', provider: 'sarvam', bytes: audio?.length ?? 0, redacted: {}, blocked: null, latencyMs: now() - t0, outcome });
      }
    },

    /**
     * TTS (L4). mode = GUARD_TTS: deidentified (her name, the society name and account digits are
     * removed; amounts and dates stay) | browser (only fixed prompts go; answers with figures are
     * spoken by the phone) | full (as written, still checked). terms: her names + the society names
     * (from the session, never the transcript); [] only for a fixed prompt.
     * -> { audio, mime, sentText }
     */
    async speak({ societyId = null, key, text, lang = 'ml', pace = 1, model = SARVAM_TTS_MODEL, speaker = SARVAM_TTS_SPEAKER, timeoutMs = 8000, terms, fixed = false, mode = guardTtsMode(env) }) {
      let sentText;
      let redacted = {};
      try {
        if (mode === 'browser' && !fixed) throw new OutboundRefused('browser-mode');
        // full: spoken as written, so no names are masked (the terms source must still exist)
        const guard = guardFor(mode === 'full' && Array.isArray(terms) ? [] : terms);
        const before = mode === 'deidentified' && !fixed ? deidentify(text, terms) : normalise(text);
        const masked = guarded(() => guard.strict(before));
        // A placeholder cannot be spoken: whatever Guard masked is left out of the audio.
        sentText = masked.replace(TOKEN, '').replace(/[ \t]{2,}/g, ' ').trim();
        redacted = guarded(() => guard.counts());
        if (before !== normalise(text)) redacted.DEIDENTIFIED = 1;
        if (!sentText) throw new OutboundRefused('empty');
      } catch (e) {
        if (e instanceof OutboundRefused) refuse('tts', 'sarvam', e, { societyId, chars: String(text ?? '').length });
        throw e;
      }
      const t0 = now();
      let outcome = 'ok';
      try {
        const clip = await sarvamSpeak({ fetchImpl, key, text: sentText, lang, pace, model, speaker, timeoutMs });
        return { ...clip, sentText };
      } catch (e) {
        outcome = e instanceof SarvamError ? e.kind : 'error';
        throw e;
      } finally {
        note({ societyId, kind: 'tts', provider: 'sarvam', chars: sentText.length, redacted, blocked: null, latencyMs: now() - t0, outcome });
      }
    },

    /** Which model providers are configured, in order (no keys). */
    chain: () => llmKeys(env).chain,

    /**
     * Intent fallback (L3): the guarded text only (strict), Sarvam then SubQ, within budgetMs.
     * -> { ok: true, content (restored), provider, latencyMs, redacted, attempts }
     *  | { ok: false, reason: 'no-provider'|'blocked'|'guard_error'|'terms_missing'|'failed', blocked, attempts }
     * attempts: [{ provider, outcome, latencyMs }] - for the answer trace ("fell back to: …").
     */
    async chatJson({ societyId = null, system, text, terms, schema = null, budgetMs = LLM_BUDGET_MS, sarvamTimeoutMs = SARVAM_LLM_TIMEOUT_MS }) {
      const { chain, keys } = llmKeys(env);
      if (!chain.length) return { ok: false, reason: 'no-provider', blocked: null, attempts: [] };
      let guard;
      let user;
      let redacted;
      try {
        guard = guardFor(terms);
        user = guarded(() => guard.strict(text));
        system = guarded(() => guard.lenient(system));
        redacted = guarded(() => guard.counts());
      } catch (e) {
        if (!(e instanceof OutboundRefused)) throw e;
        note({ societyId, kind: 'intent', provider: chain[0], chars: String(text ?? '').length, redacted: {}, blocked: e.blocked, latencyMs: 0, outcome: e.blocked ? 'blocked' : e.reason });
        return { ok: false, reason: e.blocked ? 'blocked' : e.reason, blocked: e.blocked, attempts: [] };
      }
      const messages = [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ];
      const start = now();
      const attempts = [];
      for (const provider of chain) {
        const left = budgetMs - (now() - start);
        if (left <= 50) break;
        const timeoutMs = provider === 'sarvam' ? Math.min(sarvamTimeoutMs, left) : left;
        const t0 = now();
        let outcome = 'ok';
        try {
          const content = await chatCall({ fetchImpl, provider, key: keys[provider], model: env.SARVAM_LLM_MODEL || SARVAM_LLM_MODEL, messages, timeoutMs, schema });
          const restored = restoreJson(stripWrapping(content), guard);
          attempts.push({ provider, outcome, latencyMs: now() - t0 });
          return { ok: true, content: restored, provider, latencyMs: now() - t0, redacted, attempts };
        } catch (e) {
          outcome = e instanceof SarvamError ? e.kind : 'error';
          attempts.push({ provider, outcome, latencyMs: now() - t0 });
        } finally {
          note({ societyId, kind: 'intent', provider, chars: user.length, redacted, blocked: null, latencyMs: now() - t0, outcome });
        }
      }
      return { ok: false, reason: 'failed', blocked: null, attempts };
    },
  };
}
