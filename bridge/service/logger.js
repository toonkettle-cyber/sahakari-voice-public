// Daily log files for the Windows service: <logsDir>\bridge-YYYYMMDD.log, keeps the last 7 days.
// Every line also goes to stdout (WinSW's own wrapper log). Secrets passed in `redact` (the
// pairing token) are replaced before anything is written, wherever they appear.
import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const day = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

export function createFileLogger({ logsDir, keepDays = 7, now = () => new Date(), echo = (l) => process.stdout.write(l) }) {
  mkdirSync(logsDir, { recursive: true });
  let secrets = [];
  let pruned = null;

  function prune(today) {
    if (pruned === today) return;
    pruned = today;
    const files = readdirSync(logsDir).filter((f) => /^bridge-\d{8}\.log$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keepDays))) rmSync(join(logsDir, f), { force: true });
  }

  const log = (msg) => {
    const t = now();
    let line = `${t.toISOString()} ${msg}`;
    for (const s of secrets) if (s) line = line.split(s).join('[redacted]');
    // plain ASCII for older Windows tools (Notepad / PowerShell 5 read files as ANSI)
    line = line.replace(/[—–]/g, '-').replace(/·/g, '|').replace(/•/g, '*');
    line += '\n';
    try {
      appendFileSync(join(logsDir, `bridge-${day(t)}.log`), line);
      prune(day(t));
    } catch {
      // a full or locked disk must not stop the bridge
    }
    echo(line);
  };
  /** Strings that must never reach a log line (the pairing token). */
  log.redact = (...values) => {
    secrets = values.filter((v) => typeof v === 'string' && v.length >= 4);
  };
  log.dir = logsDir;
  return log;
}
