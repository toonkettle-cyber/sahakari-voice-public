// F1 speech-to-text slot, POST /api/stt (ADR-09, boundary B5, threat T-17).
//
//   STT_PROVIDER = browser (default) | sarvam | wispr | bhashini
//   STT_API_KEY  = the provider key (server-side only; never in any response)
//
// sarvam + key: the member app records a short clip (<= 15 s), posts it here with her session
// cookie, and gets { transcript, languageCode } back. The clip is forwarded to Sarvam (8 s timeout)
// and never stored; the log line holds provider, duration, size, latency and outcome only.
// Anything else (no key, error, timeout) -> an error the app reads as "use the phone's own voice
// recognition". Wispr Flow needs approval from the Flow team and Bhashini is not wired up, so those
// are slots only: they say so, and no unofficial SDKs are used.
// L2/L4: the clip goes out only through the outbound gate (cloud/outbound.js): audio + language code
// only, no member id, phone or session data; one outbound-log row per call.
import express from 'express';
import { createOutbound, OutboundRefused, SarvamError, STT_LANGS, SARVAM_STT_MODEL } from './outbound.js';

export const STT_PROVIDERS = Object.freeze(['browser', 'wispr', 'sarvam', 'bhashini']);
export const MAX_AUDIO_BYTES = 1024 * 1024; // 1 MB cap (F1)
export const STT_TIMEOUT_MS = 8000;
export const SPEECH_LIMIT_PER_HOUR = 120; // clips per member (or call) per hour, on top of the query limits
const LIVE = ['sarvam'];

export function sttMode(env = process.env) {
  const provider = STT_PROVIDERS.includes(env.STT_PROVIDER) ? env.STT_PROVIDER : 'browser';
  if (provider === 'browser') return { provider, status: 'browser speech' };
  if (!env.STT_API_KEY) return { provider, status: 'key not set' };
  return { provider, status: LIVE.includes(provider) ? 'key set' : 'key set (provider call not implemented in the demo)' };
}

/** True when audio really goes to a provider (the app then records clips instead of browser speech). */
export const sttLive = (env = process.env) => sttMode(env).status === 'key set';

/** Small sliding-hour counter per caller key (member or call), so the key cannot be used as a free proxy. */
export function createSpeechLimiter({ now = () => Date.now(), perHour = SPEECH_LIMIT_PER_HOUR } = {}) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const list = (hits.get(key) || []).filter((x) => x > t - 3600e3);
    if (list.length >= perHour) return hits.set(key, list), false;
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  };
}

/**
 * authorize(req) -> a caller key ("A:A1001") for a live member session, or null. No anonymous
 * transcription (F1). fetchImpl is injected by tests: no network in tests.
 */
export function createSttRouter({ env = process.env, authorize = () => null, fetchImpl = globalThis.fetch, log = console.log, now = () => Date.now(), timeoutMs = STT_TIMEOUT_MS, limiter = createSpeechLimiter({ now }), outbound = createOutbound({ env, fetchImpl, now }) } = {}) {
  const r = express.Router();
  const raw = express.raw({ type: () => true, limit: MAX_AUDIO_BYTES });
  r.post(
    '/',
    (req, res, next) => {
      const { provider } = sttMode(env);
      if (provider === 'browser') return res.status(501).json({ error: 'browser speech in use', provider, fallback: 'browser' });
      if (!env.STT_API_KEY) return res.status(503).json({ error: 'key not set', provider });
      next();
    },
    (req, res, next) => raw(req, res, (err) => (err ? res.status(err.status === 413 ? 413 : 400).json({ error: err.status === 413 ? 'audio too large (1 MB max)' : 'bad audio', fallback: 'browser' }) : next())),
    async (req, res) => {
      const { provider } = sttMode(env);
      const who = authorize(req);
      if (!who) return res.status(401).json({ error: 'not logged in' });
      if (!LIVE.includes(provider)) return res.status(501).json({ error: 'provider call not implemented in the demo', provider, fallback: 'browser' });
      if (!req.body?.length) return res.status(400).json({ error: 'expected short audio in the request body' });
      if (!limiter(who)) return res.status(429).json({ error: 'too many voice clips this hour', fallback: 'browser' });
      const lang = STT_LANGS.includes(req.query.lang) ? req.query.lang : 'unknown';
      const ms = Math.min(60000, Math.max(0, Number(req.query.ms) || 0));
      const t0 = now();
      let outcome = 'ok';
      try {
        const societyId = String(who).split(':')[0] || null;
        const out = await outbound.transcribe({ societyId, key: env.STT_API_KEY, audio: req.body, mime: req.get('content-type'), languageCode: lang, model: env.SARVAM_STT_MODEL || SARVAM_STT_MODEL, timeoutMs });
        if (!out.transcript) outcome = 'empty';
        res.json({ transcript: out.transcript, languageCode: out.languageCode, provider });
      } catch (e) {
        if (e instanceof OutboundRefused) {
          outcome = 'refused';
          return res.status(502).json({ error: 'speech not sent (Shadow Guard)', fallback: 'browser' });
        }
        outcome = e instanceof SarvamError ? e.kind : 'error';
        res.status(outcome === 'timeout' ? 504 : 502).json({ error: outcome === 'timeout' ? 'speech service timed out' : 'speech service error', fallback: 'browser' });
      } finally {
        // provider, duration, size, latency, outcome: never the audio, never the transcript
        log(`[stt] provider=${provider} ms=${ms} bytes=${req.body.length} latencyMs=${now() - t0} outcome=${outcome}`);
      }
    },
  );
  return r;
}
