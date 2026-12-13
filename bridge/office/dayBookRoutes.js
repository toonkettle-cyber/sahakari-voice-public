// C4 — counter slip + day book routes on the Office desk (S-O4, S-O8; O-SLIP-01/02, O-DAYBOOK-01..03).
import { parseSlip, slipReadBack } from '@sahakari/shared/slipParser';
import { parseCash, cashTotal, cashVerdict, cashReadBack, NOTES, COINS } from '@sahakari/shared/cashParser';
import { createDayBook, DayBookError } from './dayBook.js';

export function dayBookRoutes(ctx, { record, DeskError }) {
  const { reader, staff, dataDir, getAdapter, now } = ctx;
  const book = createDayBook({ dataDir, now });
  ctx.dayBook = book;
  const label = (m) => `${m.nameEn || m.name} (${m.memberId})`;

  const summaryOf = (id) => {
    try {
      return getAdapter()?.getSummary(id) ?? null;
    } catch {
      return null;
    }
  };
  /** Match approved entries against the books; tell each matched member (her own inbox, M-INBOX-02). */
  ctx.runMatch = () => {
    const matched = book.match(summaryOf);
    for (const e of matched) {
      record({ label: 'match' }, 'O-DAYBOOK-03', `in books${e.receiptNo ? ` · ${e.receiptNo}` : ''}`, { amount: e.amount });
      ctx.notifyMember?.({ memberId: e.memberId, amount: e.amount, receiptNo: e.receiptNo || null });
    }
    return matched;
  };

  const fail = (e) => {
    if (e instanceof DayBookError) throw new DeskError(400, e.code, { message: e.message });
    throw e;
  };

  /** Resolve the member named in a slip: exactly one -> filled; several -> choice; none -> ask again. */
  function resolve(slip) {
    if (slip.memberId) {
      try {
        const s = reader.run({ type: 'MEMBER_SUMMARY', memberId: slip.memberId });
        return { ...slip, memberName: s.nameEn || s.name, memberLabel: label(s) };
      } catch {
        return { ...slip, memberId: null, missing: ['member', ...slip.missing.filter((f) => f !== 'member')], ask: `No member ${slip.memberId}. Which member?` };
      }
    }
    if (!slip.name) return slip;
    const found = reader.run({ type: 'MEMBER_LOOKUP', name: slip.name });
    if (found.matches.length === 1) {
      const m = found.matches[0];
      return { ...slip, memberId: m.memberId, memberName: m.nameEn || m.name, memberLabel: label(m) };
    }
    if (found.matches.length > 1) return { ...slip, choices: found.matches, missing: ['member', ...slip.missing.filter((f) => f !== 'member')], ask: `${found.matches.length} members are called ${slip.name}. Which one?` };
    return { ...slip, name: null, missing: ['member', ...slip.missing.filter((f) => f !== 'member')], ask: `No member called ${slip.name}. Which member?` };
  }

  return {
    /** O-SLIP-01/02: parse what was said into a slip; ask only for the missing field. Nothing is saved. */
    '/api/office/slip/parse': (b) => {
      const prev = b.slip && typeof b.slip === 'object' ? b.slip : {};
      let slip = parseSlip(String(b.text || '').slice(0, 300), prev, typeof b.asking === 'string' ? b.asking : null);
      try {
        slip = resolve(slip);
      } catch (e) {
        throw new DeskError(503, e.code || 'ERROR', { message: e.message });
      }
      const ready = slip.memberId && !slip.missing.length && !slip.problems.length;
      return { slip, readBack: ready ? slipReadBack(slip, slip.memberLabel) : null, ask: slip.problems.includes('over_cap') ? 'That is more than ₹1,00,000. Please check the amount.' : slip.ask };
    },
    /** Save to day book (Lane 2, "receipt later"). Sahakari never issues receipts. */
    '/api/office/daybook/add': (b, who) => {
      try {
        const e = book.add(b, who.label);
        record(who, 'O-SLIP-01', `saved ${e.id}`, { amount: e.amount });
        return { entry: e };
      } catch (err) {
        return fail(err);
      }
    },
    '/api/office/daybook/edit': (b, who) => {
      try {
        const e = book.edit(String(b.id || ''), b, who.label);
        record(who, 'O-DAYBOOK-01', `edited ${e.id} (v${e.v})`, { amount: e.amount });
        return { entry: e };
      } catch (err) {
        return fail(err);
      }
    },
    '/api/office/daybook/check': (b, who) => {
      try {
        const ids = Array.isArray(b.ids) ? b.ids.slice(0, 500) : [b.id];
        const out = ids.map((id) => book.check(String(id || ''), who.label));
        record(who, 'O-DAYBOOK-01', `checked ${out.length}`);
        return { entries: out };
      } catch (err) {
        return fail(err);
      }
    },
    '/api/office/daybook/void': (b, who) => {
      try {
        const e = book.void(String(b.id || ''), b.reason, who.label);
        record(who, 'O-DAYBOOK-01', `void ${e.id}: ${e.voidReason}`, { amount: e.amount });
        return { entry: e };
      } catch (err) {
        return fail(err);
      }
    },
    '/api/office/daybook/day': (b) => {
      ctx.runMatch();
      const d = book.day(typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : undefined);
      return { ...d, earlier: book.openFromEarlier(d.date), societyLedger: Boolean(ctx.pushToLedger) };
    },
    /**
     * H1 / O-BRIEF-01: the morning brief, built only from existing office queries (DUES_NEXT_DAYS,
     * OVERDUE_LIST) and the day book's open items from earlier days. Answered on this PC; the desk turns
     * it into the spoken text (counts only, no names in the spoken part).
     */
    '/api/office/brief': (_b, who) => {
      try {
        const today = reader.run({ type: 'DUES_NEXT_DAYS', days: 1 });
        const week = reader.run({ type: 'OVERDUE_LIST', withinDays: 7 });
        const all = reader.run({ type: 'OVERDUE_LIST' });
        const pick = (r, reason, days) => ({ memberId: r.memberId, name: r.name, nameEn: r.nameEn, amount: r.amount, reason, days });
        const likely = [...today.rows.filter((r) => r.days === 0).map((r) => pick(r, 'due_today', 0)), ...week.rows.map((r) => pick(r, 'overdue', r.days))];
        const open = book.openFromEarlier(today.date);
        return {
          date: today.date,
          staff: { id: who.id, first: String(who.name || '').split(/\s+/)[0] },
          likely,
          overdue: { count: all.count, total: all.total },
          open: { count: open.length, flagged: open.filter((e) => e.status === 'flagged').length },
        };
      } catch (e) {
        if (e instanceof DeskError) throw e;
        throw new DeskError(503, e.code || 'ERROR', { message: e.message });
      }
    },
    /**
     * H2 / O-CASH-01: count the cash by voice. Each utterance updates the denomination rows (a repeat
     * replaces, "clear" resets); the total is compared with today's cash in the day book. Nothing is
     * saved: "Use this count" only fills the Cash counted field, and the Secretary still approves with her PIN.
     */
    '/api/office/cash/parse': (b) => {
      const prev = {};
      if (b.rows && typeof b.rows === 'object') {
        for (const k of [...NOTES.map(String), COINS]) {
          const n = b.rows[k];
          if (Number.isInteger(n) && n >= 0 && n <= 100000) prev[k] = n;
        }
      }
      const c = parseCash(String(b.text || '').slice(0, 300), { rows: prev, last: [] });
      const recorded = book.day().cashRecorded;
      const total = cashTotal(c.rows);
      return { ...c, total, recorded, verdict: cashVerdict(total, recorded), readBack: cashReadBack(c.rows, recorded) };
    },
    /** O-DAYBOOK-02: Secretary approval with HER staff PIN, after the cash count. */
    '/api/office/daybook/approve': (b, who) => {
      const v = staff.verify(String(b.secretaryId || ''), String(b.pin || ''), { role: 'secretary' });
      if (!v.ok) {
        record(who, 'O-DAYBOOK-02', `approval refused (${v.error})`);
        throw new DeskError(v.error === 'LOCKED' ? 423 : 403, v.error, { left: v.left });
      }
      try {
        const counted = Number(b.counted);
        const d = book.approveDay({ counted: Number.isInteger(counted) ? counted : NaN }, v.staff.label, (id) => summaryOf(id)?.savings ?? null);
        record(v.staff, 'O-DAYBOOK-02', `approved ${d.approved} · cash recorded vs counted`, { amount: d.cashRecorded });
        ctx.runMatch();
        return d;
      } catch (err) {
        return fail(err);
      }
    },
    /** "Push to SocietyLedger (demo of a vendor import)" — only when the books are SocietyLedger. */
    '/api/office/daybook/push': async (_b, who) => {
      if (!ctx.pushToLedger) throw new DeskError(404, 'NOT_SOCIETYLEDGER', { message: 'Only for SocietyLedger (demo).' });
      const approved = book.day().entries.filter((e) => e.status === 'approved');
      const r = await ctx.pushToLedger(approved.map(({ id, memberId, kind, amount }) => ({ ref: id, memberId, kind, amount })));
      record(who, 'O-DAYBOOK-02', `pushed ${r.posted ?? 0} to SocietyLedger (demo import)`);
      ctx.runMatch();
      return r;
    },
  };
}
