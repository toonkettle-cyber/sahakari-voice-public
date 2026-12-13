// Minimal cloud cache for RESILIENT tenants.
// Holds ONLY savings, loanOutstanding, nextDue (+ asOf) per member — never names, phones,
// transactions or ledgers. Each entry is encrypted at rest with AES-256-GCM; the society id and
// member id are bound in as associated data, so an entry cannot be moved to another member.
// Entries expire 24h after the data's asOf (not after the write), checked against an injectable clock.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { CACHE_FIELDS, isValidMemberId } from '@sahakari/shared';

export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
export const DEV_CACHE_KEY = 'dev-only-cache-key-change-me';

const deriveKey = (secret) => createHash('sha256').update(String(secret)).digest(); // 32 bytes

export function createCloudCache({ key = DEV_CACHE_KEY, ttlMs = DEFAULT_TTL_MS, now = () => Date.now() } = {}) {
  const k = deriveKey(key);
  const store = new Map(); // `${societyId}:${memberId}` -> { iv, tag, ct, expiresAt }
  const id = (societyId, memberId) => `${societyId}:${memberId}`;

  function encrypt(aad, obj) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', k, iv);
    c.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return { iv, tag: c.getAuthTag(), ct };
  }
  function decrypt(aad, e) {
    const d = createDecipheriv('aes-256-gcm', k, e.iv);
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(e.tag);
    return JSON.parse(Buffer.concat([d.update(e.ct), d.final()]).toString('utf8'));
  }

  return {
    ttlMs,
    /** Store the minimal fields of one member. Returns false if invalid or already expired. */
    put(societyId, memberId, data) {
      if (!isValidMemberId(memberId) || typeof societyId !== 'string') return false;
      const asOfMs = Date.parse(data?.asOf);
      if (Number.isNaN(asOfMs)) return false;
      const expiresAt = asOfMs + ttlMs;
      if (expiresAt <= now()) return false;
      const clean = { asOf: new Date(asOfMs).toISOString() };
      for (const f of CACHE_FIELDS) clean[f] = data[f] ?? null;
      if (!Number.isInteger(clean.savings) || !Number.isInteger(clean.loanOutstanding)) return false;
      if (clean.nextDue !== null && !/^\d{4}-\d{2}-\d{2}$/.test(clean.nextDue)) return false;
      const key = id(societyId, memberId);
      const prev = store.get(key);
      // never let an older figure overwrite a newer one
      if (prev && prev.asOfMs > asOfMs) return false;
      store.set(key, { ...encrypt(key, clean), expiresAt, asOfMs });
      return true;
    },
    /** -> { savings, loanOutstanding, nextDue, asOf } | null (missing, expired or tampered) */
    get(societyId, memberId) {
      const key = id(societyId, memberId);
      const e = store.get(key);
      if (!e) return null;
      if (e.expiresAt <= now()) {
        store.delete(key);
        return null;
      }
      try {
        return decrypt(key, e);
      } catch {
        store.delete(key);
        return null;
      }
    },
    count(societyId) {
      let n = 0;
      const t = now();
      for (const [key, e] of store) if (key.startsWith(societyId + ':') && e.expiresAt > t) n++;
      return n;
    },
    purgeSociety(societyId) {
      let n = 0;
      for (const key of [...store.keys()]) if (key.startsWith(societyId + ':')) n += store.delete(key) ? 1 : 0;
      return n;
    },
    sweep() {
      const t = now();
      for (const [key, e] of store) if (e.expiresAt <= t) store.delete(key);
    },
    /** For tests: the raw encrypted entries. */
    _raw: store,
  };
}
