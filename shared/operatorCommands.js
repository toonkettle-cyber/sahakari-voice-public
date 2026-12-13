// G3 operator voice commands (OP-SCENE-01, OP-STATUS-01, T-16): a CLOSED grammar, deterministic, no AI.
//
// One utterance -> one command. Filler words are dropped, the society name is taken out
// (fuzzy: Nila / Periyar / Gomti, or "society A/B/C"), and what is left must be EXACTLY one of the
// phrases below. Anything else is UNKNOWN ("I can do: ..."), so a near-miss never changes a setting.
// English + Malayalam + Hindi keywords. Works on browser / Sarvam transcripts alike.

export const SCENES = Object.freeze({
  NORMAL: { perSociety: false, title: 'Normal day', hint: 'All societies online, live answers', say: 'normal day' },
  PC_OFF: { perSociety: true, title: 'Office PC off', hint: 'Power cut at one society; saved copy or office-hours message', say: 'power cut at Periyar' },
  INTERNET_4G: { perSociety: true, title: 'Slow internet', hint: 'Society on 4G; answers still live', say: 'Periyar on 4G' },
  INTERNET_OFFLINE: { perSociety: true, title: 'Internet down', hint: 'Society offline; saved copy or office-hours message', say: 'Periyar offline' },
  RESILIENT: { perSociety: true, title: 'Resilient mode', hint: 'Keep answering from saved figures (24 h)', say: 'use resilient mode for Periyar' },
  STRICT: { perSociety: true, title: 'Strict privacy', hint: 'Nothing saved outside the office', say: 'strict mode for Nila' },
  BUSY_COUNTER: { perSociety: false, title: 'Busy counter', hint: 'Office desk demo data ready', say: 'busy counter' },
  NEXT_JUDGE: { perSociety: false, title: 'Next judge', hint: 'Log out all, unlock PINs, reset data and counters', say: 'next judge → yes' },
});

/** Society names as people say them (and as browsers spell them). Single letters only as "society a" or the last word. */
export const SOCIETY_ALIASES = Object.freeze({
  A: ['nila', 'neela', 'nilla', 'nela', 'nilaa', 'നിള', 'നിളാ', 'निला', 'नीला'],
  B: ['periyar', 'periyaar', 'periar', 'peryar', 'pariyar', 'പെരിയാർ', 'പെരിയാര്', 'पेरियार'],
  C: ['gomti', 'gomati', 'gomathi', 'gomthi', 'gomtee', 'ഗോമതി', 'गोमती', 'गोमति'],
  D: ['cauvery', 'kaveri', 'cauveri', 'kauvery', 'കാവേരി', 'कावेरी'],
});

// Dropped wherever they appear. Kept small on purpose: every other word must be part of a phrase.
const FILLERS = new Set([
  'please', 'now', 'the', 'use', 'set', 'switch', 'turn', 'put', 'make', 'to', 'for', 'at', 'in', 'of', 'ok', 'okay', 'hey', 'sahakari',
  'society', 'sangham', 'samiti', 'co-operative', 'cooperative',
  'ൽ', 'ഇൽ', 'ന്', 'ആക്കുക', 'ആക്കൂ', 'സംഘം',
  'में', 'के', 'लिए', 'को', 'का', 'की', 'करो', 'करें', 'कीजिए', 'समिति', 'पर',
]);

// Exact phrases (after fillers and the society name are removed) -> scene / command.
const PHRASES = [
  ['NORMAL', ['normal day', 'normal', 'all normal', 'back normal', 'everything normal', 'സാധാരണ ദിവസം', 'സാധാരണ', 'सामान्य दिन', 'सामान्य', 'नॉर्मल डे', 'नॉर्मल']],
  ['PC_OFF', ['power cut', 'power off', 'power is off', 'power down', 'power failure', 'office pc off', 'pc off', 'office computer off', 'computer off', 'server off', 'server power off', 'current cut', 'കറന്റ് പോയി', 'പവർ കട്ട്', 'വൈദ്യുതി പോയി', 'പിസി ഓഫ്', 'बिजली गई', 'बिजली कटौती', 'बिजली बंद', 'पावर कट', 'कंप्यूटर बंद']],
  ['INTERNET_4G', ['on 4g', '4g', 'internet on 4g', 'internet 4g', 'on four g', 'four g', 'slow internet', 'internet slow', 'ഫോർ ജി', '4ജി', 'ഇന്റർനെറ്റ് 4g', 'फोर जी', '4जी', 'इंटरनेट 4g', 'धीमा इंटरनेट']],
  ['INTERNET_OFFLINE', ['offline', 'internet offline', 'internet off', 'internet down', 'no internet', 'net down', 'ഇന്റർനെറ്റ് ഇല്ല', 'നെറ്റ് പോയി', 'ഓഫ്‌ലൈൻ', 'इंटरनेट बंद', 'नेट बंद', 'ऑफलाइन']],
  ['RESILIENT', ['resilient mode', 'resilient', 'resilience mode', 'saved figures', 'saved figures mode', 'റെസിലിയന്റ് മോഡ്', 'റെസിലിയന്റ്', 'रेज़िलिएंट मोड', 'रेजिलिएंट मोड', 'रेजिलिएंट']],
  ['STRICT', ['strict mode', 'strict', 'strict privacy', 'strict privacy mode', 'സ്ട്രിക്റ്റ് മോഡ്', 'സ്ട്രിക്റ്റ്', 'स्ट्रिक्ट मोड', 'स्ट्रिक्ट', 'सख्त मोड']],
  ['BUSY_COUNTER', ['busy counter', 'busy counter day', 'counter busy', 'തിരക്കുള്ള കൗണ്ടർ', 'ബിസി കൗണ്ടർ', 'व्यस्त काउंटर', 'बिज़ी काउंटर', 'बिजी काउंटर']],
  ['NEXT_JUDGE', ['next judge', 'new judge', 'reset for next judge', 'next judge please', 'അടുത്ത ജഡ്ജ്', 'അടുത്ത ജഡ്ജി', 'अगला जज', 'अगले जज', 'नेक्स्ट जज']],
];
const WORDS = {
  STATUS: ['status', 'status report', 'what is the status', 'whats the status', 'show status', 'സ്ഥിതി', 'സ്റ്റാറ്റസ്', 'स्थिति', 'स्टेटस'],
  UNDO: ['undo', 'undo that', 'undo it', 'go back', 'reverse that', 'അൺഡൂ', 'തിരികെ', 'पहले जैसा', 'अनडू', 'वापस करो', 'वापस'],
  YES: ['yes', 'yes reset', 'yes please', 'confirm', 'yes confirm', 'അതെ', 'ശരി', 'हाँ', 'हां', 'हा', 'haan'],
  NO: ['no', 'cancel', 'stop', 'വേണ്ട', 'ഇല്ല', 'नहीं', 'रद्द'],
};

export const HELP_EN =
  'I can do: normal day · power cut at Nila / Periyar / Gomti · Periyar on 4G · Periyar offline · use resilient mode for Periyar · strict mode for Nila · busy counter · status · undo · next judge.';

/** Lower case, Latin punctuation dropped, spaces collapsed. Indic letters and their signs are kept. */
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[‌‍]/g, '') // ZWNJ / ZWJ (Malayalam chillu spellings)
    .replace(/[.,!?;:"“”‘’'()[\]{}।|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const LATIN = /^[a-z0-9-]+$/;
/** Which society one word names, or null. Latin names allow one typo (5+ letters); Indic names allow case endings ("പെരിയാറിൽ", "निला में"). */
export function societyOfWord(w) {
  for (const [id, names] of Object.entries(SOCIETY_ALIASES)) {
    for (const n of names) {
      if (w === n) return id;
      if (LATIN.test(n)) {
        if (n.length >= 5 && LATIN.test(w) && lev(w, n) <= 1) return id;
        if (LATIN.test(w) && (w === `${n}s` || w === `${n}'s`)) return id;
      } else {
        const stem = n.replace(/[്ർ]$/, ''); // പെരിയാർ -> പെരിയാ (… + റിൽ)
        if (w.length > stem.length && w.startsWith(stem) && w.length - stem.length <= 4) return id;
      }
    }
  }
  return null;
}

/**
 * -> { type: 'scene', scene, societyId|null } | { type: 'need_society', scene } | { type: 'status' }
 *  | { type: 'undo' } | { type: 'yes' } | { type: 'no' } | { type: 'unknown', help }
 * `societies`: ids that exist (default A, B, C, D); a name for a society that is not set up = unknown.
 */
export function parseOperatorCommand(text, { societies = ['A', 'B', 'C', 'D'] } = {}) {
  const norm = normalize(text);
  if (!norm) return { type: 'unknown', help: HELP_EN };
  // whole-utterance words first: "undo", "yes", "no", "status"
  for (const [k, list] of Object.entries(WORDS)) if (list.includes(norm)) return { type: k.toLowerCase() };
  const words = norm.split(' ');
  const found = new Set();
  const rest = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // "society a" / "society b" / "समिति c"; a lone letter only as the last word ("strict mode for a")
    if (/^[abcd]$/.test(w) && (['society', 'samiti', 'sangham', 'समिति'].includes(words[i - 1]) || (i === words.length - 1 && i > 0 && ['for', 'at', 'in', 'on'].includes(words[i - 1])))) {
      found.add(w.toUpperCase());
      continue;
    }
    const sid = societyOfWord(w);
    if (sid) {
      found.add(sid);
      continue;
    }
    if (!FILLERS.has(w)) rest.push(w);
  }
  if (found.size > 1) return { type: 'unknown', help: HELP_EN, reason: 'two societies' };
  const societyId = found.size ? [...found][0] : null;
  if (societyId && !societies.includes(societyId)) return { type: 'unknown', help: HELP_EN, reason: 'unknown society' };
  const phrase = rest.join(' ');
  for (const [scene, list] of PHRASES) {
    if (!list.includes(phrase)) continue;
    const per = SCENES[scene].perSociety;
    if (per && !societyId) return { type: 'need_society', scene };
    if (!per && societyId) return { type: 'unknown', help: HELP_EN, reason: 'scene is for all societies' };
    return { type: 'scene', scene, societyId: per ? societyId : null };
  }
  if (!societyId) for (const [k, list] of Object.entries(WORDS)) if (list.includes(phrase)) return { type: k.toLowerCase() };
  return { type: 'unknown', help: HELP_EN };
}
