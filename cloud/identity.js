// Member identity: phone_links { societyId, phone, memberId, pinHash, failedAttempts, lockedUntil }.
// Phone number = household key, PIN = member key. A PIN is only ever checked against ONE member
// that was picked first; a member is never identified by PIN alone.
//
// The lock counter is per member and shared by every channel: 3 wrong PINs in the app or on an IVR
// call lock that member in both. Holds names (for the member picker) but never balances.
//
// The cloud never holds full account numbers: a member is shown as her name + "••" and the last 4
// digits of her membership number (acctLast4), e.g. "ലക്ഷ്മി ••1001".
import { scryptSync, scrypt as scryptCb, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { isValidMemberId } from '@sahakari/shared';
import { members as membersA } from '../seed/society-a.js';
import { members as membersB } from '../seed/society-b.js';
import { members as membersC } from '../seed/society-c.js';
import { members as membersD } from '../seed/society-d.js';

const scrypt = promisify(scryptCb);
const KEYLEN = 32;
export const MAX_PIN_FAILURES = 3;
export const LOCK_MS = 15 * 60 * 1000;
export const MAX_MEMBERS_PER_PHONE = 5;
const PIN_RE = /^\d{4}$/;
const PHONE_RE = /^\d{10}$/;

export const isValidPin = (p) => typeof p === 'string' && PIN_RE.test(p);
export const isValidPhone = (p) => typeof p === 'string' && PHONE_RE.test(p);
/**
 * Before a PIN login nobody may learn who belongs to a household: the picker shows only the first
 * letter of the name + "…" + ••last4 of the membership number ("ല… ••1001" / "L… ••1001").
 */
export function maskedLabel(name, memberId) {
  const s = String(name || '').trim();
  let first = s.charAt(0);
  if (typeof Intl !== 'undefined' && Intl.Segmenter) first = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)][0]?.segment || first;
  return `${first}… ••${last4(memberId)}`;
}

export const last4 = (v) => String(v ?? '').replace(/\D/g, '').slice(-4);
/** "••2041" — for phones and account/member numbers on screens, captions and the admin. */
export const mask = (v) => (v ? `••${last4(v)}` : null);

/** "scrypt$<salt hex>$<hash hex>" */
export function hashPin(pin) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pin, salt, KEYLEN).toString('hex')}`;
}

async function pinMatches(pin, pinHash) {
  const [, saltHex, hashHex] = pinHash.split('$');
  const got = await scrypt(pin, Buffer.from(saltHex, 'hex'), KEYLEN);
  return timingSafeEqual(got, Buffer.from(hashHex, 'hex'));
}

export class EnrollError extends Error {}

export function createIdentityStore({ now = () => Date.now(), onLock = () => {}, lockMs = LOCK_MS } = {}) {
  const links = new Map(); // `${societyId}:${memberId}` -> link
  const lockListeners = [onLock];
  const pinQueues = new Map(); // member key -> tail of the PIN checks waiting for that member
  const key = (societyId, memberId) => `${societyId}:${memberId}`;

  /** Clerk action at the office. Pass `pin` (hashed here) or an existing `pinHash`. */
  function link({ societyId, phone, memberId, nameMl, nameEn, pin, pinHash }) {
    if (!isValidMemberId(memberId)) throw new EnrollError('invalid memberId');
    if (!isValidPhone(phone)) throw new EnrollError('invalid phone');
    if (!pinHash) {
      if (!isValidPin(pin)) throw new EnrollError('PIN must be 4 digits');
      pinHash = hashPin(pin);
    }
    const household = membersForPhone(societyId, phone).filter((m) => m.memberId !== memberId);
    if (household.length >= MAX_MEMBERS_PER_PHONE) throw new EnrollError(`a phone can be linked to at most ${MAX_MEMBERS_PER_PHONE} members`);
    if (pin) {
      for (const m of household) {
        if (pinMatchesSync(pin, links.get(key(societyId, m.memberId)).pinHash)) throw new EnrollError('PIN already used by another member on this phone');
      }
    }
    links.set(key(societyId, memberId), { societyId, phone, memberId, nameMl, nameEn, pinHash, failedAttempts: 0, lockedUntil: null });
  }

  /** Members linked to a phone, in enrollment order. Public fields only. */
  function membersForPhone(societyId, phone) {
    const out = [];
    for (const l of links.values()) if (l.societyId === societyId && l.phone === phone) out.push({ memberId: l.memberId, nameMl: l.nameMl, nameEn: l.nameEn, acctLast4: last4(l.memberId) });
    return out;
  }

  function lockState(l) {
    if (l.lockedUntil && l.lockedUntil <= now()) {
      l.lockedUntil = null;
      l.failedAttempts = 0;
    }
    return l.lockedUntil ? { locked: true, lockedUntil: new Date(l.lockedUntil).toISOString() } : { locked: false };
  }

  return {
    /** Public demo reset: clear every PIN lock and failed-attempt counter. */
    unlockAll() {
      for (const l of links.values()) {
        l.lockedUntil = null;
        l.failedAttempts = 0;
      }
    },
    link,
    membersForPhone,
    /** Called with { societyId, memberId, channel } whenever a member gets locked (any channel). */
    addLockListener: (fn) => lockListeners.push(fn),
    /** Society roster for the enrollment form: names, masked numbers, household size. No PINs. */
    roster(societyId) {
      const out = [];
      for (const l of links.values()) {
        if (l.societyId !== societyId) continue;
        out.push({ memberId: l.memberId, nameMl: l.nameMl, nameEn: l.nameEn, acctLast4: last4(l.memberId), phoneMasked: mask(l.phone), householdSize: membersForPhone(societyId, l.phone).length });
      }
      return out;
    },
    hasMember: (societyId, memberId) => links.has(key(societyId, memberId)),
    member(societyId, memberId) {
      const l = links.get(key(societyId, memberId));
      return l ? { memberId: l.memberId, nameMl: l.nameMl, nameEn: l.nameEn, phone: l.phone } : null;
    },
    isLocked(societyId, memberId) {
      const l = links.get(key(societyId, memberId));
      return l ? lockState(l).locked : false;
    },
    /**
     * -> { ok: true } | { ok: false, reason: 'UNKNOWN_MEMBER' | 'BAD_PIN' | 'LOCKED', attemptsLeft?, lockedUntil? }
     * `channel` is only used for the lock event.
     */
    // One PIN check at a time per member: the lock is read and the failure counted inside the
    // same turn, so parallel guesses cannot all slip past the 3-try lock while scrypt runs.
    async checkPin(societyId, memberId, pin, channel) {
      const k = key(societyId, memberId);
      const prev = pinQueues.get(k) || Promise.resolve();
      let release;
      const mine = new Promise((r) => (release = r));
      const tail = prev.then(() => mine);
      pinQueues.set(k, tail);
      await prev;
      try {
        return await checkPinNow(societyId, memberId, pin, channel);
      } finally {
        release();
        if (pinQueues.get(k) === tail) pinQueues.delete(k);
      }
    },
  };

  async function checkPinNow(societyId, memberId, pin, channel) {
      const l = links.get(key(societyId, memberId));
      if (!l) return { ok: false, reason: 'UNKNOWN_MEMBER' };
      const st = lockState(l);
      if (st.locked) return { ok: false, reason: 'LOCKED', lockedUntil: st.lockedUntil };
      if (isValidPin(pin) && (await pinMatches(pin, l.pinHash))) {
        l.failedAttempts = 0;
        return { ok: true };
      }
      l.failedAttempts += 1;
      if (l.failedAttempts >= MAX_PIN_FAILURES) {
        l.lockedUntil = now() + lockMs;
        for (const fn of lockListeners) fn({ societyId, memberId, channel });
        return { ok: false, reason: 'LOCKED', lockedUntil: new Date(l.lockedUntil).toISOString() };
      }
      return { ok: false, reason: 'BAD_PIN', attemptsLeft: MAX_PIN_FAILURES - l.failedAttempts };
  }
}

function pinMatchesSync(pin, pinHash) {
  const [, saltHex, hashHex] = pinHash.split('$');
  return timingSafeEqual(scryptSync(pin, Buffer.from(saltHex, 'hex'), KEYLEN), Buffer.from(hashHex, 'hex'));
}

// Demo enrollment from the seed (the clerk linked each phone at the office and the member set her PIN).
// Hashes are computed once per process; every store gets its own counters.
let demoHashes = null;
function demoRows() {
  if (!demoHashes) {
    demoHashes = [
      ...membersA.map((m) => ({ societyId: 'A', ...m })),
      ...membersB.map((m) => ({ societyId: 'B', ...m })),
      ...membersC.map((m) => ({ societyId: 'C', ...m })),
      ...membersD.map((m) => ({ societyId: 'D', ...m })),
    ].map((m) => ({ societyId: m.societyId, phone: m.phone, memberId: m.memberId, nameMl: m.nameMl, nameEn: m.nameEn, featurePhone: m.featurePhone, pinHash: hashPin(m.demoPin) }));
  }
  return demoHashes;
}

export function demoIdentity(opts) {
  const store = createIdentityStore(opts);
  for (const { featurePhone, ...row } of demoRows()) store.link(row);
  return store;
}

/** Phones offered by the /phone simulator: feature-phone members' numbers + one unregistered number. */
export const UNREGISTERED_DEMO_PHONE = '9000000000';
export function demoSimPhones(tenants) {
  const out = [];
  const seen = new Set();
  for (const r of demoRows()) {
    if (!r.featurePhone || !tenants.get(r.societyId)) continue;
    const id = `${r.societyId}:${r.phone}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const household = demoRows().filter((x) => x.societyId === r.societyId && x.phone === r.phone);
    out.push({
      societyId: r.societyId,
      phone: r.phone,
      namesMl: household.map((x) => x.nameMl),
      namesEn: household.map((x) => x.nameEn),
      shared: household.length > 1,
    });
  }
  const first = tenants.list()[0];
  if (first) out.push({ societyId: first.societyId, phone: UNREGISTERED_DEMO_PHONE, namesMl: [], namesEn: [], shared: false, unregistered: true });
  return out;
}
