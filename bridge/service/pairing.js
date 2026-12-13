// Pairing short codes: the cloud admin shows "SKV-XXXX-XXXX"; the installer or the local console
// resolves it ONCE against the cloud (POST /api/pair/resolve) and gets the full pairing token.
// Codes use an alphabet without 0/O/1/I so they can be read out over the phone.
import { httpBaseFromWs } from './config.js';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^SKV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

/** "skv 7k2m-q9xd " -> "SKV-7K2M-Q9XD", or null if it is not a pairing code. */
export function normalizeCode(input) {
  const raw = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('SKV') ? raw.slice(3) : raw;
  if (body.length !== 8) return null;
  const code = `SKV-${body.slice(0, 4)}-${body.slice(4)}`;
  return CODE_RE.test(code) ? code : null;
}

/** "https://sahakari.example" or "sahakari.example" -> "https://sahakari.example" (no path). */
export function normalizeCloudUrl(input) {
  let s = String(input ?? '').trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol === 'ws:' || u.protocol === 'wss:') return httpBaseFromWs(u.href);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export class PairingError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * Resolve a pairing code against the cloud. Single use: a second call with the same code fails.
 * @returns {{ societyId, societyName, tier, cloudWsUrl, pairingToken }}
 */
export async function resolvePairingCode({ code, cloudUrl, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  const c = normalizeCode(code);
  if (!c) throw new PairingError('BAD_CODE', 'That is not a pairing code (it looks like SKV-XXXX-XXXX).');
  const base = normalizeCloudUrl(cloudUrl);
  if (!base) throw new PairingError('BAD_CLOUD', 'The cloud address is not valid.');
  let r;
  try {
    r = await fetchImpl(`${base}/api/pair/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c }), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new PairingError('UNREACHABLE', `Could not reach ${new URL(base).host} (${e.name === 'TimeoutError' ? 'timed out' : 'no connection'}).`);
  }
  if (r.status === 404 || r.status === 410) throw new PairingError('CODE_UNKNOWN', 'The cloud does not know this code, or it was already used or has expired. Ask for a new code.');
  if (r.status === 429) throw new PairingError('RATE_LIMITED', 'Too many tries. Wait a minute and try again.');
  if (!r.ok) throw new PairingError('CLOUD_ERROR', `The cloud answered ${r.status}.`);
  const j = await r.json().catch(() => null);
  const wsDefault = base.replace(/^http/, 'ws') + '/bridge';
  const out = {
    societyId: j?.societyId,
    societyName: typeof j?.societyName === 'string' ? j.societyName : '',
    tier: j?.tier,
    cloudWsUrl: typeof j?.cloudWsUrl === 'string' && /^wss?:\/\//.test(j.cloudWsUrl) ? j.cloudWsUrl : wsDefault,
    pairingToken: j?.pairingToken,
  };
  if (typeof out.societyId !== 'string' || typeof out.pairingToken !== 'string' || out.pairingToken.length < 8 || !['LITE', 'STANDARD'].includes(out.tier)) {
    throw new PairingError('CLOUD_ERROR', 'The cloud sent an answer this bridge does not understand.');
  }
  return out;
}
