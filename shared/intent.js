// Keyword intent detection for Malayalam script, Manglish, English, Hindi (Devanagari) and Hinglish.
// Pure ESM with no Node imports, so the cloud, the IVR and the browser can all use it.
//
// keywordIntent(text) -> { intent: string|null, amount: number|null, confidence: 0..1, matched: string[] }
//
// Malayalam is agglutinative (ലോൺ / ലോണിൽ / ലോണിന്റെ), so Malayalam keywords are
// stems matched anywhere in the text. Latin-script keywords (English + Manglish)
// and Devanagari keywords must start a word.
//
// Conversation helpers (v3):
//   keywordIntents(text)              -> up to 2 query intents for a compound question ("loan and next due")
//   resolveWithContext(result, convo) -> fills a missing topic from the previous turn ("and when is it due?")

// CAPABILITIES ("what can I ask?", was HELP) and OUT_OF_SCOPE (move money, new loan, weather, gold rate…)
// are answered by the cloud itself and never reach a bridge. INTENTS may grow; QUERY_TYPES may not (ADR-03).
export const INTENTS = Object.freeze(['GET_LOAN', 'GET_SAVINGS', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS', 'DEPOSIT', 'END', 'CAPABILITIES', 'OUT_OF_SCOPE', 'EXPLAIN_CHANGE', 'WHAT_IF_EXTRA']);
/** Intents a bridge answers (same list as QUERY_TYPES in protocol.js); only these can be compounded. */
const QUERY_INTENTS = ['GET_LOAN', 'GET_SAVINGS', 'GET_NEXT_DUE', 'GET_INTEREST', 'GET_RECENT_TXNS'];
export const MIN_CONFIDENCE = 0.5;

const CHILLU = { 'ൺ': 'ണ്', 'ൻ': 'ന്', 'ർ': 'ര്', 'ൽ': 'ല്', 'ൾ': 'ള്', 'ൿ': 'ക്' };

/** Lowercase, unify chillu forms, Malayalam digits -> ASCII, drop punctuation and ZWJ/ZWNJ. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[ൺ-ൿ]/g, (c) => CHILLU[c])
    .replace(/[‌‍]/g, '')
    .replace(/़/g, '') // Devanagari nukta: ज़्यादा == ज्यादा
    .replace(/[൦-൯]/g, (d) => String(d.charCodeAt(0) - 0x0d66))
    .replace(/(\d)[,.](?=\d{2,3}\b)/g, '$1') // 1,500 / 1,00,000 -> 1500 / 100000
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Concept groups. Each entry is a stem (Malayalam: substring) or a word prefix (Latin).
const GROUPS = {
  LOAN: ['ലോണ', 'ലോൺ', 'വായ്പ', 'കടം', 'കടത്ത', 'loan', 'lone', 'vaayp', 'vayp', 'kadam', 'लोन', 'ऋण', 'कर्ज', 'karz', 'karj', 'rin '],
  REMAIN: ['ബാക്കി', 'baaki', 'bakki', 'baki', 'bakhi', 'outstanding', 'remaining', 'left on', 'owe', 'pending', 'बाकी', 'बकाया', 'bakaya', 'बचा', 'बचे', 'bacha', 'bache'],
  STILL: ['ഇനി', 'ini '],
  BALANCE: ['ബാലൻസ', 'ബാലന്സ', 'balance', 'balans', 'बैलेंस'],
  SAVINGS: ['സമ്പാദ്യ', 'നിക്ഷേപ', 'സേവിങ്', 'savings', 'saving', 'saved', 'sambadyam', 'sampadyam', 'sambadhyam', 'sambaadyam', 'nikshep', 'thrift', 'बचत', 'जमा ', 'bachat', 'jama '],
  PAY: ['അടയ്ക്ക', 'അടക്ക', 'അടച്ച', 'adakk', 'adaykk', 'adakan', 'adach', 'pay', 'paid', 'deposit', 'remit', 'kodukk', 'भर', 'चुका', 'जमा कर', 'देना', 'bhar', 'chuka', 'dena'],
  INSTALMENT: ['അടവ', 'ഗഡു', 'ഇഎംഐ', 'ഇ എം ഐ', 'emi', 'instal', 'install', 'adav', 'gadu', 'किस्त', 'किश्त', 'क़िस्त', 'kisht', 'kist', 'qist', 'ईएमआई'],
  DATE: ['തീയതി', 'തിയതി', 'തീയ്യതി', 'എന്നാണ', 'എന്ന്', 'എപ്പോ', 'date', 'when', 'due', 'ennan', 'ennu', 'eppol', 'eppo', 'theeyathi', 'thiyathi', 'theeyyathi', 'कब', 'तारीख', 'तिथि', 'kab ', 'tareekh', 'tarikh'],
  NEXT: ['അടുത്ത', 'next', 'adutha', 'aduth', 'upcoming', 'अगल', 'अगली', 'agli', 'agla'],
  INTEREST: ['പലിശ', 'ശതമാന', 'palisha', 'palisa', 'palissa', 'interest', 'rate', 'percent', 'ब्याज', 'byaj', 'byaaj', 'दर ', 'dar '],
  TXN: ['ഇടപാട', 'ഇടപാട്', 'പാസ്ബുക്ക', 'idapad', 'idapaad', 'edapad', 'transaction', 'txn', 'statement', 'history', 'entries', 'passbook', 'लेन देन', 'लेनदेन', 'len den', 'lenden'],
  LAST: ['അവസാന', 'കഴിഞ്ഞ', 'last', 'recent', 'previous', 'avasan', 'kazhinja', 'पिछल', 'आखिरी', 'pichhl', 'pichl', 'aakhri', 'akhri'],
  QUESTION: ['എത്ര', 'എന്ത്', 'എന്താണ', 'ethra', 'etra', 'ethre', 'entha', 'how much', 'how many', 'what', 'कितना', 'कितनी', 'कितने', 'kitna', 'kitni', 'kitne'],
  // v3 conversation words
  FOLLOWUP: ['അത്', 'അതിന്റെ', 'അതോ', 'പിന്നെ', 'ഇത്', 'athu', 'athinte', 'atho', 'pinne', 'ithu', 'that', 'it ', 'and the', 'what about', 'वो', 'वह', 'उसका', 'उसकी', 'और', 'wo ', 'woh', 'uska', 'uski', 'aur '],
  HELP: ['എന്തൊക്കെ', 'എന്തെല്ലാം', 'ചോദിക്കാ', 'സഹായ', 'enthokke', 'enthellam', 'chodikkam', 'help', 'what can i ask', 'what can you', 'what all can', 'how does this work', 'how does it work', 'how to use', 'पूछ', 'मदद', 'pooch', 'puch', 'madad'],
  // A2: her account ("how much money is in my account" = savings) and money words
  ACCOUNT: ['അക്കൗണ്ട', 'account', 'खात', 'khata', 'khate', 'khaate'],
  MONEY: ['പണം', 'പണമ', 'പൈസ', 'money', 'paisa', 'paise', 'paisaa', 'पैस', 'रुपय'],
  // OUT_OF_SCOPE: moving money, new loans, closing accounts — Sahakari only reads her records.
  MONEY_MOVE: ['transfer', 'send money', 'send paisa', 'money send', 'withdraw', 'nikal', 'निकाल', 'भेज', 'bhej', 'അയക്ക', 'ayakk', 'പിൻവലി', 'pinval', 'close my account', 'close account', 'account close', 'new loan', 'apply', 'പുതിയ ലോൺ', 'puthiya loan', 'नया लोन', 'naya loan', 'नई लोन'],
  WANT: ['വേണം', 'venam', 'veenam', 'चाहिए', 'chahiye', 'chaahiye', 'want a loan', 'need a loan', 'give me a loan'],
  // OUT_OF_SCOPE: unrelated questions (only when no record word is in the sentence: "gold loan" is a loan)
  UNRELATED: ['weather', 'rain', 'mausam', 'मौसम', 'बारिश', 'baarish', 'barish', 'കാലാവസ്ഥ', 'മഴ', 'mazha', 'gold', 'സ്വർണ', 'swarna', 'sona', 'sone', 'सोना', 'सोने', 'bhav', 'भाव', 'cricket', 'match', 'news', 'വാർത്ത', 'खबर', 'movie', 'cinema', 'സിനിമ', 'petrol', 'diesel'],
  // v3 step B: explanations and what-if
  EXTRA: ['കൂടുതൽ', 'അധികം', 'അധിക', 'kooduthal', 'kuduthal', 'adhikam', 'extra', 'more', 'additional', 'ज्यादा', 'अधिक', 'एक्स्ट्रा', 'zyada', 'jyada', 'jada', 'adhik'],
  FINISH: ['തീരും', 'തീര', 'അവസാനിക്കും', 'അടഞ്ഞു തീര', 'theerum', 'theeru', 'theer', 'avasanikk', 'finish', 'close', 'clear', 'complete', 'paid off', 'pay off', 'खत्म', 'पूरा', 'चुक', 'khatam', 'khatm', 'khattam', 'poora', 'pura '],
  MONTHLY: ['എല്ലാ മാസവും', 'മാസം തോറും', 'ella maasavum', 'ella masavum', 'every month', 'monthly', 'each month', 'हर महीने', 'हर महीना', 'प्रति माह', 'har mahine', 'har mahina', 'per month'],
  WHY: ['എന്തുകൊണ്ട', 'എന്താ കാരണം', 'കാരണം', 'enthukond', 'enthukondu', 'enthu kond', 'karanam', 'why', 'how come', 'reason', 'क्यों', 'क्यूं', 'कारण', 'kyun', 'kyon', 'kyu ', 'karan '],
  CHANGE: ['കുറഞ്ഞ', 'കൂടി', 'മാറി', 'kuranju', 'koodi', 'maari', 'went down', 'go down', 'reduced', 'decreased', 'dropped', 'changed', 'went up', 'increased', 'कम हु', 'कम हो', 'बढ़', 'बदल', 'kam hu', 'kam ho', 'badh', 'badal'],
};

const isLatin = (s) => /^[a-z ]+$/.test(s);
const isDevanagari = (s) => /^[ऀ-ॿ ]+$/.test(s);
const COMPILED = Object.fromEntries(
  Object.entries(GROUPS).map(([g, stems]) => [
    g,
    stems.map((raw) => {
      const s = normalize(raw) + (raw.endsWith(' ') ? ' ' : '');
      if (isLatin(s.trim()) || isDevanagari(s.trim())) return (text) => new RegExp(`(?:^|\\s)${s.trim().replace(/ /g, '\\s')}${raw.endsWith(' ') ? '(?:\\s|$)' : ''}`).test(text);
      return (text) => text.includes(s.trim());
    }),
  ]),
);

// Spoken amounts: "aayiram" / "ആയിരം" / "हज़ार" = 1000, "randayiram" = 2000, "paanch sau" = 500,
// "oru laksham" = 1,00,000. Digits win when both are present.
const UNITS = { one: 1, oru: 1, ഒരു: 1, ek: 1, एक: 1, two: 2, randu: 2, രണ്ട്: 2, രണ്ടു: 2, do: 2, दो: 2, three: 3, moonnu: 3, മൂന്ന്: 3, teen: 3, तीन: 3, four: 4, naalu: 4, നാല്: 4, char: 4, चार: 4, five: 5, anju: 5, അഞ്ച്: 5, paanch: 5, panch: 5, पांच: 5, पाँच: 5, ten: 10, pathu: 10, പത്ത്: 10, das: 10, दस: 10 };
const SCALES = [
  [/^(thousand|aayiram|ayiram|aayirom|ആയിരം|ആയിരത്തി|hazar|hazaar|hajar|हजार)$/, 1000],
  [/^(hundred|nooru|നൂറ്|നൂറു|sau|सौ)$/, 100],
  [/^(lakh|lakhs|laksham|lac|ലക്ഷം|लाख)$/, 100000],
];
// Malayalam glues the number onto the scale word.
const GLUED = { randayiram: 2000, രണ്ടായിരം: 2000, moonnayiram: 3000, മൂവായിരം: 3000, moovayiram: 3000, nalayiram: 4000, നാലായിരം: 4000, ayyayiram: 5000, അയ്യായിരം: 5000, pathinayiram: 10000, പതിനായിരം: 10000, anjooru: 500, അഞ്ഞൂറ്: 500, അഞ്ഞൂറു: 500, irunooru: 200, ഇരുനൂറ്: 200 };
const NORM_UNITS = Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [normalize(k), v]));
const NORM_GLUED = Object.fromEntries(Object.entries(GLUED).map(([k, v]) => [normalize(k), v]));

function wordAmount(norm) {
  const words = norm.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (NORM_GLUED[w]) return NORM_GLUED[w];
    const scale = SCALES.find(([re]) => re.test(w));
    if (!scale) continue;
    const prev = words[i - 1];
    const unit = prev && /^\d{1,3}$/.test(prev) ? Number(prev) : NORM_UNITS[prev] || 1;
    return unit * scale[1];
  }
  return null;
}

function extractAmount(norm) {
  const m = /(?:^|\s)(\d{1,7})(?=\s|$|[^\d])/.exec(norm);
  const n = m ? Number(m[1]) : 0;
  // "2 lakh" / "5 hazaar": digits followed by a scale word
  if (m) {
    const next = norm.slice(m.index + m[0].length).trim().split(' ')[0];
    const scale = SCALES.find(([re]) => re.test(next));
    if (scale && n > 0 && n < 1000) return n * scale[1];
  }
  if (n > 0) return n;
  return wordAmount(norm);
}

/** Score each intent from the concept groups present. Specific intents outweigh loan/savings. */
function score(has, amount) {
  const s = { GET_LOAN: 0, GET_SAVINGS: 0, GET_NEXT_DUE: 0, GET_INTEREST: 0, GET_RECENT_TXNS: 0, DEPOSIT: 0, CAPABILITIES: 0, OUT_OF_SCOPE: 0, EXPLAIN_CHANGE: 0, WHAT_IF_EXTRA: 0 };

  if (has.INTEREST) s.GET_INTEREST += 3;

  // "last"/"അവസാന" means transactions only next to a transaction word; next to a date word it means the due date.
  if (has.TXN) s.GET_RECENT_TXNS += 3 + (has.LAST ? 1 : 0);
  // "what did I pay recently": a last-word next to a pay-word, with no date or next-word
  if (has.LAST && has.PAY && !has.DATE && !has.NEXT && !has.LOAN) s.GET_RECENT_TXNS += 3.5;

  if (has.DATE) {
    s.GET_NEXT_DUE += 2.5;
    if (has.INSTALMENT || has.PAY) s.GET_NEXT_DUE += 1;
    if (has.LAST || has.NEXT) s.GET_NEXT_DUE += 1;
  }
  if (has.INSTALMENT) s.GET_NEXT_DUE += 1.5;
  if (has.NEXT && (has.INSTALMENT || has.PAY)) s.GET_NEXT_DUE += 1;

  if (has.LOAN) s.GET_LOAN += 2;
  if (has.LOAN && (has.BALANCE || has.REMAIN)) s.GET_LOAN += 1;
  if (has.REMAIN) s.GET_LOAN += 1.5;
  if (has.PAY && has.QUESTION && !has.DATE) s.GET_LOAN += 1.5;
  if (has.STILL && (has.PAY || has.LOAN || has.REMAIN)) s.GET_LOAN += 0.5;

  if (has.SAVINGS) s.GET_SAVINGS += 3;
  // "how much money is in my account" / "खाते में कितने पैसे" (her savings account)
  if (has.ACCOUNT && !has.LOAN && (has.QUESTION || has.MONEY)) s.GET_SAVINGS += 3;
  if (has.BALANCE && !has.LOAN) s.GET_SAVINGS += 2;

  // DEPOSIT: an amount + a pay word, said as an instruction (no question word, no date word).
  if (amount && has.PAY && !has.QUESTION && !has.DATE) s.DEPOSIT += 3.5;

  // "What can I ask?" beats everything else in the sentence.
  if (has.HELP) s.CAPABILITIES += 4.5;

  // Out of scope beats every read: "withdraw my savings" must never read the savings out as if done.
  if (has.MONEY_MOVE) s.OUT_OF_SCOPE += 7;
  // "loan venam" / "मुझे लोन चाहिए" = asking for a new loan, not her balance.
  if (has.WANT && has.LOAN && !has.REMAIN && !has.BALANCE && !has.QUESTION && !has.DATE && !has.INTEREST) s.OUT_OF_SCOPE += 7;
  if (has.UNRELATED && !has.LOAN && !has.SAVINGS && !has.TXN && !has.ACCOUNT) s.OUT_OF_SCOPE += 6;

  // Why did my loan go down? (a why-word, or a change-word next to the loan)
  if (has.WHY) s.EXPLAIN_CHANGE += 5 + (has.CHANGE ? 1 : 0);
  else if (has.CHANGE && (has.LOAN || has.REMAIN || has.BALANCE)) s.EXPLAIN_CHANGE += 5;

  // If I pay X extra, when does the loan finish? (extra + finish/when; an amount makes it certain)
  if (has.EXTRA && (has.FINISH || has.DATE)) s.WHAT_IF_EXTRA += amount ? 6 : 4;
  else if (has.EXTRA && amount && has.LOAN && (has.PAY || has.QUESTION)) s.WHAT_IF_EXTRA += 4;

  return s;
}

// ---- END: "മതി", "that's all", "बस" ------------------------------------------------------------
// END only when the WHOLE utterance is closing words (so "ഇല്ല" inside a question never ends the
// talk), and at least one of them is a real closing word (a bare "ok" does not end it).
const END_CORE = ['മതി', 'മതിയായി', 'വേണ്ട', 'നന്ദി', 'ഇല്ല', 'mathi', 'mathiyayi', 'venda', 'nanni', 'illa', 'no', 'nope', 'nothing', 'thanks', 'thank', 'bye', 'goodbye', 'all', 'done', 'enough', 'बस', 'नहीं', 'नही', 'धन्यवाद', 'शुक्रिया', 'bas', 'nahi', 'nahin', 'dhanyavaad', 'dhanyavad', 'dhanyawad', 'shukriya'];
const END_FILLER = ['ok', 'okay', 'sari', 'ശരി', 'you', 'that', 'thats', 's', 'is', 'it', 'its', 'ini', 'ഇനി', 'onnum', 'ഒന്നും', 'ellam', 'എല്ലാം', 'chechi', 'ചേച്ചി', 'ji', 'जी', 'aur', 'और', 'kuch', 'कुछ', 'abhi', 'अभी', 'much', 'very', 'so', 'for', 'now', 'else', 'ठीक', 'है', 'theek', 'hai'];
const END_CORE_N = new Set(END_CORE.map((w) => normalize(w)));
const END_ALL_N = new Set([...END_CORE, ...END_FILLER].map((w) => normalize(w)));

export function isEnd(text) {
  const words = normalize(text).split(' ').filter(Boolean);
  return words.length > 0 && words.length <= 6 && words.every((w) => END_ALL_N.has(w)) && words.some((w) => END_CORE_N.has(w));
}

function analyse(text) {
  const norm = normalize(text);
  const has = {};
  for (const [g, tests] of Object.entries(COMPILED)) if (tests.some((t) => t(norm + ' '))) has[g] = true;
  const amount = extractAmount(norm);
  return { norm, has, amount, scores: score(has, amount) };
}

export function keywordIntent(text) {
  const none = { intent: null, amount: null, confidence: 0, matched: [] };
  const { norm, has, amount, scores } = analyse(text);
  if (!norm) return none;
  if (isEnd(norm)) return { intent: 'END', amount: null, confidence: 1, matched: ['END'] };

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [[top, topScore], [, second]] = ranked;
  if (topScore <= 0) return { ...none, amount, matched: Object.keys(has) };

  let confidence = Math.min(1, topScore / 3);
  if (topScore - second < 1) confidence *= 0.75; // close call
  confidence = Math.round(confidence * 100) / 100;

  return {
    intent: confidence >= MIN_CONFIDENCE ? top : null,
    amount: top === 'DEPOSIT' || top === 'WHAT_IF_EXTRA' ? amount : null,
    ...(top === 'WHAT_IF_EXTRA' ? { monthly: Boolean(has.MONTHLY) } : {}),
    confidence,
    matched: Object.keys(has),
  };
}

// ---- Compound questions ------------------------------------------------------------------------
// "loan balance-um adutha adavum", "ലോൺ ബാക്കിയും അടുത്ത അടവും", "loan balance and next due date".
// Two intents only when a joining word is present AND each passes the threshold on its own.
const JOIN = /(?:^|\s)(?:and|also|plus|pinne|പിന്നെ|um|aur|और|tatha|तथा)(?:\s|$)|[a-z]{2,}um(?:\s|$)|ും(?:\s|$)/;
const round2 = (n) => Math.round(n * 100) / 100;

/** -> up to 2 { intent, confidence } (bridge query intents only when 2), or [] if nothing passes. */
export function keywordIntents(text) {
  const single = keywordIntent(text);
  if (!single.intent) return [];
  const one = [{ intent: single.intent, confidence: single.confidence }];
  const { norm, scores } = analyse(text);
  if (!QUERY_INTENTS.includes(single.intent) || !JOIN.test(norm)) return one;
  const own = QUERY_INTENTS.map((intent) => ({ intent, confidence: round2(Math.min(1, scores[intent] / 3)) })).filter((r) => r.confidence >= MIN_CONFIDENCE);
  if (own.length < 2) return one;
  const first = own.find((r) => r.intent === single.intent) || own[0];
  const second = own.filter((r) => r !== first).sort((a, b) => b.confidence - a.confidence)[0];
  // Answer in a natural order (balance before due date before rate), not by score.
  return [first, second].sort((a, b) => QUERY_INTENTS.indexOf(a.intent) - QUERY_INTENTS.indexOf(b.intent));
}

// ---- Follow-ups --------------------------------------------------------------------------------
// convo = { lastIntent, lastTopic: 'LOAN' | 'SAVINGS' | null }. Holds no balances.
// B9.4 (S-M13): "where has my loan got to?" -> GET_LOAN shown as the loan journey (same query).
const JOURNEY = [/എവിടെ\s*(എത്തി|വരെ)/u, /എത്ര\s*അടവ്\s*കഴിഞ്ഞ/u, /\bevide\s*(ethi|vare)\b/i, /\bhow\s+far\b/i, /\b(loan\s+)?(progress|journey)\b/i, /\bhow\s+many\s+(instal?ments?|emis?)\b/i, /कहा[ँं]?\s*तक/u, /\bkah?a+n\s*tak\b/i, /कितनी\s*किस्त/u];
export const loanView = (text) => (JOURNEY.some((re) => re.test(String(text || ''))) ? 'journey' : null);

export const TOPIC_OF = Object.freeze({ GET_LOAN: 'LOAN', GET_NEXT_DUE: 'LOAN', GET_INTEREST: 'LOAN', GET_SAVINGS: 'SAVINGS', EXPLAIN_CHANGE: 'LOAN', WHAT_IF_EXTRA: 'LOAN' });
/** How far context may lift a confidence above what the words alone support. */
export const CONTEXT_NOTCH = 0.25;
const TOPIC_WORDS = ['LOAN', 'SAVINGS', 'BALANCE'];

/**
 * If the words name an attribute (date, rate, amount, transactions) but no topic, and the last
 * turn had a topic, fill it in: "loan ethra?" then "palisha?" -> GET_INTEREST; "ethra?" after a
 * due-date reminder -> GET_NEXT_DUE (which also says the instalment amount).
 * Only used when the words alone gave no intent, and never lifts confidence more than one notch
 * over what the attribute words themselves support.
 */
export function resolveWithContext(result, convo) {
  if (!result || result.intent || !convo?.lastTopic) return result;
  const has = Object.fromEntries((result.matched || []).map((g) => [g, true]));
  if (TOPIC_WORDS.some((g) => has[g])) return result;

  let intent = null;
  let support = 0; // what the attribute words alone support
  if (has.INTEREST) [intent, support] = ['GET_INTEREST', 0.5];
  else if (has.TXN) [intent, support] = ['GET_RECENT_TXNS', 0.5];
  else if (has.DATE || has.INSTALMENT) [intent, support] = ['GET_NEXT_DUE', 0.5];
  else if (has.QUESTION || has.REMAIN || has.FOLLOWUP || has.STILL || has.PAY) {
    support = has.QUESTION || has.REMAIN ? 0.3 : 0.25; // "ethra?" / "kitna?" / "and that?"
    if (convo.lastTopic === 'SAVINGS') intent = 'GET_SAVINGS';
    // "ini ethra?" (how much is still left) is the loan balance, even right after a due date
    else if ((has.STILL || has.REMAIN) && has.QUESTION) intent = 'GET_LOAN';
    else intent = convo.lastIntent === 'GET_NEXT_DUE' ? 'GET_NEXT_DUE' : 'GET_LOAN';
  }
  if (!intent) return result;
  const confidence = round2(Math.min(1, Math.max(result.confidence, support) + CONTEXT_NOTCH));
  if (confidence < MIN_CONFIDENCE) return result;
  return { ...result, intent, confidence, viaContext: true };
}
