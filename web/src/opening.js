// S-M0 opening scene (M-OPEN-01), v5 look: name + tagline + "Talk to me in…" language tiles.
// Shown on first launch and after the operator's "Next judge" (openingDone is a judge flag).
// Not shown in the public demo (DEMO_PUBLIC has its own judge's guide) or inside the judge view's frame.
// Pure logic here so it can be tested without a browser.

export const OPENING_KEY = 'openingDone';
/** Her choice of talking language when it differs from the society's (only 'en' today); a judge flag. */
export const TALK_LANG_KEY = 'talkLang';

// English first: judges and most first-time viewers pick it; her own language follows.
const ORDER = ['en', 'ml', 'hi', 'kn'];
export const LANGUAGE_TILES = Object.freeze({
  ml: { name: 'മലയാളം', en: 'Malayalam' },
  hi: { name: 'हिन्दी', en: 'Hindi' },
  kn: { name: 'ಕನ್ನಡ', en: 'Kannada' },
  en: { name: 'English', en: 'India' },
});

/** Opening shown? Not in the judge frame, not in the public demo, not once chosen on this device. */
export function needsOpening(get, { embedded = false, demoPublic = false } = {}) {
  if (embedded || demoPublic) return false;
  return get(OPENING_KEY) !== '1';
}

/** Tiles for the languages that are actually enabled (the societies' languages), plus English. */
export function openingLanguages(societies) {
  const on = new Set((societies || []).map((s) => s.lang || 'ml'));
  on.add('en'); // every society answers in English too (textEn is always there)
  return ORDER.filter((l) => on.has(l) && LANGUAGE_TILES[l]);
}

/**
 * What a tap on a language tile does.
 * -> { uiLang, talkLang: 'en' | null, keepSociety }
 * - no remembered society: that language for the society list; she picks the society next.
 * - the remembered society's own language: carry on to its login.
 * - English on a Malayalam / Hindi society: carry on, she talks and hears English.
 * - another society language (Hindi on a Kerala society): back to the society list in that language.
 */
export function chooseOpeningLanguage(lang, society) {
  if (!society) return { uiLang: lang, talkLang: null, keepSociety: false };
  const own = society.lang || 'ml';
  if (lang === own) return { uiLang: own, talkLang: null, keepSociety: true };
  if (lang === 'en') return { uiLang: own, talkLang: 'en', keepSociety: true };
  return { uiLang: lang, talkLang: null, keepSociety: false };
}

/** Saved talking language -> AskScreen's starting talkLang (null = the society's language). */
export function initialTalkLang(saved, societyLang) {
  return saved === 'en' && societyLang !== 'en' ? 'en' : null;
}
