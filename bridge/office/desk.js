// Sahakari Voice — Office desk (ADR-04): the office product, served by the bridge on the office PC.
//
// Everything here runs on 127.0.0.1 behind the console's Host / Origin / token checks, plus a staff
// PIN session (O-LOGIN-01). It reads the books through OFFICE_QUERY_TYPES (bridge/office/reader.js)
// and keeps its own local, append-only logs in the bridge state folder:
//   office-audit.jsonl  { ts, staff, intent, outcome }           (S-O6; amounts only for posted slips)
//   daybook.jsonl       day-book events                          (S-O8, ADR-05)
//   outbound.jsonl      one row per RESULT sent to the cloud     (S-O10, written by bridge.js)
// It has NO handle on the cloud WebSocket. The only thing that leaves the office because of the desk
// is a member's own "receipt ready" inbox message (M-INBOX-02), sent by the bridge on match.
import { join } from 'node:path';
import { createLocalLog } from './localLog.js';
import { createStaffStore } from './staff.js';
import { createOfficeReader } from './reader.js';
import { askRoutes } from './ask.js';
import { dayBookRoutes } from './dayBookRoutes.js';
import { outRoutes } from './outRoutes.js';
import { turnRoutes } from './turnRoutes.js';

export function officeDataDir(home) {
  return join(home, 'state', 'office');
}

export class DeskError extends Error {
  constructor(status, error, extra = {}) {
    super(error);
    this.status = status;
    this.body = { error, ...extra };
  }
}

/**
 * @param {object} o
 * @param {string} o.dataDir          bridge state folder for the office (officeDataDir(home))
 * @param {() => object|null} o.getAdapter  the bridge's read-only adapter (raw, not the cloud-watched one)
 * @param {() => object} [o.status]   bridge status for the nav foot (online / offline)
 */
/**
 * @param {(r: { memberId, amount, receiptNo }) => void} [o.notifyMember]  M-INBOX-02 (bridge.receiptReady)
 * @param {(entries) => Promise<object>} [o.pushToLedger]  SocietyLedger demo import (only for SocietyLedger)
 */
export function createOfficeDesk({ dataDir, getAdapter, status = () => ({}), now = () => new Date(), seedDemoStaff = true, extensions = [], notifyMember = null, pushToLedger = null, matchEveryMs = 15000 }) {
  const audit = createLocalLog(join(dataDir, 'office-audit.jsonl'), { now });
  const staff = createStaffStore({ file: join(dataDir, 'office-staff.json'), now: () => now().getTime(), seedDemo: seedDemoStaff });
  const reader = createOfficeReader({ getAdapter, now });
  const ctx = { audit, staff, reader, dataDir, getAdapter, status, now, notifyMember, pushToLedger };

  const record = (who, intent, outcome, extra = {}) => audit.append({ staff: who ? who.label : null, intent, outcome, ...extra });

  /** Routes that need a signed-in staff member: path -> (body, who) => result */
  const routes = {
    '/api/office/me': (_b, who) => ({ staff: who, bridge: status() }),
    '/api/office/signout': (_b, who, sid) => {
      staff.signOut(sid);
      record(who, 'O-LOGIN-01', 'signed out');
      return { ok: true };
    },
    '/api/office/query': (b, who) => {
      try {
        const result = reader.run(b);
        record(who, b.type, 'ok');
        return { result };
      } catch (e) {
        record(who, String(b?.type || 'unknown').slice(0, 40), e.code || 'error');
        throw new DeskError(e.code === 'BAD_QUERY' ? 400 : e.code === 'NOT_FOUND' ? 404 : 503, e.code || 'ERROR', { message: e.message });
      }
    },
    '/api/office/activity': (b) => {
      const rows = audit.latest(200).filter((r) => (!b.staff || r.staff === b.staff) && (!b.intent || r.intent === b.intent));
      return { rows: rows.slice(0, 100) };
    },
    '/api/office/staff/set-pin': (b, who) => {
      if (who.role !== 'secretary' && b.id !== who.id) throw new DeskError(403, 'SECRETARY_ONLY');
      if (who.role !== 'secretary' && b.role) throw new DeskError(403, 'SECRETARY_ONLY');
      try {
        const s = staff.setPin(b);
        record(who, 'O-STAFF-PIN', `PIN set for ${s.label}`);
        return { staff: s };
      } catch (e) {
        throw new DeskError(400, 'BAD_STAFF', { message: e.message });
      }
    },
  };
  Object.assign(routes, askRoutes(ctx, { record, DeskError }));
  Object.assign(routes, dayBookRoutes(ctx, { record, DeskError }));
  Object.assign(routes, outRoutes(ctx, { record, DeskError }));
  Object.assign(routes, turnRoutes(ctx, { record, DeskError }));
  for (const ext of extensions) Object.assign(routes, ext(ctx, { record, DeskError }));

  /**
   * Handle one office API call (POST, already past the console's Host/Origin/token checks).
   * @returns {{ status: number, body: object }}
   */
  async function handle(path, body, sid) {
    try {
      if (path === '/api/office/staff') return { status: 200, body: { staff: staff.list() } };
      if (path === '/api/office/signin') {
        const r = staff.signIn(String(body.id || ''), String(body.pin || ''));
        const who = staff.list().find((s) => s.id === body.id) || null;
        record(who, 'O-LOGIN-01', r.ok ? 'signed in' : r.error === 'LOCKED' ? 'locked' : 'wrong PIN');
        return { status: r.ok ? 200 : r.error === 'LOCKED' ? 423 : 401, body: r };
      }
      const fn = routes[path];
      if (!fn) return { status: 404, body: { error: 'not found' } };
      const who = staff.session(sid);
      if (!who) return { status: 401, body: { error: 'SIGNED_OUT' } };
      return { status: 200, body: await fn(body || {}, who, sid) };
    } catch (e) {
      if (e instanceof DeskError) return { status: e.status, body: e.body };
      throw e;
    }
  }

  // O-DAYBOOK-03: match approved entries whenever the books are read again (the CSV copy refreshes every 15 s)
  const matchTimer = matchEveryMs > 0 ? setInterval(() => {
    try {
      if (getAdapter()) ctx.runMatch();
    } catch {
      /* books not readable right now: try again next time */
    }
  }, matchEveryMs) : null;
  matchTimer?.unref?.();

  return { handle, audit, staff, reader, ctx, dayBook: ctx.dayBook, stop: () => clearInterval(matchTimer) };
}
