// Client-side formatting for the v5 answer cards (same rules as cloud/lang.js, which is Node-only).
import { localFor, LANG_EN } from './strings.js';

const L = (lang) => (lang === 'en' ? LANG_EN : localFor(lang));
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** 4500000 -> "₹45,00,000" (Indian grouping). */
export const rupees = (n) => `₹${inr.format(Math.round(Number(n) || 0))}`;
export const groupInr = (n) => inr.format(Math.round(Number(n) || 0));

/** "2026-12-20" -> "20 ഡിസംബർ" / "20 दिसंबर" / "20 December". */
export function dayMonth(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  return `${Number(m[3])} ${L(lang).months[Number(m[2]) - 1]}`;
}

/** "2027-10" or "2027-10-05" -> "ഒക്ടോബർ 2027". */
export function monthYear(ym, lang) {
  const m = /^(\d{4})-(\d{2})/.exec(ym || '');
  if (!m) return '';
  return `${L(lang).months[Number(m[2]) - 1]} ${m[1]}`;
}

const IST = 'Asia/Kolkata';
/** ISO time -> "12:52" in IST (24 h, the phone's own clock style). */
export function clock(iso, { seconds = false } = {}) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hour12: false }).format(new Date(t));
}

/** Today in IST as "12 ഡിസംബർ 2026". */
export function longDate(ms, lang) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${Number(p.day)} ${L(lang).months[Number(p.month) - 1]} ${p.year}`;
}

/** "YYYY-MM-DD" + k months -> "YYYY-MM" (same as cloud/derived.js addMonths). */
export function addMonths(isoDate, k) {
  const [y, m] = isoDate.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
