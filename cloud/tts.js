// F2 text-to-speech slot, POST /api/tts (ADR-09, boundary B5, threat T-17).
//
//   TTS_PROVIDER = browser (default) | sarvam
//   TTS_API_KEY  = the provider key; may be left empty to reuse STT_API_KEY when both are Sarvam
//
// Body { text, lang: ml|hi|kn|en, rate: slow|normal, callId? } -> a short mp3 clip. The app plays
// it; on any error it falls back to the phone's speechSynthesis, as before.
// Who may ask: a member session (her answers), a live /phone simulator call (its prompts and
// answers), or anyone for a FIXED prompt (a whole string from /lang with no placeholders), so the
// login screens can speak too without the key becoming a free speech service.
// Cache: fixed prompts only, keyed by language + rate, in memory. A text with an amount or any
// multi-digit number is never cached (C2 data), even if it matched a fixed string.
// L4 (T-17): text goes out only through the outbound gate (cloud/outbound.js) under GUARD_TTS:
//   deidentified (default) - her name, the society name and account digits are removed first;
//                            amounts and dates stay (they cannot be tied to a person without the name)
//   browser                - fixed prompts by Sarvam; answers with figures are spoken by the phone
//   full                   - as written (still checked by Shadow Guard)
// Anything Shadow Guard refuses is not sent; the app speaks it with the phone's own voice.
import express from 'express';
import { LANG } from './lang.js';
import { createOutbound, OutboundRefused, SarvamError, TTS_LANGS, SARVAM_TTS_MODEL, SARVAM_TTS_SPEAKER, guardTtsMode } from './outbound.js';
import { createSpeechLimiter, sttMode, sttLive } from './stt.js';

export const TTS_PROVIDERS = Object.freeze(['browser', 'sarvam']);
export const TTS_MAX_TEXT = 600;
export const TTS_TIMEOUT_MS = 8000;
export const TTS_CACHE_MAX = 300;
/** F5 speaking speed: provider pace and browser speechSynthesis.rate use the same numbers. */
export const SPEECH_PACE = Object.freeze({ slow: 0.85, normal: 1 });
/** F5 default: slow for Malayalam societies, normal otherwise. */
export const defaultRateFor = (societyLang) => (societyLang === 'ml' ? 'slow' : 'normal');

export function ttsKey(env = process.env) {
  if (env.TTS_API_KEY) return env.TTS_API_KEY;
  return env.STT_PROVIDER === 'sarvam' ? env.STT_API_KEY || '' : '';
}

export function ttsMode(env = process.env) {
  const provider = TTS_PROVIDERS.includes(env.TTS_PROVIDER) ? env.TTS_PROVIDER : 'browser';
  if (provider === 'browser') return { provider, status: 'browser speech' };
  return { provider, status: ttsKey(env) ? 'key set' : 'key not set' };
}
export const ttsLive = (env = process.env) => ttsMode(env).status === 'key set';

/** Every whole string in the language files without {placeholders}: the only texts that may be cached. */
export function fixedPrompts(langs = LANG) {
  const set = new Set();
  const walk = (v) => {
    if (typeof v === 'string') {
      if (!v.includes('{')) set.add(v.trim());
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  Object.values(langs).forEach(walk);
  return set;
}

/** Amounts, account numbers, dates: anything with ₹ or two digits in a row (any script) is not cacheable. */
export const hasNumbers = (text) => /₹|rs\.?\s*\d|\p{Nd}\s*\p{Nd}/iu.test(String(text));

export function createTtsCache(max = TTS_CACHE_MAX, fixed = fixedPrompts()) {
  const map = new Map();
  const cacheable = (text) => fixed.has(String(text).trim()) && !hasNumbers(text);
  const k = (lang, rate, text) => `${lang}|${rate}|${String(text).trim()}`;
  return {
    cacheable,
    get: (lang, rate, text) => (cacheable(text) ? map.get(k(lang, rate, text)) || null : null),
    put(lang, rate, text, clip) {
      if (!cacheable(text)) return false;
      if (map.size >= max) map.delete(map.keys().next().value);
      map.set(k(lang, rate, text), clip);
      return true;
    },
    keys: () => [...map.keys()],
    get size() {
      return map.size;
    },
  };
}

/**
 * authorize(req) -> { key, societyLang?, rate?, societyId?, terms? } for a member session or a live
 * simulator call, else null. terms = her names + the society names (from the session, never the text).
 */
export function createTtsRouter({ env = process.env, authorize = () => null, fetchImpl = globalThis.fetch, log = console.log, now = () => Date.now(), timeoutMs = TTS_TIMEOUT_MS, cache = createTtsCache(), limiter = createSpeechLimiter({ now, perHour: 300 }), outbound = createOutbound({ env, fetchImpl, now }) } = {}) {
  const r = express.Router();
  r.post('/', async (req, res) => {
    const { provider } = ttsMode(env);
    if (provider === 'browser') return res.status(501).json({ error: 'browser speech in use', provider, fallback: 'browser' });
    if (!ttsKey(env)) return res.status(503).json({ error: 'key not set', provider });
    const { text, lang } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || text.length > TTS_MAX_TEXT) return res.status(400).json({ error: `text must be 1-${TTS_MAX_TEXT} characters` });
    if (!TTS_LANGS[lang]) return res.status(400).json({ error: 'lang must be ml, hi, kn or en' });
    const who = authorize(req);
    const fixed = cache.cacheable(text);
    if (!who && !fixed) return res.status(401).json({ error: 'not logged in' });
    const rate = SPEECH_PACE[req.body.rate] ? req.body.rate : who?.rate && SPEECH_PACE[who.rate] ? who.rate : defaultRateFor(who?.societyLang);
    const hit = cache.get(lang, rate, text);
    if (hit) return res.set('X-Speech-Cache', 'hit').type(hit.mime).send(hit.audio);
    if (!limiter(who?.key || `anon:${req.ip}`)) return res.status(429).json({ error: 'too much speech this hour', fallback: 'browser' });
    const t0 = now();
    let outcome = 'ok';
    try {
      // Fixed prompts carry no personal data; anything else needs the private terms (fails closed without them).
      const terms = fixed ? (Array.isArray(who?.terms) ? who.terms : []) : who?.terms;
      const { sentText: _sent, ...clip } = await outbound.speak({ societyId: who?.societyId ?? null, key: ttsKey(env), text, lang, pace: SPEECH_PACE[rate], model: env.SARVAM_TTS_MODEL || SARVAM_TTS_MODEL, speaker: env.SARVAM_TTS_SPEAKER || SARVAM_TTS_SPEAKER, timeoutMs, terms, fixed, mode: guardTtsMode(env) });
      cache.put(lang, rate, text, clip);
      res.set('X-Speech-Cache', 'miss').type(clip.mime).send(clip.audio);
    } catch (e) {
      if (e instanceof OutboundRefused) {
        outcome = e.reason === 'browser-mode' ? 'browser-mode' : 'refused';
        if (e.reason === 'browser-mode') return res.status(501).json({ error: 'answers are spoken by the phone (GUARD_TTS=browser)', provider, fallback: 'browser' });
        return res.status(422).json({ error: 'not sent (Shadow Guard)', fallback: 'browser' });
      }
      outcome = e instanceof SarvamError ? e.kind : 'error';
      res.status(outcome === 'timeout' ? 504 : 502).json({ error: outcome === 'timeout' ? 'speech service timed out' : 'speech service error', fallback: 'browser' });
    } finally {
      // never the text: it may hold her balance
      log(`[tts] provider=${provider} lang=${lang} rate=${rate} chars=${text.length} latencyMs=${now() - t0} outcome=${outcome}`);
    }
  });
  return r;
}

/** One line for admin/operator screens and the app: no key, ever. */
export function speechStatus(env = process.env) {
  const stt = sttMode(env);
  const tts = ttsMode(env);
  const liveStt = sttLive(env) ? stt.provider : 'browser';
  const liveTts = ttsLive(env) ? tts.provider : 'browser';
  let label;
  if (liveStt === 'sarvam' && liveTts === 'sarvam') label = 'Speech: Sarvam';
  else if (liveStt === 'sarvam') label = 'Speech: Sarvam (listening; voice: browser)';
  else if (liveTts === 'sarvam') label = 'Speech: Sarvam (voice; listening: browser)';
  else if (stt.status.startsWith('key set')) label = `Speech: browser (${stt.provider} not wired up)`;
  else label = 'Speech: browser (key not set)';
  return { stt: liveStt, tts: liveTts, sttStatus: stt.status, ttsStatus: tts.status, label, guardTts: guardTtsMode(env) };
}
