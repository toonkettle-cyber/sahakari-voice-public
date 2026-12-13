// UI wording lives in /lang/*.json next to the answer templates.
import ml from '../../lang/ml.json';
import en from '../../lang/en.json';
import hi from '../../lang/hi.json';

export const ML = ml.ui;
export const EN = en.ui;
export const LANG_ML = ml;
export const LANG_EN = en;
export const AGE = { ml: ml.age, en: en.age };
export const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
/** Full language file for a society language code (ml | hi); English is always shown beneath. */
export const LOCAL = { ml, hi, en };
export const localFor = (lang) => LOCAL[lang] || ml;
