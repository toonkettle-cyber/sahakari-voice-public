// Hands-free conversation loop rules (pure, so they are testable without a browser).
//
// After an answer has been spoken:
//   'follow-up' - say "വേറെ എന്തെങ്കിലും അറിയണോ?" / "Anything else?", then listen again
//   'listen'    - listen again straight away (the reply itself already asked her to repeat)
//   'stop'      - stop listening (END, conversation mode off, or the loop was stopped)
export const NO_SPEECH_LIMIT = 2;

// Quiet mode (answers shown, not spoken) never starts the mic by itself: there is no spoken cue.
export function afterSpeaking({ kind, convoMode, active, quiet = false }) {
  if (!convoMode || !active || quiet || kind === 'end') return 'stop';
  if (kind === 'retry') return 'listen';
  return 'follow-up';
}

/** P3: with no question for this long, the app logs out by itself (shared family phones). */
export const CLIENT_IDLE_MS = 3 * 60 * 1000;
export const idleExpired = (lastActivityMs, nowMs, limitMs = CLIENT_IDLE_MS) => nowMs - lastActivityMs >= limitMs;

/** P4: the one-time speech notice must be accepted before the mic is first used on this device. */
export const needsSpeechNotice = (stored) => stored !== 'ok';

/** Nothing heard: ask again once; after NO_SPEECH_LIMIT in a row, stop listening. */
export function afterNoResult(consecutive) {
  return consecutive >= NO_SPEECH_LIMIT ? 'stop' : 'retry';
}

/** Pause after Sahakari stops speaking before the mic opens, so it doesn't hear the phone's own voice. */
export const LISTEN_DELAY_MS = 700;

const squash = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/**
 * Did the mic just hear Sahakari itself (the tail of the answer or of "വേറെ എന്തെങ്കിലും അറിയണോ?")?
 * True when what was heard is (part of) something it just spoke, or vice versa.
 */
export function isEcho(heard, spoken = []) {
  const h = squash(heard);
  if (h.length < 6) return false; // short words ("loan", "മതി") are real questions, never treated as echo
  return spoken.some((t) => {
    const s = squash(t);
    return s.length >= 6 && (s.includes(h) || h.includes(s));
  });
}

/**
 * In the hands-free loop, a silent listening window is not an error: the first one re-listens
 * quietly (no "say it again" bubble, nothing spoken); the second stops listening.
 */
export function onLoopSilence(consecutive) {
  return consecutive >= NO_SPEECH_LIMIT ? 'stop' : 'listen-again';
}

/**
 * M-ASK-05 escalation, read from a retry reply (the server keeps the counter in convo.misses and
 * resets it on any understood question):
 *   1st miss -> "say it again" + 3 example rows; mic stays on
 *   2nd miss -> gentle warning + the six things; type instead; office number
 *   3rd miss -> warning card, mic PAUSED (no listening loop), tap-only list of six, type instead,
 *               call the office, and a language switch: "Speak in English?" — or, if she is already
 *               speaking English, back to the society's own language.
 * talkLang: 'en' when she switched to English, else null (her society's language).
 */
export function escalation(reply, { societyLang = 'ml', talkLang = null } = {}) {
  const misses = reply?.kind === 'retry' ? Number(reply.misses) || 1 : 0;
  if (!misses) return null;
  const level = Math.min(misses, 3);
  const current = talkLang === 'en' ? 'en' : societyLang;
  return {
    level,
    rows: level >= 2 ? 'six' : 'three',
    warning: level >= 2,
    pauseMic: level >= 3 || Boolean(reply.pauseMic),
    offerType: level >= 2 || Boolean(reply.offerType),
    callOffice: level >= 2 && Boolean(reply.officePhone),
    switchTo: level >= 3 ? (current === 'en' ? societyLang : 'en') : null,
  };
}

/**
 * The "In a crowd? Turn on Quiet mode" tip: truly one-time. Shown once, after the first answer,
 * never again on this device once dismissed with ശരി (stored), and never twice in one visit even
 * when browser storage is blocked (shownThisVisit).
 */
export function shouldOfferQuietTip({ stored = null, shownThisVisit = false, quiet = false } = {}) {
  return !quiet && !shownThisVisit && stored !== 'seen';
}
