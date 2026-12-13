// Sahakari Bridge for Windows: entry point of sahakari-bridge.exe (also runs with plain node).
//
//   sahakari-bridge.exe [--config <bridge.json>]          run (what the Windows service does)
//   sahakari-bridge.exe --pair <SKV-XXXX-XXXX> --cloud <https://…> --tier LITE|STANDARD
//        --adapter csv --export-folder <dir> | --adapter sqlview --db-path <file>
//        [--csv-profile standard|gomti] [--out <bridge.json>]  installer: resolve the code, write bridge.json
//   sahakari-bridge.exe --check-config [--config <bridge.json>] exit 0 if the config is usable
//   sahakari-bridge.exe --version
//
// Exit codes: 0 ok · 2 bad config · 3 pairing failed · 4 bad arguments.
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadConfig, validateConfig, sahakariHome, maskToken, ConfigError } from './config.js';
import { resolvePairingCode, PairingError } from './pairing.js';
import { createFileLogger } from './logger.js';
import { createBridgeService } from './runtime.js';
import { startConsole } from './console.js';
import { createOfficeDesk, officeDataDir } from '../office/desk.js';

// esbuild replaces this when building the .exe; with plain node it stays a dev marker.
const VERSION = typeof __SAHAKARI_VERSION__ === 'string' ? __SAHAKARI_VERSION__ : '0.0.0-dev'; // eslint-disable-line no-undef

/** C4: "Push to SocietyLedger (demo of a vendor import)" — only when bridge.json names a local SocietyLedger. */
export function ledgerPush(cfg, fetchImpl = globalThis.fetch) {
  if (!cfg.societyLedgerUrl || !cfg.societyLedgerImportKey) return null;
  return async (entries) => {
    const r = await fetchImpl(`${cfg.societyLedgerUrl}/api/import`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-key': cfg.societyLedgerImportKey }, body: JSON.stringify({ entries }), redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`SocietyLedger refused the import (HTTP ${r.status})`);
    return r.json();
  };
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
    const eq = a.indexOf('=');
    if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] != null && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = true;
  }
  return out;
}

/** Installer step: resolve the pairing code once and write bridge.json (atomic). */
export async function pairAndWrite(args, { fetchImpl = globalThis.fetch, home = sahakariHome() } = {}) {
  const r = await resolvePairingCode({ code: args.pair, cloudUrl: args.cloud, fetchImpl });
  const tier = args.tier || r.tier;
  const cfg = validateConfig({
    cloudWsUrl: r.cloudWsUrl,
    pairingToken: r.pairingToken,
    societyId: r.societyId,
    societyName: r.societyName,
    tier,
    adapter: args.adapter || (tier === 'LITE' ? 'csv' : 'sqlview'),
    exportFolder: args['export-folder'] ? resolve(args['export-folder']) : undefined,
    dbPath: args['db-path'] ? resolve(args['db-path']) : undefined,
    csvProfile: args['csv-profile'],
  });
  const file = resolve(args.out || join(home, 'bridge.json'));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', JSON.stringify(cfg, null, 2));
  renameSync(file + '.tmp', file);
  return { file, cfg, cloudTier: r.tier };
}

export async function main(argv = process.argv.slice(2), { stdout = (s) => process.stdout.write(s + '\n'), stderr = (s) => process.stderr.write(s + '\n') } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    stderr(e.message);
    return 4;
  }
  if (args.version) {
    stdout(VERSION);
    return 0;
  }
  if (args.pair) {
    try {
      const { file, cfg, cloudTier } = await pairAndWrite(args);
      stdout(`paired: society ${cfg.societyId}${cfg.societyName ? ` (${cfg.societyName})` : ''}, ${cfg.tier}, token ${maskToken(cfg.pairingToken)} -> ${file}`);
      if (cloudTier !== cfg.tier) stdout(`note: the cloud lists this society as ${cloudTier}; using ${cfg.tier} as chosen`);
      return 0;
    } catch (e) {
      stderr(e instanceof PairingError || e instanceof ConfigError ? e.message : `pairing failed: ${e.message}`);
      return e instanceof ConfigError ? 2 : 3;
    }
  }
  let config;
  try {
    config = loadConfig({ configPath: typeof args.config === 'string' ? args.config : undefined });
  } catch (e) {
    stderr(e instanceof ConfigError ? `config: ${e.message}` : e.message);
    return 2;
  }
  if (args['check-config']) {
    stdout(`ok: society ${config.societyId}, ${config.tier}, ${config.adapter}, token ${maskToken(config.pairingToken)}`);
    return 0;
  }

  const log = createFileLogger({ logsDir: join(config.home, 'logs') });
  log.redact(config.pairingToken);
  log(`[service] Sahakari Bridge ${VERSION} starting (pid ${process.pid})`);
  const service = createBridgeService({ config, log, version: VERSION });
  service.start();
  const office = createOfficeDesk({ dataDir: officeDataDir(config.home), getAdapter: () => service.officeAdapter(), status: () => service.status(), notifyMember: (r) => service.bridge?.receiptReady(r), pushToLedger: ledgerPush(config) });
  const consoleSrv = startConsole({ service, office, port: config.consolePort, log });
  log(`[office] Office desk on http://127.0.0.1:${config.consolePort}/office (local only)`);
  await new Promise((done) => {
    const stop = () => {
      log('[service] stopping');
      service.stop();
      consoleSrv.close().finally(done);
      setTimeout(done, 3000).unref();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('SIGBREAK', stop); // Windows: Ctrl+Break / service stop
  });
  return 0;
}

// Run when started directly (node bridge/service/main.js) or as the bundled .exe.
const direct = typeof __SAHAKARI_BUNDLE__ !== 'undefined' || (process.argv[1] && /[\\/]bridge[\\/]service[\\/]main\.js$/.test(process.argv[1])); // eslint-disable-line no-undef
if (direct) main().then((code) => process.exit(code));
