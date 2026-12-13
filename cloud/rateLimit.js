// Query rate limits, shared by the app and the IVR (one choke point: answerQuery).
//   10 answers/hour per member AND 20/hour per phone (a shared family phone counts all its members).
// In-memory sliding window: each key keeps the timestamps of its queries in the last hour.
export const PER_MEMBER = 10;
export const PER_PHONE = 20;
export const WINDOW_MS = 60 * 60 * 1000;

export function createRateLimiter({ now = () => Date.now(), perMember = PER_MEMBER, perPhone = PER_PHONE, windowMs = WINDOW_MS } = {}) {
  const hits = new Map(); // key -> [ts...]

  const recent = (key) => {
    const cutoff = now() - windowMs;
    const list = (hits.get(key) || []).filter((t) => t > cutoff);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };

  return {
    /**
     * Counts one query if both windows have room. -> { ok: true } | { ok: false, scope: 'member' | 'phone' }
     * A refused query is not counted.
     */
    take({ societyId, memberId, phone }) {
      const mKey = `m:${societyId}:${memberId}`;
      const pKey = phone ? `p:${societyId}:${phone}` : null;
      const m = recent(mKey);
      if (m.length >= perMember) return { ok: false, scope: 'member' };
      const p = pKey ? recent(pKey) : [];
      if (pKey && p.length >= perPhone) return { ok: false, scope: 'phone' };
      const t = now();
      hits.set(mKey, [...m, t]);
      if (pKey) hits.set(pKey, [...p, t]);
      return { ok: true };
    },
    /** Questions left in each window, without counting one (for the answer trace). */
    remaining({ societyId, memberId, phone }) {
      const member = Math.max(0, perMember - recent(`m:${societyId}:${memberId}`).length);
      const ph = phone ? Math.max(0, perPhone - recent(`p:${societyId}:${phone}`).length) : null;
      return { member, phone: ph };
    },
    reset: () => hits.clear(),
  };
}
