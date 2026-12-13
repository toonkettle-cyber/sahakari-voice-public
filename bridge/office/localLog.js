// Append-only JSONL logs on the office PC (bridge data dir). Used for the Office desk's activity log
// (S-O6), the day book (S-O8) and "What left the office" (S-O10). Nothing here is ever sent to the cloud.
//
// Rows are only ever appended. The one exception is retention (90 days by default): rows older than
// that are dropped by rewriting the file (tmp + rename), as the cloud's audit purge does.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const LOCAL_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export function createLocalLog(file, { now = () => new Date(), retentionDays = LOCAL_RETENTION_DAYS } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  let lastPurge = 0;

  const readAll = () => {
    if (!existsSync(file)) return [];
    const out = [];
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        // a half-written last line after a power cut: skip it
      }
    }
    return out;
  };

  const log = {
    file,
    append(row) {
      const r = { ts: now().toISOString(), ...row };
      appendFileSync(file, JSON.stringify(r) + '\n');
      if (now().getTime() - lastPurge > DAY_MS / 24) log.purge();
      return r;
    },
    /** All rows, oldest first. */
    all: readAll,
    /** The newest n rows, newest first. */
    latest(n = 50) {
      return readAll().slice(-n).reverse();
    },
    /** Drop rows older than the retention window. Returns how many were removed. */
    purge() {
      lastPurge = now().getTime();
      if (!existsSync(file)) return 0;
      const cutoff = now().getTime() - retentionDays * DAY_MS;
      const rows = readAll();
      const keep = rows.filter((r) => Date.parse(r.ts) >= cutoff);
      if (keep.length === rows.length) return 0;
      writeFileSync(file + '.tmp', keep.map((r) => JSON.stringify(r)).join('\n') + (keep.length ? '\n' : ''));
      renameSync(file + '.tmp', file);
      return rows.length - keep.length;
    },
  };
  return log;
}
