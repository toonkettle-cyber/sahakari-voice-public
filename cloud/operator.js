// G3 operator console backend (/api/operator/*, S-OP1, OP-SCENE-*, OP-STATUS-01, T-16, ADR-10).
//
// Scenes are named presets applied through the SAME control paths the admin uses (tenant mode +
// bridge simulation toggles, the demo reset): no new powers. Act -> announce -> undo: a change is
// applied at once, announced, and can be undone for 10 s, which restores the previous modes and
// toggles exactly. "Next judge" alone needs a spoken (or tapped) "yes" first and cannot be undone.
// Every command is logged { ts, operator, command, scene, societyId, by, outcome } - no member data.
import express from 'express';
import { randomBytes } from 'node:crypto';
import { SOURCES } from '@sahakari/shared';
import { parseOperatorCommand, SCENES, HELP_EN } from '@sahakari/shared/operatorCommands';
import { SIM_DEFAULTS } from './demo.js';

export const UNDO_MS = 10 * 1000;
export const CONFIRM_MS = 20 * 1000;
const SHORT = { A: 'Nila', B: 'Periyar', C: 'Gomti' };
const MODE_WORD = { STRICT: 'strict', RESILIENT: 'resilient' };
const SOURCE_WORD = { live: 'live records', snapshot: "today's close", cache: 'saved figures', offline: 'office-hours message' };

/** Short spoken society name: the first word of the English name ("Periyar Mahila…" -> "Periyar"). */
export const shortName = (t) => SHORT[t.societyId] || String(t.nameEn || t.societyId).split(/\s+/)[0];

export function createOperator({ tenants, hub, cache = null, events, sessions, identity, notices = null, rateLimiters = [], demo, initialModes, audit, now = () => Date.now(), log = () => {}, max = 200 }) {
  const rows = [];
  let undo = null; // { until, label, prev }
  let pending = null; // { until } - "next judge" waiting for "yes"
  let active = 'NORMAL';
  let boot = randomBytes(4).toString('hex');
  let resets = 0;

  const record = (r) => {
    rows.push({ ts: new Date(now()).toISOString(), operator: r.operator || 'operator', command: String(r.command || '').slice(0, 120), scene: r.scene || null, societyId: r.societyId || null, by: r.by === 'voice' ? 'voice' : 'tap', outcome: r.outcome });
    if (rows.length > max) rows.shift();
    log(`[operator] ${r.by} "${String(r.command || '').slice(0, 60)}" -> ${r.scene || '-'}${r.societyId ? `/${r.societyId}` : ''} ${r.outcome}`);
  };

  const snapshot = () => Object.fromEntries(tenants.list().map((t) => [t.societyId, { mode: t.mode, sim: { ...hub.status(t.societyId).sim } }]));

  /** Same path as POST /api/admin/societies/:id/mode: STRICT keeps nothing in the cloud. */
  function setMode(id, mode) {
    if (tenants.get(id)?.mode === mode) return;
    tenants.setMode(id, mode);
    const purged = mode === 'STRICT' && cache ? cache.purgeSociety(id) : 0;
    events.add({ societyId: id, type: 'mode', text: `operator: mode set to ${mode}${purged ? ` (cache purged: ${purged})` : ''}` });
    demo?.touch(id);
  }
  /** Same path as POST /api/admin/societies/:id/sim. Only what differs is sent. */
  function setSim(id, want) {
    const cur = hub.status(id).sim;
    const diff = Object.fromEntries(Object.entries(want).filter(([k, v]) => cur[k] !== v));
    if (!Object.keys(diff).length) return true;
    try {
      hub.control(id, diff);
      demo?.touch(id);
      return true;
    } catch {
      return false; // bridge not reachable
    }
  }

  function apply(scene, societyId) {
    const ids = tenants.list().map((t) => t.societyId);
    let reached = true;
    if (scene === 'NORMAL') {
      for (const id of ids) {
        if (initialModes[id]) setMode(id, initialModes[id]);
        reached = setSim(id, SIM_DEFAULTS) && reached;
      }
    } else if (scene === 'PC_OFF') reached = setSim(societyId, { serverPower: 'off' });
    else if (scene === 'INTERNET_4G') reached = setSim(societyId, { internet: '4g' });
    else if (scene === 'INTERNET_OFFLINE') reached = setSim(societyId, { internet: 'offline' });
    else if (scene === 'RESILIENT') setMode(societyId, 'RESILIENT');
    else if (scene === 'STRICT') setMode(societyId, 'STRICT');
    return reached;
  }

  function restore(prev) {
    for (const [id, s] of Object.entries(prev)) {
      if (!tenants.get(id)) continue;
      setMode(id, s.mode);
      setSim(id, s.sim);
    }
  }

  const doneText = (scene, t) => {
    const n = t ? shortName(t) : '';
    switch (scene) {
      case 'NORMAL':
        return 'Done. Normal day: all societies on, broadband, their usual modes.';
      case 'PC_OFF':
        return t.tier === 'STANDARD'
          ? `Done. Power cut at ${n}. The Bridge Box runs on its UPS: members hear today's close, with the time.`
          : t.mode === 'RESILIENT'
            ? `Done. ${n}'s office PC is off. It sent its closing figures first: members hear saved figures, with the time.`
            : `Done. ${n}'s office PC is off. Strict mode: members hear the office hours.`;
      case 'INTERNET_4G':
        return `Done. ${n} is on 4G. Answers are still live, a little slower.`;
      case 'INTERNET_OFFLINE':
        return t.mode === 'RESILIENT' ? `Done. ${n}'s internet is down. Members hear saved figures, with the time.` : `Done. ${n}'s internet is down. Strict mode: members hear the office hours.`;
      case 'RESILIENT':
        return `Done. ${n} now keeps answering from saved figures if its office PC goes off.`;
      case 'STRICT':
        return `Done. ${n} is in strict mode: nothing is saved outside the office.`;
      default:
        return 'Done.';
    }
  };

  function lastSource(societyId) {
    const all = audit.all();
    for (let i = all.length - 1; i >= 0; i--) if (all[i].societyId === societyId && [...SOURCES, 'offline'].includes(all[i].source)) return all[i].source;
    return null;
  }

  function status() {
    return tenants.list().map((t) => {
      const b = hub.status(t.societyId);
      return { societyId: t.societyId, name: shortName(t), nameEn: t.nameEn, tier: t.tier, mode: t.mode, online: b.online, reachable: b.reachable, serverPower: b.sim.serverPower, internet: b.sim.internet, lastSource: lastSource(t.societyId), ledgerUrl: t.ledgerUrl || null };
    });
  }
  const statusText = () =>
    status()
      .map((s) => `${s.name}: ${s.online ? 'online' : 'offline'}${s.internet === '4g' ? ' on 4G' : ''}${s.serverPower === 'off' ? ', office PC off' : ''}, ${MODE_WORD[s.mode]} mode, last answer ${s.lastSource ? SOURCE_WORD[s.lastSource] || s.lastSource : 'none yet'}.`)
      .join(' ');

  /** "Next judge" (OP-SCENE-02 + G-v5): everyone out, PINs unlocked, counters, cache and notices cleared, demo stores re-seeded, scenes Normal, devices told to reset onboarding. */
  async function nextJudge() {
    const ended = sessions.destroyAll();
    apply('NORMAL');
    const r = await demo.reset(); // re-seeds every legacy store via demo_reset; unlocks PINs, clears cache, notices, counters
    identity.unlockAll();
    notices?.clear();
    for (const l of rateLimiters) l.reset();
    resets += 1;
    undo = null;
    active = 'NORMAL';
    const bad = Object.entries(r.societies || {}).filter(([, v]) => v !== 'ok');
    return { ended, reseeded: r.societies, ok: !bad.length, bad };
  }

  /** -> { ok, outcome, say, scene?, societyId?, undoUntil?, confirm?, status? } */
  async function run({ text = null, scene = null, societyId = null, by = 'tap', operator = 'operator' }) {
    const t = now();
    if (undo && undo.until <= t) undo = null;
    if (pending && pending.until <= t) pending = null;
    let cmd;
    if (text != null) cmd = parseOperatorCommand(text, { societies: tenants.list().map((x) => x.societyId) });
    else if (scene === 'UNDO' || scene === 'STATUS' || scene === 'YES' || scene === 'NO') cmd = { type: scene.toLowerCase() };
    else if (SCENES[scene]) cmd = SCENES[scene].perSociety && !tenants.get(societyId) ? { type: 'need_society', scene } : { type: 'scene', scene, societyId: SCENES[scene].perSociety ? societyId : null };
    else cmd = { type: 'unknown', help: HELP_EN };
    const label = text != null ? text : scene;
    const out = (o) => (record({ operator, command: label, scene: o.scene || cmd.scene || cmd.type.toUpperCase(), societyId: o.societyId || cmd.societyId, by, outcome: o.outcome }), o);

    if (cmd.type === 'unknown') return out({ ok: false, outcome: 'UNKNOWN', say: cmd.help || HELP_EN });
    if (cmd.type === 'need_society') return out({ ok: false, outcome: 'NEED_SOCIETY', say: `Which society? Say "${SCENES[cmd.scene].say}" with Nila, Periyar or Gomti.` });
    if (cmd.type === 'status') return out({ ok: true, outcome: 'STATUS', say: statusText(), status: status() });
    if (cmd.type === 'no') {
      const had = Boolean(pending);
      pending = null;
      return out({ ok: true, outcome: had ? 'CANCELLED' : 'NOTHING', say: had ? 'Cancelled. Nothing was reset.' : 'Nothing to cancel.' });
    }
    if (cmd.type === 'yes') {
      if (!pending) return out({ ok: false, outcome: 'NOTHING_TO_CONFIRM', say: 'Nothing to confirm. Say "next judge" first.' });
      pending = null;
      const r = await nextJudge();
      return out({
        ok: r.ok,
        outcome: r.ok ? 'NEXT_JUDGE' : 'NEXT_JUDGE_PARTIAL',
        scene: 'NEXT_JUDGE',
        say: r.ok ? `Done. Ready for the next judge: ${r.ended} session${r.ended === 1 ? '' : 's'} logged out, PINs unlocked, data re-seeded, normal day.` : `Reset done, but not re-seeded: ${r.bad.map(([k, v]) => `${k} (${v})`).join(', ')}. Everyone is logged out and PINs are unlocked.`,
      });
    }
    if (cmd.type === 'undo') {
      if (!undo) return out({ ok: false, outcome: 'NOTHING_TO_UNDO', say: 'Nothing to undo. Undo works for 10 seconds after a change.' });
      const u = undo;
      undo = null;
      restore(u.prev);
      active = u.prevActive;
      return out({ ok: true, outcome: 'UNDONE', scene: u.scene, societyId: u.societyId, say: `Undone. ${u.label} is back to how it was.` });
    }
    // scenes
    if (cmd.scene === 'NEXT_JUDGE') {
      pending = { until: t + CONFIRM_MS };
      return out({ ok: true, outcome: 'CONFIRM', confirm: true, say: 'Next judge: this logs everyone out and resets the demo data. Say yes to go ahead.' });
    }
    // The Office desk runs on the office PC (ADR-04): the cloud cannot and must not drive it. Point the operator there.
    if (cmd.scene === 'BUSY_COUNTER') return out({ ok: false, outcome: 'ON_OFFICE_PC', say: 'Busy counter runs on the office PC: open the Office desk at 127.0.0.1:7070/office, Counter slip, and say a slip such as "Janaki, loan repayment, four thousand five hundred, cash". Nothing changed here.' });
    const tenant = cmd.societyId ? tenants.get(cmd.societyId) : null;
    const prev = snapshot();
    const prevActive = active;
    const reached = apply(cmd.scene, cmd.societyId);
    if (!reached && cmd.scene !== 'NORMAL') {
      restore(prev);
      return out({ ok: false, outcome: 'UNREACHABLE', say: `${shortName(tenant)}'s bridge is not reachable, so nothing changed. Is it running?` });
    }
    active = cmd.scene;
    const what = tenant ? shortName(tenant) : 'Every society';
    undo = { until: t + UNDO_MS, label: what, prev, prevActive, scene: cmd.scene, societyId: cmd.societyId };
    return out({ ok: true, outcome: reached ? 'APPLIED' : 'APPLIED_PARTLY', scene: cmd.scene, societyId: cmd.societyId, say: `${doneText(cmd.scene, tenant)} Say undo to go back.`, undoUntil: new Date(undo.until).toISOString() });
  }

  return {
    run,
    status,
    statusText,
    log: (n = 30) => rows.slice(-n).reverse(),
    /** Changes when "Next judge" ran: member devices compare it and reset their one-time flags. null = never. */
    epoch: () => (resets ? `${boot}-${resets}` : null),
    state() {
      const t = now();
      return { active, undoUntil: undo && undo.until > t ? new Date(undo.until).toISOString() : null, undoLabel: undo && undo.until > t ? undo.label : null, confirmPending: Boolean(pending && pending.until > t) };
    },
  };
}

/** /api/operator/* (behind the operator guard). */
export function createOperatorRouter({ operator, speech = () => ({}), ai = () => ({}), ivrMode = () => 'simulator', scenes = SCENES, pairing = null, events = null, tenants = null }) {
  const r = express.Router();
  const who = (req) => {
    const m = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec(req.get('authorization') || '');
    const user = m ? Buffer.from(m[1], 'base64').toString('utf8').split(':')[0] : '';
    return /^[\w .@-]{1,40}$/.test(user) ? user : 'operator';
  };
  r.get('/state', (_req, res) =>
    res.json({ societies: operator.status(), ...operator.state(), log: operator.log(), scenes, help: HELP_EN, speech: speech(), ai: ai(), ivr: { mode: ivrMode() }, pairing: Boolean(pairing) }),
  );
  // Moved here from the society admin (G2): pair a new bridge (Windows installer on an office PC).
  r.post('/societies/:id/pairing-code', (req, res) => {
    if (!pairing) return res.status(403).json({ error: 'pairing codes are off in the public demo' });
    const id = String(req.params.id);
    if (!tenants?.get(id)) return res.status(404).json({ error: 'unknown society' });
    const c = pairing.create(id);
    events?.add({ societyId: id, type: 'pairing', text: 'operator: pairing code created (valid 24 h, single use)' });
    res.json(c);
  });
  r.post('/command', async (req, res) => {
    const { text, scene, societyId, by } = req.body || {};
    if (text != null && (typeof text !== 'string' || text.length > 200)) return res.status(400).json({ error: 'text must be at most 200 characters' });
    if (text == null && typeof scene !== 'string') return res.status(400).json({ error: 'expected text or scene' });
    const out = await operator.run({ text: text ?? null, scene: text == null ? scene : null, societyId: typeof societyId === 'string' ? societyId : null, by: by === 'voice' ? 'voice' : 'tap', operator: who(req) });
    res.json({ ...out, ...operator.state(), societies: operator.status() });
  });
  return r;
}
