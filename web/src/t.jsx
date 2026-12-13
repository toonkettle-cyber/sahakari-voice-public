// v5 wording: member copy only in her language; an English line beneath only in the judge's
// English mode (DEMO_PUBLIC, "Answers in: English"). Strings live in lang/*.json under "v5".
import { localFor, LANG_EN, fill } from './strings.js';
import { useDemo } from './demo.jsx';
import { usePref } from './prefs.js';
import { store } from './storage.js';
import { TALK_LANG_KEY } from './opening.js';

const dig = (obj, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

/** t('pin.title') -> the society-language string (vars filled). */
export function makeT(lang) {
  const loc = localFor(lang).v5;
  const en = LANG_EN.v5;
  const t = (key, vars = {}) => {
    const s = dig(loc, key) ?? dig(en, key) ?? key;
    return typeof s === 'string' ? fill(s, vars) : s;
  };
  t.en = (key, vars = {}) => {
    const s = dig(en, key) ?? key;
    return typeof s === 'string' ? fill(s, vars) : s;
  };
  t.lang = lang;
  return t;
}

/**
 * True when the viewer asked for English lines: the judge's "Answers in: English" (public demo), or
 * English chosen on the S-M0 opening scene (talkLang, kept on the device until "Next judge").
 */
export function useJudgeEnglish() {
  const demo = useDemo();
  const [answerLang] = usePref('answerLang');
  return (Boolean(demo.public) && answerLang === 'en') || store.get(TALK_LANG_KEY) === 'en';
}

/** <Say t={t} k="pin.title" /> : local text, plus the English line in judge English mode. */
export function Say({ t, k, vars, en, className }) {
  const local = t(k, vars);
  const english = t.en(k, vars);
  return (
    <>
      <span className={className}>{local}</span>
      {en && english !== local && (
        <span className="sv-en" lang="en">
          {english}
        </span>
      )}
    </>
  );
}
