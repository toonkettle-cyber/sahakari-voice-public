// C8 — "Turn the screen to the member" (S-O9, O-TURN-01). After a single-member answer the clerk turns
// the office monitor to the member: a full-screen view of HER figures only — no nav, no totals, no other
// names. Served by the bridge console on this PC (same Host check). Logged locally, without amounts.

/** The member's language from the script of her name in the books (ml / hi), else English. */
export const langOfName = (name) => (/[ഀ-ൿ]/.test(name || '') ? 'ml' : /[ऀ-ॿ]/.test(name || '') ? 'hi' : 'en');

export function turnRoutes(ctx, { record, DeskError }) {
  const { reader } = ctx;
  return {
    '/api/office/member-view': (b, who) => {
      let s;
      try {
        s = reader.run({ type: 'MEMBER_SUMMARY', memberId: b.memberId });
      } catch (e) {
        throw new DeskError(e.code === 'BAD_QUERY' ? 400 : e.code === 'NOT_FOUND' ? 404 : 503, e.code || 'ERROR', { message: e.message });
      }
      record(who, 'O-TURN-01', 'shown to member');
      // exactly these fields, for this one member
      return {
        member: {
          memberMasked: '••' + s.memberId.slice(-4),
          name: s.name,
          nameEn: s.nameEn || null,
          lang: langOfName(s.name),
          loanOutstanding: s.loanOutstanding,
          nextDue: s.nextDue,
          emi: s.emi,
          savings: s.savings,
          rate: s.rate,
          ...(s.instalmentsTotal ? { instalmentsTotal: s.instalmentsTotal, instalmentsPaid: s.instalmentsPaid } : {}),
          asOf: s.asOf,
        },
      };
    },
    '/api/office/member-view/close': (b, who) => {
      const why = ['esc', 'button', 'timeout'].includes(b.why) ? b.why : 'button';
      record(who, 'O-TURN-01', `turned back (${why})`);
      return { ok: true };
    },
  };
}
