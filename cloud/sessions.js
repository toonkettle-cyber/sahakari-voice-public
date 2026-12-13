// App sessions: opaque random token -> { societyId, memberId, phone }. Server-side map only; the
// browser holds the token in an httpOnly, SameSite=Strict cookie and never sees who it belongs to.
// Idle expiry: 30 minutes since the last use. A PIN lock ends every session of that member.
import { randomBytes } from 'node:crypto';

// Short on purpose: one phone often serves the whole family. Override with SESSION_IDLE_MS.
export const SESSION_IDLE_MS = 5 * 60 * 1000;
export const COOKIE = 'sahakari_sid';
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_SESSIONS = 10000;

/**
 * Conversation state for follow-ups. Topic words only: never balances or any answer numbers.
 * misses: questions not understood in a row (M-ASK-05 escalation); any understood question resets it.
 */
export const newConvo = (t = Date.now()) => ({ lastIntent: null, lastTopic: null, turns: 0, startedAt: t, misses: 0 });

export function createSessionStore({ now = () => Date.now(), idleMs = SESSION_IDLE_MS } = {}) {
  const map = new Map(); // token -> { societyId, memberId, phone, lastSeen }

  const sweep = () => {
    const cutoff = now() - idleMs;
    for (const [t, s] of map) if (s.lastSeen <= cutoff) map.delete(t);
  };

  return {
    create({ societyId, memberId, phone }) {
      if (map.size >= MAX_SESSIONS) sweep();
      if (map.size >= MAX_SESSIONS) map.delete(map.keys().next().value); // oldest first
      const token = randomBytes(32).toString('base64url');
      map.set(token, { societyId, memberId, phone, lastSeen: now(), convo: newConvo(now()), prefs: {} }); // prefs: F5 { speechRate }
      return token;
    },
    /** -> { societyId, memberId, phone, convo, prefs } (convo and prefs are the live object, mutate to update) and refreshes the idle timer, or null. */
    get(token) {
      if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
      const s = map.get(token);
      if (!s) return null;
      if (now() - s.lastSeen >= idleMs) {
        map.delete(token);
        return null;
      }
      s.lastSeen = now();
      return { societyId: s.societyId, memberId: s.memberId, phone: s.phone, convo: s.convo, prefs: s.prefs };
    },
    destroy(token) {
      map.delete(token);
    },
    /** End every session of one member (PIN lock, re-enrollment). */
    destroyMember(societyId, memberId) {
      let n = 0;
      for (const [t, s] of map) if (s.societyId === societyId && s.memberId === memberId) n += map.delete(t) ? 1 : 0;
      return n;
    },
    /** Operator "Next judge": end every app session. -> how many ended. */
    destroyAll() {
      const n = map.size;
      map.clear();
      return n;
    },
    sweep,
    get size() {
      return map.size;
    },
  };
}

/** Minimal Cookie header parser (no dependency). */
export function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
