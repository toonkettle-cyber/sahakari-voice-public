// OFFICE_QUERY_TYPES, answered on the office PC from the bridge's own read-only adapter (ADR-04).
// The adapter is the same one the member path uses (SQL view or CSV export copy); the office reader
// only calls its read functions: getSummary, listMemberIds, officeIndex. No SQL is built here.
// Results stay on this PC: they are returned to the local Office desk and never sent to the cloud.
import { validateOfficeQuery } from '@sahakari/shared/officeProtocol';

const IST_MS = 5.5 * 60 * 60 * 1000;
/** YYYY-MM-DD in IST. */
export const istIso = (d = new Date()) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
export const addDaysIso = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export const maskPhone = (p) => (p && String(p).length >= 4 ? '••••••' + String(p).slice(-4) : '—');

/** Lower-case, no accents/dots, for name matching ("Lakshmi", "lakshmi k.", "ലക്ഷ്മി"). */
export const foldName = (s) =>
  String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.'’,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Loose English spelling: "laxmi" ~ "lakshmi", "shantha" ~ "santha", double letters. */
const looseEn = (s) => foldName(s).replace(/ksh|x/g, 'ks').replace(/sh/g, 's').replace(/th/g, 't').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(.)\1/g, '$1').replace(/h/g, '');

export function nameMatches(query, entry) {
  const q = foldName(query);
  if (!q) return false;
  if (entry.memberId.toLowerCase() === q || entry.memberId.replace(/^[A-Z]+/, '') === q) return true;
  const ql = looseEn(q);
  for (const n of [entry.name, entry.nameEn]) {
    const f = foldName(n);
    if (!f) continue;
    if (f === q || f.split(' ').some((w) => w === q) || f.startsWith(q + ' ')) return true;
    const fl = looseEn(f);
    if (ql.length >= 3 && (fl === ql || fl.split(' ').some((w) => w === ql))) return true;
  }
  // "Lakshmi K": the first word names her, the rest is an initial / surname the books may not have
  const first = q.split(' ')[0];
  if (first !== q && first.length >= 3) return nameMatches(first, entry);
  return false;
}

export function createOfficeReader({ getAdapter, now = () => new Date() }) {
  const adapter = () => {
    const a = getAdapter();
    if (!a) {
      const e = new Error('The society records are not readable yet (see Bridge status).');
      e.code = 'NO_DATA';
      throw e;
    }
    return a;
  };
  const index = () => {
    const a = adapter();
    if (a.officeIndex) return a.officeIndex();
    return a.listMemberIds().map((id) => {
      const s = a.getSummary(id);
      return { memberId: id, name: s?.name || id, nameEn: '', phone: s?.phone || null };
    });
  };
  const nameOf = (idx, id) => idx.find((x) => x.memberId === id) || { memberId: id, name: id, nameEn: '', phone: null };
  const row = (idx, s) => {
    const n = nameOf(idx, s.memberId);
    return { memberId: s.memberId, name: n.name, nameEn: n.nameEn, phoneMasked: maskPhone(n.phone) };
  };
  const all = () => {
    const a = adapter();
    return a.listMemberIds().map((id) => a.getSummary(id)).filter(Boolean);
  };

  /** Run one validated office query. Throws { code: 'BAD_QUERY' | 'NOT_FOUND' | 'NO_DATA' }. */
  function run(q) {
    const query = validateOfficeQuery(q);
    if (!query) {
      const e = new Error('Not an office query');
      e.code = 'BAD_QUERY';
      throw e;
    }
    const today = istIso(now());
    const idx = index();
    switch (query.type) {
      case 'MEMBER_LOOKUP': {
        const matches = idx.filter((e) => nameMatches(query.name, e)).map((e) => ({ memberId: e.memberId, name: e.name, nameEn: e.nameEn, phoneMasked: maskPhone(e.phone) }));
        return { type: query.type, query: query.name, matches };
      }
      case 'MEMBER_SUMMARY':
      case 'MEMBER_LAST_TXNS': {
        const s = adapter().getSummary(query.memberId);
        if (!s) {
          const e = new Error('No such member');
          e.code = 'NOT_FOUND';
          throw e;
        }
        const base = { type: query.type, ...row(idx, s), asOf: s.asOf };
        if (query.type === 'MEMBER_LAST_TXNS') return { ...base, txns: s.lastTxns };
        const overdueDays = s.nextDue && s.loanOutstanding > 0 && s.nextDue < today ? daysBetween(s.nextDue, today) : 0;
        return {
          ...base,
          savings: s.savings,
          loanOutstanding: s.loanOutstanding,
          emi: s.emi,
          rate: s.rate,
          nextDue: s.nextDue,
          overdueDays,
          txns: s.lastTxns,
          ...(s.instalmentsTotal ? { instalmentsTotal: s.instalmentsTotal, instalmentsPaid: s.instalmentsPaid } : {}),
        };
      }
      case 'COLLECTIONS_TODAY': {
        let n = 0;
        let total = 0;
        const rows = [];
        for (const s of all()) {
          for (const t of s.lastTxns) {
            if (t.kind === 'CR' && t.date === today) {
              n++;
              total += t.amount;
              rows.push({ ...row(idx, s), amount: t.amount, narration: t.narration || '' });
            }
          }
        }
        return { type: query.type, date: today, n, total, rows };
      }
      case 'OVERDUE_LIST': {
        const rows = all()
          .filter((s) => s.loanOutstanding > 0 && s.nextDue && s.nextDue < today && (!query.withinDays || daysBetween(s.nextDue, today) <= query.withinDays))
          .map((s) => ({ ...row(idx, s), nextDue: s.nextDue, amount: s.emi, days: daysBetween(s.nextDue, today) }))
          .sort((a, b) => b.days - a.days);
        return { type: query.type, date: today, rows, count: rows.length, total: rows.reduce((t, r) => t + r.amount, 0) };
      }
      case 'DUES_NEXT_DAYS': {
        const until = addDaysIso(today, query.days);
        const rows = all()
          .filter((s) => s.loanOutstanding > 0 && s.nextDue && s.nextDue >= today && s.nextDue <= until)
          .map((s) => ({ ...row(idx, s), nextDue: s.nextDue, amount: s.emi, days: daysBetween(today, s.nextDue) }))
          .sort((a, b) => (a.nextDue < b.nextDue ? -1 : 1));
        return { type: query.type, date: today, days: query.days, rows, count: rows.length, total: rows.reduce((t, r) => t + r.amount, 0) };
      }
      default:
        throw Object.assign(new Error('unreachable'), { code: 'BAD_QUERY' });
    }
  }

  return { run, index };
}
