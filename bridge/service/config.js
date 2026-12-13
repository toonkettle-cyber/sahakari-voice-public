// Sahakari Bridge for Windows: configuration.
//
//   C:\ProgramData\Sahakari\bridge.json         written by the installer. ACL: SYSTEM + Administrators
//                                               full, LocalService read. The service never writes it.
//   C:\ProgramData\Sahakari\state\pairing.json  written by the local console's "Re-pair" (the only
//                                               place the LocalService account may write). When present
//                                               it overrides cloudWsUrl / pairingToken / societyId.
//
// The pairing token is a secret: it is never logged and never shown in full (last 4 only).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

export const TIERS = Object.freeze(['STANDARD', 'LITE']);
export const ADAPTERS = Object.freeze(['csv', 'sqlview']);
export const CSV_PROFILES = Object.freeze(['standard', 'gomti']);
export const DEFAULT_CONSOLE_PORT = 7070;

export class ConfigError extends Error {}

/** Base folder: %SAHAKARI_HOME%, else %ProgramData%\Sahakari. */
export function sahakariHome(env = process.env) {
  return resolve(env.SAHAKARI_HOME || join(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData', 'Sahakari'));
}

/** "…abcd" — the only form of the token that is ever displayed. */
export const maskToken = (t) => (typeof t === 'string' && t.length >= 8 ? `••••${t.slice(-4)}` : '••••');

/** ws(s)://host/bridge -> http(s)://host (for /healthz and /api/pair/resolve). */
export function httpBaseFromWs(wsUrl) {
  const u = new URL(wsUrl);
  u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
  u.pathname = '/';
  u.search = '';
  u.hash = '';
  return u.href.replace(/\/$/, '');
}

const isWsUrl = (s) => {
  try {
    return ['ws:', 'wss:'].includes(new URL(s).protocol);
  } catch {
    return false;
  }
};

/** Validate a parsed config object. Throws ConfigError naming the bad field (never its value for the token). */
export function validateConfig(c) {
  const need = (cond, msg) => {
    if (!cond) throw new ConfigError(msg);
  };
  need(c && typeof c === 'object', 'bridge.json must be a JSON object');
  need(isWsUrl(c.cloudWsUrl), 'cloudWsUrl must be a ws:// or wss:// URL');
  need(typeof c.pairingToken === 'string' && c.pairingToken.length >= 8 && c.pairingToken.length <= 512, 'pairingToken is missing or too short');
  need(typeof c.societyId === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(c.societyId), 'societyId is missing or invalid');
  need(TIERS.includes(c.tier), `tier must be ${TIERS.join(' or ')}`);
  need(ADAPTERS.includes(c.adapter), `adapter must be ${ADAPTERS.join(' or ')}`);
  if (c.adapter === 'csv') need(typeof c.exportFolder === 'string' && isAbsolute(c.exportFolder), 'exportFolder must be an absolute folder path');
  if (c.adapter === 'sqlview') need(typeof c.dbPath === 'string' && isAbsolute(c.dbPath), 'dbPath must be an absolute file path');
  if (c.csvProfile != null) need(CSV_PROFILES.includes(c.csvProfile), `csvProfile must be ${CSV_PROFILES.join(' or ')}`);
  if (c.consolePort != null) need(Number.isInteger(c.consolePort) && c.consolePort > 1023 && c.consolePort < 65536, 'consolePort must be 1024-65535');
  if (c.societyName != null) need(typeof c.societyName === 'string' && c.societyName.length <= 200, 'societyName is too long');
  // Optional (C4): the books are SocietyLedger (demo) -> the day book may push to its vendor-import endpoint.
  if (c.societyLedgerUrl != null) need(/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(c.societyLedgerUrl), 'societyLedgerUrl must be http://127.0.0.1:<port>');
  if (c.societyLedgerImportKey != null) need(typeof c.societyLedgerImportKey === 'string' && c.societyLedgerImportKey.length >= 16 && c.societyLedgerImportKey.length <= 200, 'societyLedgerImportKey must be 16-200 characters');
  return {
    cloudWsUrl: c.cloudWsUrl,
    pairingToken: c.pairingToken,
    societyId: c.societyId,
    societyName: c.societyName || '',
    tier: c.tier,
    adapter: c.adapter,
    exportFolder: c.adapter === 'csv' ? c.exportFolder : null,
    dbPath: c.adapter === 'sqlview' ? c.dbPath : null,
    csvProfile: c.csvProfile || 'standard',
    consolePort: c.consolePort || DEFAULT_CONSOLE_PORT,
    societyLedgerUrl: c.societyLedgerUrl || null,
    societyLedgerImportKey: c.societyLedgerImportKey || null,
  };
}

const readJson = (file) => {
  let text;
  try {
    text = readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); // Notepad / PowerShell may add a BOM
  } catch (e) {
    throw new ConfigError(`cannot read ${file}: ${e.code || e.message}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ConfigError(`${file} is not valid JSON`);
  }
};

export const pairingStatePath = (home) => join(home, 'state', 'pairing.json');

/** bridge.json, then the console's re-pair override on top. */
export function loadConfig({ configPath, home = sahakariHome() } = {}) {
  const file = resolve(configPath || join(home, 'bridge.json'));
  const base = readJson(file);
  const overrideFile = pairingStatePath(home);
  let pairedBy = 'installer';
  if (existsSync(overrideFile)) {
    const o = readJson(overrideFile);
    for (const k of ['cloudWsUrl', 'pairingToken', 'societyId', 'societyName', 'tier']) if (o[k] != null) base[k] = o[k];
    pairedBy = 'console';
  }
  return { ...validateConfig(base), configPath: file, home, pairedBy };
}

/** Console re-pair: write the override atomically (tmp + rename). */
export function savePairing(home, { cloudWsUrl, pairingToken, societyId, societyName, tier }) {
  const file = pairingStatePath(home);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify({ cloudWsUrl, pairingToken, societyId, societyName, tier, pairedAt: new Date().toISOString() }, null, 2));
  renameSync(tmp, file);
  return file;
}
