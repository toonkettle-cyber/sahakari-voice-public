// Public-demo viewer preferences, remembered on this device (per-viewer conveniences only):
//   answerLang: 'member' (default, the member's own language) | 'en' (judges: speak + listen in English)
//   guideOpen:  'open' (default) | 'closed'
//   showHow:    'off' (default) | 'on' — ask for the answer trace ("How Sahakari answered", S-M11)
//   speechRate: 'slow' ("പതുക്കെ") | 'normal' ("സാധാരണ") — B9.7/F5 speaking speed; '' = not chosen yet,
//               which means slow for Malayalam societies and normal otherwise (ratePref in speechCore.js)
// The banner, the page and the member app inside the judge view's phone frame share them: a change
// in one document reaches the others through the 'storage' event (other frames) and a local event.
import { useEffect, useState } from 'react';
import { store } from './storage.js';

const EVENT = 'sahakari:prefs';
const DEFAULTS = { answerLang: 'member', guideOpen: 'open', showHow: 'off', speechRate: '' };
const VALID = { answerLang: ['member', 'en'], guideOpen: ['open', 'closed'], showHow: ['off', 'on'], speechRate: ['slow', 'normal'] };

export function getPref(key) {
  const v = store.get(key);
  return VALID[key]?.includes(v) ? v : DEFAULTS[key];
}

export function setPref(key, value) {
  if (!VALID[key]?.includes(value)) return;
  store.set(key, value);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { key, value } }));
}

export function usePref(key) {
  const [v, setV] = useState(() => getPref(key));
  useEffect(() => {
    const sync = () => setV(getPref(key));
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync); // changed in another frame / tab
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [key]);
  return [v, (value) => setPref(key, value)];
}
