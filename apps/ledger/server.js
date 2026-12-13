// SocietyLedger (DEMO) entrypoint.
//
//   node apps/ledger/server.js [--mode=sql|csv] [--society=A|B|C] [--port=7171] [--host=127.0.0.1]
//
// Settings come from env (LEDGER_*), and the flags above override them, so the same command works
// in Docker, in npm scripts on Windows (no inline env vars) and later as a Windows program.
import { resolve } from 'node:path';
import { seedSocietyA, seedSocietyB, seedSocietyC } from '@sahakari/seed/seed.js';
import { society as socA } from '@sahakari/seed/society-a.js';
import { society as socB } from '@sahakari/seed/society-b.js';
import { society as socC } from '@sahakari/seed/society-c.js';
import { csvProfile } from '@sahakari/bridge/adapters/csvProfiles.js';
import { openLedgerStore } from './store.js';
import { createCsvSync } from './csvSync.js';
import { createLedgerApp } from './app.js';

const SOCIETIES = { A: socA, B: socB, C: socC };
const SEED_EXPORT = { B: seedSocietyB, C: seedSocietyC };

export function ledgerConfig(env = process.env, argv = process.argv.slice(2)) {
  const flag = Object.fromEntries(argv.map((a) => /^--([a-z-]+)=(.*)$/.exec(a)).filter(Boolean).map(([, k, v]) => [k, v]));
  const mode = flag.mode || env.LEDGER_MODE || 'csv';
  if (!['sql', 'csv'].includes(mode)) throw new Error(`LEDGER_MODE must be sql or csv (got "${mode}")`);
  const societyId = (flag.society || env.LEDGER_SOCIETY || (mode === 'sql' ? 'A' : 'B')).toUpperCase();
  if (!SOCIETIES[societyId]) throw new Error(`LEDGER_SOCIETY must be A, B or C (got "${societyId}")`);
  const s = societyId.toLowerCase();
  const profile = flag['csv-profile'] || env.LEDGER_CSV_PROFILE || (societyId === 'C' ? 'gomti' : 'standard');
  csvProfile(profile); // throws on an unknown profile
  return {
    mode,
    societyId,
    society: SOCIETIES[societyId],
    dbPath: resolve(flag.db || env.LEDGER_DB_PATH || (mode === 'sql' ? `data/society-${s}/legacy-${s}.sqlite` : `data/society-${s}/ledger/ledger-${s}.sqlite`)),
    exportDir: resolve(flag['export-dir'] || env.LEDGER_EXPORT_DIR || `data/society-${s}/export`),
    exportOnEntry: (flag['export-on-entry'] ?? env.LEDGER_EXPORT_ON_ENTRY ?? 'true') !== 'false',
    profile,
    port: Number(flag.port || env.LEDGER_PORT || 7171),
    host: flag.host || env.LEDGER_HOST || '127.0.0.1',
    allowedHosts: String(env.LEDGER_ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean),
    seedIfMissing: env.SEED_IF_MISSING !== '0',
    importKey: flag['import-key'] || env.LEDGER_IMPORT_KEY || null, // demo vendor import (Office desk day book)
  };
}

export function startLedger(cfg, { log = (m) => console.log(`[ledger ${cfg.societyId}] ${m}`) } = {}) {
  if (cfg.mode === 'sql' && cfg.seedIfMissing && cfg.societyId === 'A') {
    const r = seedSocietyA(cfg.dbPath, { overwrite: false });
    if (r.created) log(`seeded demo legacy DB at ${r.path}`);
  }
  const store = openLedgerStore({ dbPath: cfg.dbPath, loanNarration: cfg.mode === 'csv' ? csvProfile(cfg.profile).counterNarration : 'EMI RECEIVED (COUNTER)' });
  if (cfg.mode === 'sql' && store.memberCount() === 0) throw new Error(`no members in ${cfg.dbPath} (sql mode needs the society's legacy DB)`);
  let sync = null;
  if (cfg.mode === 'csv') {
    sync = createCsvSync({ store, exportDir: cfg.exportDir, profile: cfg.profile, seedExport: cfg.seedIfMissing ? SEED_EXPORT[cfg.societyId] : null, log });
    sync.init();
  }
  const app = createLedgerApp({ store, sync, society: cfg.society, mode: cfg.mode, exportOnEntry: cfg.exportOnEntry, allowedHosts: cfg.allowedHosts, importKey: cfg.importKey, log });
  const server = app.listen(cfg.port, cfg.host, () => {
    log(`SocietyLedger (DEMO) on http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${server.address().port} | ${cfg.mode} mode | ${cfg.mode === 'sql' ? cfg.dbPath : `export ${cfg.exportDir} (${cfg.profile})`}`);
  });
  return {
    app,
    store,
    sync,
    server,
    close: () =>
      new Promise((done) => {
        server.close(() => {
          store.close();
          done();
        });
        server.closeAllConnections?.();
      }),
  };
}

// CLI: `node apps/ledger/server.js`, or the bundled societyledger.exe (Windows service).
import { fileURLToPath } from 'node:url';
const bundled = typeof __SAHAKARI_BUNDLE__ !== 'undefined'; // eslint-disable-line no-undef
if (bundled || (process.argv[1] && import.meta.url && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  if (process.argv.includes('--version')) {
    console.log(typeof __SAHAKARI_VERSION__ === 'string' ? __SAHAKARI_VERSION__ : '0.0.0-dev'); // eslint-disable-line no-undef
    process.exit(0);
  }
  const running = startLedger(ledgerConfig());
  const stop = () => running.close().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('SIGBREAK', stop); // Windows service stop (WinSW sends Ctrl+C / Ctrl+Break)
}
