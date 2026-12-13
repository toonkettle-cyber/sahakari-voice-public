// Cloud service: HTTP API + static frontend + bridge WebSocket hub on one port.
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUERY_TYPES, DERIVED_INTENTS, isValidMemberId } from '@sahakari/shared';
import { detectIntents } from './intent.js';
import { TOPIC_OF, loanView } from '@sahakari/shared/intent';
import { LANG, fill, formatInr, localized } from './lang.js';
import { heardStage, understoodStage, totalStage } from './trace.js';
import { createBridgeHub } from './bridgeHub.js';
import { createAnswerQuery, AnswerInputError } from './answerQuery.js';
import { createAuditLog, AUDIT_RETENTION_DAYS } from './audit.js';
import { timingSafeEqual, createHash, scryptSync } from 'node:crypto';
import { defaultTenants } from './tenants.js';
import { createCloudCache, DEV_CACHE_KEY } from './cache.js';
import { createAdminRouter, createEventLog } from './admin.js';
import { demoIdentity, isValidPin, isValidPhone, last4, maskedLabel } from './identity.js';
import { createSessionStore, readCookie, COOKIE, newConvo } from './sessions.js';
import { createRateLimiter } from './rateLimit.js';
import { createIvrSimRouter, createIvrWebhookRouter, ivrMode } from './ivr/routes.js';
import { createNoticeStore, receiptText } from './notices.js';
import { createSttRouter } from './stt.js';
import { createTtsRouter, speechStatus, defaultRateFor } from './tts.js';
import { createOutbound, createOutboundLog, aiStatus } from './outbound.js';
import { createPairingCodes, createTokenHashFile } from './pairingCodes.js';
import { isPublicDemo, isFinale, createDemoGuard, demoPersonas, demoPhoneBook, demoLinks, PUBLIC_LIMITS, PRODUCTION_LIMITS, FINALE_LIMITS, FINALE_LOCK_MS, FINALE_IDLE_MS } from './demo.js';
import { renderCard } from './operatorCard.js';
import { createOperator, createOperatorRouter } from './operator.js';

const DEFAULT_WEB_DIR = fileURLToPath(new URL('../web/dist', import.meta.url));
const TEST_PAGE = fileURLToPath(new URL('./public/test.html', import.meta.url));
export const MAX_TRANSCRIPT = 300;
/** Intents answered from the bridge: the allowlisted queries plus the derived ones computed from them. */
const ANSWERABLE = [...QUERY_TYPES, ...Object.keys(DERIVED_INTENTS)];

const NOT_BUILT = `<!doctype html><meta charset="utf-8"><title>സഹകാരി</title>
<body style="font:20px system-ui;padding:16px"><h1>സഹകാരി — Sahakari</h1>
<p>The member app is not built yet. Run <code>npm run build:web</code> (Docker does this for you).</p>
</body>`;

const sha = (s) => createHash('sha256').update(String(s)).digest();

/**
 * ADMIN_PASSWORD_HASH: "scrypt:<N>:<r>:<p>:<salt base64url>:<hash base64url>" (scripts/hash-password.mjs),
 * so the plain admin password never has to sit in the hosting dashboard. No "$" in it on purpose
 * (compose and Coolify would try to expand it). Returns a checker, or null if the value is malformed.
 */
export function passwordHashChecker(spec) {
  const m = /^scrypt:(\d+):(\d+):(\d+):([A-Za-z0-9_-]{16,}):([A-Za-z0-9_-]{32,})$/.exec(String(spec || '').trim());
  if (!m) return null;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (N < 16384 || N > 1048576 || (N & (N - 1)) !== 0 || r < 1 || r > 32 || p < 1 || p > 16) return null;
  const salt = Buffer.from(m[4], 'base64url');
  const want = Buffer.from(m[5], 'base64url');
  return (pass) => {
    const got = scryptSync(String(pass), salt, want.length, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
    return timingSafeEqual(got, want);
  };
}

/**
 * HTTP basic auth on the admin paths when a password (or its hash) is set; a no-op otherwise.
 * alsoAccept: G3 - the operator's password opens the society admin too (never the other way round).
 */
export function adminGuard({ password, passwordHash = '', alsoAccept = null }) {
  const either = (check) => (alsoAccept ? (pass) => check(pass) || alsoAccept(pass) : check);
  if (passwordHash) {
    const check = passwordHashChecker(passwordHash);
    if (!check) throw new Error('ADMIN_PASSWORD_HASH is malformed: create it with `node scripts/hash-password.mjs`');
    return basicAuth(either(check));
  }
  if (!password) return (_req, _res, next) => next();
  const want = sha(password);
  return basicAuth(either((pass) => timingSafeEqual(sha(pass), want)));
}

/**
 * G3: the operator console (/operator, /api/operator/*) is a separate role. OPERATOR_PASSWORD_HASH
 * (scrypt, same helper script) is the only password it accepts: the society admin password never
 * opens it. Without the hash it is open only where the admin is open too (local dev, public demo);
 * anywhere else (an admin password is set, or DEMO_MODE=finale) it stays locked.
 */
export function operatorGuard({ passwordHash = '', open = false }) {
  if (passwordHash) {
    const check = passwordHashChecker(passwordHash);
    if (!check) throw new Error('OPERATOR_PASSWORD_HASH is malformed: create it with `node scripts/hash-password.mjs`');
    return { check, guard: basicAuth(check, 'Sahakari operator') };
  }
  if (open) return { check: null, guard: (_req, _res, next) => next() };
  return { check: null, guard: (_req, res) => res.status(503).type('text').send('operator console is off: set OPERATOR_PASSWORD_HASH (node scripts/hash-password.mjs)') };
}

function basicAuth(check, realm = 'Sahakari admin') {
  return (req, res, next) => {
    const m = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec(req.get('authorization') || '');
    const given = m ? Buffer.from(m[1], 'base64').toString('utf8') : '';
    const pass = given.includes(':') ? given.slice(given.indexOf(':') + 1) : '';
    if (m && check(pass)) return next();
    res.set('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
    res.status(401).type('text').send('admin password required');
  };
}

/** Spoken list of the six things she can ask (M-ASK-06). */
const capabilitiesText = (l) => {
  const C = LANG[l].capabilities;
  return `${C.intro} ${C.items.map((t, i) => `${i + 1}. ${t}.`).join(' ')} ${C.outro}`;
};
const capabilityLists = (lang) => ({ capabilities: LANG[lang].capabilities.items.map((local, i) => ({ local, en: LANG.en.capabilities.items[i] })) });
const examplesFor = (lang) => LANG[lang].examples.map((ml, i) => ({ ml, en: LANG.en.examples[i] }));
const boundaryText = (l, phone) => (phone ? `${LANG[l].boundary} ${fill(LANG[l].boundaryPhone, { phone })}` : LANG[l].boundary);

export function createCloud({
  tenants = defaultTenants(),
  audit = null, // default: createAuditLog with AUDIT_RETENTION_DAYS
  log = console.log,
  queryTimeoutMs,
  webDir = DEFAULT_WEB_DIR,
  now = () => Date.now(),
  cacheKey = process.env.CACHE_KEY || DEV_CACHE_KEY,
  cacheTtlMs,
  identity = null,
  env = process.env,
  ivrTimers = globalThis,
  ivrRingDelayMs,
  rateLimits = {}, // { perMember, perPhone, windowMs } — defaults 10 / 20 per hour
  sessionIdleMs = Number(env.SESSION_IDLE_MS) > 0 ? Number(env.SESSION_IDLE_MS) : isFinale(env) ? FINALE_IDLE_MS : undefined, // default 5 min (finale 3)
  speechFetch = globalThis.fetch, // F1/F2 + L3: every AI provider call goes through this (tests pass a mock; no network in tests)
  outboundMakeGuard, // tests only: a broken Guard proves the outbound gate fails closed
  speechTimeoutMs, // default 8 s (F1/F2)
} = {}) {
  audit ||= createAuditLog({ now, retentionDays: Number(env.AUDIT_RETENTION_DAYS) > 0 ? Number(env.AUDIT_RETENTION_DAYS) : AUDIT_RETENTION_DAYS });
  const events = createEventLog();
  const notices = createNoticeStore({ now });
  const sessions = createSessionStore({ now, idleMs: sessionIdleMs });
  const publicDemo = isPublicDemo(env);
  const finale = isFinale(env);
  // Public demo and finale: 60/hour per member, 120/hour per phone (production defaults 10 and 20).
  const rateLimiter = createRateLimiter({ now, ...(publicDemo ? PUBLIC_LIMITS : finale ? FINALE_LIMITS : {}), ...rateLimits });
  // phone_links + per-member PIN lock, shared by the app and the IVR. Finale: the lock lasts 2 minutes.
  identity ||= demoIdentity({ now, ...(finale ? { lockMs: FINALE_LOCK_MS } : {}) });
  identity.addLockListener(({ societyId, memberId, channel }) => {
    const ended = sessions.destroyMember(societyId, memberId); // a lock ends her app sessions too
    events.add({ societyId, type: 'lock', text: `••${last4(memberId)} locked after 3 wrong PINs (${channel}) — both channels${ended ? `, ${ended} app session(s) ended` : ''}` });
  });
  const cache = createCloudCache({ key: cacheKey, ttlMs: cacheTtlMs, now });
  const sweep = setInterval(() => cache.sweep(), 60 * 1000);
  // Audit rows (member id + phone, never balances) are kept AUDIT_RETENTION_DAYS (default 90), then purged.
  const auditPurge = setInterval(() => audit.purge?.(), 60 * 60 * 1000);
  auditPurge.unref();
  audit.purge?.();
  sweep.unref();
  const hub = createBridgeHub({
    tenants,
    log,
    onEvent: (e) => events.add(e),
    // M-INBOX-02: a day-book payment was found in the books -> a message to THAT member's inbox only
    // ("first name + amount + receipt no."). Audit row: no amount.
    onReceiptReady: (societyId, r) => {
      const t = tenants.get(societyId);
      const m = identity.member(societyId, r.memberId);
      if (!t || !m) return;
      const row = notices.add({ societyId, memberId: r.memberId, kind: 'receipt', ...receiptText({ lang: t.lang || 'ml', member: m, amount: r.amount, receiptNo: r.receiptNo }) });
      audit.add({ societyId, memberId: r.memberId, phone: m.phone ?? null, channel: 'notice', intent: 'RECEIPT', source: 'none', latencyMs: 0, outcome: 'SENT' });
      events.add({ societyId, type: 'notice', text: 'receipt-ready message queued for one member' });
      return row;
    },
    // LITE final closing snapshot -> minimal encrypted cache, only for RESILIENT tenants
    onSnapshot: (societyId, closedAt, rows) => {
      if (tenants.get(societyId)?.mode !== 'RESILIENT') return 0;
      let n = 0;
      for (const row of rows) n += cache.put(societyId, row.memberId, { ...row, asOf: closedAt }) ? 1 : 0;
      return n;
    },
  });
  // L2: the one outbound gate (cloud/outbound.js). Every AI call (speech in, speech out, intent)
  // passes Shadow Guard first; the outbound log holds one row per call, never content.
  const outboundLog = createOutboundLog({ now });
  const outbound = createOutbound({ env, fetchImpl: speechFetch, record: outboundLog, log, now, ...(outboundMakeGuard ? { makeGuard: outboundMakeGuard } : {}) });
  /**
   * Private terms for one request: her names (full + first) and the society names, from the
   * session / call - never from the transcript. householdPhone: every member on that phone (the IVR
   * member picker speaks their names before anyone is picked).
   */
  const privateTerms = (societyId, memberId = null, householdPhone = null) => {
    const t = tenants.get(societyId);
    const people = memberId ? [identity.member(societyId, memberId)] : householdPhone ? identity.membersForPhone(societyId, householdPhone) : [];
    const names = people.filter(Boolean).flatMap((m) => [m.nameMl, m.nameEn]).filter((n) => typeof n === 'string' && n.trim());
    const first = names.map((n) => n.trim().split(/\s+/)[0]);
    return [...new Set([...names, ...first, t?.nameMl, t?.nameEn].filter((n) => typeof n === 'string' && n.trim().length >= 2))];
  };

  const answerQuery = createAnswerQuery({ hub, tenants, audit, cache, timeoutMs: queryTimeoutMs, now, rateLimiter, nameFor: (sid, mid) => identity.member(sid, mid) });

  // Phone-number lookups list names, so they are throttled per client address.
  const lookups = createRateLimiter({ now, perMember: 20, perPhone: Infinity, windowMs: 10 * 60 * 1000 });
  // PIN guesses: per client address, on top of the per-member 3-try lock.
  const pinTries = createRateLimiter({ now, perMember: 30, perPhone: Infinity, windowMs: 10 * 60 * 1000 });
  // Simulated missed calls and the server voice they use (paid Sarvam TTS), per client address.
  const ivrCalls = createRateLimiter({ now, perMember: 30, perPhone: Infinity, windowMs: 10 * 60 * 1000 });
  const callTts = createRateLimiter({ now, perMember: 120, perPhone: Infinity, windowMs: 10 * 60 * 1000 });
  // Pairing codes for new bridges (installer / local console). Rotated token hashes survive a restart
  // only when CLOUD_DATA_DIR is set (a volume); never in the public demo, where codes are off.
  const pairing = createPairingCodes({ tenants, now, store: createTokenHashFile(publicDemo ? null : env.CLOUD_DATA_DIR || null), publicBaseUrl: env.PUBLIC_BASE_URL || '' });
  const pairTries = createRateLimiter({ now, perMember: 10, perPhone: Infinity, windowMs: 60 * 1000 });

  const initialModes = Object.fromEntries(tenants.list().map((t) => [t.societyId, t.mode]));
  const demo = createDemoGuard({ enabled: publicDemo, tenants, hub, cache, notices, identity, rateLimiters: [rateLimiter, lookups, pinTries, ivrCalls, callTts], events, initialModes, now, log });
  // G3: operator scenes go through the same mode / toggle / reset paths as the admin (no new powers).
  const operatorCtl = createOperator({ tenants, hub, cache, events, sessions, identity, notices, rateLimiters: [rateLimiter, lookups, pinTries, ivrCalls, callTts], demo, initialModes, audit, now, log });

  const cookieOpts = (req) => `Path=/api; HttpOnly; SameSite=Strict${req.secure || req.get('x-forwarded-proto') === 'https' ? '; Secure' : ''}`;
  const setSession = (req, res, token) => res.set('Set-Cookie', `${COOKIE}=${token}; ${cookieOpts(req)}`);
  const clearSession = (req, res) => res.set('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieOpts(req)}`);
  const sessionOf = (req) => sessions.get(readCookie(req.get('cookie'), COOKIE));
  /** Member endpoints: 401 without a live session. Who is asking comes ONLY from the session. */
  const requireSession = (req, res, next) => {
    const s = sessionOf(req);
    if (!s || !tenants.get(s.societyId) || !identity.hasMember(s.societyId, s.memberId)) {
      clearSession(req, res);
      return res.status(401).json({ error: 'not logged in' });
    }
    req.member = s;
    next();
  };
  const publicMember = (societyId, memberId) => {
    const m = identity.member(societyId, memberId);
    return { memberId, nameMl: m.nameMl, nameEn: m.nameEn, acctLast4: last4(memberId) }; // memberId: her own id, keys per-member device state (onboarding)
  };

  const app = express();
  app.disable('x-powered-by');
  // Behind one reverse proxy (Coolify's Traefik): take the client address from X-Forwarded-For, so
  // per-address rate limits (login lookups, pairing codes) see real clients, not the proxy.
  if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(express.json({ limit: '4kb' }));

  // API answers must never be stored by the browser, a proxy or the service worker.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Health check for compose / Railway / Coolify. No secrets, no member data. Keep both paths.
  const health = (_req, res) => res.json({ ok: true });
  app.get('/api/health', health);
  app.get('/healthz', health);

  // Public demo: the judge's guide (fictional personas, phones and PINs) — only when DEMO_PUBLIC=1.
  app.get('/api/demo', (_req, res) =>
    res.json(
      publicDemo
        ? { public: true, personas: demoPersonas(), phoneBook: demoPhoneBook(), links: demoLinks(env), limits: PUBLIC_LIMITS, productionLimits: PRODUCTION_LIMITS, revertMinutes: demo.revertMs / 60000 }
        : { public: false },
    ),
  );
  // P5: ADMIN_PASSWORD (HTTP basic auth, any user name) protects /admin and /api/admin/*. In the public
  // demo (DEMO_PUBLIC=1) the admin stays open on purpose, with the protections in cloud/demo.js.
  const adminLocked = !publicDemo && Boolean(env.ADMIN_PASSWORD || env.ADMIN_PASSWORD_HASH);
  const operator = operatorGuard({ passwordHash: env.OPERATOR_PASSWORD_HASH || '', open: publicDemo || (!adminLocked && !finale) });
  const adminAuth = adminGuard({ password: publicDemo ? '' : env.ADMIN_PASSWORD || '', passwordHash: publicDemo ? '' : env.ADMIN_PASSWORD_HASH || '', alsoAccept: operator.check });
  app.use(['/admin', '/api/admin'], adminAuth);
  app.use(['/operator', '/api/operator'], operator.guard);
  // G1: printable test-members card for judges (fictional seed phones + PINs), operator only.
  app.get('/operator/card', (_req, res) => res.set('Cache-Control', 'no-store').type('html').send(renderCard(tenants)));
  app.use('/api/operator', createOperatorRouter({ operator: operatorCtl, speech: () => speechStatus(env), ai: () => aiStatus(env), ivrMode: () => ivrMode(env), pairing: publicDemo ? null : pairing, events, tenants }));
  // G-v5: member devices poll this; it changes after "Next judge", and the app then clears its
  // onboarding and one-time flags and starts again at the login. No member data.
  app.get('/api/epoch', (_req, res) => res.json({ epoch: operatorCtl.epoch() }));
  app.use('/api/admin', createAdminRouter({ tenants, hub, audit, cache, events, identity, sessions, ivrMode: () => ivrMode(env), speech: () => speechStatus(env), ai: () => aiStatus(env), outbound: outboundLog, notices, now, demo, clerkEditFlag: env.ADMIN_CLERK_EDIT === '1', pairing: publicDemo ? null : pairing }));

  // A new bridge uses its pairing code once and receives its token. No admin login (the installer
  // calls it), so: 10 tries per minute per address, and codes are random 8 characters, single use, 24 h.
  app.post('/api/pair/resolve', (req, res) => {
    if (publicDemo) return res.status(404).json({ error: 'unknown or used code' });
    if (!pairTries.take({ societyId: 'pair', memberId: req.ip || 'unknown' }).ok) return res.status(429).json({ error: 'too many tries' });
    const r = pairing.resolve(req.body?.code);
    if (!r) return res.status(404).json({ error: 'unknown or used code' });
    events.add({ societyId: r.societyId, type: 'pairing', text: 'pairing code used: a new bridge received a new token (the old token no longer works)' });
    log(`[cloud] pairing code used for society ${r.societyId}`);
    res.json(r);
  });

  // App login, step 1: phone number -> members linked to it (the household). An unknown number
  // gets the same 200 + shape with an empty list.
  app.post('/api/login/phone', (req, res) => {
    const { societyId, phone } = req.body || {};
    if (typeof societyId !== 'string' || !tenants.get(societyId)) return res.status(404).json({ error: 'unknown society' });
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'phone must be a 10-digit number' });
    if (!lookups.take({ societyId: 'ip', memberId: req.ip || 'unknown' }).ok) return res.status(429).json({ error: 'too many lookups' });
    // Masked labels only: the full name appears only after a successful PIN login.
    const members = identity.membersForPhone(societyId, phone).map(({ memberId, nameMl, nameEn, acctLast4 }) => ({ memberId, label: maskedLabel(nameMl, memberId), labelEn: maskedLabel(nameEn, memberId), acctLast4 }));
    res.json({ members });
  });

  // App login, step 2: PIN, checked against THAT member only (same lock counter as the IVR).
  app.post('/api/login/pin', async (req, res) => {
    const { societyId, phone, memberId, pin } = req.body || {};
    if (typeof societyId !== 'string' || !tenants.get(societyId)) return res.status(404).json({ error: 'unknown society' });
    if (!isValidPhone(phone) || !isValidMemberId(memberId)) return res.status(400).json({ error: 'invalid phone or memberId' });
    if (!isValidPin(pin)) return res.status(400).json({ error: 'PIN must be 4 digits' });
    if (!pinTries.take({ societyId: 'ip', memberId: req.ip || 'unknown' }).ok) return res.status(429).json({ ok: false, error: 'TOO_MANY_TRIES' });
    // The member must be linked to this phone: a PIN never logs in someone from another household.
    if (!identity.membersForPhone(societyId, phone).some((m) => m.memberId === memberId)) return res.status(401).json({ ok: false, error: 'BAD_LOGIN' });
    const r = await identity.checkPin(societyId, memberId, pin, 'app');
    if (r.ok) {
      setSession(req, res, sessions.create({ societyId, memberId, phone }));
      return res.json({ ok: true, societyId, member: publicMember(societyId, memberId) });
    }
    const status = { BAD_PIN: 401, LOCKED: 423 }[r.reason] || 401;
    res.status(status).json({ ok: false, error: r.reason, attemptsLeft: r.attemptsLeft, lockedUntil: r.lockedUntil });
  });

  app.get('/api/session', requireSession, (req, res) => res.json({ ok: true, societyId: req.member.societyId, member: publicMember(req.member.societyId, req.member.memberId), prefs: { speechRate: req.member.prefs?.speechRate || defaultRateFor(tenants.get(req.member.societyId)?.lang) } }));
  // F5: her speaking speed, kept in the session (the device keeps its own copy) so server voice uses it.
  app.post('/api/session/prefs', requireSession, (req, res) => {
    const r = req.body?.speechRate;
    if (r !== 'slow' && r !== 'normal') return res.status(400).json({ error: 'speechRate must be slow or normal' });
    req.member.prefs.speechRate = r;
    res.json({ ok: true, prefs: { speechRate: r } });
  });

  // The society speaks first: her unread reminders + notices to everyone. Session-scoped: the
  // member comes only from the session, so nobody can read another member's messages.
  app.get('/api/inbox', requireSession, (req, res) => {
    const { societyId, memberId } = req.member;
    const lang = tenants.get(societyId)?.lang || 'ml';
    res.json({ items: notices.unreadFor(societyId, memberId).map(({ id, kind, text, textEn, createdAt }) => ({ id, kind, lang, textLocal: text, textEn, createdAt })) });
  });

  // She has heard it. The conversation now carries on from it: "ethra?" / "kitna?" asks for the
  // instalment amount (GET_NEXT_DUE, fetched live after her PIN login).
  app.post('/api/inbox/:id/heard', requireSession, (req, res) => {
    const { societyId, memberId, phone, convo } = req.member;
    const id = String(req.params.id || '');
    if (!/^[0-9a-f]{16}$/.test(id)) return res.status(400).json({ error: 'invalid id' });
    const row = notices.markHeard(societyId, memberId, id);
    if (!row) return res.status(404).json({ error: 'not found' });
    Object.assign(convo, { lastTopic: 'LOAN', lastIntent: 'GET_NEXT_DUE' });
    audit.add({ societyId, memberId, phone, channel: 'notice', intent: row.kind === 'reminder' ? 'REMINDER' : 'NOTICE', source: 'none', latencyMs: 0, outcome: 'HEARD' });
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    const token = readCookie(req.get('cookie'), COOKIE);
    if (token) sessions.destroy(token);
    clearSession(req, res);
    res.json({ ok: true });
  });

  // IVR: after the PIN, "you have a message from your society" (reminders + notices, heard = audited).
  const ivrInbox = {
    unread: (societyId, memberId) => notices.unreadFor(societyId, memberId),
    heard(societyId, memberId, id) {
      const row = notices.markHeard(societyId, memberId, id);
      if (row) audit.add({ societyId, memberId, phone: identity.member(societyId, memberId)?.phone ?? null, channel: 'notice', intent: row.kind === 'reminder' ? 'REMINDER' : 'NOTICE', source: 'none', latencyMs: 0, outcome: 'HEARD' });
    },
  };
  const ivrSim = createIvrSimRouter({ tenants, identity, answerQuery, inbox: ivrInbox, timers: ivrTimers, ringDelayMs: ivrRingDelayMs, now, mode: () => ivrMode(env), traceAll: () => publicDemo });
  // The simulator needs no login, so new calls are throttled per client address.
  app.post('/api/ivr/sim/calls', (req, res, next) => (ivrCalls.take({ societyId: 'ip', memberId: req.ip || 'unknown' }).ok ? next() : res.status(429).json({ error: 'too many calls' })));
  app.use('/api/ivr/sim', ivrSim.router);
  app.use('/ivr', createIvrWebhookRouter({ env }));
  // F1/F2 speech slots (ADR-09): Sarvam server-side when the key is set, browser speech otherwise.
  // The key stays here; responses carry text or audio only. No anonymous transcription.
  const memberSpeaker = (req) => {
    const m = sessionOf(req);
    if (!m || !tenants.get(m.societyId) || !identity.hasMember(m.societyId, m.memberId)) return null;
    return { key: `${m.societyId}:${m.memberId}`, societyId: m.societyId, societyLang: tenants.get(m.societyId).lang || 'ml', rate: m.prefs?.speechRate, terms: privateTerms(m.societyId, m.memberId) };
  };
  const callSpeaker = (req) => {
    const id = typeof req.body?.callId === 'string' ? req.body.callId : null;
    const c = id && ivrSim.calls.get(id);
    if (!c || c.session.ended || !callTts.take({ societyId: 'ip', memberId: req.ip || 'unknown' }).ok) return null;
    return { key: `call:${id}`, societyId: c.societyId, societyLang: c.societyLang, terms: privateTerms(c.societyId, null, c.callerId) };
  };
  app.use('/api/stt', createSttRouter({ env, fetchImpl: speechFetch, log, now, timeoutMs: speechTimeoutMs, outbound, authorize: (req) => memberSpeaker(req)?.key || null }));
  // G3: the operator console's voice command bar uses the same speech slot (Sarvam when the key is
  // set; the console falls back to browser speech otherwise). Behind the operator guard.
  app.use('/api/operator/stt', createSttRouter({ env, fetchImpl: speechFetch, log, now, timeoutMs: speechTimeoutMs, outbound, authorize: () => 'ops:operator' }));
  app.use('/api/tts', createTtsRouter({ env, fetchImpl: speechFetch, log, now, timeoutMs: speechTimeoutMs, outbound, authorize: (req) => memberSpeaker(req) || callSpeaker(req) }));
  app.get('/api/speech', (_req, res) => res.json(speechStatus(env)));

  app.get('/api/societies', (_req, res) => {
    res.json(tenants.list().map((t) => ({ ...t, bridge: hub.status(t.societyId) })));
  });

  // Intent given directly (used by the /test page). Same session rule as /api/ask.
  app.post('/api/query', requireSession, async (req, res) => {
    const { societyId, memberId, phone } = req.member;
    try {
      res.json(await answerQuery({ societyId, memberId, phone, intent: req.body?.intent, channel: 'app' }));
    } catch (e) {
      if (e instanceof AnswerInputError) return res.status(400).json({ error: e.message });
      log(`[cloud] query failed: ${e.message}`);
      res.status(500).json({ error: 'internal error' });
    }
  });

  // Member app: free speech -> intent -> answerQuery(). Only the transcript is used to pick the intent.
  // societyId / memberId in the body are ignored: the session says who is asking.
  app.post('/api/ask', requireSession, async (req, res) => {
    const { societyId, memberId, phone, convo } = req.member;
    const { transcript, recLang } = req.body || {};
    if (typeof transcript !== 'string' || !transcript.trim() || transcript.length > MAX_TRANSCRIPT) {
      return res.status(400).json({ error: 'invalid transcript' });
    }
    // S-M11 answer trace: public demo, or when the app asks for it ("Show how it works"). Never audited.
    const wantTrace = publicDemo || req.body?.trace === true;
    const t0 = now();
    try {
      // L3: keywords first; a guarded AI model only as a fallback (her names + society names masked).
      const { intents, intent, amount, monthly, confidence, viaContext, method, llm, guardWarning } = await detectIntents(transcript, convo, { outbound, societyId, terms: privateTerms(societyId, memberId) });
      const lang = tenants.get(societyId)?.lang || 'ml';
      convo.turns += 1;
      const head = wantTrace
        ? [heardStage(lang, { text: guardWarning ? '••••' : transcript.trim(), recLang: ['ml-IN', 'hi-IN', 'en-IN'].includes(recLang) ? recLang : 'typed' }), understoodStage(lang, { intents: intents.length ? intents : intent ? [intent] : [], confidence, method, llm }, now() - t0)]
        : null;
      /** Adds the trace (head + per-answer stages + total) to a reply when it was asked for. */
      const traced = (reply, parts = []) => (wantTrace ? { ...reply, trace: [...head, ...parts.flatMap((p) => p.trace || []), totalStage(lang, now() - t0)] } : reply);
      const tenant = tenants.get(societyId);
      const officePhone = tenant?.officePhone || null;
      if (intent) convo.misses = 0; // M-ASK-05: any understood question resets the escalation
      if (intents.length && intents.every((i) => ANSWERABLE.includes(i))) {
        // One answerQuery per intent (each counts once against the rate limit), joined into one reply.
        const parts = [];
        const params = { amount, monthly };
        for (const i of intents) parts.push(await answerQuery({ societyId, memberId, phone, intent: i, channel: 'app', params, trace: wantTrace }));
        const ok = parts.filter((p) => p.outcome === 'OK');
        if (ok.length) {
          convo.lastIntent = ok.at(-1).intent;
          convo.lastTopic = TOPIC_OF[convo.lastIntent] || convo.lastTopic;
        }
        const [{ trace: _t, ...first }] = parts;
        const answer =
          parts.length === 1
            ? first
            : {
                ...first,
                ...localized(lang, (l) => parts.map((p) => (l === 'en' ? p.textEn : p.textLocal)).join(' ')),
                numbers: Object.assign({}, ...parts.map((p) => p.numbers)),
                outcome: parts.find((p) => p.outcome !== 'OK')?.outcome || 'OK',
                intents,
              };
        const view = intents.length === 1 && intents[0] === 'GET_LOAN' ? loanView(transcript) : null;
        return res.json(traced({ kind: 'answer', confidence, viaContext, ...answer, ...(view ? { view } : {}) }, parts));
      }
      const base = { ts: null, societyId, memberId, phone, channel: 'app', source: 'none', latencyMs: 0 };
      if (guardWarning) {
        // She said a PIN / card / account number aloud. Shadow Guard sent nothing; tell her, gently.
        audit.add({ ...base, intent: 'UNKNOWN', outcome: 'GUARD_BLOCKED' });
        return res.json(traced({ kind: 'info', intent: null, confidence: 0, guard: true, ...localized(lang, (l) => LANG[l].guardWarning), examples: examplesFor(lang) }));
      }
      if (intent === 'END') {
        // "മതി" / "that's all": closing line; the app stops listening. The context starts over.
        Object.assign(convo, newConvo(now()));
        audit.add({ ...base, intent, outcome: 'END' });
        // and logs her out: on a shared family phone the next person must enter their own PIN
        sessions.destroy(readCookie(req.get('cookie'), COOKIE));
        clearSession(req, res);
        return res.json(traced({ kind: 'end', intent, confidence, loggedOut: true, ...localized(lang, (l) => LANG[l].convo.closing) }));
      }
      if (intent === 'CAPABILITIES') {
        // M-ASK-06: the six things she can ask, spoken, plus 3 example chips
        audit.add({ ...base, intent, outcome: 'CAPABILITIES' });
        return res.json(traced({ kind: 'info', intent, confidence, ...localized(lang, capabilitiesText), ...capabilityLists(lang), examples: examplesFor(lang) }));
      }
      if (intent === 'OUT_OF_SCOPE') {
        // Never pretends to act: no bridge call, a calm boundary and the office number.
        audit.add({ ...base, intent, outcome: 'OUT_OF_SCOPE' });
        return res.json(traced({ kind: 'boundary', intent, confidence, officePhone, ...localized(lang, (l) => boundaryText(l, officePhone)) }));
      }
      if (intent === 'DEPOSIT') {
        audit.add({ ...base, intent, outcome: 'DEPOSIT_DEMO' });
        const vars = { amount: formatInr(amount) };
        return res.json(traced({ kind: 'info', intent, confidence, amount, ...localized(lang, (l) => fill(LANG[l].deposit_soon, vars)) }));
      }
      // M-ASK-05: 1st miss -> say it again + 3 chips; 2nd -> also the six things, type instead and the
      // office number; 3rd and later -> the same, and the app pauses the mic (no more listening loops).
      convo.misses = (convo.misses || 0) + 1;
      const misses = convo.misses;
      audit.add({ ...base, intent: 'UNKNOWN', outcome: 'LOW_CONFIDENCE' });
      const retryKey = misses >= 3 ? 'retry3' : misses === 2 ? 'retry2' : 'retry';
      res.json(
        traced({
          kind: 'retry',
          intent: null,
          confidence,
          misses,
          ...localized(lang, (l) => LANG[l][retryKey]),
          examples: examplesFor(lang),
          ...(misses >= 2 ? { ...capabilityLists(lang), offerType: true, officePhone } : {}),
          ...(misses >= 3 ? { pauseMic: true } : {}),
        }),
      );
    } catch (e) {
      if (e instanceof AnswerInputError) return res.status(400).json({ error: e.message });
      log(`[cloud] ask failed: ${e.message}`);
      res.status(500).json({ error: 'internal error' });
    }
  });

  // Step 1 dev test page: off in the demo build, on only with DEMO_TEST=1. When off, /test is a
  // plain 404 (it does not fall through to the member app).
  const testPage = env.DEMO_TEST === '1';
  app.get('/test', (_req, res) => (testPage ? res.sendFile(TEST_PAGE) : res.status(404).type('text').send('Not found')));

  // Member app (React/Vite build) + PWA files.
  const built = existsSync(join(webDir, 'index.html'));
  app.use(
    express.static(webDir, {
      index: 'index.html',
      setHeaders(res, path) {
        if (path.endsWith('.webmanifest')) res.set('Content-Type', 'application/manifest+json');
        if (/(sw\.js|\.webmanifest|\.html)$/.test(path)) res.set('Cache-Control', 'no-cache');
        else if (path.includes(`${join('dist', 'assets')}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );
  // SPA fallback for HTML navigations (/phone, /admin). Never for the API.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || !req.accepts('html')) return next();
    res.set('Cache-Control', 'no-cache');
    if (!built) return res.type('html').send(NOT_BUILT);
    res.sendFile(join(webDir, 'index.html'));
  });

  const server = createServer(app);
  hub.attach(server);

  return {
    app,
    server,
    hub,
    audit,
    tenants,
    cache,
    events,
    answerQuery,
    identity,
    sessions,
    notices,
    demo,
    rateLimiter,
    ivrSim,
    outbound,
    outboundLog,
    operator: operatorCtl,
    listen(port = 8080, host = '0.0.0.0') {
      return new Promise((resolve) => server.listen(port, host, () => resolve(server.address())));
    },
    close() {
      clearInterval(sweep);
      clearInterval(auditPurge);
      demo.close();
      ivrSim.close();
      hub.close();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
