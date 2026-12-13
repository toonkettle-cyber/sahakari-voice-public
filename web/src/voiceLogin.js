// Voice login helpers (M-LOGIN-01 society by voice, M-LOGIN-02 phone by voice). Pure, tested.
// The PIN is never spoken (ADR-07): there is deliberately no helper for it here.

const norm = (s) =>
  String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Words every society name shares: they never decide a match on their own.
const GENERIC = new Set(
  ['സഹകരണ', 'സംഘം', 'സംഘ', 'സഹകരണസംഘം', 'സൊസൈറ്റി', 'society', 'co', 'operative', 'cooperative', 'co-operative', 'samiti', 'sahkari', 'sahakari', 'sangham', 'sahakarana', 'सहकारी', 'समिति', 'सहकारिता', 'सोसाइटी', 'the', 'of', 'ltd', 'limited'].map(norm),
);

const words = (s) => norm(s).split(' ').filter((w) => w && !GENERIC.has(w));

/** Do two words match? Same word, or one starts with the other (≥ 3 letters: "nila" ~ "nilaa", "വനിത" ~ "വനിതാ"). */
function wordMatch(a, b) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 3 && l.startsWith(s);
}

/**
 * Fuzzy match "what she said" to one society. -> the society, or null when nothing (or more than
 * one society equally) matches. Names compared: local script, English, and any `aliases`.
 */
export function matchSociety(transcript, societies = []) {
  const heard = words(transcript);
  if (!heard.length) return null;
  let best = null;
  let bestScore = 0;
  let tie = false;
  for (const s of societies) {
    const names = [s.nameLocal, s.nameMl, s.nameEn, ...(s.aliases || [])].filter(Boolean);
    const nameWords = [...new Set(names.flatMap(words))];
    const score = heard.filter((h) => nameWords.some((n) => wordMatch(h, n))).length;
    if (score > bestScore) [best, bestScore, tie] = [s, score, false];
    else if (score && score === bestScore) tie = true;
  }
  return bestScore > 0 && !tie ? best : null;
}

// Number words for 0–9 in Malayalam, Manglish, Hindi (Devanagari + Latin) and English.
const DIGIT_WORDS = {
  0: ['പൂജ്യം', 'പൂജ്യ', 'poojyam', 'pujyam', 'zero', 'oh', 'o', 'शून्य', 'सुन्ना', 'shunya', 'sunya'],
  1: ['ഒന്ന്', 'ഒന്നു', 'onnu', 'one', 'एक', 'ek'],
  2: ['രണ്ട്', 'രണ്ടു', 'randu', 'rendu', 'two', 'दो', 'do'],
  3: ['മൂന്ന്', 'മൂന്നു', 'moonnu', 'munnu', 'three', 'तीन', 'teen', 'tin'],
  4: ['നാല്', 'നാലു', 'naalu', 'nalu', 'four', 'चार', 'char', 'chaar'],
  5: ['അഞ്ച്', 'അഞ്ചു', 'anju', 'anchu', 'five', 'पांच', 'पाँच', 'paanch', 'panch'],
  6: ['ആറ്', 'ആറു', 'aaru', 'aru', 'six', 'छह', 'छः', 'छे', 'chhah', 'chhe', 'che'],
  7: ['ഏഴ്', 'ഏഴു', 'ezhu', 'seven', 'सात', 'saat', 'sat'],
  8: ['എട്ട്', 'എട്ടു', 'ettu', 'eight', 'आठ', 'aath', 'aat'],
  9: ['ഒമ്പത്', 'ഒൻപത്', 'ഒമ്പതു', 'ombathu', 'onpathu', 'nine', 'नौ', 'nau'],
};
const WORD_TO_DIGIT = new Map(Object.entries(DIGIT_WORDS).flatMap(([d, ws]) => ws.map((w) => [norm(w), d])));
const DOUBLE = new Set(['double', 'ഡബിൾ', 'डबल'].map(norm));
const TRIPLE = new Set(['triple', 'ട്രിപ്പിൾ', 'ट्रिपल'].map(norm));

/** Spoken phone number -> digits only ("ഒമ്പത് എട്ട് 4 7 zero, double one" -> "984701 1"…). */
export function digitsFromSpeech(text) {
  let out = '';
  let repeat = 1;
  // Devanagari / Malayalam digits as well as ASCII
  const t = String(text || '').replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966)).replace(/[൦-൯]/g, (c) => String(c.charCodeAt(0) - 0xd66));
  for (const w of norm(t).split(' ')) {
    if (!w) continue;
    if (DOUBLE.has(w)) {
      repeat = 2;
      continue;
    }
    if (TRIPLE.has(w)) {
      repeat = 3;
      continue;
    }
    if (/^\d+$/.test(w)) {
      out += w.length === 1 ? w.repeat(repeat) : w;
    } else if (WORD_TO_DIGIT.has(w)) {
      out += WORD_TO_DIGIT.get(w).repeat(repeat);
    } else continue;
    repeat = 1;
  }
  // "+91" / a leading 0 before a 10-digit mobile number
  if (out.length === 12 && out.startsWith('91')) out = out.slice(2);
  if (out.length === 11 && out.startsWith('0')) out = out.slice(1);
  return out;
}

/** Read the number back in two groups of five, one word per digit: "ഒമ്പത് എട്ട് … — ഒന്ന് …". */
export function readBackDigits(phone, digitWords) {
  const say = (s) => [...s].map((d) => digitWords[Number(d)] ?? d).join(' ');
  const p = String(phone || '');
  return p.length > 5 ? `${say(p.slice(0, 5))} — ${say(p.slice(5))}` : say(p);
}

/** "9847012041" -> "98470 12041" */
export const groupPhone = (p) => (p.length > 5 ? `${p.slice(0, 5)} ${p.slice(5)}` : p);
