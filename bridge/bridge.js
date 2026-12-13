// Bridge client: connects OUTBOUND to the cloud over WebSocket, authenticates with
// its pairing token, and answers allowlisted queries from its adapter.
// The cloud never connects in. Uses Node 22's built-in WebSocket client.
//
// Simulation (admin toggles, sent by the cloud as `control` messages):
//   serverPower on|off
//     STANDARD (Bridge Box on its own UPS): stays connected and answers from the summaries it
//       held at closing time (asOf = closing time, source "snapshot").
//     LITE (service on the office PC): pushes a final closing snapshot (savings, loanOutstanding,
//       nextDue only) to the cloud, waits for the ack, then disconnects.
//   internet broadband|4g|offline
//     4g adds ~300ms to every answer; offline drops the data link and keeps "retrying".
//
// While simulated as disconnected, the bridge holds a control-only `sim` link (see
// shared/protocol.js) so the admin can switch it back on. The cloud treats it as offline.

import { MSG, CLOSE, TIERS, cleanSimUpdate } from '@sahakari/shared';
import { handleQuery } from './handler.js';

/** C9: how many numbers and dates one MemberSummary carries (never the values themselves). */
export function countFields(summary) {
  if (!summary) return 0;
  let n = 0;
  for (const k of ['savings', 'loanOutstanding', 'emi', 'rate', 'nextDue', 'instalmentsTotal', 'instalmentsPaid']) if (summary[k] != null) n++;
  for (const t of summary.lastTxns || []) n += (t.date ? 1 : 0) + (Number.isInteger(t.amount) ? 1 : 0);
  return n;
}
const maskMember = (id) => '••' + String(id || '').slice(-4);


export function startBridge({
  cloudUrl,
  societyId,
  token,
  tier,
  adapter,
  clerk = null,
  log = console.log,
  minBackoffMs = 500,
  maxBackoffMs = 15000,
  latency4gMs = 300,
  snapshotAckTimeoutMs = 3000,
  now = () => new Date(),
  onSent = null, // C9 "What left the office": (row) => void, one row per RESULT / snapshot / receipt sent
}) {
  if (!TIERS.includes(tier)) throw new Error(`BRIDGE_TIER must be one of ${TIERS.join('|')}`);
  const tag = `[bridge ${societyId}]`;
  const sim = { serverPower: 'on', internet: 'broadband' };
  let snapshot = null; // STANDARD while power is off: { closedAt, byId: Map }
  let ws = null;
  let role = null; // role of the current link
  let stopped = false;
  let relinkNow = false;
  let backoff = minBackoffMs;
  let timer = null;
  let retryTimer = null;
  let retryAttempts = 0;
  let state = 'connecting';
  let lastCloseCode = null; // e.g. CLOSE.BAD_TOKEN, shown by the Windows console
  let cloudMode = null; // STRICT | RESILIENT, as the cloud said in its welcome (C9)
  const acks = new Map(); // snapshot reqId -> resolve
  const receiptQueue = []; // M-INBOX-02 messages waiting for the data link (sent on the next welcome)
  const listeners = new Set();
  const setState = (s) => {
    state = s;
    for (const fn of listeners) fn(s);
  };

  // data link unless the bridge is simulated as disconnected
  const wantRole = () => (sim.internet === 'offline' || (tier === 'LITE' && sim.serverPower === 'off') ? 'sim' : 'data');
  const send = (msg) => {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };
  const sendStatus = () => send({ type: MSG.STATUS, ...sim, snapshotAt: snapshot?.closedAt ?? null, retryAttempts });
  const delay = () => (sim.internet === '4g' ? new Promise((r) => setTimeout(r, latency4gMs)) : Promise.resolve());

  function takeSnapshot() {
    const closedAt = now().toISOString();
    const byId = new Map();
    for (const id of adapter.listMemberIds()) {
      const s = adapter.getSummary(id);
      if (s) byId.set(id, { ...s, asOf: closedAt });
    }
    return { closedAt, byId };
  }
  const snapshotAdapter = () => ({ kind: 'snapshot', getSummary: (id) => snapshot?.byId.get(id) ?? null });

  /** LITE: push the minimal closing figures to the cloud cache before going offline. */
  function pushFinalSnapshot() {
    if (role !== 'data' || !ws || ws.readyState !== 1) return Promise.resolve(false);
    const snap = takeSnapshot();
    const members = [...snap.byId.values()].map(({ memberId, savings, loanOutstanding, nextDue }) => ({ memberId, savings, loanOutstanding, nextDue }));
    const reqId = `snap-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        acks.delete(reqId);
        log(`${tag} final snapshot not acknowledged; going offline anyway`);
        resolve(false);
      }, snapshotAckTimeoutMs);
      acks.set(reqId, (accepted) => {
        clearTimeout(t);
        log(`${tag} final closing snapshot pushed: ${members.length} members (${accepted} cached by cloud)`);
        resolve(true);
      });
      if (send({ type: MSG.SNAPSHOT, reqId, closedAt: snap.closedAt, members })) onSent?.({ kind: 'snapshot', memberMasked: `${members.length} members`, queryType: 'CLOSING_SNAPSHOT', fields: members.length * 3, source: 'snapshot' });
    });
  }

  /** Simulated reconnect attempts while the internet is "offline". */
  function startRetrying() {
    if (retryTimer) return;
    let wait = minBackoffMs;
    const tick = () => {
      retryAttempts++;
      log(`${tag} no internet — retry #${retryAttempts} failed, next in ${Math.round(wait / 1000)}s`);
      sendStatus();
      wait = Math.min(wait * 2, maxBackoffMs);
      retryTimer = setTimeout(tick, wait);
    };
    retryTimer = setTimeout(tick, wait);
  }
  function stopRetrying() {
    clearTimeout(retryTimer);
    retryTimer = null;
    retryAttempts = 0;
  }

  async function applyControl(set) {
    const clean = cleanSimUpdate(set);
    if (!clean) return;
    if (clean.serverPower && clean.serverPower !== sim.serverPower) {
      if (clean.serverPower === 'off') {
        if (tier === 'STANDARD') {
          snapshot = takeSnapshot();
          log(`${tag} server power OFF — Bridge Box on UPS, answering from closing snapshot (${snapshot.byId.size} members, ${snapshot.closedAt})`);
        } else {
          log(`${tag} office PC powering OFF — pushing final closing snapshot`);
          await pushFinalSnapshot();
        }
      } else {
        snapshot = null;
        adapter.refresh?.(); // PC / server back: re-read the legacy store
        log(`${tag} server power ON — live answers`);
      }
    }
    Object.assign(sim, clean);
    if (sim.internet === 'offline') startRetrying();
    else stopRetrying();
    sendStatus();
    if (wantRole() !== role) relink();
  }

  /** Close the current link and immediately open one with the role the simulation wants. */
  function relink() {
    relinkNow = true;
    if (ws) ws.close(1000, 'relink');
    else connect();
  }

  async function onQuery(msg) {
    const fromSnapshot = tier === 'STANDARD' && sim.serverPower === 'off' && snapshot;
    const res = handleQuery(fromSnapshot ? snapshotAdapter() : adapter, msg);
    if (res.ok) res.source = fromSnapshot ? 'snapshot' : 'live';
    await delay();
    // C9: the log row is written in the same code path that sends the RESULT. No amounts, no names.
    if (send(res) && res.ok) onSent?.({ kind: 'answer', memberMasked: maskMember(msg.memberId), queryType: res.queryType, fields: countFields(res.summary), source: res.source });
  }

  async function onClerkEdit(msg) {
    const reply = (ok, error) => send({ type: MSG.CLERK_RESULT, reqId: msg.reqId, ok, ...(error ? { error } : {}) });
    if (!clerk) return reply(false, 'CLERK_DISABLED');
    if (sim.serverPower === 'off') return reply(false, 'SERVER_OFF');
    try {
      clerk.recordRepayment(msg.memberId, msg.amount);
      adapter.refresh?.(); // LITE: re-copy the export now that the original changed
      log(`${tag} clerk recorded a repayment for ${msg.memberId}`);
      await delay();
      reply(true);
    } catch (e) {
      reply(false, e.code || 'CLERK_ERROR');
    }
  }

  /** Public demo "Reset demo": put the legacy store back to the seed (demo clerk only). */
  async function onDemoReset(msg) {
    const reply = (ok, error) => send({ type: MSG.CLERK_RESULT, reqId: msg.reqId, ok, ...(error ? { error } : {}) });
    if (!clerk?.reset) return reply(false, 'RESET_DISABLED');
    try {
      clerk.reset();
      adapter.refresh?.();
      log(`${tag} demo reset: legacy store re-seeded`);
      reply(true);
    } catch (e) {
      log(`${tag} demo reset failed: ${e.message}`);
      reply(false, 'RESET_FAILED');
    }
  }

  function connect() {
    if (stopped) return;
    const myRole = wantRole();
    setState('connecting');
    let sock;
    try {
      sock = new WebSocket(cloudUrl);
    } catch (e) {
      log(`${tag} bad CLOUD_WS_URL: ${e.message}`);
      return schedule();
    }
    ws = sock;
    role = myRole;
    sock.addEventListener('open', () => {
      sock.send(JSON.stringify({ type: MSG.HELLO, societyId, token, tier, adapter: adapter.kind, role: myRole }));
    });
    sock.addEventListener('message', (ev) => {
      if (ws !== sock) return;
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.type === MSG.WELCOME) {
        backoff = minBackoffMs;
        if (msg.mode === 'STRICT' || msg.mode === 'RESILIENT') cloudMode = msg.mode;
        lastCloseCode = null;
        setState(myRole === 'data' ? 'online' : 'offline');
        sendStatus();
        if (myRole === 'data') {
          log(`${tag} paired with cloud (${tier}, ${adapter.kind})`);
          while (receiptQueue.length) {
            const q = receiptQueue.shift();
            if (send(q)) onSent?.({ kind: 'receipt', memberMasked: maskMember(q.memberId), queryType: 'RECEIPT_READY', fields: q.receiptNo ? 2 : 1, source: 'day book' });
          }
        }
      } else if (msg.type === MSG.CONTROL) {
        applyControl(msg.set).catch((e) => log(`${tag} control failed: ${e.message}`));
      } else if (myRole !== 'data') {
        // a sim link never serves queries, snapshots or clerk edits
      } else if (msg.type === MSG.QUERY) {
        onQuery(msg);
      } else if (msg.type === MSG.SNAPSHOT_ACK) {
        acks.get(msg.reqId)?.(msg.accepted);
        acks.delete(msg.reqId);
      } else if (msg.type === MSG.CLERK_EDIT) {
        onClerkEdit(msg);
      } else if (msg.type === MSG.DEMO_RESET) {
        onDemoReset(msg);
      }
    });
    // Node 22's built-in WebSocket fires only `error` (no `close`) when the connection is
    // refused, e.g. the cloud is not up yet. Treat whichever comes first as "down", once per
    // socket, so the bridge always schedules a reconnect instead of letting the process exit.
    let down = false;
    const onDown = (code) => {
      if (down) return;
      down = true;
      if (ws === sock) {
        ws = null;
        role = null;
      }
      lastCloseCode = code ?? null;
      if (code === CLOSE.BAD_TOKEN) log(`${tag} cloud rejected pairing token`);
      setState('offline');
      if (relinkNow) {
        relinkNow = false;
        backoff = minBackoffMs;
        return connect();
      }
      schedule();
    };
    sock.addEventListener('close', (ev) => onDown(ev.code));
    sock.addEventListener('error', () => setTimeout(() => onDown(), 0)); // let a real close (with its code) win
  }

  function schedule() {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, maxBackoffMs);
  }

  connect();

  return {
    get state() {
      return state;
    },
    get lastCloseCode() {
      return lastCloseCode;
    },
    get cloudMode() {
      return cloudMode;
    },
    get sim() {
      return { ...sim, snapshotAt: snapshot?.closedAt ?? null, retryAttempts, link: role };
    },
    /**
     * M-INBOX-02: tell the cloud that ONE member's payment is in the books (her own inbox only).
     * Only these three fields leave the office; queued until the data link is up.
     */
    receiptReady({ memberId, amount, receiptNo = null }) {
      const msg = { type: MSG.RECEIPT_READY, memberId, amount, receiptNo };
      if (role === 'data' && state === 'online' && ws && ws.readyState === 1) {
        if (send(msg)) onSent?.({ kind: 'receipt', memberMasked: maskMember(memberId), queryType: 'RECEIPT_READY', fields: receiptNo ? 2 : 1, source: 'day book' });
      } else if (receiptQueue.length < 200) receiptQueue.push(msg);
    },
    /** Same as receiving a control message (used by tests). */
    control: applyControl,
    onState(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      stopRetrying();
      if (ws) ws.close(1000, 'bridge stopping');
      setState('stopped');
    },
  };
}
