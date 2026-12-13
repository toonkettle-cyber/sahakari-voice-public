// IVR over HTTP.
//   /api/ivr/sim/*  - the /phone simulator (no keys needed). Each call is a server-side
//                     session (./session.js); the page only renders and speaks what it returns.
//   POST /ivr/webhook - stub shaped for an Indian IVR provider (Exotel-style). Without
//                     IVR_PROVIDER_KEY it answers "key not set"; real integration is not built.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { createIvrSession } from './session.js';
import { demoSimPhones, isValidPhone } from '../identity.js';

export const MAX_CALLS = 200;
export const CALL_IDLE_MS = 10 * 60 * 1000;
const EVENTS = ['MISSED_CALL', 'ANSWER', 'DTMF', 'HANGUP'];
const DIGIT_RE = /^[0-9*#]$/;

export const ivrMode = (env = process.env) => (env.IVR_PROVIDER_KEY ? 'provider' : 'simulator');

// traceAll: () => boolean — every call keeps a "Behind the call" trace (public demo); otherwise a
// call keeps one only when the page asks for it ({ trace: true } when the call starts).
export function createIvrSimRouter({ tenants, identity, answerQuery, inbox = null, timers = globalThis, ringDelayMs, ringTimeoutMs, now = () => Date.now(), mode = () => ivrMode(), traceAll = () => false }) {
  const r = express.Router();
  const calls = new Map(); // callId -> { session, touched }

  const sweep = () => {
    const cutoff = now() - CALL_IDLE_MS;
    for (const [id, c] of calls) {
      if (c.touched < cutoff || (c.session.ended && c.touched < now() - 60000)) {
        c.session.dispose();
        calls.delete(id);
      }
    }
  };

  r.get('/phones', (_req, res) => res.json({ mode: mode(), phones: demoSimPhones(tenants) }));

  r.post('/calls', async (req, res) => {
    const { societyId, callerId, trace } = req.body || {};
    const society = typeof societyId === 'string' && tenants.get(societyId);
    if (!society) return res.status(404).json({ error: 'unknown society' });
    if (!isValidPhone(callerId)) return res.status(400).json({ error: 'callerId must be a 10-digit number' });
    sweep();
    if (calls.size >= MAX_CALLS) return res.status(503).json({ error: 'too many calls' });
    const callId = randomUUID();
    const session = createIvrSession({ society, callerId, identity, answerQuery, inbox, timers, ringDelayMs, ringTimeoutMs, now, trace: traceAll() || trace === true });
    calls.set(callId, { session, touched: now(), societyLang: society.lang || 'ml', societyId: society.societyId, callerId }); // societyLang: F3 speech default; societyId + callerId: L4 private terms
    const view = await session.send({ type: 'MISSED_CALL' });
    res.status(201).json({ callId, ...view });
  });

  r.param('callId', (req, res, next, id) => {
    const c = calls.get(id);
    if (!c) return res.status(404).json({ error: 'unknown call' });
    c.touched = now();
    req.call = c;
    next();
  });

  r.get('/calls/:callId', (req, res) => res.json(req.call.session.view()));

  r.post('/calls/:callId/events', async (req, res) => {
    const { type, digit } = req.body || {};
    if (!EVENTS.includes(type) || type === 'MISSED_CALL') return res.status(400).json({ error: 'type must be ANSWER, DTMF or HANGUP' });
    if (type === 'DTMF' && (typeof digit !== 'string' || !DIGIT_RE.test(digit))) return res.status(400).json({ error: 'digit must be 0-9, * or #' });
    res.json(await req.call.session.send({ type, digit }));
  });

  return { router: r, calls, close: () => calls.forEach((c) => c.session.dispose()) };
}

export function createIvrWebhookRouter({ env = process.env } = {}) {
  const r = express.Router();
  r.post('/webhook', (_req, res) => {
    if (!env.IVR_PROVIDER_KEY) return res.status(503).json({ error: 'key not set', mode: 'simulator', hint: 'IVR runs in simulator mode at /phone' });
    // Provider integration (missed call -> trigger callback -> DTMF events onto createIvrSession) is out of scope.
    res.status(501).json({ error: 'provider integration not implemented', mode: 'provider' });
  });
  return r;
}
