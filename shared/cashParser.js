// H2 — count the cash by voice (S-O8c, O-CASH-01). Local only: the desk parses what the Secretary or
// clerk says while counting ("അഞ്ഞൂറിന്റെ ഇരുപത്", "500 times 20", "पाँच सौ के बीस", "twenty five-hundreds")
// into denomination rows. A later utterance for the same note replaces its row; "clear" resets.
// The count only fills the existing "Cash counted" field: the Secretary still approves with her PIN.
import { NUMBER_WORDS } from './slipParser.js';

const { EN, HI, MUL, ML_UNITS, ML_HUNDREDS, ML_THOUSANDS, mlStem } = NUMBER_WORDS;

export const NOTES = Object.freeze([500, 200, 100, 50, 20, 10]);
export const COINS = 'coins';
const isNote = (n) => NOTES.includes(n);

const CLEAR = /(^|\s)(clear|reset|start again|start over|മായ്ക്കുക|മായ്ക്ക്|വീണ്ടും തുടങ്ങ|साफ़|साफ|मिटाओ|फिर से)(\s|$)/u;
const COIN_WORDS = ['coins', 'coin', 'chillara', 'chillarai', 'change', 'ചില്ലറ', 'നാണയ', 'सिक्के', 'सिक्का', 'सिक्कों', 'chutta'];
const TIMES = new Set(['x', '×', '*', 'times', 'into', 'multiplied', 'guna', 'गुणा', 'ഗുണം']);
const OF = new Set(['of']); // "20 of 500": the number after "of" is the note
const HI_OF = new Set(['के', 'का', 'की', 'ke', 'ka', 'ki']); // "500 के 20": the number before is the note
// Plural note names: "twenty five-hundreds", "15 hundreds", "eight fifties", "500s".
const PLURAL = [
  [/\b(five[\s-]?hundreds|500s)\b/g, ' §500 '],
  [/\b(two[\s-]?hundreds|200s)\b/g, ' §200 '],
  [/\b(hundreds|100s)\b/g, ' §100 '],
  [/\b(fifties|50s)\b/g, ' §50 '],
  [/\b(twenties|20s)\b/g, ' §20 '],
  [/\b(tens|10s)\b/g, ' §10 '],
];
// "500 rupee notes", "notes of 500", "₹500 notes" carry no extra meaning: drop the filler words.
const FILLER = /\b(rupees?|rs\.?|notes?|nos?\.?|pieces?|pcs|numbers?|of them|ennam)\b|₹|എണ്ണം|നോട്ടുകൾ|നോട്ട്|രൂപ(യുടെ)?|रुपये|रुपए|नोट/gu;

const fold = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[?!;:"“”()]/g, ' ').replace(/\s+/g, ' ').trim();

const ML_GEN = /(ിന്റെ|ന്റെ|യുടെ|ടെ)$/u;
// Counts above ten that a note count often needs (the shared tables stop at the tens).
const ML_TEENS = { 'പതിനൊന്ന': 11, 'പന്ത്രണ്ട': 12, 'പതിമൂന്ന': 13, 'പതിനാല': 14, 'പതിനഞ്ച': 15, 'പതിനാറ': 16, 'പതിനേഴ': 17, 'പതിനെട്ട': 18, 'പത്തൊമ്പത': 19, 'ഇരുപത്തഞ്ച': 25, 'ഇരുപത്തിയഞ്ച': 25, 'മുപ്പത്തഞ്ച': 35, 'നാല്പത്തഞ്ച': 45 };
function mlValue(w) {
  const s = mlStem(w.replace(/ും$/u, '്'));
  if (Object.hasOwn(ML_TEENS, s)) return ML_TEENS[s];
  if (Object.hasOwn(ML_HUNDREDS, s)) return ML_HUNDREDS[s];
  if (Object.hasOwn(ML_THOUSANDS, s)) return ML_THOUSANDS[s];
  if (Object.hasOwn(ML_UNITS, s)) return ML_UNITS[s];
  // "ഇരുപത്തഞ്ച്" style compounds are rare when counting notes; digits work for those.
  return null;
}
const mlNumberOf = (w) => {
  if (ML_GEN.test(w)) {
    const base = w.replace(ML_GEN, '');
    // "അഞ്ഞൂറിന്റെ" -> "അഞ്ഞൂറ" ; "പത്തിന്റെ" -> "പത്ത" ; "അമ്പതിന്റെ" -> "അമ്പത"
    const v = mlValue(base + '്') ?? mlValue(base);
    return v == null ? null : { v, den: true };
  }
  const v = mlValue(w);
  return v == null ? null : { v, den: false };
};

/** Utterance -> a stream of numbers and markers. */
function lex(text) {
  let t = fold(text).replace(/(\d)\s*[x×*]\s*(\d)/g, '$1 x $2').replace(/,/g, ' , ');
  for (const [re, rep] of PLURAL) t = t.replace(re, rep);
  t = t.replace(FILLER, ' ');
  const out = [];
  let group = []; // English / Hindi number words being joined ("twenty five", "पाँच सौ")
  const flush = () => {
    if (!group.length) return;
    let total = 0;
    let cur = 0;
    for (const w of group) {
      if (Object.hasOwn(MUL, w)) {
        const m = MUL[w];
        if (m === 100) cur = (cur || 1) * 100;
        else {
          total += (cur || 1) * m;
          cur = 0;
        }
      } else cur += Object.hasOwn(EN, w) ? EN[w] : HI[w];
    }
    out.push({ k: 'num', v: total + cur, den: false });
    group = [];
  };
  const words = t.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === ',' || w === 'and' || w === 'plus' || w === 'और' || w === 'then') {
      flush();
      out.push({ k: 'sep' });
      continue;
    }
    if (/^§\d+$/.test(w)) {
      flush();
      out.push({ k: 'num', v: Number(w.slice(1)), den: true });
      continue;
    }
    if (/^\d+$/.test(w)) {
      flush();
      out.push({ k: 'num', v: Number(w), den: false });
      continue;
    }
    if (TIMES.has(w) || w === 'by') {
      flush();
      out.push({ k: 'times' });
      continue;
    }
    if (OF.has(w)) {
      flush();
      out.push({ k: 'of' });
      continue;
    }
    if (HI_OF.has(w)) {
      flush();
      const last = out.at(-1);
      if (last?.k === 'num') last.den = true;
      continue;
    }
    if (COIN_WORDS.some((c) => w.startsWith(c))) {
      flush();
      out.push({ k: 'coins' });
      continue;
    }
    if (w !== 'a' && (Object.hasOwn(EN, w) || Object.hasOwn(HI, w) || Object.hasOwn(MUL, w))) {
      // "five hundred twenty" while counting is 500 then 20, not 520: a group closes after a hundred.
      const prev = group.at(-1);
      if (prev && Object.hasOwn(MUL, prev) && MUL[prev] === 100 && !Object.hasOwn(MUL, w)) flush();
      group.push(w);
      continue;
    }
    if (/[ഀ-ൿ]/u.test(w)) {
      flush();
      const n = mlNumberOf(w);
      if (n) out.push({ k: 'num', ...n });
      else if (COIN_WORDS.some((c) => w.startsWith(c))) out.push({ k: 'coins' });
      continue;
    }
    flush(); // any other word ends a number
  }
  flush();
  return out;
}

/** Pair the stream into { note, count } and { coins } items, in the order they were said. */
function pairs(stream) {
  const items = [];
  let nums = [];
  let ofSeen = false;
  let coins = false;
  const resolve = () => {
    if (coins && nums.length) items.push({ note: COINS, amount: nums.at(-1).v });
    else if (nums.length >= 2) {
      const [a, b] = nums;
      let note;
      let count;
      if (a.den && !b.den) [note, count] = [a.v, b.v];
      else if (b.den && !a.den) [note, count] = [b.v, a.v];
      else if (ofSeen) [note, count] = [b.v, a.v];
      else if (isNote(a.v) && !isNote(b.v)) [note, count] = [a.v, b.v];
      else if (isNote(b.v) && !isNote(a.v)) [note, count] = [b.v, a.v];
      else [note, count] = [a.v, b.v]; // "500 times 20": the note comes first
      if (isNote(note)) items.push({ note, count });
    }
    nums = [];
    ofSeen = false;
    coins = false;
  };
  for (const x of stream) {
    if (x.k === 'sep') {
      if (nums.length >= 2) resolve(); // "₹200 notes, 7": a pause inside one pair keeps the note
    }
    else if (x.k === 'of') ofSeen = true;
    else if (x.k === 'coins') {
      if (nums.length >= 2) resolve();
      coins = true;
      if (nums.length === 1) resolve();
    } else if (x.k === 'num') {
      nums.push(x);
      if (coins || nums.length === 2) resolve();
    }
  }
  resolve();
  return items;
}

export const emptyCount = () => ({ rows: {}, last: [] });

/**
 * Fold one utterance into the count so far.
 * @returns {{ rows: Record<string, number>, last: string[], heard: number, cleared: boolean }}
 *   rows: note -> how many (and 'coins' -> rupees); last: the rows this utterance touched ("just heard").
 */
export function parseCash(text, prev = emptyCount()) {
  const t = fold(text);
  if (CLEAR.test(t)) return { rows: {}, last: [], heard: 0, cleared: true };
  const rows = { ...prev.rows };
  const last = [];
  for (const it of pairs(lex(t))) {
    if (it.note === COINS) {
      if (Number.isInteger(it.amount) && it.amount >= 0) rows[COINS] = it.amount;
    } else if (Number.isInteger(it.count) && it.count >= 0 && it.count <= 10000) rows[it.note] = it.count;
    else continue;
    last.push(String(it.note));
  }
  return { rows, last, heard: last.length, cleared: false };
}

export function cashTotal(rows) {
  let sum = 0;
  for (const [k, n] of Object.entries(rows || {})) sum += k === COINS ? n : Number(k) * n;
  return sum;
}

/** Counted vs cash recorded in the day book. */
export function cashVerdict(counted, recorded) {
  const diff = counted - recorded;
  if (diff === 0) return { status: 'match', diff, text: 'Matches the day book.' };
  const amt = `₹${Math.abs(diff).toLocaleString('en-IN')}`;
  return diff < 0 ? { status: 'short', diff, text: `Short by ${amt}.` } : { status: 'over', diff, text: `Over by ${amt}.` };
}

/** The line read back aloud after each utterance. */
export function cashReadBack(rows, recorded = null) {
  const total = cashTotal(rows);
  const parts = NOTES.filter((n) => rows[n]).map((n) => `${n} times ${rows[n]}`);
  if (rows[COINS]) parts.push(`coins ₹${rows[COINS].toLocaleString('en-IN')}`);
  const head = parts.length ? `${parts.join(', ')}. ` : '';
  const tail = recorded == null ? '' : ` ${cashVerdict(total, recorded).text}`;
  return `${head}Total ₹${total.toLocaleString('en-IN')}.${tail}`;
}
