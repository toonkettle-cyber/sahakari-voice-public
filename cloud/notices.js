// "The society speaks first" (v3 step C): due-date reminders and notices to members.
//
// In-memory store, wiped on restart, 7-day TTL. A row holds the message text only — never a
// balance or any answer figure (a receipt-ready message, M-INBOX-02, names her own payment amount and
// goes to her session inbox only, never to a shared push). Reminders say first name + due date ONLY (the shared-phone rule:
// anyone in the household may hear it).
//   { id, societyId, memberId | null (null = everyone), kind: 'reminder' | 'notice', text, textEn, createdAt }
import { randomBytes } from 'node:crypto';
import { LANG, fill, formatInr } from './lang.js';

/** M-INBOX-02 text: first name + amount + receipt no. (local language + English). */
export function receiptText({ lang, member, amount, receiptNo }) {
  const first = (n) => String(n || '').trim().split(/\s+/)[0];
  const key = receiptNo ? 'receiptReady' : 'receiptReadyNoNumber';
  const local = LANG[lang] || LANG.ml;
  return {
    text: fill(local.notice[key], { firstName: first(lang === 'en' ? member.nameEn : member.nameMl || member.nameEn), amount: formatInr(amount), receiptNo }),
    textEn: fill(LANG.en.notice[key], { firstName: first(member.nameEn || member.nameMl), amount: formatInr(amount), receiptNo }),
  };
}

export const NOTICE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_NOTICE = 300;
export const REMINDER_WINDOW_DAYS = 10;
const MAX_ROWS = 5000;

export function createNoticeStore({ now = () => Date.now(), ttlMs = NOTICE_TTL_MS } = {}) {
  let rows = [];
  const heard = new Map(); // id -> Set(memberId) for notices to everyone; member rows are deleted on read

  const sweep = () => {
    const cutoff = now() - ttlMs;
    rows = rows.filter((r) => {
      const keep = Date.parse(r.createdAt) > cutoff;
      if (!keep) heard.delete(r.id);
      return keep;
    });
  };

  return {
    add({ societyId, memberId = null, kind, text, textEn = null }) {
      sweep();
      const row = { id: randomBytes(8).toString('hex'), societyId, memberId, kind, text, textEn, createdAt: new Date(now()).toISOString() };
      rows.push(row);
      if (rows.length > MAX_ROWS) rows.shift();
      return row;
    },
    /** Unread items for ONE member: hers + notices to everyone in her society. Oldest first. */
    unreadFor(societyId, memberId) {
      sweep();
      return rows.filter((r) => r.societyId === societyId && (r.memberId === memberId || (r.memberId === null && !heard.get(r.id)?.has(memberId))));
    },
    /** Mark one item heard by this member. Returns the row, or null if it is not hers to read. */
    markHeard(societyId, memberId, id) {
      const r = rows.find((x) => x.id === id && x.societyId === societyId && (x.memberId === memberId || x.memberId === null));
      if (!r) return null;
      if (r.memberId === null) {
        if (!heard.has(id)) heard.set(id, new Set());
        heard.get(id).add(memberId);
      } else rows = rows.filter((x) => x !== r);
      return r;
    },
    clear(societyId) {
      rows = societyId ? rows.filter((r) => r.societyId !== societyId) : [];
      if (!societyId) heard.clear();
    },
    count(societyId) {
      sweep();
      return rows.filter((r) => r.societyId === societyId).length;
    },
  };
}

/** Is an ISO due date within `days` from today (IST date, inclusive)? */
export function dueWithin(nextDue, todayIso, days = REMINDER_WINDOW_DAYS) {
  if (!nextDue || !todayIso) return false;
  const diff = (Date.parse(nextDue) - Date.parse(todayIso)) / 86400000;
  return diff >= 0 && diff <= days;
}

/** Plain text, one line, at most MAX_NOTICE characters; null if empty or too long. */
export function cleanNotice(text) {
  if (typeof text !== 'string' || text.length > MAX_NOTICE) return null;
  const t = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > MAX_NOTICE) return null;
  return t;
}
