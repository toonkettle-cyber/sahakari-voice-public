// A4 (S-M9, error matrix in 03): client resilience for bad venue Wi-Fi. Pure functions, no React,
// so they are testable in Node.
import { keywordIntent } from '../../shared/intent.js';

/** Time the app waits for /api/ask before it says the society system is slow. */
export const ASK_TIMEOUT_MS = 8000;
/** How often the health ping runs while the app thinks it is offline. */
export const HEALTH_PING_MS = 15000;

/**
 * What to do with a speech-recognition error (never a silent failure).
 * -> { kind, offerType, listenAgain }  kind = the ui.micErrors key to show.
 *   offerType   - show the one-tap "Type instead" button
 *   listenAgain - the mic may simply be tried again (nothing is broken)
 */
export function speechErrorAction(code) {
  switch (code) {
    case 'no-speech':
      return { kind: 'no-speech', offerType: true, listenAgain: true };
    case 'audio-capture':
      return { kind: 'audio-capture', offerType: true, listenAgain: true };
    case 'network':
      return { kind: 'network', offerType: true, listenAgain: false };
    case 'not-allowed':
    case 'service-not-allowed':
    case 'insecure':
    case 'language-not-supported':
      return { kind: code, offerType: true, listenAgain: false };
    case 'aborted':
      return null; // we stopped it ourselves
    default:
      return { kind: 'other', offerType: true, listenAgain: true };
  }
}

/** Reads are safe to send twice; END (logs out) and DEPOSIT (payment demo) are not retried. */
const NO_RETRY = new Set(['END', 'DEPOSIT']);
export function isRetryable(transcript) {
  const { intent } = keywordIntent(transcript);
  return !NO_RETRY.has(intent);
}

export class AskTimeout extends Error {
  constructor() {
    super('timeout');
    this.code = 'TIMEOUT';
  }
}

/**
 * Runs fn(signal) and rejects with AskTimeout after ms (the request is aborted).
 * timers is injectable for tests.
 */
export function withTimeout(fn, ms = ASK_TIMEOUT_MS, timers = globalThis) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = timers.setTimeout(() => {
      ctrl?.abort();
      reject(new AskTimeout());
    }, ms);
  });
  return Promise.race([Promise.resolve().then(() => fn(ctrl?.signal)), timeout]).finally(() => timers.clearTimeout(timer));
}

/**
 * One automatic retry on a timeout or a network failure, for read questions only (GET-type).
 * onRetry() is called before the second try (the app shows "The society system is slow. Trying again…").
 * Errors with an HTTP status (401 session ended, 400…) are never retried.
 */
export async function askWithRetry(send, transcript, { onRetry = () => {}, timeoutMs = ASK_TIMEOUT_MS, timers = globalThis } = {}) {
  try {
    return await withTimeout(send, timeoutMs, timers);
  } catch (e) {
    if (e.status || !isRetryable(transcript)) throw e;
    onRetry(e);
    return withTimeout(send, timeoutMs, timers);
  }
}

/**
 * Offline banner state from navigator.onLine and the health ping.
 * state: { online: bool, pingOk: bool }  event: { type: 'online' | 'offline' | 'ping', ok? } | { type: 'fetch-failed' }
 * The banner shows when the browser says offline, or when the last ping (or an API call) failed.
 */
export const INITIAL_CONNECTIVITY = Object.freeze({ online: true, pingOk: true });
export function connectivity(state = INITIAL_CONNECTIVITY, event = {}) {
  switch (event.type) {
    case 'online':
      return { ...state, online: true };
    case 'offline':
      return { ...state, online: false };
    case 'ping':
      return { ...state, pingOk: Boolean(event.ok) };
    case 'fetch-failed':
      return { ...state, pingOk: false };
    default:
      return state;
  }
}
export const showOfflineBanner = (s) => !s.online || !s.pingOk;
