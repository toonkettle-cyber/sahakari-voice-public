// B9.7 (S-M12a) voice guide: once per member per device. The key holds a hash of the memberId, never
// the id itself. Storage may be blocked (private mode): then the guide simply shows once per visit.
const PREFIX = 'sahakari.guide.';

/** FNV-1a 32-bit, hex: short, stable, not reversible to a readable member id at a glance. */
export function hashId(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const guideKey = (memberId) => PREFIX + hashId(memberId);

const ls = (storage) => {
  try {
    return storage ?? window.localStorage;
  } catch {
    return null;
  }
};

export function needsGuide(memberId, storage) {
  try {
    return ls(storage)?.getItem(guideKey(memberId)) !== 'done';
  } catch {
    return true;
  }
}

export function markGuideDone(memberId, storage) {
  try {
    ls(storage)?.setItem(guideKey(memberId), 'done');
  } catch {
    /* blocked: shown again next visit, never twice in one */
  }
}

/** "Next judge" (prompt G): forget every member's guide on this device. -> how many were cleared. */
export function clearGuides(storage) {
  try {
    const s = ls(storage);
    const keys = [];
    for (let i = 0; i < s.length; i++) if (s.key(i)?.startsWith(PREFIX)) keys.push(s.key(i));
    keys.forEach((k) => s.removeItem(k));
    return keys.length;
  } catch {
    return 0;
  }
}
