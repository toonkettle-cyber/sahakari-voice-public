// Nightly copy of the cloud's small data volume (CLOUD_DATA_DIR: pairing token hashes) into
// <CLOUD_DATA_DIR>/backups/<YYYY-MM-DD>/, keeping the last 7. Run by a Coolify Scheduled Task:
//   node scripts/backup-data.mjs
// The cloud keeps no ledgers and no member balances, so this is all there is to back up.
// Copy the backups off the VPS as well (see deploy/coolify/RUNBOOK.md): same disk is not a backup.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

export function backupData({ dataDir, keep = 7, now = new Date() } = {}) {
  if (!dataDir || !existsSync(dataDir)) throw new Error(`CLOUD_DATA_DIR not found: ${dataDir}`);
  const root = join(dataDir, 'backups');
  const day = now.toISOString().slice(0, 10);
  const dest = join(root, day);
  mkdirSync(dest, { recursive: true });
  let files = 0;
  for (const name of readdirSync(dataDir)) {
    if (name === 'backups' || name.endsWith('.tmp')) continue;
    const src = join(dataDir, name);
    cpSync(src, join(dest, name), { recursive: true, force: true });
    if (statSync(src).isFile()) files++;
  }
  const days = readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const removed = days.slice(0, Math.max(0, days.length - keep));
  for (const d of removed) rmSync(join(root, d), { recursive: true, force: true });
  return { dest, files, removed };
}

if (process.argv[1] && basename(process.argv[1]) === 'backup-data.mjs') {
  try {
    const r = backupData({ dataDir: process.env.CLOUD_DATA_DIR });
    console.log(`[backup] ${r.files} file(s) -> ${r.dest}${r.removed.length ? `; removed ${r.removed.join(', ')}` : ''}`);
  } catch (e) {
    console.error(`[backup] failed: ${e.message}`);
    process.exit(1);
  }
}
