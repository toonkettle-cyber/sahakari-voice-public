// G-v5 "Next judge" on the member's phone: the operator console bumps /api/epoch; the app sees the
// new value, forgets this device's one-time flags and starts again at the login, so the next judge
// gets onboarding screen 1 (with Skip). Kept: the remembered society (the installed icon opens
// straight to it), its language, and the add-to-home-screen hint (the app is already installed).
import { clearGuides } from './onboarding.js';

const PREFIX = 'sahakari.';
const EPOCH_KEY = PREFIX + 'judgeEpoch';
/** Per-person one-time flags and preferences cleared for the next judge (storage keys without the prefix). */
export const JUDGE_FLAGS = Object.freeze(['quietTip', 'speechNotice', 'quietMode', 'convoMode', 'speechRate', 'answerLang', 'showHow', 'guideOpen', 'openingDone', 'talkLang']);
export const KEPT_FLAGS = Object.freeze(['societyId', 'uiLang', 'installHintDone']);

const ls = (storage) => {
  try {
    return storage ?? window.localStorage;
  } catch {
    return null;
  }
};

/** Clears the onboarding guides (B9.7) and the one-time flags. -> how many keys were removed. */
export function resetDeviceForNextJudge(storage) {
  const s = ls(storage);
  if (!s) return 0;
  let n = clearGuides(s);
  for (const k of JUDGE_FLAGS) {
    try {
      if (s.getItem(PREFIX + k) != null) {
        s.removeItem(PREFIX + k);
        n++;
      }
    } catch {
      /* blocked */
    }
  }
  return n;
}

/**
 * Compare the server's epoch with the one this device last saw. A new (non-null) epoch -> reset this
 * device and remember it. -> 'reset' | 'same' | 'none' (no Next judge yet, or the check failed).
 */
export async function checkJudgeEpoch({ fetchImpl = globalThis.fetch, storage } = {}) {
  let epoch = null;
  try {
    const r = await fetchImpl('/api/epoch', { cache: 'no-store' });
    if (!r.ok) return 'none';
    epoch = (await r.json())?.epoch ?? null;
  } catch {
    return 'none';
  }
  if (typeof epoch !== 'string' || !epoch) return 'none';
  const s = ls(storage);
  let seen = null;
  try {
    seen = s?.getItem(EPOCH_KEY);
  } catch {
    /* blocked */
  }
  if (seen === epoch) return 'same';
  resetDeviceForNextJudge(s);
  try {
    s?.setItem(EPOCH_KEY, epoch);
  } catch {
    /* blocked */
  }
  return 'reset';
}

export const JUDGE_POLL_MS = 4000;
