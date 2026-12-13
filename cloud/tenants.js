// Tenants table (in-memory for now). Holds only society metadata and a hash
// of each pairing token; never member ledgers.
import { createHash, timingSafeEqual } from 'node:crypto';
import { TIERS, MODES } from '@sahakari/shared';

/** LITE tenants default to RESILIENT (cloud cache), STANDARD to STRICT (box has its own UPS). */
export const defaultModeFor = (tier) => (tier === 'LITE' ? 'RESILIENT' : 'STRICT');

/** Society languages the answer templates exist for. */
export const LANGS = Object.freeze(['ml', 'hi', 'en']);

const sha256 = (s) => createHash('sha256').update(String(s)).digest();

/** Only plain http(s) URLs are shown as the admin's "Open SocietyLedger" link; anything else is dropped. */
export function cleanLedgerUrl(u) {
  if (!u || typeof u !== 'string') return null;
  try {
    const url = new URL(u.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Digits, spaces, + and - only, 6–20 characters; anything else is dropped. */
export function cleanOfficePhone(p) {
  const s = typeof p === 'string' ? p.trim() : '';
  return /^\+?[0-9][0-9 -]{4,18}[0-9]$/.test(s) ? s : null;
}

export function createTenantStore(list = []) {
  const byId = new Map();

  // lang: the society's language for answers, speech and IVR (ml | hi | en). nameMl is the local-language name.
  // ledgerUrl: optional link to the society's counter software (SocietyLedger demo) for the admin.
  // officePhone: the society office's number (public, C1), offered when Sahakari cannot help (M-ASK-05/06).
  function add({ societyId, nameMl, nameEn, tier, mode = defaultModeFor(tier), pairingToken, lang = 'ml', state = 'Kerala', ledgerUrl = null, officePhone = null }) {
    if (!TIERS.includes(tier)) throw new Error(`bad tier ${tier}`);
    if (!MODES.includes(mode)) throw new Error(`bad mode ${mode}`);
    if (!LANGS.includes(lang)) throw new Error(`bad lang ${lang}`);
    byId.set(societyId, { societyId, nameMl, nameLocal: nameMl, nameEn, tier, mode, lang, state, ledgerUrl: cleanLedgerUrl(ledgerUrl), officePhone: cleanOfficePhone(officePhone), tokenHash: sha256(pairingToken) });
  }
  list.forEach(add);

  return {
    add,
    get(id) {
      const t = byId.get(id);
      if (!t) return null;
      const { tokenHash, ...pub } = t;
      return pub;
    },
    /** Admin toggle. Returns the updated public record, or null for an unknown society. */
    setMode(id, mode) {
      const t = byId.get(id);
      if (!t) return null;
      if (!MODES.includes(mode)) throw new Error(`bad mode ${mode}`);
      t.mode = mode;
      return this.get(id);
    },
    list() {
      return [...byId.keys()].map((id) => this.get(id));
    },
    /** Pairing code used: the society now accepts only the new token (given as its SHA-256 hex). */
    setTokenHash(id, hex) {
      const t = byId.get(id);
      if (!t || !/^[0-9a-f]{64}$/.test(hex)) return false;
      t.tokenHash = Buffer.from(hex, 'hex');
      return true;
    },
    verifyToken(id, token) {
      const t = byId.get(id);
      if (!t || typeof token !== 'string' || !token) return false;
      return timingSafeEqual(t.tokenHash, sha256(token));
    },
  };
}

export function defaultTenants(env = process.env) {
  return createTenantStore([
    {
      societyId: 'A',
      nameMl: 'നിള വനിതാ സഹകരണ സംഘം',
      nameEn: 'Nila Vanitha Co-operative Society',
      tier: 'STANDARD',
      mode: env.SOCIETY_A_MODE || defaultModeFor('STANDARD'),
      pairingToken: env.SOCIETY_A_PAIRING_TOKEN || 'dev-pair-society-a',
      ledgerUrl: env.SOCIETY_A_LEDGER_URL,
      officePhone: env.SOCIETY_A_OFFICE_PHONE || '0480 270 0101', // fictional demo number
    },
    {
      societyId: 'B',
      nameMl: 'പെരിയാർ മഹിളാ സഹകരണ സംഘം',
      nameEn: 'Periyar Mahila Co-operative Society',
      tier: 'LITE', // Bridge runs as a service on the office PC, no hardware
      mode: env.SOCIETY_B_MODE || defaultModeFor('LITE'),
      pairingToken: env.SOCIETY_B_PAIRING_TOKEN || 'dev-pair-society-b',
      ledgerUrl: env.SOCIETY_B_LEDGER_URL,
      officePhone: env.SOCIETY_B_OFFICE_PHONE || '0484 260 0202', // fictional demo number
    },
    {
      societyId: 'C', // fictional society in Uttar Pradesh, Hindi
      nameMl: 'गोमती महिला बचत सहकारी समिति',
      nameEn: 'Gomti Mahila Bachat Sahkari Samiti',
      tier: 'LITE',
      mode: env.SOCIETY_C_MODE || defaultModeFor('LITE'),
      pairingToken: env.SOCIETY_C_PAIRING_TOKEN || 'dev-pair-society-c',
      ledgerUrl: env.SOCIETY_C_LEDGER_URL,
      officePhone: env.SOCIETY_C_OFFICE_PHONE || '0522 240 0303', // fictional demo number
      lang: 'hi',
      state: 'Uttar Pradesh',
    },
    {
      societyId: 'D', // fictional society in Bengaluru, English only
      nameMl: 'Cauvery Women’s Co-operative Credit Society',
      nameEn: 'Cauvery Women’s Co-operative Credit Society',
      tier: 'LITE',
      mode: env.SOCIETY_D_MODE || defaultModeFor('LITE'),
      pairingToken: env.SOCIETY_D_PAIRING_TOKEN || 'dev-pair-society-d',
      ledgerUrl: env.SOCIETY_D_LEDGER_URL,
      officePhone: env.SOCIETY_D_OFFICE_PHONE || '080 2650 0404', // fictional demo number
      lang: 'en',
      state: 'Karnataka',
    },
  ]);
}
