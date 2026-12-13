// Local Office desk for development and rehearsal: "Society B's office PC" on this machine.
//
//   npm run build:web && node scripts/office-dev.js          then open http://127.0.0.1:7070/office
//
// Runs the SAME Windows bridge service code (runtime + console + Office desk) against a copy of
// Society B's demo export in data/office-dev/, connected to the local cloud (CLOUD_WS_URL, default
// ws://localhost:8080/bridge, token dev-pair-society-b). Stop the docker bridge-b first, or the two
// bridges replace each other's link. Office staff: Bindu · Clerk 2580, Mercy · Secretary 1470.
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { seedSocietyB } from '../seed/seed.js';
import { validateConfig } from '../bridge/service/config.js';
import { createBridgeService } from '../bridge/service/runtime.js';
import { startConsole } from '../bridge/service/console.js';
import { createOfficeDesk, officeDataDir } from '../bridge/office/desk.js';
import { ledgerPush } from '../bridge/service/main.js';

const home = resolve(process.env.OFFICE_DEV_HOME || 'data/office-dev');
const exportFolder = resolve(process.env.OFFICE_DEV_EXPORT || join(home, 'export'));
mkdirSync(home, { recursive: true });
if (!existsSync(join(exportFolder, 'members.csv'))) seedSocietyB(exportFolder);

const config = {
  ...validateConfig({
    cloudWsUrl: process.env.CLOUD_WS_URL || 'ws://localhost:8080/bridge',
    pairingToken: process.env.PAIRING_TOKEN || 'dev-pair-society-b',
    societyId: 'B',
    societyName: 'Periyar Mahila Co-operative Society',
    tier: 'LITE',
    adapter: 'csv',
    exportFolder,
    consolePort: Number(process.env.CONSOLE_PORT || 7070),
    societyLedgerUrl: process.env.SOCIETYLEDGER_URL || undefined,
    societyLedgerImportKey: process.env.SOCIETYLEDGER_IMPORT_KEY || undefined,
  }),
  home,
  configPath: '(office-dev)',
  pairedBy: 'installer',
};
const log = (m) => console.log(m);
const service = createBridgeService({ config, log, version: 'office-dev' });
service.start();
const office = createOfficeDesk({ dataDir: officeDataDir(home), getAdapter: () => service.officeAdapter(), status: () => service.status(), notifyMember: (r) => service.bridge?.receiptReady(r), pushToLedger: ledgerPush(config) });
startConsole({ service, office, port: config.consolePort, log });
console.log(`[office-dev] Office desk: http://127.0.0.1:${config.consolePort}/office  (export ${exportFolder})`);
