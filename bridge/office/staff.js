// Office desk staff sign-in (O-LOGIN-01, T-07). PINs are stored as scrypt hashes in the bridge's state
// folder (the only folder the Windows service may write). 3 wrong PINs lock that staff member for
// 5 minutes; a session locks after 5 minutes without use. Sessions live in memory only.
//
// Demo: on first start, two fictional staff are created — "Bindu · Clerk" (PIN 2580) and
// "Mercy · Secretary" (PIN 1470) — listed in the README test section. A Secretary can change PINs.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { STAFF_ROLES } from '@sahakari/shared/officeProtocol';

export const MAX_FAILS = 3;
export const LOCK_MS = 5 * 60 * 1000;
export const IDLE_MS = 5 * 60 * 1000;
export const DEMO_STAFF = Object.freeze([
  Object.freeze({ id: 'bindu', name: 'Bindu', role: 'clerk', pin: '2580' }),
  Object.freeze({ id: 'mercy', name: 'Mercy', role: 'secretary', pin: '1470' }),
]);

const PIN_RE = /^\d{4,6}$/;
const hashPin = (pin, salt = randomBytes(16).toString('hex')) => ({ salt, hash: scryptSync(pin, salt, 32).toString('hex') });
const pinMatches = (pin, rec) => {
  const a = scryptSync(String(pin), rec.salt, 32);
  const b = Buffer.from(rec.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};
export const roleLabel = (role) => (role === 'secretary' ? 'Secretary' : 'Clerk');

export function createStaffStore({ file, now = () => Date.now(), seedDemo = true }) {
  let staff = [];
  if (existsSync(file)) staff = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')).staff || [];
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify({ staff }, null, 2));
    renameSync(file + '.tmp', file);
  };
  if (!staff.length && seedDemo) {
    staff = DEMO_STAFF.map(({ id, name, role, pin }) => ({ id, name, role, ...hashPin(pin) }));
    save();
  }
  const fails = new Map(); // id -> { n, lockedUntil }
  const sessions = new Map(); // sid -> { staffId, at }

  const publicStaff = (s) => ({ id: s.id, name: s.name, role: s.role, label: `${s.name} · ${roleLabel(s.role)}` });

  const store = {
    list: () => staff.map(publicStaff),
    /** -> { ok, session?, staff? } | { ok:false, error, left?, lockedUntil? } */
    signIn(id, pin) {
      const s = staff.find((x) => x.id === id);
      if (!s) return { ok: false, error: 'UNKNOWN_STAFF' };
      const f = fails.get(id) || { n: 0, lockedUntil: 0 };
      if (f.lockedUntil > now()) return { ok: false, error: 'LOCKED', lockedUntil: new Date(f.lockedUntil).toISOString() };
      if (!PIN_RE.test(String(pin || '')) || !pinMatches(pin, s)) {
        if (f.lockedUntil && f.lockedUntil <= now()) Object.assign(f, { n: 0, lockedUntil: 0 });
        f.n += 1;
        if (f.n >= MAX_FAILS) {
          f.lockedUntil = now() + LOCK_MS;
          f.n = 0;
          fails.set(id, f);
          return { ok: false, error: 'LOCKED', lockedUntil: new Date(f.lockedUntil).toISOString() };
        }
        fails.set(id, f);
        return { ok: false, error: 'WRONG_PIN', left: MAX_FAILS - f.n };
      }
      fails.delete(id);
      const sid = randomBytes(24).toString('base64url');
      sessions.set(sid, { staffId: id, at: now() });
      return { ok: true, session: sid, staff: publicStaff(s) };
    },
    /** Check a PIN without opening a session (Secretary approval on the day book). */
    verify(id, pin, { role } = {}) {
      const r = store.signIn(id, pin);
      if (!r.ok) return r;
      sessions.delete(r.session);
      if (role && r.staff.role !== role) return { ok: false, error: 'WRONG_ROLE' };
      return { ok: true, staff: r.staff };
    },
    /** -> public staff for a live session (touches it), or null if missing / idle-locked. */
    session(sid) {
      const x = sessions.get(String(sid || ''));
      if (!x) return null;
      if (now() - x.at > IDLE_MS) {
        sessions.delete(sid);
        return null;
      }
      const s = staff.find((y) => y.id === x.staffId);
      if (!s) return null;
      x.at = now();
      return publicStaff(s);
    },
    signOut(sid) {
      sessions.delete(String(sid || ''));
    },
    /** Secretary only (checked by the caller): set a staff member's PIN, or add a new one. */
    setPin({ id, name, role, pin }) {
      if (!PIN_RE.test(String(pin || ''))) throw new Error('PIN must be 4 to 6 digits');
      let s = staff.find((x) => x.id === id);
      if (!s) {
        if (!/^[a-z0-9-]{2,24}$/.test(String(id || '')) || typeof name !== 'string' || !name.trim() || name.length > 40 || !STAFF_ROLES.includes(role)) throw new Error('bad staff details');
        s = { id, name: name.trim(), role };
        staff.push(s);
      }
      Object.assign(s, hashPin(String(pin)));
      fails.delete(id);
      save();
      return publicStaff(s);
    },
  };
  return store;
}
