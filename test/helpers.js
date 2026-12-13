import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedSocietyA, seedSocietyB, seedSocietyC, seedSocietyD } from '../seed/seed.js';

export function tempSeededDb() {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-test-'));
  const path = join(dir, 'legacy-a.sqlite');
  seedSocietyA(path);
  return { dir, path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Society B: a temp nightly export (originals) + an empty folder for the bridge's copy. */
export function tempSocietyBExport() {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-test-b-'));
  const exportDir = join(dir, 'export');
  const copyDir = join(dir, 'bridge-copy');
  seedSocietyB(exportDir);
  return { dir, exportDir, copyDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Society D: English society, same export format as B. */
export function tempSocietyDExport() {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-test-d-'));
  const exportDir = join(dir, 'export');
  const copyDir = join(dir, 'bridge-copy');
  seedSocietyD(exportDir);
  return { dir, exportDir, copyDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Society C: Hindi-vendor nightly export + an empty folder for the bridge's copy. */
export function tempSocietyCExport() {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-test-c-'));
  const exportDir = join(dir, 'export');
  const copyDir = join(dir, 'bridge-copy');
  seedSocietyC(exportDir);
  return { dir, exportDir, copyDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function waitFor(fn, { timeoutMs = 3000, stepMs = 20 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('waitFor timed out');
}

export const quiet = () => {};

// ---- Member sessions for HTTP tests -------------------------------------------------------------
// /api/ask and /api/query need a logged-in session (cookie). memberPost() logs in as the seeded
// member named in the body (phone + her demo PIN) and sends the request with her cookie.
import { members as seedA } from '../seed/society-a.js';
import { members as seedB } from '../seed/society-b.js';
import { members as seedC } from '../seed/society-c.js';
import { members as seedD } from '../seed/society-d.js';

export const SEED = { A: seedA, B: seedB, C: seedC, D: seedD };
export const seedMember = (societyId, memberId) => (Object.hasOwn(SEED, societyId) ? SEED[societyId] : null)?.find((m) => m.memberId === memberId) || null;
/** Existing tests that ask many times are not about rate limits. */
export const NO_LIMITS = { perMember: Infinity, perPhone: Infinity };

export async function postJson(base, path, body, cookie) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => ({})) };
}

/** Log in through the real endpoints -> "sahakari_sid=..." cookie, or null. */
export async function loginAs(base, societyId, memberId, pin) {
  const m = seedMember(societyId, memberId);
  if (!m) return null;
  const r = await postJson(base, '/api/login/pin', { societyId, phone: m.phone, memberId, pin: pin ?? m.demoPin });
  if (r.status !== 200) return null;
  return r.headers.get('set-cookie').split(';')[0];
}

export function memberClient(getBase) {
  const jar = new Map();
  return async function memberPost(path, body = {}) {
    const base = typeof getBase === 'function' ? getBase() : getBase;
    const key = `${body.societyId}:${body.memberId}`;
    let cookie = jar.get(key);
    if (!cookie) {
      cookie = await loginAs(base, body.societyId, body.memberId);
      if (cookie) jar.set(key, cookie);
    }
    let r = await postJson(base, path, body, cookie);
    if (r.status === 401 && cookie) {
      // session expired (fake clock) -> log in again
      cookie = await loginAs(base, body.societyId, body.memberId);
      if (cookie) jar.set(key, cookie);
      r = await postJson(base, path, body, cookie);
    }
    return r;
  };
}
