// Public demo mode (DEMO_PUBLIC=1, set only on the hosted demo).
//
// - a judge's guide with persona cards (fictional phones + PINs) at /
// - admin stays open, but enrollment is off, simulation toggles and the mode revert by themselves
//   after 5 minutes, the counter-clerk edit is capped at ₹1,00,000, and "Reset demo" puts
//   everything back (legacy stores re-seeded via the bridges, PIN locks, cache, notices, counters)
// - rate limits raised to 60/hour per member and 120/hour per phone (production: 10 and 20)
import { members as A, SHARED_PHONE as A_SHARED } from '../seed/society-a.js';
import { members as B, SHARED_PHONE as B_SHARED } from '../seed/society-b.js';
import { members as C, SHARED_PHONE as C_SHARED } from '../seed/society-c.js';
import { members as D, SHARED_PHONE as D_SHARED } from '../seed/society-d.js';
import { maskedLabel } from './identity.js';

export const isPublicDemo = (env = process.env) => env.DEMO_PUBLIC === '1';
/**
 * G1: DEMO_MODE=finale - the finale instance (VPS, DEMO_PUBLIC=0): no banner, no judge guide, but
 * safe-for-strangers demo values: 60 questions/member/hour, 120/phone/hour, PIN lock 2 minutes
 * (still after 3 wrong tries), idle logout 3 minutes. Production keeps 10 / 20, 15 minutes, 5 minutes.
 */
export const isFinale = (env = process.env) => env.DEMO_MODE === 'finale';
export const FINALE_LIMITS = Object.freeze({ perMember: 60, perPhone: 120 });
export const FINALE_LOCK_MS = 2 * 60 * 1000;
export const FINALE_IDLE_MS = 3 * 60 * 1000;
export const PUBLIC_LIMITS = Object.freeze({ perMember: 60, perPhone: 120 });
export const PRODUCTION_LIMITS = Object.freeze({ perMember: 10, perPhone: 20 });
export const PUBLIC_MAX_REPAYMENT = 100000;
export const REVERT_MS = 5 * 60 * 1000;
export const SIM_DEFAULTS = Object.freeze({ serverPower: 'on', internet: 'broadband' });

const who = (list, id) => {
  const m = list.find((x) => x.memberId === id);
  // label = how she appears on the login picker before the PIN (P1: masked, no full name)
  return { memberId: m.memberId, nameLocal: m.nameMl, nameEn: m.nameEn, label: maskedLabel(m.nameMl, m.memberId), labelEn: maskedLabel(m.nameEn, m.memberId), pin: m.demoPin, featurePhone: m.featurePhone };
};

/** Persona cards for the judge's guide. All fictional. */
export function demoPersonas() {
  return [
    { societyId: 'A', state: 'Kerala', lang: 'ml', tier: 'STANDARD', phone: A_SHARED, shared: true, members: [who(A, 'A1001'), who(A, 'A1002')], noteEn: 'Kerala, Bridge Box (STANDARD). Lakshmi asks about her loan in Malayalam.' },
    { societyId: 'B', state: 'Kerala', lang: 'ml', tier: 'LITE', phone: B_SHARED, shared: true, members: [who(B, 'B2001'), who(B, 'B2002')], noteEn: 'Kerala, office PC (LITE, no hardware). Janaki and Ramya share one family phone.' },
    { societyId: 'C', state: 'Uttar Pradesh', lang: 'hi', tier: 'LITE', phone: C_SHARED, shared: true, members: [who(C, 'C3001'), who(C, 'C3002')], noteEn: 'Uttar Pradesh, in Hindi. Kamla Devi and Pooja share one family phone.' },
    { societyId: 'D', state: 'Karnataka', lang: 'en', tier: 'LITE', phone: D_SHARED, shared: true, members: [who(D, 'D4001'), who(D, 'D4002')], noteEn: 'Bengaluru, all in English. Mary and Priya share one family phone.' },
  ];
}

export const GITHUB_URL = 'https://github.com/toonkettle-cyber/sahakari-voice-public';

/** Links for the judge's guide: GitHub, and the pitch deck (DEMO_DECK_URL, else the README). */
export const demoLinks = (env = process.env) => ({ github: GITHUB_URL, deck: env.DEMO_DECK_URL || `${GITHUB_URL}#readme` });

/**
 * Phone book for the guides (public demo only; all fictional): every seeded phone with its
 * members in the same order the IVR picker reads them out ("press 1 for…"), with their PINs.
 * -> [{ societyId, phone, members: [{ key, memberId, nameLocal, nameEn, label, labelEn, pin, featurePhone }] }]
 */
export function demoPhoneBook() {
  const out = [];
  for (const [societyId, list] of [['A', A], ['B', B], ['C', C], ['D', D]]) {
    const byPhone = new Map();
    for (const m of list) {
      if (!byPhone.has(m.phone)) byPhone.set(m.phone, []);
      byPhone.get(m.phone).push(m);
    }
    for (const [phone, ms] of byPhone) out.push({ societyId, phone, members: ms.map((m, i) => ({ key: i + 1, ...who(list, m.memberId) })) });
  }
  return out;
}

/**
 * Admin guard for the public demo: auto-revert timers and the full reset.
 * initialModes: { [societyId]: mode } as configured at start.
 */
export function createDemoGuard({ enabled, tenants, hub, cache, notices, identity, rateLimiters = [], events, initialModes, timers = globalThis, now = () => Date.now(), revertMs = REVERT_MS, log = () => {} }) {
  const revertAt = new Map(); // societyId -> ms
  const handles = new Map();

  function revert(societyId) {
    handles.delete(societyId);
    revertAt.delete(societyId);
    const mode = initialModes[societyId];
    if (mode && tenants.get(societyId)?.mode !== mode) tenants.setMode(societyId, mode);
    try {
      hub.control(societyId, SIM_DEFAULTS);
    } catch {
      /* bridge not reachable: nothing to switch back */
    }
    events.add({ societyId, type: 'demo', text: 'public demo: toggles reverted to normal after 5 minutes' });
  }

  return {
    enabled,
    revertMs,
    limits: enabled ? PUBLIC_LIMITS : PRODUCTION_LIMITS,
    maxRepayment: enabled ? PUBLIC_MAX_REPAYMENT : null,
    /** A toggle changed: (re)start this society's 5-minute revert countdown. */
    touch(societyId) {
      if (!enabled) return;
      if (handles.has(societyId)) timers.clearTimeout(handles.get(societyId));
      const h = timers.setTimeout(() => revert(societyId), revertMs);
      h?.unref?.();
      handles.set(societyId, h);
      revertAt.set(societyId, now() + revertMs);
    },
    revertAt: (societyId) => (revertAt.has(societyId) ? new Date(revertAt.get(societyId)).toISOString() : null),
    /** "Reset demo": everything back to the seed. -> { societies: { id: 'ok' | error } } */
    async reset() {
      const out = {};
      // Which bridges are connected at all (data or simulation link) before we switch them back on.
      const expected = tenants.list().filter((t) => hub.status(t.societyId).reachable).map((t) => t.societyId);
      for (const t of tenants.list()) {
        const id = t.societyId;
        if (handles.has(id)) timers.clearTimeout(handles.get(id));
        handles.delete(id);
        revertAt.delete(id);
        if (initialModes[id]) tenants.setMode(id, initialModes[id]);
        try {
          hub.control(id, SIM_DEFAULTS);
        } catch {
          /* unreachable */
        }
      }
      // Give bridges that were simulated offline time to come back on their data link. A LITE bridge
      // has no link at all for a moment while it reconnects, so wait on the list taken above, not on
      // the live 'reachable' flag.
      const until = Date.now() + 8000;
      while (Date.now() < until && expected.some((id) => !hub.isOnline(id))) await new Promise((r) => setTimeout(r, 100));
      for (const t of tenants.list()) {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await hub.demoReset(t.societyId);
            out[t.societyId] = 'ok';
            break;
          } catch (e) {
            out[t.societyId] = e.code || 'ERROR';
            if (out[t.societyId] !== 'OFFLINE' || !expected.includes(t.societyId)) break;
            await new Promise((r) => setTimeout(r, 1000)); // still reconnecting: try again
          }
        }
        cache?.purgeSociety(t.societyId);
        events.add({ societyId: t.societyId, type: 'demo', text: `public demo reset: legacy store ${out[t.societyId] === 'ok' ? 're-seeded' : `not re-seeded (${out[t.societyId]})`}, PIN locks, cache, notices and counters cleared` });
      }
      identity?.unlockAll();
      notices?.clear();
      for (const r of rateLimiters) r.reset();
      log(`[demo] reset: ${JSON.stringify(out)}`);
      return { societies: out };
    },
    close() {
      for (const h of handles.values()) timers.clearTimeout(h);
      handles.clear();
    },
  };
}
