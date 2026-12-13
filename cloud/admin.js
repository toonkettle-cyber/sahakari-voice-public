// Admin API (/api/admin/*): per-society state, STRICT/RESILIENT toggle, simulation toggles,
// and the demo "counter clerk" repayment edit, which goes through the bridge to the legacy store.
// Nothing here returns balances: the audit rows and counters hold no figures.
import express from 'express';
import { MODES, SOURCES, CHANNELS, isValidMemberId, cleanSimUpdate } from '@sahakari/shared';
import { HubError } from './bridgeHub.js';
import { EnrollError, isValidPhone, isValidPin, mask, last4 } from './identity.js';
import { LANG, fill, formatDate, istDate } from './lang.js';
import { dueWithin, cleanNotice, MAX_NOTICE } from './notices.js';

export const MAX_REPAYMENT = 1000000;

/** In-memory admin event log (bridge online/offline, toggles, final snapshot, clerk edits). */
export function createEventLog({ max = 300 } = {}) {
  const rows = [];
  return {
    add({ societyId, type, text }) {
      rows.push({ ts: new Date().toISOString(), societyId, type, text });
      if (rows.length > max) rows.shift();
    },
    recent(societyId, n = 15) {
      return rows.filter((r) => !societyId || r.societyId === societyId).slice(-n).reverse();
    },
  };
}

/** Query counts from the audit log: by source, by channel, and office visits avoided. */
export function countQueries(auditRows, societyId) {
  const bySource = Object.fromEntries([...SOURCES, 'offline', 'none'].map((s) => [s, 0]));
  const byChannel = Object.fromEntries(CHANNELS.map((c) => [c, 0]));
  let answered = 0;
  for (const r of auditRows) {
    if (r.societyId !== societyId) continue;
    if (r.source in bySource) bySource[r.source]++;
    if (r.channel in byChannel) byChannel[r.channel]++;
    if (r.outcome === 'OK') answered++;
  }
  // every query answered with a figure is a trip to the society office she didn't have to make
  return { bySource, byChannel, total: Object.values(byChannel).reduce((a, b) => a + b, 0), officeVisitsAvoided: answered };
}

const ASKED = { GET_LOAN: 'Loan balance', GET_SAVINGS: 'Savings', GET_NEXT_DUE: 'Next due date', GET_INTEREST: 'Interest rate', GET_RECENT_TXNS: 'Recent payments', EXPLAIN_CHANGE: 'Why a figure changed', WHAT_IF_EXTRA: 'Paying extra (estimate)', DEPOSIT: 'Payment request', OUT_OF_SCOPE: 'Something it cannot do', CAPABILITIES: 'What can I ask?', UNKNOWN: 'Not understood', END: 'Finished' };
const FROM = { live: 'Live records', snapshot: "Today's close", cache: 'Saved figures', offline: 'Office hours message' };

/** One recent member question for the society admin (S-A1): time, channel and topic only. No member, no phone, no figures. */
export function plainQuestion(r) {
  let from = r.outcome === 'OK' ? FROM[r.source] || 'Answered' : r.source === 'offline' ? FROM.offline : null;
  if (!from) from = { OUT_OF_SCOPE: 'Explained: not possible by voice', DEPOSIT_DEMO: 'Explained: not possible by voice', LOW_CONFIDENCE: 'Asked to say it again', GUARD_BLOCKED: 'Asked not to say numbers aloud', RATE_LIMITED: 'Too many questions this hour', CAPABILITIES: 'Told what it can do', END: 'Said goodbye', NOT_IN_CACHE: 'Office hours message' }[r.outcome] || 'Not answered';
  return { ts: r.ts, channel: r.channel === 'ivr' ? 'Missed call' : 'App', asked: ASKED[r.intent] || 'Other', from };
}

/** S-A1 overview numbers for one society, from the audit log (which never holds balances). */
export function societyOverview(rows, societyId, nowMs) {
  const today = istDate(nowMs);
  const mine = rows.filter((r) => r.societyId === societyId);
  const questions = mine.filter((r) => r.channel === 'app' || r.channel === 'ivr');
  const todays = questions.filter((r) => istDate(Date.parse(r.ts)) === today);
  const helped = (ch) => todays.filter((r) => r.outcome === 'OK' && (!ch || r.channel === ch)).length;
  const weekAgo = nowMs - 7 * 24 * 3600 * 1000;
  return {
    today: { answered: helped(), app: helped('app'), ivr: helped('ivr'), asked: todays.length },
    visitsAvoided: questions.filter((r) => r.outcome === 'OK').length,
    noticesHeardWeek: mine.filter((r) => r.channel === 'notice' && r.outcome === 'HEARD' && Date.parse(r.ts) >= weekAgo).length,
    lastLiveAt: [...questions].reverse().find((r) => r.source === 'live' && r.outcome === 'OK')?.ts || null,
    recent: questions.slice(-12).reverse().map(plainQuestion),
  };
}

/** Audit row as the admin sees it: member number and phone masked to the last 4. Never balances. */
export const maskAuditRow = ({ memberId, phone, ...r }) => ({ ...r, member: mask(memberId), phone: mask(phone) });

export function createAdminRouter({ tenants, hub, audit, cache, events, identity = null, sessions = null, ivrMode = () => 'simulator', speech = () => ({ label: 'Speech: browser (key not set)' }), ai = () => ({ label: 'AI: keywords only (key not set)', guardTts: 'deidentified' }), outbound = null, notices = null, now = () => Date.now(), demo = null, clerkEditFlag = false, pairing = null }) {
  const r = express.Router();

  const societyState = (t) => ({
    ...t,
    bridge: hub.status(t.societyId),
    cacheEntries: cache ? cache.count(t.societyId) : 0,
    queries: countQueries(audit.all(), t.societyId),
    events: events.recent(t.societyId),
    notices: notices ? notices.count(t.societyId) : 0,
    revertAt: demo?.revertAt(t.societyId) ?? null,
    // The counter clerk works in the society's own software (SocietyLedger) when it has one; the old
    // "record a repayment" control stays available behind ADMIN_CLERK_EDIT=1 (and its API always works).
    clerkEdit: !t.ledgerUrl || clerkEditFlag,
    pairing: pairing ? { enabled: true, activeCodes: pairing.activeFor(t.societyId) } : { enabled: false },
  });

  r.get('/state', (_req, res) => {
    res.json({
      societies: tenants.list().map(societyState),
      ivr: { mode: ivrMode() },
      speech: speech(), // F4: "Speech: Sarvam" or "Speech: browser (key not set)"; never the key
      ai: ai(), // L5: "AI: Sarvam (guarded) · backup SubQ" or "AI: keywords only (key not set)"; never a key
      demo: demo?.enabled ? { public: true, limits: demo.limits, productionLimits: { perMember: 10, perPhone: 20 }, revertMinutes: demo.revertMs / 60000, maxRepayment: demo.maxRepayment } : { public: false },
      audit: audit.recent(40).map(maskAuditRow),
    });
  });

  // L2: what left for an AI provider, one row per call (kind, provider, size, redaction counts,
  // blocked rule, latency, outcome). Never content, never balances, never a key.
  r.get('/outbound', (_req, res) => res.json({ ai: ai(), rows: outbound ? outbound.recent(100) : [] }));

  // Public demo "Reset demo": re-seed every legacy store (via the bridges), unlock PINs, clear the
  // cache, notices and rate counters, put toggles and modes back.
  r.post('/reset', async (_req, res) => {
    if (!demo?.enabled) return res.status(403).json({ error: 'reset is only available in the public demo' });
    res.json({ ok: true, ...(await demo.reset()) });
  });

  r.param('id', (req, res, next, id) => {
    req.tenant = tenants.get(id);
    if (!req.tenant) return res.status(404).json({ error: 'unknown society' });
    next();
  });

  // S-A1 society admin overview: service health inputs, today's numbers and recent questions in
  // plain words (no names, no phones, no amounts).
  r.get('/societies/:id/overview', (req, res) => {
    const t = req.tenant;
    res.json({ society: { societyId: t.societyId, nameEn: t.nameEn, nameLocal: t.nameMl, tier: t.tier, mode: t.mode, lang: t.lang, state: t.state, officePhone: t.officePhone }, bridge: hub.status(t.societyId), cacheEntries: cache ? cache.count(t.societyId) : 0, ...societyOverview(audit.all(), t.societyId, now()) });
  });

  r.post('/societies/:id/mode', (req, res) => {
    const { mode } = req.body || {};
    if (!MODES.includes(mode)) return res.status(400).json({ error: 'mode must be STRICT or RESILIENT' });
    const t = tenants.setMode(req.tenant.societyId, mode);
    let purged = 0;
    if (mode === 'STRICT' && cache) purged = cache.purgeSociety(t.societyId); // STRICT keeps nothing in the cloud
    events.add({ societyId: t.societyId, type: 'mode', text: `mode set to ${mode}${purged ? ` (cache purged: ${purged})` : ''}` });
    demo?.touch(t.societyId); // public demo: back to normal in 5 minutes
    res.json(societyState(t));
  });

  r.post('/societies/:id/sim', (req, res) => {
    const set = cleanSimUpdate(req.body);
    if (!set) return res.status(400).json({ error: 'expected serverPower: on|off and/or internet: broadband|4g|offline' });
    try {
      hub.control(req.tenant.societyId, set);
      demo?.touch(req.tenant.societyId); // public demo: back to normal in 5 minutes
      res.json({ sent: set });
    } catch (e) {
      if (e instanceof HubError && e.code === 'UNREACHABLE') return res.status(409).json({ error: 'bridge not reachable (is its container running?)' });
      throw e;
    }
  });

  // Pair a new bridge (e.g. the Windows installer on the office PC): a one-time short code, 24 h.
  // Nothing changes until a bridge uses it; then the society's token is replaced.
  r.post('/societies/:id/pairing-code', (req, res) => {
    if (!pairing) return res.status(403).json({ error: 'pairing codes are off in the public demo' });
    const c = pairing.create(req.tenant.societyId);
    events.add({ societyId: req.tenant.societyId, type: 'pairing', text: "pairing code created (valid 24 h, single use)" });
    res.json(c);
  });

  r.post('/societies/:id/repayment', async (req, res) => {
    const { memberId, amount } = req.body || {};
    if (!isValidMemberId(memberId)) return res.status(400).json({ error: 'invalid memberId' });
    const cap = demo?.maxRepayment || MAX_REPAYMENT; // public demo: ₹1,00,000
    if (!Number.isInteger(amount) || amount < 1 || amount > cap) return res.status(400).json({ error: `amount must be a whole number of rupees, 1–${cap}` });
    const id = req.tenant.societyId;
    try {
      await hub.clerkEdit(id, memberId, amount);
      events.add({ societyId: id, type: 'clerk', text: `clerk recorded a repayment for ••${last4(memberId)} in the legacy ${req.tenant.tier === 'LITE' ? 'export CSV' : 'database'}` });
      res.json({ ok: true });
    } catch (e) {
      const code = e.code || 'ERROR';
      const status = { OFFLINE: 409, SERVER_OFF: 409, MEMBER_NOT_FOUND: 404, CLERK_DISABLED: 403, TIMEOUT: 504 }[code] || 500;
      events.add({ societyId: id, type: 'clerk', text: `clerk edit for ••${last4(memberId)} failed: ${code}` });
      res.status(status).json({ error: code });
    }
  });

  // ---- The society speaks first (v3 step C) -------------------------------------------------------
  // 1) Due-date reminders: for each enrolled member, ask the bridge GET_NEXT_DUE (an allowlisted
  //    query); due within 10 days -> "{firstName}, your next instalment is due on {date}."
  //    First name and date only, never a balance (shared-phone rule).
  r.post('/societies/:id/reminders', async (req, res) => {
    if (!notices || !identity) return res.status(501).json({ error: 'no notice store' });
    const t = req.tenant;
    const id = t.societyId;
    const lang = t.lang || 'ml';
    const today = istDate(now());
    const roster = identity.roster(id);
    let sent = 0;
    let checked = 0;
    for (const m of roster) {
      let s;
      try {
        ({ summary: s } = await hub.request(id, 'GET_NEXT_DUE', m.memberId, { timeoutMs: 2500 }));
      } catch (e) {
        if (e.code === 'OFFLINE' || e.code === 'SERVER_OFF' || e.code === 'TIMEOUT') return res.status(409).json({ error: e.code, sent });
        continue; // member not in the legacy store
      }
      checked++;
      if (!dueWithin(s.nextDue, today)) continue;
      const first = (name) => String(name || '').split(/\s+/)[0];
      notices.add({
        societyId: id,
        memberId: m.memberId,
        kind: 'reminder',
        text: fill(LANG[lang].notice.reminder, { firstName: first(m.nameMl), date: formatDate(s.nextDue, lang) }),
        textEn: fill(LANG.en.notice.reminder, { firstName: first(m.nameEn), date: formatDate(s.nextDue, 'en') }),
      });
      sent++;
    }
    audit.add({ societyId: id, memberId: null, phone: null, channel: 'notice', intent: 'REMINDER', source: 'none', latencyMs: 0, outcome: 'SENT', count: sent });
    events.add({ societyId: id, type: 'notice', text: `due-date reminders sent to ${sent} of ${checked} members (due within 10 days)` });
    res.json({ ok: true, sent, checked });
  });

  // 2) Notice to all members: plain text, at most 300 characters (dictated with Wispr Flow, or typed).
  r.post('/societies/:id/notice', (req, res) => {
    if (!notices) return res.status(501).json({ error: 'no notice store' });
    const text = cleanNotice(req.body?.text);
    if (!text) return res.status(400).json({ error: `notice must be 1–${MAX_NOTICE} characters of plain text` });
    const id = req.tenant.societyId;
    const recipients = identity ? identity.roster(id).length : 0;
    notices.add({ societyId: id, memberId: null, kind: 'notice', text });
    audit.add({ societyId: id, memberId: null, phone: null, channel: 'notice', intent: 'NOTICE', source: 'none', latencyMs: 0, outcome: 'SENT', count: recipients });
    events.add({ societyId: id, type: 'notice', text: `notice sent to all ${recipients} members (${text.length} characters)` });
    res.json({ ok: true, recipients });
  });

  // Enrollment (super-admin, simulating the office clerk): link a member to a phone and set her PIN.
  r.get('/societies/:id/members', (req, res) => {
    if (!identity) return res.status(501).json({ error: 'no identity store' });
    res.json({ members: identity.roster(req.tenant.societyId) });
  });

  r.post('/societies/:id/enroll', (req, res) => {
    if (demo?.enabled) return res.status(403).json({ error: 'enrollment is disabled in the public demo' });
    if (!identity) return res.status(501).json({ error: 'no identity store' });
    const { memberId, phone, pin } = req.body || {};
    const id = req.tenant.societyId;
    const m = isValidMemberId(memberId) && identity.member(id, memberId);
    if (!m) return res.status(404).json({ error: 'unknown member' });
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'phone must be a 10-digit number' });
    if (!isValidPin(pin)) return res.status(400).json({ error: 'PIN must be 4 digits' });
    try {
      identity.link({ societyId: id, phone, memberId, nameMl: m.nameMl, nameEn: m.nameEn, pin });
    } catch (e) {
      if (e instanceof EnrollError) return res.status(409).json({ error: e.message });
      throw e;
    }
    sessions?.destroyMember(id, memberId); // new phone / PIN: old app sessions end
    const household = identity.membersForPhone(id, phone).length;
    events.add({ societyId: id, type: 'enroll', text: `••${last4(memberId)} linked to phone ${mask(phone)} (${household} member${household > 1 ? 's' : ''} on it), PIN set` });
    res.json({ ok: true, member: mask(memberId), phone: mask(phone), householdSize: household });
  });

  return r;
}
