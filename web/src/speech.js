// Voice in and voice out.
//   In:  Sarvam speech-to-text through POST /api/stt when the server has the key (F1, logged-in
//        members only), else the browser's Web Speech API, as before.
//   Out: Sarvam text-to-speech through POST /api/tts when the server has the key (F2), else
//        speechSynthesis, as before. Same speak() / stopSpeaking() for every caller.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getPref, setPref } from './prefs.js';
import { SPEECH_RATES, ratePref, rateValue, BROWSER_SPEECH, fetchSpeechConfig, ttsText, requestTts, transcribeClip } from './speechCore.js';
import { startRecording, canRecord } from './recorder.js';

export { SPEECH_RATES, ratePref };

// Which server speech is live (GET /api/speech, once per page load). Browser speech until it answers.
let speechCfg = BROWSER_SPEECH;
const cfgReady = typeof window !== 'undefined' && typeof fetch !== 'undefined' ? fetchSpeechConfig().then((c) => (speechCfg = c)) : Promise.resolve(BROWSER_SPEECH);
export const speechConfig = () => cfgReady;
let sttFailed = false; // after one failure this page keeps to the phone's own recognition
const useServerStt = () => speechCfg.stt === 'sarvam' && canRecord && !sttFailed;
/** True when the server sends clips to Sarvam (the speech notice then names it, T-17). */
export const serverSttLive = () => speechCfg.stt === 'sarvam';

// The society's language decides the default speed (F5): App sets it when a society is chosen.
let societyLang = 'ml';
export const setSpeechSociety = (lang) => (societyLang = lang || 'ml');

/** F5: change her speed on this device and in her session (so server voice uses it too). */
export function chooseSpeechRate(v) {
  if (!SPEECH_RATES[v]) return;
  setPref('speechRate', v);
  fetch('/api/session/prefs', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ speechRate: v }) }).catch(() => {});
}

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canListen = Boolean(SR);

/**
 * useSpeechRecognition({ onFinal }) -> { listening, interim, error, lang, start, stop }
 * Tries ml-IN first; if the browser says the language is not supported, retries in en-IN.
 */
export const MIC_ERRORS = ['not-allowed', 'service-not-allowed', 'network', 'audio-capture', 'no-speech', 'language-not-supported', 'insecure'];

/** Browser error code -> one of MIC_ERRORS or 'other' (used to pick the message shown). */
export function micErrorKind(code) {
  return MIC_ERRORS.includes(code) ? code : 'other';
}

/** Errors that mean "nothing usable was heard": the member is asked to say it again. */
export const NO_RESULT_ERRORS = ['no-speech', 'audio-capture'];

/**
 * What to do when a recognition session ends (pure, so it is testable without a browser).
 * -> { kind: 'final', text } | { kind: 'no-result', code } | { kind: 'error', code }
 * An empty transcript with no error counts as 'no-speech'.
 */
export function recognitionOutcome({ finalText = '', lastText = '', errorCode = null } = {}) {
  const text = (finalText || lastText || '').trim();
  if (text) return { kind: 'final', text };
  if (!errorCode || NO_RESULT_ERRORS.includes(errorCode)) return { kind: 'no-result', code: errorCode || 'no-speech' };
  return { kind: 'error', code: errorCode };
}

/** The same "ഒന്നുകൂടി പറയാമോ?" reply + 3 examples as the server's low-confidence path, built from /lang. */
export function noResultReply(ml, en) {
  return {
    kind: 'retry',
    intent: null,
    textMl: ml.retry,
    textEn: en.retry,
    examples: ml.examples.map((q, i) => ({ ml: q, en: en.examples[i] })),
  };
}

/**
 * server: true on screens behind a member session (the ask screen): when Sarvam is live, a clip is
 * recorded and sent to /api/stt; on any failure the phone's own recognition takes over (note: 'phone').
 */
export function useSpeechRecognition({ onFinal, onNoResult, lang = 'ml-IN', server = false }) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false); // clip sent, waiting for the transcript (THINKING)
  const [note, setNote] = useState(null); // 'phone' = fell back to the phone's voice recognition
  const serverRef = useRef(server);
  serverRef.current = server;
  const [stage, setStage] = useState(null); // 'starting' | 'audio' | 'speech'
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null); // raw browser error code
  const langRef = useRef(lang);
  // English mode can switch the language while the screen is open
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  const recRef = useRef(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const onNoResultRef = useRef(onNoResult);
  onNoResultRef.current = onNoResult;

  const startBrowser = useCallback(() => {
    if (!SR) return setError('unsupported');
    if (!window.isSecureContext) return setError('insecure'); // Chrome blocks the mic on plain-http IP addresses
    const old = recRef.current;
    recRef.current = null;
    old?.abort();
    const rec = new SR();
    rec.lang = langRef.current;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let lastText = '';
    let errorCode = null;
    let retried = false;

    rec.onstart = () => setStage('starting');
    rec.onaudiostart = () => setStage('audio');
    rec.onspeechstart = () => setStage('speech');
    rec.onresult = (e) => {
      let text = '';
      let fin = '';
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += e.results[i][0].transcript;
      }
      if (fin) finalText = fin;
      lastText = text;
      setInterim(text);
    };
    rec.onerror = (e) => {
      if (e.error === 'language-not-supported' && langRef.current !== 'en-IN') {
        langRef.current = 'en-IN';
        retried = true;
        return;
      }
      if (e.error === 'aborted') return;
      errorCode = e.error || 'other';
      setError(errorCode);
      if (typeof console !== 'undefined') console.warn('[sahakari] speech recognition error:', e.error, e.message || '');
    };
    rec.onend = () => {
      if (recRef.current !== rec) return; // an older recogniser ending; not ours any more
      recRef.current = null;
      setListening(false);
      setStage(null);
      if (retried) return startBrowser();
      // Some browsers end without marking the result final: use the last interim text.
      const out = recognitionOutcome({ finalText, lastText, errorCode });
      if (out.kind === 'final') return onFinalRef.current?.(out.text);
      if (!errorCode) setError('no-speech');
      if (out.kind === 'no-result') onNoResultRef.current?.(out.code);
    };

    setError(null);
    setInterim('');
    setStage('starting');
    setListening(true);
    recRef.current = rec;
    try {
      rec.start();
    } catch (e) {
      recRef.current = null;
      setListening(false);
      setStage(null);
      setError('other');
      console.warn('[sahakari] speech recognition start failed:', e);
    }
  }, []);

  /** F1: one clip -> /api/stt -> onFinal(transcript). Any failure -> browser recognition (she says it again). */
  const startClip = useCallback(() => {
    const old = recRef.current;
    recRef.current = null;
    old?.abort();
    setError(null);
    setInterim('');
    setStage('starting');
    setListening(true);
    const rec = startRecording({ onSpeech: () => recRef.current === handle && setStage('speech') });
    const handle = { stop: () => rec.stop(), abort: () => rec.abort() };
    recRef.current = handle;
    setStage('audio');
    const fallBack = (why) => {
      sttFailed = true;
      setNote('phone');
      if (typeof console !== 'undefined') console.warn('[sahakari] server speech-to-text unavailable, using the phone:', why);
      startBrowser();
    };
    rec.done.then(
      async ({ blob, ms, heard, aborted }) => {
        if (recRef.current !== handle || aborted) return; // cancelled
        recRef.current = null;
        setListening(false);
        setStage(null);
        if (!heard || !blob.size) {
          setError('no-speech');
          return onNoResultRef.current?.('no-speech');
        }
        setTranscribing(true);
        let out;
        try {
          out = await transcribeClip({ blob, lang: langRef.current, ms });
        } catch (e) {
          setTranscribing(false);
          return fallBack(e.message);
        }
        setTranscribing(false);
        if (out.transcript) return onFinalRef.current?.(out.transcript);
        setError('no-speech');
        onNoResultRef.current?.('no-speech');
      },
      (e) => {
        if (recRef.current !== handle) return;
        recRef.current = null;
        setListening(false);
        setStage(null);
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return setError('not-allowed');
        if (e?.name === 'NotFoundError') return setError('audio-capture');
        fallBack(e?.message || 'recorder failed');
      },
    );
  }, [startBrowser]);

  const start = useCallback(() => {
    if (serverRef.current && useServerStt() && window.isSecureContext) return startClip();
    return startBrowser();
  }, [startBrowser, startClip]);

  const stop = useCallback(() => recRef.current?.stop(), []);
  /** S-M5L "Cancel": stop listening and drop what was heard (nothing is asked). */
  const cancel = useCallback(() => {
    const r = recRef.current;
    recRef.current = null;
    r?.abort();
    setListening(false);
    setStage(null);
    setInterim('');
  }, []);
  useEffect(
    () => () => {
      const r = recRef.current;
      recRef.current = null;
      r?.abort();
    },
    [],
  );

  return { listening, transcribing, note, stage, interim, error, lang: langRef.current, start, stop, cancel };
}

/** Voices load asynchronously in Chrome: if the list is empty, wait for voiceschanged (up to timeoutMs). */
export function loadVoices(synth = window.speechSynthesis, timeoutMs = 1000) {
  return new Promise((resolve) => {
    if (!synth) return resolve([]);
    const now = synth.getVoices();
    if (now.length) return resolve(now);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.('voiceschanged', finish);
      clearTimeout(timer);
      resolve(synth.getVoices());
    };
    synth.addEventListener?.('voiceschanged', finish);
    const timer = setTimeout(finish, timeoutMs);
  });
}

const langOf = (v) => (v.lang || '').replace('_', '-').toLowerCase();

/** Pick the voice for a language code ('ml' | 'hi' | 'en'): xx-IN first, then any xx voice. */
export function pickVoice(voices, code) {
  return voices.find((v) => langOf(v) === `${code}-in`) || voices.find((v) => langOf(v).startsWith(code)) || null;
}

/** Rough upper bound for how long an utterance takes, so a lost `onend` never stalls the loop. */
export const speechTimeoutMs = (text, rate = 0.9) => 4000 + Math.ceil((String(text).length * 110) / rate);

/** iOS/Android only allow speech after a user gesture: call this from the first mic tap. */
export function primeSpeech() {
  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance === 'undefined') return;
  try {
    const u = new window.SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
  } catch {
    /* ignore */
  }
}

/**
 * Speak an answer in the society's language (lang 'ml' | 'hi'; textLocal, or textMl for older
 * replies). With server voice (F2) the local text is spoken by Sarvam; otherwise, if the device has
 * no voice for it, the English text is spoken with an en-IN/en voice instead (the local text is
 * always on screen).
 * Calls onVoice('ml' | 'hi' | 'en' | 'none') as soon as speech starts, and returns a Promise that
 * resolves to the same value when speech ENDS (onend, stopSpeaking, error, or a safety timeout).
 * rate: a number, or left out for her speed (F5: her choice, else slow for ml societies).
 * callId: the /phone simulator's call, which lets an unsigned-in caller hear server voice (F3).
 */
export const speechRate = (pref, lang = societyLang) => rateValue(pref, lang);

let speakGen = 0;
let ttsAbort = null;
let clip = null; // { audio, url, finish }

function endClip() {
  const c = clip;
  clip = null;
  if (!c) return;
  try {
    c.audio.pause();
  } catch {
    /* ignore */
  }
  URL.revokeObjectURL(c.url);
  c.finish();
}

function playClip(blob, kind, onVoice) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    let done = false;
    const finish = (v = kind) => {
      if (done) return;
      done = true;
      if (clip?.audio === audio) {
        clip = null;
        URL.revokeObjectURL(url);
      }
      resolve(v);
    };
    clip = { audio, url, finish: () => finish(kind) };
    audio.onended = () => finish(kind);
    audio.onerror = () => finish(null);
    audio.play().then(
      () => onVoice?.(kind),
      () => finish(null), // autoplay refused: the caller falls back to speechSynthesis
    );
  });
}

export async function speak(reply, { onVoice, rate, callId, societyLang: sLang } = {}) {
  const { textLocal, textMl, textEn, lang = 'ml' } = reply;
  const my = ++speakGen;
  endClip();
  window.speechSynthesis?.cancel();
  const pref = ratePref(getPref('speechRate'), sLang || societyLang);
  await cfgReady;
  if (my !== speakGen) return 'none';
  if (speechCfg.tts === 'sarvam' && typeof Audio !== 'undefined') {
    const pick = ttsText(reply);
    if (pick) {
      ttsAbort = new AbortController();
      const asked = typeof rate === 'number' ? (rate < 0.95 ? 'slow' : 'normal') : pref;
      const blob = await requestTts({ text: pick.text, lang: pick.lang, rate: asked, callId, signal: ttsAbort.signal });
      if (my !== speakGen) return 'none'; // stopped (barge-in) while the clip was on its way
      if (blob) {
        const played = await playClip(blob, pick.lang, onVoice);
        if (played || my !== speakGen) return played || 'none';
      }
    }
  }
  return speakBrowser({ textLocal, textMl, textEn, lang }, { onVoice, rate: typeof rate === 'number' ? rate : SPEECH_RATES[pref] });
}

async function speakBrowser({ textLocal, textMl, textEn, lang = 'ml' }, { onVoice, rate }) {
  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance === 'undefined') {
    onVoice?.('none');
    return 'none';
  }
  const voices = await loadVoices(synth);
  synth.cancel();
  const local = textLocal ?? textMl;
  const localVoice = pickVoice(voices, lang);
  let text, voice, bcp, kind;
  if (localVoice && local) [text, voice, bcp, kind] = [local, localVoice, `${lang}-IN`, lang];
  else if (textEn) [text, voice, bcp, kind] = [textEn, pickVoice(voices, 'en'), 'en-IN', 'en'];
  else {
    onVoice?.('none');
    return 'none';
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(kind);
    };
    const u = new window.SpeechSynthesisUtterance(text);
    u.lang = bcp;
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onend = finish;
    u.onerror = finish;
    const timer = setTimeout(finish, speechTimeoutMs(text, u.rate));
    synth.speak(u);
    onVoice?.(kind);
  });
}

export function stopSpeaking() {
  speakGen++;
  ttsAbort?.abort();
  ttsAbort = null;
  endClip();
  window.speechSynthesis?.cancel();
}
