// A5 "Resilience drill" (public demo admin): Live -> server off -> snapshot / cache -> STRICT -> back.
// Pure, so the step plan is testable in Node. Each step uses only the existing admin endpoints
// (/api/admin/societies/:id/sim and /mode); the operator asks on the phone between steps and the
// panel shows the source of the latest answer from the audit log (which holds no balances).

/**
 * society: { societyId, tier, mode } as /api/admin/state returns it.
 * initialMode: the mode to go back to at the end (the society's starting mode).
 * -> [{ id, title, say, actions: [{ path, body }], expect }]
 */
export function drillSteps(society, initialMode = society.mode) {
  const id = society.societyId;
  const sim = (body) => ({ path: `/api/admin/societies/${id}/sim`, body });
  const mode = (m) => ({ path: `/api/admin/societies/${id}/mode`, body: { mode: m } });
  const lite = society.tier === 'LITE';
  return [
    {
      id: 'live',
      title: '1 · Live',
      say: 'Office open, broadband. Ask a question on the phone.',
      // LITE societies run RESILIENT so step 2 can answer from the saved copy.
      actions: [sim({ serverPower: 'on', internet: 'broadband' }), ...(lite ? [mode('RESILIENT')] : [])],
      expect: 'live',
    },
    {
      id: 'power-off',
      title: '2 · Server off',
      say: lite
        ? 'Office PC switched off: the bridge pushed a closing snapshot first. Ask again.'
        : 'Server off: the Bridge Box stays up on its own UPS. Ask again.',
      actions: [sim({ serverPower: 'off' })],
      expect: lite ? 'cache' : 'snapshot',
    },
    {
      id: 'strict',
      title: '3 · STRICT, no link',
      say: 'STRICT mode keeps nothing in the cloud, and the bridge has no internet. Ask again: the honest "offline, office hours" answer.',
      actions: [mode('STRICT'), sim({ internet: 'offline' })],
      expect: 'offline',
    },
    {
      id: 'back',
      title: '4 · Back to normal',
      say: 'Power and broadband back, starting mode restored. Ask again: live.',
      actions: [sim({ serverPower: 'on', internet: 'broadband' }), mode(initialMode)],
      expect: 'live',
    },
  ];
}

const isAnswer = (r, societyId) => r.societyId === societyId && (r.channel === 'app' || r.channel === 'ivr');

/** Newest audit time for this society (server clock), so "since" never depends on the browser's clock. */
export const auditMark = (audit = [], societyId) => Math.max(0, ...audit.filter((r) => r.societyId === societyId).map((r) => Date.parse(r.ts) || 0));

/** The latest member answer (app or IVR) for this society strictly after the mark, from admin audit rows. */
export function latestAnswerSince(audit = [], societyId, mark) {
  return (
    audit
      .filter((r) => isAnswer(r, societyId) && Date.parse(r.ts) > mark)
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0] || null
  );
}
