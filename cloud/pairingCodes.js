// Pairing short codes for new bridges (Windows installer / local console).
//
// The admin asks for a code for a society: "SKV-XXXX-XXXX", valid 24 h, single use. Nothing changes
// until a bridge USES the code (POST /api/pair/resolve). Then the cloud issues a brand-new pairing
// token for that society, so the old token stops working: the bridge that held it is replaced.
// The full token is returned exactly once, to that bridge. The cloud keeps only its SHA-256 hash
// (in memory, plus CLOUD_DATA_DIR/pairing-tokens.json when set, so it survives a restart).
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const CODE_TTL_MS = 24 * 60 * 60 * 1000;
const CODE_RE = /^SKV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const MAX_ACTIVE = 50;

const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');
const part = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** Stores rotated token hashes on disk (never tokens). No dataDir = memory only. */
export function createTokenHashFile(dataDir) {
  const file = dataDir ? join(dataDir, 'pairing-tokens.json') : null;
  return {
    load() {
      if (!file || !existsSync(file)) return {};
      try {
        const j = JSON.parse(readFileSync(file, 'utf8'));
        return j && typeof j === 'object' ? j : {};
      } catch {
        return {};
      }
    },
    save(map) {
      if (!file) return;
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify(map, null, 2), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    },
  };
}

/**
 * @param {object} o
 * @param {ReturnType<import('./tenants.js').createTenantStore>} o.tenants  needs setTokenHash()
 */
export function createPairingCodes({ tenants, store = createTokenHashFile(null), now = () => Date.now(), publicBaseUrl = '' }) {
  const codes = new Map(); // code -> { societyId, expiresAt }
  const rotated = store.load(); // societyId -> sha256 hex of the current token
  for (const [id, hex] of Object.entries(rotated)) if (tenants.get(id)) tenants.setTokenHash(id, hex);

  const sweep = () => {
    for (const [c, v] of codes) if (v.expiresAt <= now()) codes.delete(c);
  };

  return {
    /** Admin: a new code for this society. Does not change anything yet. */
    create(societyId) {
      if (!tenants.get(societyId)) return null;
      sweep();
      if (codes.size >= MAX_ACTIVE) throw new Error('too many active pairing codes');
      let code;
      do code = `SKV-${part()}-${part()}`;
      while (codes.has(code));
      const expiresAt = now() + CODE_TTL_MS;
      codes.set(code, { societyId, expiresAt });
      return { code, societyId, expiresAt: new Date(expiresAt).toISOString() };
    },
    /** Bridge: use the code once. Rotates the society's token and returns it (only here, only once). */
    resolve(input) {
      const code = String(input || '').trim().toUpperCase();
      if (!CODE_RE.test(code)) return null;
      sweep();
      const entry = codes.get(code);
      codes.delete(code); // single use, also when it is past its time
      if (!entry || entry.expiresAt <= now()) return null;
      const t = tenants.get(entry.societyId);
      if (!t) return null;
      const pairingToken = randomBytes(32).toString('base64url');
      const hex = sha256hex(pairingToken);
      tenants.setTokenHash(t.societyId, hex);
      rotated[t.societyId] = hex;
      store.save(rotated);
      const base = publicBaseUrl.replace(/\/+$/, '');
      return {
        societyId: t.societyId,
        societyName: t.nameEn,
        tier: t.tier,
        pairingToken,
        ...(base ? { cloudWsUrl: base.replace(/^http/, 'ws') + '/bridge' } : {}),
      };
    },
    activeFor(societyId) {
      sweep();
      return [...codes.values()].filter((v) => v.societyId === societyId).length;
    },
  };
}
