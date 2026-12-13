// C4 — voice counter slip parser (S-O4, O-SLIP-01/02, T-09). Keyword-first, English + Malayalam +
// Hindi number words. "Janaki, loan repayment, four thousand five hundred, cash" ->
//   { name: 'janaki', kind: 'LOAN_REPAYMENT', amount: 4500, mode: 'cash', missing: [] }
// A missing field is asked for alone ("Cash or UPI?"); the answer is merged with parseSlip(text, prev).
// The parser only PREPARES a slip: a person checks it, and nothing posts without a person (ADR-05).
import { SLIP_MAX_AMOUNT } from './officeProtocol.js';

const fold = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[?!;:"“”()]/g, ' ').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

const KIND = {
  LOAN_REPAYMENT: ['loan', 'repayment', 'repay', 'emi', 'instalment', 'installment', 'ലോൺ', 'വായ്പ', 'തിരിച്ചടവ്', 'അടവ്', 'लोन', 'किस्त', 'क़िस्त', 'ऋण', 'kisht', 'adavu'],
  SAVINGS_DEPOSIT: ['savings', 'saving', 'deposit', 'sb ', 'സമ്പാദ്യ', 'നിക്ഷേപ', 'ചിട്ടി', 'बचत', 'जमा', 'bachat', 'sambadyam'],
};
const MODE = {
  cash: ['cash', 'കാശ്', 'പണം', 'റൊക്കം', 'നേരിട്ട്', 'नकद', 'नक़द', 'कैश', 'रोकड़', 'naqad', 'nakad', 'kaash'],
  upi: ['upi', 'gpay', 'g pay', 'google pay', 'phonepe', 'phone pe', 'paytm', 'bhim', 'യുപിഐ', 'ഗൂഗിൾ പേ', 'यूपीआई', 'ऑनलाइन', 'online'],
  cheque: ['cheque', 'check', 'chq', 'ചെക്ക്', 'चेक'],
};
export const SLIP_QUESTIONS = Object.freeze({
  member: 'Which member?',
  kind: 'Loan repayment or savings deposit?',
  amount: 'How much?',
  mode: 'Cash, UPI or cheque?',
});
const FIELDS = ['member', 'kind', 'amount', 'mode'];

// ---- number words ------------------------------------------------------------------------------
const EN = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, a: 1 };
const HI = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'पंद्रह': 15, 'बीस': 20, 'पच्चीस': 25, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90, 'डेढ़': 1.5, 'ढाई': 2.5, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, das: 10, pachas: 50 };
const MUL = { hundred: 100, thousand: 1000, k: 1000, lakh: 100000, lakhs: 100000, lac: 100000, 'सौ': 100, 'हज़ार': 1000, 'हजार': 1000, 'लाख': 100000, sau: 100, hazaar: 1000, hazar: 1000 };
// Malayalam: stems after dropping the joining endings (ആയിരത്തി, നൂറ്റി) and the final ം / ്.
const ML_UNITS = { 'ഒന്ന': 1, 'ഒരു': 1, 'രണ്ട': 2, 'മൂന്ന': 3, 'നാല': 4, 'അഞ്ച': 5, 'ആറ': 6, 'ഏഴ': 7, 'എട്ട': 8, 'ഒമ്പത': 9, 'പത്ത': 10, 'ഇരുപത': 20, 'മുപ്പത': 30, 'നാല്പത': 40, 'നാൽപ്പത': 40, 'അമ്പത': 50, 'അൻപത': 50, 'അറുപത': 60, 'എഴുപത': 70, 'എൺപത': 80, 'തൊണ്ണൂറ': 90 };
const ML_HUNDREDS = { 'നൂറ': 100, 'ഇരുന്നൂറ': 200, 'മുന്നൂറ': 300, 'നാനൂറ': 400, 'അഞ്ഞൂറ': 500, 'അറുനൂറ': 600, 'എഴുനൂറ': 700, 'എണ്ണൂറ': 800, 'തൊള്ളായിര': 900 };
const ML_THOUSANDS = { 'ആയിര': 1000, 'രണ്ടായിര': 2000, 'മൂവായിര': 3000, 'നാലായിര': 4000, 'അയ്യായിര': 5000, 'ആറായിര': 6000, 'ഏഴായിര': 7000, 'എട്ടായിര': 8000, 'ഒമ്പതിനായിര': 9000, 'പതിനായിര': 10000, 'ഇരുപതിനായിര': 20000, 'മുപ്പതിനായിര': 30000, 'നാല്പതിനായിര': 40000, 'അമ്പതിനായിര': 50000 };
const mlStem = (w) => w.replace(/(ത്തി|ത്തിൽ|്റി)$/u, '').replace(/[ം്]$/u, '');

/** Number words or digits in a string -> rupees (integer) or null. */
export function parseAmount(text) {
  const t = fold(text).replace(/₹|rs\.?|rupees?|രൂപ|रुपये|रुपए|रु\.?/g, ' ');
  const dig = /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|hazaar|हज़ार|हजार|lakh|लाख|ലക്ഷം)?/.exec(t);
  if (dig) {
    const n = Number(dig[1].replace(/,/g, ''));
    const m = dig[2] ? (/(lakh|लाख|ലക്ഷം)/.test(dig[2]) ? 100000 : 1000) : 1;
    const v = Math.round(n * m);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  let total = 0;
  let cur = 0;
  let half = false;
  let any = false;
  for (const w of t.split(/[\s,]+/)) {
    if (w === 'and' || w === 'और') continue;
    if (w === 'साढ़े' || w === 'sadhe') {
      half = true;
      any = true;
      continue;
    }
    if (Object.hasOwn(EN, w) && w !== 'a') {
      cur += EN[w];
      any = true;
    } else if (w === 'a' && cur === 0) cur = 1;
    else if (Object.hasOwn(HI, w)) {
      cur += HI[w];
      any = true;
    } else if (Object.hasOwn(MUL, w)) {
      const m = MUL[w];
      const base = (cur || 1) + (half ? 0.5 : 0);
      half = false;
      if (m === 100) cur = base * 100;
      else {
        total += base * m;
        cur = 0;
      }
      any = true;
    } else if (/[ഀ-ൿ]/.test(w)) {
      if (/^ലക്ഷ(ം|ത്തി|ത്തിൽ)?$/u.test(w)) {
        total += (cur || 1) * 100000;
        cur = 0;
        any = true;
        continue;
      }
      const s = mlStem(w);
      if (Object.hasOwn(ML_HUNDREDS, s)) cur += ML_HUNDREDS[s];
      else if (Object.hasOwn(ML_THOUSANDS, s)) total += ML_THOUSANDS[s];
      else if (Object.hasOwn(ML_UNITS, s)) cur += ML_UNITS[s];
      else continue;
      any = true;
    }
  }
  const v = Math.round(total + cur);
  return any && v > 0 ? v : null;
}

const findKey = (t, table) => {
  for (const [k, words] of Object.entries(table)) if (words.some((w) => t.includes(w))) return k;
  return null;
};

const NOT_NAME = new Set(
  (
    'loan repayment repay emi instalment installment savings saving deposit sb cash upi gpay google pay phonepe paytm cheque check chq online '
    + 'rs rupees and of for by from paid payment received the a an to her his member amount mode slip new '
    + 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand lakh k '
    + 'ലോൺ തിരിച്ചടവ് അടവ് സമ്പാദ്യം നിക്ഷേപം കാശ് പണം രൂപ ചെക്ക് യുപിഐ '
    + 'लोन किस्त बचत जमा नकद चेक रुपये का की के सौ हज़ार हजार लाख साढ़े और'
  ).split(/\s+/),
);

function nameFrom(t) {
  const out = [];
  for (const raw of t.split(/[\s,]+/)) {
    const w = raw.replace(/'s$/, '').replace(/(യുടെ|ന്റെ|ക്ക്)$/u, '');
    if (!w || NOT_NAME.has(w) || NOT_NAME.has(raw) || /\d/.test(w)) continue;
    if (Object.hasOwn(EN, w) || Object.hasOwn(HI, w) || Object.hasOwn(MUL, w)) continue;
    if (/[ഀ-ൿ]/.test(w)) {
      const s = mlStem(w);
      if (ML_UNITS[s] || ML_HUNDREDS[s] || ML_THOUSANDS[s] || /^ലക്ഷ(ം|ത്തി|ത്തിൽ)?$/u.test(w)) continue;
    }
    if ([...Object.values(KIND), ...Object.values(MODE)].some((g) => g.some((k) => !k.includes(' ') && w.startsWith(k.trim())))) continue;
    out.push(w);
  }
  return out.length && out.length <= 3 ? out.join(' ') : null;
}

/**
 * @param {string} text  what was said or typed
 * @param {object} [prev] the slip so far (fields already known are kept unless the text names them again)
 * @param {string} [asking] the field the desk just asked for (O-SLIP-02): the answer fills only that one
 */
export function parseSlip(text, prev = {}, asking = null) {
  const t = fold(text);
  const slip = { name: prev.name ?? null, memberId: prev.memberId ?? null, kind: prev.kind ?? null, amount: prev.amount ?? null, mode: prev.mode ?? null };
  const kind = findKey(t, KIND);
  const mode = findKey(t, MODE);
  const amount = parseAmount(t.replace(/\b[a-z]{1,3}\d{3,8}\b/gi, ' '));
  const id = /\b([a-z]{1,3})[-\s]?(\d{3,8})\b/i.exec(t);
  if (!asking || asking === 'kind') slip.kind = kind || slip.kind;
  if (!asking || asking === 'mode') slip.mode = mode || slip.mode;
  if (!asking || asking === 'amount') slip.amount = amount ?? slip.amount;
  if (!asking || asking === 'member') {
    if (id && !/^(rs)$/i.test(id[1])) {
      slip.memberId = (id[1] + id[2]).toUpperCase();
      slip.name = null;
    } else {
      const n = nameFrom(t);
      if (n) {
        slip.name = n;
        slip.memberId = null;
      }
    }
  }
  const problems = [];
  if (slip.amount != null && (!Number.isInteger(slip.amount) || slip.amount < 1)) problems.push('amount');
  if (slip.amount != null && slip.amount > SLIP_MAX_AMOUNT) problems.push('over_cap');
  const missing = FIELDS.filter((f) => (f === 'member' ? !slip.name && !slip.memberId : slip[f] == null));
  return { ...slip, missing, ask: missing.length ? SLIP_QUESTIONS[missing[0]] : null, problems };
}

/** The read-back line (O-SLIP-01), spoken before "Save to day book". */
export function slipReadBack(s, memberLabel) {
  const kind = s.kind === 'SAVINGS_DEPOSIT' ? 'savings deposit' : 'loan repayment';
  const mode = s.mode === 'upi' ? 'UPI' : s.mode;
  return `${memberLabel}, ${kind}, ₹${Number(s.amount).toLocaleString('en-IN')}, ${mode}. Is that right?`;
}

/** Number tables, shared with the voice cash count (H2, shared/cashParser.js). */
export const NUMBER_WORDS = Object.freeze({ EN, HI, MUL, ML_UNITS, ML_HUNDREDS, ML_THOUSANDS, mlStem });
