// Office desk intents (C3, O-ASK-01..04): keyword-first, English + Malayalam + Hindi (+ Manglish).
// Turns a staff question into ONE office query from OFFICE_QUERY_TYPES (never a member query, never SQL):
//   "Lakshmi's loan balance"        -> { type: 'MEMBER_LOOKUP', name: 'Lakshmi', focus: 'loan' }
//   "who is overdue this week"      -> { type: 'OVERDUE_LIST', withinDays: 7 }
//   "today's collection"            -> { type: 'COLLECTIONS_TODAY' }
//   "dues in the next 10 days"      -> { type: 'DUES_NEXT_DAYS', days: 10 }
//   "Janaki's last payments"        -> { type: 'MEMBER_LOOKUP', name: 'Janaki', focus: 'txns' }
// A member lookup is followed by MEMBER_SUMMARY / MEMBER_LAST_TXNS once one member is chosen (O-ASK-01).

const fold = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[?!.,;:"“”]/g, ' ').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

const NUM_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30,
  'ഒന്ന്': 1, 'രണ്ട്': 2, 'മൂന്ന്': 3, 'നാല്': 4, 'അഞ്ച്': 5, 'ആറ്': 6, 'ഏഴ്': 7, 'എട്ട്': 8, 'ഒമ്പത്': 9, 'പത്ത്': 10, 'പതിനഞ്ച്': 15, 'ഇരുപത്': 20, 'മുപ്പത്': 30,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'सात': 7, 'दस': 10, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30,
  das: 10, pathu: 10, saat: 7,
};

// Keyword groups (substring match on the folded text).
const K = {
  collection: ['collection', 'collected', 'receipts today', 'cash today', 'കളക്ഷൻ', 'പിരിഞ്ഞ', 'പിരിവ്', 'വരവ്', 'वसूली', 'कलेक्शन', 'जमा हुआ', 'जमा हुए', 'vasooli', 'pirivu'],
  today: ['today', 'ഇന്ന', 'आज', 'aaj', 'innu', 'inn '],
  overdue: ['overdue', 'defaulter', 'arrear', 'late', 'not paid', "haven't paid", 'missed', 'കുടിശ്ശിക', 'കുടിശിക', 'അടയ്ക്കാത്ത', 'അടക്കാത്ത', 'മുടങ്ങ', 'बकाया', 'बकायेदार', 'नहीं भरी', 'नहीं दी', 'चूक', 'kudishika', 'bakaya'],
  dues: ['dues', 'due in', 'due next', 'due this', 'upcoming', 'coming due', 'who is due', 'whose instalment', 'അടവ് വര', 'അടുത്ത', 'വരാനുള്ള', 'अगले', 'आने वाली', 'देय', 'ड्यू', 'next week', 'next 10', 'next ten'],
  week: ['this week', 'ഈ ആഴ്ച', 'इस हफ्ते', 'इस सप्ताह', 'ee aazhcha', 'is hafte'],
  nextWeek: ['next week', 'അടുത്ത ആഴ്ച', 'अगले हफ्ते', 'अगले सप्ताह'],
  txns: ['last payment', 'last transaction', 'recent payment', 'recent transaction', 'payments', 'transactions', 'history', 'statement', 'paid recently', 'ഇടപാട', 'അടവുകൾ', 'അവസാന', 'भुगतान', 'लेन-देन', 'लेनदेन', 'आखिरी', 'पिछले'],
  loan: ['loan', 'outstanding', 'owe', 'balance', 'remaining', 'left to pay', 'ലോൺ', 'വായ്പ', 'ബാക്കി', 'കടം', 'लोन', 'ऋण', 'कर्ज', 'बाकी', 'baaki', 'baki'],
  savings: ['savings', 'saving', 'deposit balance', 'സമ്പാദ്യ', 'നിക്ഷേപ', 'बचत', 'sambadyam', 'bachat'],
  summary: ['details', 'account', 'summary', 'profile', 'show me', 'look up', 'lookup', 'find', 'വിവര', 'खाता', 'जानकारी'],
};
const has = (t, group) => K[group].some((w) => t.includes(w));

// Words that are never part of a member's name.
const STOP = new Set(
  (
    "what whats what's is the a an of for by to me show tell give find look up lookup how much does do did she her has have "
    + 'loan loans balance outstanding owe owes remaining left pay paid savings saving deposit details account summary profile '
    + 'last recent payment payments transaction transactions history statement please and with who whose this next days day '
    + 'member members today collection dues due amount rs rupees ₹ any can you get check in within on at all list are '
    + 'ki ka ke hai kitna bachat week weeks month ethra entha ethrayanu undo aano evide paranju kaanikku '
    + 'ദിവസം ദിവസത്തിൽ ആഴ്ച അടവ് വരാനുള്ളവർ ആരൊക്കെ ആര് ഉള്ളവർ അടുത്ത ഇന്ന് ഇന്നത്തെ '
    + 'ലോൺ ലോണിൽ ബാക്കി എത്ര ആണ് ഉണ്ട് സമ്പാദ്യം അവസാന ഇടപാടുകൾ അടവുകൾ വിവരം വിവരങ്ങൾ കാണിക്കൂ പറയൂ ഇനി അടക്കാനുള്ളത് വായ്പ '
    + 'का की के लोन बाकी कितना कितनी है बचत आखिरी भुगतान लेन-देन खाता जानकारी दिखाओ बताओ में किसकी किस्त कौन हैं दिन अगले'
  ).split(/\s+/),
);

/** "ലക്ഷ്മിയുടെ" -> "ലക്ഷ്മി", "ജാനകിക്ക്" -> "ജാനകി", "Ramya's" -> "ramya". */
export function stripPossessive(w) {
  return w
    .replace(/'s$/, '')
    .replace(/(യുടെ|ന്റെ|യ്ക്ക്|ക്ക്)$/u, '')
    .replace(/(का|की|के)$/u, '');
}

/** Member number in speech or text: "B2002", "b 2002", "member 2002". */
const memberNo = (t) => {
  const m = /\b([a-z]{1,3})[\s-]?(\d{3,8})\b/i.exec(t);
  if (m && !/^(rs|in|of|to|on|at|by|is|no)$/i.test(m[1])) return (m[1] + m[2]).toUpperCase();
  return null;
};

function nameFrom(t) {
  const words = t.split(' ').filter(Boolean);
  const out = [];
  for (const w0 of words) {
    if (/^\d+$/.test(w0) || NUM_WORDS[w0]) continue;
    const w = stripPossessive(w0);
    if (!w || STOP.has(w) || STOP.has(w0)) continue;
    if (Object.values(K).some((g) => g.some((k) => !k.includes(' ') && (w0 === k || w0.startsWith(k))))) continue;
    out.push(w);
  }
  if (!out.length || out.length > 3) return null;
  return out.join(' ');
}

function dayCount(t) {
  const d = /(\d{1,2})\s*(?:days?|ദിവസ|दिन|din)/.exec(t);
  if (d) return Number(d[1]);
  for (const [w, n] of Object.entries(NUM_WORDS)) if (t.includes(w + ' day') || t.includes(w + ' ദിവസ') || t.includes(w + ' दिन')) return n;
  return null;
}

/**
 * @returns {{ type: string|null, name?: string, memberId?: string, focus?: 'loan'|'savings'|'txns'|'summary', days?: number, withinDays?: number }}
 */
export function officeIntent(text) {
  const t = fold(text);
  if (!t) return { type: null };
  const id = memberNo(t);
  const bareNo = /(?:member|no\.?|number|നമ്പർ|सदस्य|नंबर)\s*(\d{3,8})\b/.exec(t)?.[1];

  // Lists first: they never carry a member name.
  if (has(t, 'collection') || (has(t, 'today') && /(collect|received|കിട്ടി|പിരി|मिला|जमा)/.test(t))) return { type: 'COLLECTIONS_TODAY' };
  if (has(t, 'overdue')) return has(t, 'week') ? { type: 'OVERDUE_LIST', withinDays: 7 } : { type: 'OVERDUE_LIST' };
  const days = dayCount(t);
  if (has(t, 'nextWeek') && !id && !nameFrom(t)) return { type: 'DUES_NEXT_DAYS', days: 7 };
  if ((has(t, 'dues') || (days && /(due|അടവ്|किस्त|ड्यू)/.test(t))) && !id && !nameFrom(t.replace(/\b(due|dues|upcoming|next)\b/g, ''))) {
    return { type: 'DUES_NEXT_DAYS', days: days && days >= 1 && days <= 60 ? days : 10 };
  }

  // One member.
  const focus = has(t, 'txns') ? 'txns' : has(t, 'savings') ? 'savings' : has(t, 'loan') ? 'loan' : 'summary';
  if (id) return { type: 'MEMBER_SUMMARY', memberId: id, focus };
  if (bareNo) return { type: 'MEMBER_LOOKUP', name: bareNo, focus };
  const name = nameFrom(t);
  if (name) return { type: 'MEMBER_LOOKUP', name, focus };
  if (has(t, 'dues')) return { type: 'DUES_NEXT_DAYS', days: 10 };
  return { type: null };
}

/** The spoken line for a list answer: a summary, never the rows (O-ASK-02). */
export function listSummary(result) {
  const r = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const m = (n) => `${n} ${n === 1 ? 'member' : 'members'}`;
  if (result.type === 'OVERDUE_LIST') return result.count ? `${m(result.count)} ${result.count === 1 ? 'is' : 'are'} overdue, ${r(result.total)} in total.` : 'Nobody is overdue.';
  if (result.type === 'DUES_NEXT_DAYS') return result.count ? `${m(result.count)} due in the next ${result.days} days, ${r(result.total)} expected.` : `Nobody is due in the next ${result.days} days.`;
  if (result.type === 'COLLECTIONS_TODAY') return result.n ? `${result.n} ${result.n === 1 ? 'payment' : 'payments'} in the books today, ${r(result.total)}.` : 'No payments in the books yet today.';
  return '';
}
