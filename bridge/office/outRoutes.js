// C9 — "What left the office" (S-O10, O-OUT-01): the auditor's page. Reads the bridge's own outbound log
// (outbound.jsonl, written in the same code path that sends each RESULT to the cloud). Rows hold no amounts
// and no names: { ts, kind, memberMasked, queryType, fields, source }.
import { join } from 'node:path';
import { QUERY_TYPES } from '@sahakari/shared';
import { createLocalLog } from './localLog.js';
import { istIso } from './reader.js';

export const WHY = Object.freeze({
  lists: 'The bridge has no message type that can carry a member list. Society-wide questions are answered on this PC only (office allowlist).',
  ledgers: 'The bridge has no message type that can carry a ledger or a day-book entry. The day book stays on this PC.',
  strict: 'STRICT mode: nothing is saved outside the office. When this PC is off, members are told the office hours.',
  resilient: 'Saved figures: savings, loan left, next due only, encrypted, kept 24 hours — so members still get an answer when this PC is off.',
});

export function outRoutes(ctx) {
  const out = createLocalLog(ctx.outboundFile || join(ctx.dataDir, 'outbound.jsonl'), { now: ctx.now });
  ctx.outbound = out;
  return {
    '/api/office/out': () => {
      const today = istIso(ctx.now());
      const rows = out.all();
      const todays = rows.filter((r) => istIso(new Date(r.ts)) === today);
      const st = ctx.status() || {};
      const resilient = st.cloudMode === 'RESILIENT' || todays.some((r) => r.kind === 'snapshot');
      return {
        date: today,
        counters: {
          answers: todays.filter((r) => r.kind === 'answer').length,
          receipts: todays.filter((r) => r.kind === 'receipt').length,
          lists: 0,
          ledgers: 0,
          cloudBalances: resilient ? 'saved' : 0,
        },
        why: { lists: WHY.lists, ledgers: WHY.ledgers, cloudBalances: resilient ? WHY.resilient : WHY.strict },
        mode: st.cloudMode || null,
        allowlist: [...QUERY_TYPES],
        latest: out.latest(50).map(({ ts, kind, memberMasked, queryType, fields, source }) => ({ ts, kind, memberMasked, queryType, fields, source })),
      };
    },
  };
}
