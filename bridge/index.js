// Bridge entrypoint. Same code for both tiers; tier comes from BRIDGE_TIER and the
// data source from BRIDGE_ADAPTER (sqlview = legacy SQL DB, csv = nightly file export).
import { createSqlViewAdapter } from './adapters/sqlView.js';
import { createCsvExportAdapter } from './adapters/csvExport.js';
import { startBridge } from './bridge.js';
import { createSqliteClerk, createCsvClerk } from './clerk.js';
import { seedSocietyA, seedSocietyB, seedSocietyC, seedSocietyD, resetSocietyA } from '../seed/seed.js';

const env = process.env;
const societyId = env.SOCIETY_ID || 'A';
const tier = env.BRIDGE_TIER || 'STANDARD';
const adapterKind = env.BRIDGE_ADAPTER || 'sqlview';
const cloudUrl = env.CLOUD_WS_URL || 'ws://localhost:8080/bridge';
const token = env.PAIRING_TOKEN || `dev-pair-society-${societyId.toLowerCase()}`;
const dbPath = env.LEGACY_DB_PATH || `data/society-${societyId.toLowerCase()}/legacy-${societyId.toLowerCase()}.sqlite`;
const exportDir = env.EXPORT_DIR || `data/society-${societyId.toLowerCase()}/export`;
const copyDir = env.EXPORT_COPY_DIR || `data/society-${societyId.toLowerCase()}/bridge-copy`;
const copyEveryMs = Number(env.EXPORT_COPY_INTERVAL_MS || 15000);
// Vendor column profile for CSV exports ("different vendor, same bridge"): standard | gomti
const csvProfileName = env.CSV_PROFILE || (societyId === 'C' ? 'gomti' : 'standard');
const tag = `[bridge ${societyId}]`;

// Demo only: create the simulated legacy data on first start.
if (env.SEED_IF_MISSING !== '0') {
  if (societyId === 'A' && adapterKind === 'sqlview') {
    const r = seedSocietyA(dbPath, { overwrite: false });
    if (r.created) console.log(`${tag} seeded demo legacy DB at ${r.path}`);
  }
  if (societyId === 'B' && adapterKind === 'csv') {
    const r = seedSocietyB(exportDir, { overwrite: false });
    if (r.created) console.log(`${tag} wrote demo nightly export to ${r.dir}`);
  }
  if (societyId === 'C' && adapterKind === 'csv') {
    const r = seedSocietyC(exportDir, { overwrite: false });
    if (r.created) console.log(`${tag} wrote demo nightly export (Hindi vendor format) to ${r.dir}`);
  }
  if (societyId === 'D' && adapterKind === 'csv') {
    const r = seedSocietyD(exportDir, { overwrite: false });
    if (r.created) console.log(`${tag} wrote demo nightly export (English society) to ${r.dir}`);
  }
}

let adapter;
if (adapterKind === 'sqlview') adapter = createSqlViewAdapter(dbPath);
else if (adapterKind === 'csv') {
  adapter = createCsvExportAdapter({ exportDir, copyDir, refreshMs: copyEveryMs, log: (m) => console.log(`${tag} ${m}`), profile: csvProfileName });
  console.log(`${tag} reading a copy of ${exportDir}/{members,loans}.csv in ${copyDir}, re-copied every ${copyEveryMs / 1000}s`);
} else {
  console.error(`${tag} unknown BRIDGE_ADAPTER "${adapterKind}" (sqlview | csv)`);
  process.exit(1);
}

// Demo only: the "counter clerk" that writes repayments into the legacy store (admin -> edit repayment).
let clerk = null;
if (env.DEMO_CLERK === '1') {
  clerk = adapterKind === 'csv' ? createCsvClerk(exportDir, { profile: csvProfileName }) : createSqliteClerk(dbPath);
  // Public demo "Reset demo": back to the seed (A in place; B and C rewrite the export, then re-copy).
  const reseed = { A: () => resetSocietyA(dbPath), B: () => seedSocietyB(exportDir), C: () => seedSocietyC(exportDir), D: () => seedSocietyD(exportDir) }[societyId];
  if (reseed) clerk.reset = reseed;
  console.log(`${tag} demo clerk enabled (writes repayments to the legacy ${adapterKind === 'csv' ? 'export CSV' : 'database'})`);
}

const bridge = startBridge({ cloudUrl, societyId, token, tier, adapter, clerk });

const shutdown = () => {
  bridge.stop();
  adapter.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
