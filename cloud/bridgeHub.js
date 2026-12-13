// Accepts OUTBOUND WebSocket connections from society bridges, authenticates them
// with their pairing token, and routes allowlisted queries to them.
//
// Each bridge holds one link at a time, in one of two roles (see shared/protocol.js):
//   data - queries, status, final snapshot, clerk edits. The society counts as ONLINE.
//   sim  - simulation-only link while the bridge is simulated as disconnected. Control + status
//          only; the society counts as OFFLINE and no query is ever sent over it.
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { MSG, CLOSE, ROLES, SIM, isValidQueryType, isValidMemberId, cleanSimUpdate } from '@sahakari/shared';

export class HubError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

const MAX_SNAPSHOT_MEMBERS = 100000;

/** Validates a bridge's final snapshot. Returns clean member rows or null. */
export function cleanSnapshot(msg) {
  if (!msg || typeof msg.closedAt !== 'string' || Number.isNaN(Date.parse(msg.closedAt))) return null;
  if (!Array.isArray(msg.members) || msg.members.length > MAX_SNAPSHOT_MEMBERS) return null;
  const rows = [];
  for (const m of msg.members) {
    if (!m || !isValidMemberId(m.memberId)) return null;
    if (!Number.isInteger(m.savings) || m.savings < 0 || !Number.isInteger(m.loanOutstanding) || m.loanOutstanding < 0) return null;
    if (m.nextDue !== null && !/^\d{4}-\d{2}-\d{2}$/.test(m.nextDue)) return null;
    rows.push({ memberId: m.memberId, savings: m.savings, loanOutstanding: m.loanOutstanding, nextDue: m.nextDue });
  }
  return rows;
}

/** Missed heartbeat pongs before a bridge link is dropped. */
export const MAX_MISSED_PINGS = 2;

/** M-INBOX-02 from a bridge: exactly { memberId, amount, receiptNo|null }, or null. */
export function cleanReceiptReady(msg) {
  if (!msg || !isValidMemberId(msg.memberId)) return null;
  if (!Number.isInteger(msg.amount) || msg.amount < 1 || msg.amount > 100000) return null;
  const receiptNo = msg.receiptNo == null ? null : /^R-\d{4,10}$/.test(String(msg.receiptNo)) ? String(msg.receiptNo) : undefined;
  if (receiptNo === undefined) return null;
  return { memberId: msg.memberId, amount: msg.amount, receiptNo };
}

export function createBridgeHub({
  tenants,
  path = '/bridge',
  helloTimeoutMs = 5000,
  heartbeatMs = 15000,
  log = console.log,
  onEvent = () => {}, // ({ societyId, type, text }) for the admin event log
  onSnapshot = () => 0, // (societyId, closedAt, rows) -> number of rows accepted into the cache
  onReceiptReady = () => {}, // (societyId, { memberId, amount, receiptNo }) M-INBOX-02, her inbox only
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const conns = new Map(); // societyId -> data link { ws, tier, adapter, connectedAt }
  const simLinks = new Map(); // societyId -> sim link { ws, tier, connectedAt }
  const info = new Map(); // societyId -> { sim, snapshotAt, retryAttempts, lastSnapshot, lastSeen }
  const pending = new Map(); // reqId -> { societyId, kind, resolve, reject, timer }

  const event = (societyId, type, text) => {
    log(`[hub] ${societyId}: ${text}`);
    onEvent({ societyId, type, text });
  };
  const infoFor = (id) => {
    if (!info.has(id)) info.set(id, { sim: { serverPower: 'on', internet: 'broadband' }, snapshotAt: null, retryAttempts: 0, lastSnapshot: null, lastSeen: null });
    return info.get(id);
  };

  function rejectPendingFor(societyId, code) {
    for (const [id, p] of pending) {
      if (p.societyId === societyId) {
        clearTimeout(p.timer);
        pending.delete(id);
        p.reject(new HubError(code));
      }
    }
  }

  function applyStatus(societyId, msg) {
    const i = infoFor(societyId);
    const prev = i.sim;
    const sim = {
      serverPower: SIM.serverPower.includes(msg.serverPower) ? msg.serverPower : prev.serverPower,
      internet: SIM.internet.includes(msg.internet) ? msg.internet : prev.internet,
    };
    if (sim.serverPower !== prev.serverPower) event(societyId, 'power', `server power ${sim.serverPower.toUpperCase()}`);
    if (sim.internet !== prev.internet) event(societyId, 'internet', `internet ${sim.internet}`);
    i.sim = sim;
    i.snapshotAt = typeof msg.snapshotAt === 'string' ? msg.snapshotAt : null;
    i.retryAttempts = Number.isInteger(msg.retryAttempts) ? msg.retryAttempts : 0;
    i.lastSeen = new Date().toISOString();
  }

  wss.on('connection', (ws) => {
    let societyId = null;
    let role = null;
    ws.missed = 0;
    ws.on('pong', () => (ws.missed = 0));
    const helloTimer = setTimeout(() => ws.close(CLOSE.BAD_HELLO, 'hello timeout'), helloTimeoutMs);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return ws.close(CLOSE.BAD_HELLO, 'bad json');
      }

      if (!societyId) {
        if (msg.type !== MSG.HELLO) return ws.close(CLOSE.BAD_HELLO, 'expected hello');
        clearTimeout(helloTimer);
        if (!tenants.verifyToken(msg.societyId, msg.token)) {
          log(`[hub] rejected bridge for society ${msg.societyId}: bad pairing token`);
          return ws.close(CLOSE.BAD_TOKEN, 'bad pairing token');
        }
        societyId = msg.societyId;
        role = ROLES.includes(msg.role) ? msg.role : 'data';
        const link = { ws, tier: msg.tier, adapter: msg.adapter, connectedAt: new Date().toISOString() };
        // one link per society: a new link of either role replaces any older one
        for (const map of [conns, simLinks]) {
          const old = map.get(societyId);
          if (old && old.ws !== ws) {
            map.delete(societyId);
            old.ws.close(CLOSE.REPLACED, 'replaced by newer connection');
          }
        }
        (role === 'data' ? conns : simLinks).set(societyId, link);
        ws.send(JSON.stringify({ type: MSG.WELCOME, societyId, role, mode: tenants.get(societyId)?.mode ?? null })); // mode: for the office's "What left the office" page
        if (role === 'data') event(societyId, 'online', `bridge online (${msg.tier}, ${msg.adapter})`);
        else event(societyId, 'sim-link', 'bridge disconnected from data link (simulation link only)');
        return;
      }

      if (msg.type === MSG.STATUS) return applyStatus(societyId, msg);
      if (role !== 'data') return; // sim links carry status only

      if ((msg.type === MSG.RESULT || msg.type === MSG.CLERK_RESULT) && typeof msg.reqId === 'string') {
        const p = pending.get(msg.reqId);
        if (!p || p.societyId !== societyId) return; // ignore stray / cross-society results
        if ((msg.type === MSG.RESULT) !== (p.kind === 'query')) return;
        clearTimeout(p.timer);
        pending.delete(msg.reqId);
        if (!msg.ok) return p.reject(new HubError(msg.error || 'BRIDGE_ERROR'));
        if (p.kind === 'query') p.resolve({ summary: msg.summary, source: msg.source === 'snapshot' ? 'snapshot' : 'live' });
        else p.resolve({ ok: true });
        return;
      }

      if (msg.type === MSG.RECEIPT_READY) {
        const clean = cleanReceiptReady(msg);
        if (clean) onReceiptReady(societyId, clean);
        return;
      }

      if (msg.type === MSG.SNAPSHOT) {
        const rows = cleanSnapshot(msg);
        let accepted = 0;
        if (rows) {
          accepted = onSnapshot(societyId, msg.closedAt, rows) || 0;
          infoFor(societyId).lastSnapshot = { closedAt: msg.closedAt, members: rows.length, cached: accepted, receivedAt: new Date().toISOString() };
          event(societyId, 'snapshot', `final closing snapshot received: ${rows.length} members, ${accepted} cached (closed ${msg.closedAt})`);
        } else event(societyId, 'snapshot', 'final snapshot rejected: malformed');
        ws.send(JSON.stringify({ type: MSG.SNAPSHOT_ACK, reqId: msg.reqId, accepted }));
      }
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (!societyId) return;
      const map = role === 'data' ? conns : simLinks;
      if (map.get(societyId)?.ws === ws) {
        map.delete(societyId);
        if (role === 'data') {
          rejectPendingFor(societyId, 'OFFLINE');
          event(societyId, 'offline', 'bridge offline');
        }
      }
    });
    ws.on('error', () => {});
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      // A brief platform hiccup must not mark a society offline: drop only after MAX_MISSED pings.
      if (ws.missed >= MAX_MISSED_PINGS) {
        ws.terminate();
        continue;
      }
      ws.missed += 1;
      ws.ping();
    }
  }, heartbeatMs);
  beat.unref();

  function send(societyId, kind, msg, timeoutMs) {
    const c = conns.get(societyId);
    if (!c) return Promise.reject(new HubError('OFFLINE'));
    const reqId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(reqId);
        reject(new HubError('TIMEOUT'));
      }, timeoutMs);
      pending.set(reqId, { societyId, kind, resolve, reject, timer });
      c.ws.send(JSON.stringify({ ...msg, reqId }));
    });
  }

  return {
    attach(server) {
      server.on('upgrade', (req, socket, head) => {
        let pathname;
        try {
          pathname = new URL(req.url, 'http://x').pathname;
        } catch {
          return socket.destroy(); // a malformed upgrade URL must never take the cloud down
        }
        if (pathname !== path) return socket.destroy();
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      });
    },
    isOnline(societyId) {
      return conns.has(societyId);
    },
    status(societyId) {
      const c = conns.get(societyId);
      const s = simLinks.get(societyId);
      const i = infoFor(societyId);
      const base = { sim: { ...i.sim }, snapshotAt: i.snapshotAt, retryAttempts: i.retryAttempts, lastSnapshot: i.lastSnapshot, reachable: Boolean(c || s) };
      return c ? { online: true, link: 'data', tier: c.tier, adapter: c.adapter, connectedAt: c.connectedAt, ...base } : { online: false, link: s ? 'sim' : null, ...base };
    },
    /** Resolves with { summary, source: 'live'|'snapshot' }; rejects with HubError(code). */
    request(societyId, queryType, memberId, { timeoutMs = 2500 } = {}) {
      if (!isValidQueryType(queryType)) return Promise.reject(new HubError('QUERY_TYPE_NOT_ALLOWED'));
      if (!isValidMemberId(memberId)) return Promise.reject(new HubError('BAD_MEMBER_ID'));
      return send(societyId, 'query', { type: MSG.QUERY, queryType, memberId }, timeoutMs);
    },
    /** Admin simulation toggle -> bridge, over whichever link it holds. */
    control(societyId, set) {
      const clean = cleanSimUpdate(set);
      if (!clean) throw new HubError('BAD_CONTROL');
      const link = conns.get(societyId) || simLinks.get(societyId);
      if (!link) throw new HubError('UNREACHABLE');
      link.ws.send(JSON.stringify({ type: MSG.CONTROL, set: clean }));
      event(societyId, 'control', `admin sent ${Object.entries(clean).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      return clean;
    },
    /** Demo: the counter clerk records a repayment in the legacy store, via the bridge. */
    clerkEdit(societyId, memberId, amount, { timeoutMs = 5000 } = {}) {
      if (!isValidMemberId(memberId)) return Promise.reject(new HubError('BAD_MEMBER_ID'));
      return send(societyId, 'clerk', { type: MSG.CLERK_EDIT, memberId, amount }, timeoutMs);
    },
    /** Public demo: re-seed this society's legacy store, via the bridge (demo clerk only). */
    demoReset(societyId, { timeoutMs = 8000 } = {}) {
      return send(societyId, 'clerk', { type: MSG.DEMO_RESET }, timeoutMs);
    },
    close() {
      clearInterval(beat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
