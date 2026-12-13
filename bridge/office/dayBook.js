// C4 — Day book on the office PC (S-O8; O-DAYBOOK-01..03; ADR-05; T-09, T-13, T-14).
// Capture -> check -> approve -> post -> match. Lane 2 ("receipt later"): a voice slip is saved here;
// the clerk keys it into the accounts software later from the printed list. Sahakari never issues
// receipts and never writes into the vendor's ledger.
//
// Storage: append-only JSONL events in the bridge state folder (daybook.jsonl). The current state is
// a replay of the events. Edits add a new version; void needs a reason; nothing is ever deleted.
//   { ev: 'add',    id, v: 1, date, memberId, memberName, kind, amount, mode, staff }
//   { ev: 'edit',   id, v, memberId?, memberName?, kind?, amount?, mode?, staff }
//   { ev: 'status', id, status: 'checked'|'approved'|'in_books'|'flagged', staff, receiptNo?, savingsAt? }
//   { ev: 'void',   id, reason, staff }
//   { ev: 'tally',  date, recorded, counted, staff }            (Secretary, with her staff PIN)
import { join } from 'node:path';
import { SLIP_KINDS, SLIP_MODES, SLIP_MAX_AMOUNT } from '@sahakari/shared/officeProtocol';
import { isValidMemberId } from '@sahakari/shared';
import { createLocalLog } from './localLog.js';
import { istIso, addDaysIso } from './reader.js';

export class DayBookError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

/** The next business day after `iso` (Sunday is a holiday). */
export function nextBusinessDay(iso) {
  let d = addDaysIso(iso, 1);
  if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) d = addDaysIso(d, 1);
  return d;
}

function checkFields(f) {
  if (f.memberId !== undefined && !isValidMemberId(f.memberId)) throw new DayBookError('BAD_MEMBER', 'Choose a member.');
  if (f.kind !== undefined && !SLIP_KINDS.includes(f.kind)) throw new DayBookError('BAD_KIND', 'Loan repayment or savings deposit?');
  if (f.mode !== undefined && !SLIP_MODES.includes(f.mode)) throw new DayBookError('BAD_MODE', 'Cash, UPI or cheque?');
  if (f.amount !== undefined && (!Number.isInteger(f.amount) || f.amount < 1 || f.amount > SLIP_MAX_AMOUNT)) throw new DayBookError('BAD_AMOUNT', `Amount must be whole rupees, 1 to ${SLIP_MAX_AMOUNT.toLocaleString('en-IN')}.`);
  if (f.memberName !== undefined && (typeof f.memberName !== 'string' || f.memberName.length > 80)) throw new DayBookError('BAD_MEMBER', 'Bad member name.');
}

export function createDayBook({ dataDir, now = () => new Date() }) {
  const log = createLocalLog(join(dataDir, 'daybook.jsonl'), { now, retentionDays: 3650 }); // books: kept, never purged in 90 days

  function replay() {
    const byId = new Map();
    const tallies = new Map(); // date -> tally
    for (const e of log.all()) {
      if (e.ev === 'add') byId.set(e.id, { id: e.id, v: 1, date: e.date, memberId: e.memberId, memberName: e.memberName, kind: e.kind, amount: e.amount, mode: e.mode, status: 'draft', staff: e.staff, createdAt: e.ts, history: [{ ts: e.ts, staff: e.staff, what: 'saved' }] });
      const x = byId.get(e.id);
      if (!x && e.ev !== 'tally') continue;
      if (e.ev === 'edit') {
        for (const k of ['memberId', 'memberName', 'kind', 'amount', 'mode']) if (e[k] !== undefined) x[k] = e[k];
        x.v = e.v;
        if (x.status === 'checked') x.status = 'draft';
        x.history.push({ ts: e.ts, staff: e.staff, what: `edited (v${e.v})` });
      } else if (e.ev === 'status') {
        x.status = e.status;
        if (e.receiptNo !== undefined) x.receiptNo = e.receiptNo;
        if (e.savingsAt !== undefined) x.savingsAt = e.savingsAt;
        if (e.bookRef !== undefined) x.bookRef = e.bookRef;
        x.history.push({ ts: e.ts, staff: e.staff, what: e.status.replace('_', ' ') });
      } else if (e.ev === 'void') {
        x.status = 'void';
        x.voidReason = e.reason;
        x.history.push({ ts: e.ts, staff: e.staff, what: `void: ${e.reason}` });
      } else if (e.ev === 'tally') tallies.set(e.date, { recorded: e.recorded, counted: e.counted, staff: e.staff, ts: e.ts });
    }
    return { byId, tallies };
  }
  const get = (id) => {
    const x = replay().byId.get(id);
    if (!x) throw new DayBookError('NOT_FOUND', 'No such day-book entry.');
    return x;
  };

  const book = {
    log,
    /** Lane 2: save a checked-by-eye slip as a draft (O-SLIP-01). */
    add({ memberId, memberName, kind, amount, mode }, staff) {
      const f = { memberId, memberName: memberName || memberId, kind, amount, mode };
      checkFields(f);
      for (const k of ['memberId', 'kind', 'amount', 'mode']) if (f[k] == null) throw new DayBookError('MISSING', `Missing ${k}.`);
      const date = istIso(now());
      const n = [...replay().byId.values()].filter((e) => e.date === date).length + 1;
      const id = `D-${date.replace(/-/g, '')}-${String(n).padStart(3, '0')}`;
      log.append({ ev: 'add', id, date, ...f, staff });
      return get(id);
    },
    /** Edits make a new version; an approved / matched / void entry is not edited (void it instead). */
    edit(id, fields, staff) {
      const x = get(id);
      if (!['draft', 'checked'].includes(x.status)) throw new DayBookError('LOCKED_ENTRY', 'Only draft or checked entries can be edited. Void it with a reason instead.');
      const f = Object.fromEntries(['memberId', 'memberName', 'kind', 'amount', 'mode'].filter((k) => fields[k] !== undefined).map((k) => [k, fields[k]]));
      checkFields(f);
      log.append({ ev: 'edit', id, v: x.v + 1, ...f, staff });
      return get(id);
    },
    check(id, staff) {
      const x = get(id);
      if (x.status !== 'draft') throw new DayBookError('BAD_STATUS', 'Only a draft can be marked checked.');
      log.append({ ev: 'status', id, status: 'checked', staff });
      return get(id);
    },
    void(id, reason, staff) {
      const x = get(id);
      const r = String(reason || '').trim();
      if (!r) throw new DayBookError('REASON_NEEDED', 'A void needs a reason.');
      if (x.status === 'void') throw new DayBookError('BAD_STATUS', 'Already void.');
      if (x.status === 'in_books') throw new DayBookError('BAD_STATUS', 'This entry is in the books; correct it in the accounts software.');
      log.append({ ev: 'void', id, reason: r.slice(0, 200), staff });
      return get(id);
    },
    /** Entries of one day (default today), oldest first, with totals. */
    day(date = istIso(now())) {
      const { byId, tallies } = replay();
      const entries = [...byId.values()].filter((e) => e.date === date);
      const live = entries.filter((e) => e.status !== 'void');
      const sum = (xs) => xs.reduce((t, e) => t + e.amount, 0);
      const byKind = Object.fromEntries(SLIP_KINDS.map((k) => [k, { n: live.filter((e) => e.kind === k).length, total: sum(live.filter((e) => e.kind === k)) }]));
      const byMode = Object.fromEntries(SLIP_MODES.map((m) => [m, { n: live.filter((e) => e.mode === m).length, total: sum(live.filter((e) => e.mode === m)) }]));
      return { date, entries, byKind, byMode, total: sum(live), cashRecorded: byMode.cash.total, tally: tallies.get(date) || null };
    },
    /** Earlier days' entries still flagged or waiting (the amber banner). */
    openFromEarlier(date = istIso(now())) {
      return [...replay().byId.values()].filter((e) => e.date < date && ['flagged', 'approved'].includes(e.status));
    },
    /**
     * End of day (O-DAYBOOK-02): the Secretary (already PIN-checked by the caller) records the cash count
     * and approves every CHECKED entry of the day. Drafts stay drafts.
     * savingsOf(memberId) gives today's savings balance so deposits can be matched later.
     */
    approveDay({ counted, date = istIso(now()) }, staff, savingsOf = () => null) {
      if (!Number.isInteger(counted) || counted < 0) throw new DayBookError('BAD_COUNT', 'Enter the cash counted, in whole rupees.');
      const d = book.day(date);
      log.append({ ev: 'tally', date, recorded: d.cashRecorded, counted, staff });
      let approved = 0;
      for (const e of d.entries) {
        if (e.status !== 'checked') continue;
        const savingsAt = e.kind === 'SAVINGS_DEPOSIT' ? savingsOf(e.memberId) : undefined;
        log.append({ ev: 'status', id: e.id, status: 'approved', staff, ...(savingsAt != null ? { savingsAt } : {}) });
        approved++;
      }
      return { ...book.day(date), approved };
    },
    /**
     * Match (O-DAYBOOK-03, T-13): when the adapter reads the books, approved (or flagged) entries are found
     * by member + amount + date (+ receipt no. if the books have it) -> in books; not found after the next
     * business day -> flagged. Returns the entries that just went "in books".
     * @param {(memberId: string) => object|null} summaryOf  the adapter's MemberSummary (read-only)
     */
    match(summaryOf, staff = 'match') {
      const today = istIso(now());
      const { byId } = replay();
      const open = [...byId.values()].filter((e) => ['approved', 'flagged'].includes(e.status));
      // books rows already matched, counted per member|date|amount (a member may pay the same twice)
      const used = new Map();
      for (const e of byId.values()) if (e.status === 'in_books' && e.bookRef) used.set(e.bookRef, (used.get(e.bookRef) || 0) + 1);
      const matched = [];
      for (const e of open) {
        const s = summaryOf(e.memberId);
        let found = null;
        if (s && e.kind === 'LOAN_REPAYMENT') {
          const rows = s.lastTxns.filter((t) => t.kind === 'CR' && t.amount === e.amount && t.date >= e.date);
          for (const t of rows) {
            const ref = `${e.memberId}|${t.date}|${t.amount}`;
            const inBooks = rows.filter((x) => x.date === t.date).length;
            if ((used.get(ref) || 0) < inBooks) {
              found = { ref, receiptNo: /R-\d{4,}/.exec(t.narration || '')?.[0] || null };
              break;
            }
          }
        } else if (s && e.kind === 'SAVINGS_DEPOSIT' && Number.isInteger(e.savingsAt) && s.savings >= e.savingsAt + e.amount) {
          found = { ref: `${e.memberId}|SB|${e.id}`, receiptNo: null };
        }
        if (found) {
          used.set(found.ref, (used.get(found.ref) || 0) + 1);
          log.append({ ev: 'status', id: e.id, status: 'in_books', staff, receiptNo: found.receiptNo, bookRef: found.ref });
          matched.push({ ...e, status: 'in_books', receiptNo: found.receiptNo });
        } else if (e.status === 'approved' && today > nextBusinessDay(e.date)) {
          log.append({ ev: 'status', id: e.id, status: 'flagged', staff });
        }
      }
      return matched;
    },
  };
  return book;
}
