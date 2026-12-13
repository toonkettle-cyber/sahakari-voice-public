// Template loading + filling. Answer wording lives only in /lang/*.json,
// so the app and IVR channels never duplicate answer logic.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const load = (code) => JSON.parse(readFileSync(fileURLToPath(new URL(`../lang/${code}.json`, import.meta.url)), 'utf8'));
export const LANG = Object.freeze({ ml: load('ml'), hi: load('hi'), en: load('en') });

/**
 * One reply in the society's language plus English:
 *   { lang, textLocal, textEn } and, for Malayalam societies, textMl (= textLocal) as before.
 * fn(langCode) -> string.
 */
export function localized(lang, fn) {
  const textLocal = fn(lang);
  return { lang, textLocal, ...(lang === 'ml' ? { textMl: textLocal } : {}), textEn: fn('en') };
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** 4500000 -> "45,00,000" (Indian grouping) */
export function formatInr(n) {
  return inr.format(Math.round(Number(n) || 0));
}

/** "2026-12-10" -> ml "ഡിസംബർ 10", en "10 December 2026" */
export function formatDate(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  const [, y, mo, d] = m;
  const month = LANG[lang].months[Number(mo) - 1];
  if (lang === 'ml') return `${month} ${Number(d)}`;
  if (lang === 'hi') return `${Number(d)} ${month}`;
  return `${Number(d)} ${month} ${y}`;
}

/** Replace {key} placeholders. Unknown keys are left visible so tests catch them. */
export function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
}

const IST = 'Asia/Kolkata';
const istParts = (ms) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );

/** IST clock time: ml "5 മണിക്ക്" / "5:30-ന്", en "5:00 pm". */
export function formatTime(iso, lang) {
  const p = istParts(Date.parse(iso));
  const h24 = Number(p.hour) % 24;
  const h = h24 % 12 || 12;
  if (lang === 'ml') return p.minute === '00' ? `${h} മണിക്ക്` : `${h}:${p.minute}-ന്`;
  if (lang === 'hi') return p.minute === '00' ? `${h} बजे` : `${h}:${p.minute} बजे`;
  return `${h}:${p.minute} ${h24 < 12 ? 'am' : 'pm'}`;
}

/** IST calendar date "YYYY-MM-DD". */
export const istDate = (ms) => {
  const p = istParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
};

/** Age between asOf and now: "2 മിനിറ്റ്" / "2 min", "3 മണിക്കൂർ" / "3 h". */
export function formatAge(iso, nowMs, lang) {
  const mins = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000));
  const A = LANG[lang].age;
  if (mins < 1) return A.justNow;
  if (mins < 60) return fill(A.min, { n: mins });
  return fill(A.hour, { n: Math.floor(mins / 60) });
}

/** The spoken/printed freshness sentence for snapshot and cache answers ('' for live). */
export function freshnessPhrase(source, asOf, nowMs, lang) {
  const F = LANG[lang].freshness;
  if (source === 'snapshot') {
    const today = istDate(Date.parse(asOf)) === istDate(nowMs);
    return today ? fill(F.snapshotToday, { time: formatTime(asOf, lang) }) : fill(F.snapshotDate, { time: formatTime(asOf, lang), date: formatDate(istDate(Date.parse(asOf)), lang) });
  }
  if (source === 'cache') return fill(F.cache, { age: formatAge(asOf, nowMs, lang) });
  return '';
}

/** "2027-08" -> ml "ഓഗസ്റ്റ് 2027", en "August 2027" */
export function formatMonthYear(ym, lang) {
  const m = /^(\d{4})-(\d{2})$/.exec(ym || '');
  if (!m) return '';
  return `${LANG[lang].months[Number(m[2]) - 1]} ${m[1]}`;
}
