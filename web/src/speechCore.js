// F1/F2/F5 speech plumbing without React or browser globals, so node tests can run it.
//   - speaking speed (slow 0.85 / normal 1.0; default slow for Malayalam societies)
//   - which server speech is live (GET /api/speech)
//   - POST /api/tts (answer text -> clip) and POST /api/stt (clip -> transcript)
//   - the silence check used while recording a clip
// Every call takes fetchImpl so tests pass a mock: no network in tests.

/** F5 speaking speed. The same numbers go to Sarvam's `pace` and to speechSynthesis.rate. */
export const SPEECH_RATES = Object.freeze({ slow: 0.85, normal: 1 });
export const defaultRateFor = (societyLang) => (societyLang === 'ml' ? 'slow' : 'normal');
/** The member's choice if she made one, else the society default -> 'slow' | 'normal'. */
export const ratePref = (pref, societyLang) => (SPEECH_RATES[pref] ? pref : defaultRateFor(societyLang));
export const rateValue = (pref, societyLang) => SPEECH_RATES[ratePref(pref, societyLang)];

export const BROWSER_SPEECH = Object.freeze({ stt: 'browser', tts: 'browser', label: 'Speech: browser' });

/** GET /api/speech -> { stt, tts, label }; anything wrong -> browser speech. */
export async function fetchSpeechConfig(fetchImpl = globalThis.fetch) {
  try {
    const r = await fetchImpl('/api/speech', { cache: 'no-store' });
    if (!r.ok) return BROWSER_SPEECH;
    const b = await r.json();
    return { stt: b.stt === 'sarvam' ? 'sarvam' : 'browser', tts: b.tts === 'sarvam' ? 'sarvam' : 'browser', label: String(b.label || '') };
  } catch {
    return BROWSER_SPEECH;
  }
}

const TTS_LANGS = ['ml', 'hi', 'kn', 'en'];
/** What the server voice should say: the local text in the society language (Sarvam has ml/hi/kn voices), else English. */
export function ttsText({ textLocal, textMl, textEn, lang = 'ml' } = {}) {
  const local = textLocal ?? textMl;
  if (local && TTS_LANGS.includes(lang)) return { text: String(local), lang };
  if (textEn) return { text: String(textEn), lang: 'en' };
  return null;
}

/** POST /api/tts -> audio Blob, or null (no key, not allowed, error, timeout): the caller then uses speechSynthesis. */
export async function requestTts({ fetchImpl = globalThis.fetch, text, lang, rate, callId, signal, timeoutMs = 6000 }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const onAbort = () => ctl.abort();
  signal?.addEventListener?.('abort', onAbort);
  try {
    const r = await fetchImpl('/api/tts', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, lang, rate, ...(callId ? { callId } : {}) }),
      signal: ctl.signal,
    });
    if (!r.ok || !/^audio\//.test(r.headers.get('content-type') || '')) return null;
    const blob = await r.blob();
    return blob.size ? blob : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

/** Recognition language -> the hint sent with the clip ('unknown' = let the provider detect it). */
export const sttLangFor = (bcp) => (['ml-IN', 'hi-IN', 'kn-IN', 'en-IN'].includes(bcp) ? bcp : 'unknown');

/** POST /api/stt -> { transcript, languageCode }; throws (with .status) so the caller falls back to browser speech. */
export async function transcribeClip({ fetchImpl = globalThis.fetch, blob, lang, ms = 0, timeoutMs = 10000 }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`/api/stt?lang=${encodeURIComponent(sttLangFor(lang))}&ms=${Math.round(ms)}`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': (blob?.type || 'audio/webm').split(';')[0] },
      body: blob,
      signal: ctl.signal,
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || typeof body.transcript !== 'string') throw Object.assign(new Error(body.error || `HTTP ${r.status}`), { status: r.status });
    return { transcript: body.transcript.trim(), languageCode: body.languageCode || null };
  } catch (e) {
    if (e?.name === 'AbortError') throw Object.assign(new Error('timeout'), { status: 0 });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export const CLIP_MAX_MS = 15000; // F1: at most 15 s
export const CLIP_SILENCE_MS = 1500; // F1 / 03 voice states: stop after 1.5 s of silence
export const CLIP_NO_SPEECH_MS = 7000;

/**
 * Silence check for a recording. Feed it the input level (RMS 0..1) every ~50 ms with the time
 * since the start: -> 'speech' (first loud frame) | 'go' | 'stop' (1.5 s quiet after speech) |
 * 'no-speech' (nothing loud for 7 s) | 'max' (15 s). The first 300 ms set the room's noise floor,
 * so a noisy hall needs a louder voice to count as speech.
 */
export function createSilenceDetector({ base = 0.015, factor = 2.5, calibrateMs = 300, silenceMs = CLIP_SILENCE_MS, noSpeechMs = CLIP_NO_SPEECH_MS, maxMs = CLIP_MAX_MS } = {}) {
  let floorSum = 0;
  let floorN = 0;
  let threshold = base;
  let heard = false;
  let lastLoud = 0;
  return {
    get heard() {
      return heard;
    },
    get threshold() {
      return threshold;
    },
    update(level, t) {
      if (t >= maxMs) return 'max';
      if (t < calibrateMs) {
        floorSum += level;
        floorN += 1;
        threshold = Math.max(base, (floorSum / floorN) * factor);
        return 'go';
      }
      if (level > threshold) {
        lastLoud = t;
        if (!heard) {
          heard = true;
          return 'speech';
        }
        return 'go';
      }
      if (heard && t - lastLoud >= silenceMs) return 'stop';
      if (!heard && t >= noSpeechMs) return 'no-speech';
      return 'go';
    },
  };
}
