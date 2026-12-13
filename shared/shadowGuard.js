// Shadow Guard: what may leave Sahakari for a cloud AI provider (STT, TTS, intent).
//
// A JavaScript port of Sentinel's backend/shadow_guard.py: same rules, same names, same behaviour.
// Fixed rules only - no AI decides. Pattern matching misses secrets in plain prose, so this limits
// accidents; it does not make a cloud model private.
//
// Pure ESM, no I/O, no Node imports (the browser could use it too).
//
// Porting notes (Python `re` -> JavaScript RegExp):
// - Python's \w and \b are Unicode-aware; JavaScript's are ASCII-only, even with the `u` flag. Every
//   rule is written with \w / \b as in Python and compiled with them rewritten to Unicode classes
//   (letters, numbers, underscore), so "ലക്ഷ്മി" is a word in both.
// - \d is left as is: normalise() turns every non-ASCII digit into ASCII before any rule runs.
// - re.I | re.S -> flags "isu".
//
// Sahakari additions (after Sentinel's rules, so Sentinel's names win when both match):
//   member_id  "A1001"-style member numbers
//   pin        a 4-digit PIN said with "PIN" / "പിൻ" / "पिन" ("എന്റെ പിൻ 4826 ആണ്", "my pin 4826")
// Amounts under 9 digits and dates stay (the what-if question needs "5000").

const W = '[\\p{L}\\p{N}_]';
const NW = '[^\\p{L}\\p{N}_]';
const B = `(?:(?<!${W})(?=${W})|(?<=${W})(?!${W}))`;

/** Python-flavoured pattern source -> Unicode-aware JavaScript RegExp. */
function py(source, flags = '') {
  let out = '';
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      const n = source[i + 1];
      if (n === 'w') out += inClass ? '\\p{L}\\p{N}_' : W;
      else if (n === 'W') out += inClass ? '\\W' : NW;
      else if (n === 'b' && !inClass) out += B;
      else out += c + n;
      i++;
      continue;
    }
    if (c === '[' && !inClass) inClass = true;
    else if (c === ']' && inClass) inClass = false;
    out += c;
  }
  return new RegExp(out, `${flags}u`);
}

/** Carries a rule name only, never the private text. */
export class Blocked extends Error {
  constructor(rule) {
    super(rule);
    this.name = 'Blocked';
    this.rule = rule;
  }
}

const SAHAKARI_PIN_WORD = '(?:\\bpin\\b|പിൻ|പിന്\u200d?|पिन)';
const SPOKEN_DIGIT = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';

const RULES = [
  ['private_key', '-----BEGIN [A-Z ]*PRIVATE KEY'],
  [
    'api_key',
    '\\b(?:sk|pk|rk|subq|tvly)[-_][A-Za-z0-9_-]{16,}|\\bgh[pousr]_[A-Za-z0-9]{20,}|\\bgithub_pat_\\w{20,}' +
      '|\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b|\\bAIza[\\w-]{30,}|\\bxox[abprs]-[\\w-]{10,}|\\btskey-[\\w-]{10,}',
  ],
  ['login_token', '\\beyJ[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]{5,}|\\bbearer\\s+[\\w.~+/-]{16,}'],
  [
    'password',
    '(?:\\b|_)(?:password|passwd|passphrase|passcode|pwd|api[ _-]?key|secret[ _-]?key|cvv|otp|pin)' +
      '["\']?(?:\\s+(?:code|number))?\\s*(?:\\bis\\b|[:=])\\s*["\']?\\S{3,}',
  ],
  ['url_login', '\\b[a-z][a-z0-9+.-]*://[^\\s/:@]+:[^\\s/@]+@'],
  ['pan', '\\b[A-Z]{5}\\d{4}[A-Z]\\b'],
  ['bank_code', '\\b[A-Z]{4}0[A-Z0-9]{6}\\b(?=.*\\d)'],
  ['passport', '\\bpassport\\b.{0,25}\\b[A-Z]\\d{7}\\b'],
  ['bank_account', '\\b(?:account|a/c|acct|sort code|iban)\\b.{0,25}\\d[\\d -]{4,}'],
  ['ni_number', '\\b[A-CEGHJ-PR-TW-Z]{2} ?\\d{2} ?\\d{2} ?\\d{2} ?[A-D]\\b'],
  // Sahakari: member numbers (A1001, GB204) and a PIN said aloud with the word PIN.
  ['member_id', '\\b[A-Z]{1,3}\\d{4,8}\\b', 's'], // case-sensitive: "A1001", not "rs5000"
  ['pin', `${SAHAKARI_PIN_WORD}[^\\d\\n]{0,16}(?<!\\d)\\d{4}(?!\\d)|${SAHAKARI_PIN_WORD}(?:[\\s,.-]+${SPOKEN_DIGIT}){4}\\b`],
];
/** Sentinel's rule names first, in Sentinel's order, then Sahakari's. */
export const RULE_NAMES = Object.freeze([...RULES.map(([n]) => n), 'spoken_number', 'card', 'aadhaar']);
export const SECRETS = RULES.map(([name, source, flags = 'is']) => [name, py(source, flags)]);

const WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple|\\d)';
export const SPOKEN = py(`\\b${WORD}(?:[\\s,.-]+${WORD}){5,}\\b`, 'i');
const NUMBER_SRC = '(?<!\\d)\\+?\\d(?:[\\s.()-]{0,3}\\d){8,}(?!\\d)';
export const NUMBER = py(NUMBER_SRC, 'g');
const DATE = py('^(?:19|20)\\d\\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])(?=\\D|$)');
const EMAIL = py('[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+', 'g');
const UPI = py('\\b[\\w.-]{2,}@[A-Za-z]{2,}\\b', 'g');
const URL = py('(?:https?:)?//[^\\s<>"]+|\\]\\([^)]*\\)?', 'gi');
export const TOKEN = /\[[A-Z]+_\d+_[0-9a-f]{4}\]/g;

/** Tools whose arguments can leave the machine keep their placeholders (kept from Sentinel). */
export const OUTBOUND_TOOLS = new Set(['web_search', 'fetch_url', 'open_path']);

const isMalayalam = (c) => c >= '\u0d00' && c <= '\u0d7f';
const ND = /\p{Nd}/u;

/** Value 0-9 of any decimal digit: digits come in runs of ten that start at a zero. */
function digitValue(c) {
  let cp = c.codePointAt(0);
  let start = cp;
  while (start > 0 && ND.test(String.fromCodePoint(start - 1))) start--;
  return (cp - start) % 10;
}

/**
 * NFKC; drop format characters except ZWJ/ZWNJ; keep ZWJ/ZWNJ only right after a Malayalam
 * character (Malayalam needs them; anywhere else they could split a secret in two); non-ASCII
 * digits -> ASCII (൧൨൩, १२३); the dash variants U+2013, U+2010, U+2011 -> "-".
 */
export function normalise(s) {
  let out = '';
  for (const c of String(s ?? '').normalize('NFKC')) {
    if (/\p{Cf}/u.test(c) && c !== '\u200c' && c !== '\u200d') continue;
    out += c;
  }
  let kept = '';
  const chars = [...out];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if ((c === '\u200c' || c === '\u200d') && !(i > 0 && isMalayalam(chars[i - 1]))) continue;
    kept += c;
  }
  let digits = '';
  for (const c of kept) digits += ND.test(c) && c > '\u007f' ? String(digitValue(c)) : c;
  return digits.replaceAll('\u2013', '-').replaceAll('\u2010', '-').replaceAll('\u2011', '-');
}

export function luhn(d) {
  let total = 0;
  [...d].reverse().forEach((c, i) => {
    const n = Number(c) * (i % 2 ? 2 : 1);
    total += n > 9 ? n - 9 : n;
  });
  return total % 10 === 0;
}

const mod = (a, n) => ((a % n) + n) % n;
function dihedral(a, b) {
  if (a < 5) return b < 5 ? (a + b) % 5 : ((a + b) % 5) + 5;
  return b < 5 ? mod(a - b, 5) + 5 : mod(a - b, 5);
}
const P = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4]];
for (let k = 0; k < 6; k++) P.push(P.at(-1).map((_, j) => P.at(-1)[P[1][j]]));

/** Verhoeff check (Aadhaar's check digit) plus Aadhaar's first-digit rule. */
export function aadhaar(d) {
  let c = 0;
  [...d].reverse().forEach((n, i) => {
    c = dihedral(c, P[i % 8][Number(n)]);
  });
  return '23456789'.includes(d[0]) && c === 0;
}

/** Throws Blocked(rule) when `s` (already normalised) holds a secret. */
export function check(s) {
  for (const [name, rx] of SECRETS) if (rx.test(s)) throw new Blocked(name);
  const spoken = SPOKEN.exec(s);
  if (spoken && (spoken[0].match(/[a-z]+/gi) || []).length >= 4) throw new Blocked('spoken_number');
  for (const m of s.matchAll(new RegExp(NUMBER.source, 'gu'))) {
    const groups = m[0].match(/\d+/g) || [];
    for (let i = 0; i < groups.length; i++) {
      let d = '';
      for (const g of groups.slice(i)) {
        d += g;
        if (d.length >= 13 && d.length <= 19 && '3456'.includes(d[0]) && luhn(d)) throw new Blocked('card');
        if (d.length === 12 && aadhaar(d)) throw new Blocked('aadhaar');
        if (d.length > 19) break;
      }
    }
  }
}

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nonce() {
  const b = new Uint8Array(2);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** One per request. Real values live in memory only. */
export class Guard {
  constructor({ terms = [] } = {}) {
    this.real = new Map();
    this._seen = new Map();
    this._counts = {};
    this._nonce = nonce();
    const clean = [...new Set([...terms].filter((t) => String(t).trim()).map((t) => normalise(t).trim()))].sort((a, b) => b.length - a.length);
    this._terms = clean.length ? new RegExp(`(?<!${W})(?:${clean.map((t) => t.split(/\s+/).map(escapeRe).join('\\s+')).join('|')})(?!${W})`, 'giu') : null;
  }

  _token(kind, value) {
    if (!this._seen.has(value)) {
      this._counts[kind] = (this._counts[kind] || 0) + 1;
      const token = `[${kind}_${this._counts[kind]}_${this._nonce}]`;
      this._seen.set(value, token);
      this.real.set(token, value);
    }
    return this._seen.get(value);
  }

  /** How many distinct values were masked, by kind: { NUMBER: 1, PRIVATE: 1 }. Never the values. */
  counts() {
    return { ...this._counts };
  }

  /** Mask `s`, or throw Blocked. For what the member just said: she should hear about it. */
  strict(s) {
    s = normalise(s);
    check(s);
    s = s.replace(EMAIL, (m) => this._token('EMAIL', m));
    s = s.replace(UPI, (m) => this._token('UPI', m));
    s = s.replace(NUMBER, (m) => (DATE.test(m) && m.replace(/\D/g, '').length <= 14 ? m : this._token('NUMBER', m)));
    if (this._terms) s = s.replace(this._terms, (m) => this._token('PRIVATE', m));
    return s;
  }

  /** Withhold the offending lines instead of throwing (history and tool results). */
  lenient(s) {
    let whole;
    try {
      return this.strict(s);
    } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      whole = `[withheld by Shadow Guard: ${e.rule}]`;
      if (e.rule === 'private_key') return whole; // the lines after the header ARE the key
    }
    const lines = normalise(s)
      .split('\n')
      .map((line) => {
        try {
          check(line);
          return line;
        } catch (e) {
          if (!(e instanceof Blocked)) throw e;
          return '[line withheld by Shadow Guard]';
        }
      });
    try {
      return this.strict(lines.join('\n'));
    } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      return whole;
    }
  }

  /** Lenient masking over JSON-shaped values. */
  walk(x) {
    if (typeof x === 'string') return this.lenient(x);
    if (Array.isArray(x)) return x.map((i) => this.walk(i));
    if (x && typeof x === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(x)) {
        try {
          // {"password": "..."} is only suspicious as a pair
          if (typeof v === 'string' || typeof v === 'number') check(normalise(`${k}: ${v}`));
          out[k] = this.walk(v);
        } catch (e) {
          if (!(e instanceof Blocked)) throw e;
          out[k] = typeof v === 'string' && v.length > 200 ? this.lenient(v) : '[withheld]';
        }
      }
      return out;
    }
    if (typeof x === 'number' && this.lenient(String(x)) !== String(x)) return '[withheld]';
    return x;
  }

  /** Put real values back, but never in a link: a hostile reply could use one to leak them. */
  restore(s) {
    const links = [...String(s).matchAll(URL)].map((m) => [m.index, m.index + m[0].length]);
    return String(s).replace(TOKEN, (m, offset) => (links.some(([a, b]) => a <= offset && offset < b) ? m : this.real.get(m) ?? m));
  }

  restoreArgs(tool, x) {
    if (OUTBOUND_TOOLS.has(tool)) return x;
    if (typeof x === 'string') return this.restore(x);
    if (Array.isArray(x)) return x.map((i) => this.restoreArgs(tool, i));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, this.restoreArgs(tool, v)]));
    return x;
  }
}

/** Restore placeholders in streamed text, where one can arrive split across chunks. */
export class StreamRestorer {
  constructor(guard) {
    this._guard = guard;
    this._buf = '';
  }

  feed(text) {
    this._buf += text;
    // Release up to the last whitespace, never from the middle of a markdown link.
    let cut = Math.max(this._buf.lastIndexOf(' '), this._buf.lastIndexOf('\n')) + 1;
    const link = cut >= 2 ? this._buf.lastIndexOf('](', cut - 2) : -1; // Python rfind("](", 0, cut)
    if (link !== -1 && !this._buf.slice(link, cut).includes(')') && !this._buf.slice(link, cut).includes('\n')) {
      cut = (link > 0 ? this._buf.lastIndexOf(' ', link - 1) : -1) + 1;
    }
    const out = this._buf.slice(0, cut);
    this._buf = this._buf.slice(cut);
    return this._guard.restore(out);
  }

  flush() {
    const out = this._buf;
    this._buf = '';
    return this._guard.restore(out);
  }
}

// ---- Sahakari: speech out (L4, threat T-17) ----------------------------------------------------

/** Rules whose block means she said a secret aloud: she hears "please don't say your PIN…". */
export const WARN_RULES = Object.freeze(['pin', 'card', 'aadhaar', 'bank_account', 'password', 'spoken_number']);

/**
 * De-identify an answer before it goes to a text-to-speech provider: remove her name, the society
 * name (with any Malayalam/Hindi suffix glued on: "ലക്ഷ്മിയുടെ"), member numbers, masked account
 * digits ("••1001") and long numbers. Amounts and dates stay: without the name they belong to no one.
 */
export function deidentify(text, terms = []) {
  let s = normalise(text);
  const clean = [...new Set([...terms].filter((t) => String(t).trim()).map((t) => normalise(t).trim()))].sort((a, b) => b.length - a.length);
  for (const t of clean) s = s.replace(new RegExp(`(?<!${W})${t.split(/\s+/).map(escapeRe).join('\\s+')}[\\p{L}\\p{M}]*`, 'giu'), '');
  s = s.replace(py('\\b[A-Z]{1,3}\\d{4,8}\\b', 'g'), '');
  s = s.replace(/[•*·xX]{2,}\s?\d{2,}/gu, '');
  s = s.replace(NUMBER, (m) => (DATE.test(m) && m.replace(/\D/g, '').length <= 14 ? m : ''));
  return s
    .replace(/^[\s,.;:!?-]+/u, '')
    .replace(/\s+([,.;:!?।])/gu, '$1')
    .replace(/([,;:])\1+/gu, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
