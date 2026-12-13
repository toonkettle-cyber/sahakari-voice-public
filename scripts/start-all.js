// One container, many processes: the cloud + the three society bridges, for a single-container host.
// docker-compose.yml stays the source of truth for local runs; this mirrors its per-service env.
//
//   node scripts/start-all.js        (PORT from the platform, default 8080)
//
// - starts the cloud, waits for /api/health, then bridge-a, bridge-b and bridge-c
// - bridges connect to ws://127.0.0.1:$PORT/bridge
// - a bridge that crashes is restarted with backoff (1 s, doubling, max 30 s)
// - logs are forwarded with a [cloud] / [a] / [b] / [c] prefix
// - if the cloud dies, everything stops and this exits non-zero so the platform restarts the container
// - every secret comes from env vars; data lives in $DATA_DIR/{a,b,c} (re-seeded if missing)
// - DEMO_SOCIETIES picks the simulated bridges: "true" (default: A, B, C and D), "false" (none: only real
//   bridges connect in), or a list like "A,C,D" (e.g. Society B's real office PC is paired instead)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, accessSync, constants } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const PORT = String(env.PORT || 8080);

function writableDir(d) {
  try {
    mkdirSync(d, { recursive: true });
    accessSync(d, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
const DATA = env.DATA_DIR || (writableDir('/data') ? '/data' : join(ROOT, 'data'));
for (const s of ['a', 'b', 'c', 'd']) mkdirSync(join(DATA, s), { recursive: true }); // three bridges share one filesystem

const CLOUD_WS_URL = `ws://127.0.0.1:${PORT}/bridge`;
const BRIDGE_HEAP_MB = env.BRIDGE_MAX_OLD_SPACE_MB || '96';
const pick = (...keys) => Object.fromEntries(keys.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
const base = { PATH: env.PATH, NODE_ENV: env.NODE_ENV || 'production', NODE_OPTIONS: env.NODE_OPTIONS || '--disable-warning=ExperimentalWarning', TZ: env.TZ };

const cloudEnv = {
  ...base,
  ...pick(
    'CACHE_KEY', 'LLM_API_KEY', 'LLM_PROVIDER', 'SUBQ_API_KEY', 'SARVAM_LLM_MODEL', 'GUARD_TTS', 'IVR_PROVIDER_KEY', 'STT_PROVIDER', 'STT_API_KEY', 'TTS_PROVIDER', 'TTS_API_KEY', 'SARVAM_STT_MODEL', 'SARVAM_TTS_MODEL', 'SARVAM_TTS_SPEAKER', 'DEMO_DECK_URL', 'ADMIN_PASSWORD', 'ADMIN_PASSWORD_HASH',
    'SESSION_IDLE_MS', 'AUDIT_RETENTION_DAYS', 'DEMO_PUBLIC', 'DEMO_TEST', 'SOCIETY_A_MODE', 'SOCIETY_B_MODE', 'SOCIETY_C_MODE', 'SOCIETY_D_MODE',
    'SOCIETY_A_LEDGER_URL', 'SOCIETY_B_LEDGER_URL', 'SOCIETY_C_LEDGER_URL', 'SOCIETY_D_LEDGER_URL', 'ADMIN_CLERK_EDIT', 'PUBLIC_BASE_URL', 'CLOUD_DATA_DIR', 'TRUST_PROXY',
    'DEMO_MODE', 'OPERATOR_PASSWORD_HASH', 'SOCIETY_A_OFFICE_PHONE', 'SOCIETY_B_OFFICE_PHONE', 'SOCIETY_C_OFFICE_PHONE', 'SOCIETY_D_OFFICE_PHONE',
  ),
  PORT,
  HOST: '0.0.0.0',
  SOCIETY_A_PAIRING_TOKEN: env.SOCIETY_A_PAIRING_TOKEN || 'dev-pair-society-a',
  SOCIETY_B_PAIRING_TOKEN: env.SOCIETY_B_PAIRING_TOKEN || 'dev-pair-society-b',
  SOCIETY_C_PAIRING_TOKEN: env.SOCIETY_C_PAIRING_TOKEN || 'dev-pair-society-c',
  SOCIETY_D_PAIRING_TOKEN: env.SOCIETY_D_PAIRING_TOKEN || 'dev-pair-society-d',
};
const bridgeCommon = { ...base, CLOUD_WS_URL, SEED_IF_MISSING: '1', DEMO_CLERK: env.DEMO_CLERK || '1' };

export const SERVICES = [
  { tag: 'cloud', args: ['cloud/server.js'], env: cloudEnv, critical: true },
  {
    tag: 'a',
    args: [`--max-old-space-size=${BRIDGE_HEAP_MB}`, 'bridge/index.js'],
    env: { ...bridgeCommon, SOCIETY_ID: 'A', BRIDGE_TIER: 'STANDARD', BRIDGE_ADAPTER: 'sqlview', LEGACY_DB_PATH: join(DATA, 'a', 'legacy-a.sqlite'), PAIRING_TOKEN: cloudEnv.SOCIETY_A_PAIRING_TOKEN },
  },
  {
    tag: 'b',
    args: [`--max-old-space-size=${BRIDGE_HEAP_MB}`, 'bridge/index.js'],
    env: {
      ...bridgeCommon,
      SOCIETY_ID: 'B',
      BRIDGE_TIER: 'LITE',
      BRIDGE_ADAPTER: 'csv',
      EXPORT_DIR: join(DATA, 'b', 'export'),
      EXPORT_COPY_DIR: join(DATA, 'b', 'bridge-copy'),
      EXPORT_COPY_INTERVAL_MS: env.SOCIETY_B_EXPORT_COPY_INTERVAL_MS || '15000',
      PAIRING_TOKEN: cloudEnv.SOCIETY_B_PAIRING_TOKEN,
    },
  },
  {
    tag: 'c',
    args: [`--max-old-space-size=${BRIDGE_HEAP_MB}`, 'bridge/index.js'],
    env: {
      ...bridgeCommon,
      SOCIETY_ID: 'C',
      BRIDGE_TIER: 'LITE',
      BRIDGE_ADAPTER: 'csv',
      CSV_PROFILE: 'gomti',
      EXPORT_DIR: join(DATA, 'c', 'export'),
      EXPORT_COPY_DIR: join(DATA, 'c', 'bridge-copy'),
      EXPORT_COPY_INTERVAL_MS: env.SOCIETY_C_EXPORT_COPY_INTERVAL_MS || '15000',
      PAIRING_TOKEN: cloudEnv.SOCIETY_C_PAIRING_TOKEN,
    },
  },
  {
    tag: 'd',
    args: [`--max-old-space-size=${BRIDGE_HEAP_MB}`, 'bridge/index.js'],
    env: {
      ...bridgeCommon,
      SOCIETY_ID: 'D',
      BRIDGE_TIER: 'LITE',
      BRIDGE_ADAPTER: 'csv',
      EXPORT_DIR: join(DATA, 'd', 'export'),
      EXPORT_COPY_DIR: join(DATA, 'd', 'bridge-copy'),
      EXPORT_COPY_INTERVAL_MS: env.SOCIETY_D_EXPORT_COPY_INTERVAL_MS || '15000',
      PAIRING_TOKEN: cloudEnv.SOCIETY_D_PAIRING_TOKEN,
    },
  },
];

/** DEMO_SOCIETIES -> which simulated bridges to start: "true"/unset = all, "false"/"none" = none, "A,C" = those. */
export function demoSocieties(value = env.DEMO_SOCIETIES) {
  const v = String(value ?? 'true').trim().toLowerCase();
  if (v === '' || v === 'true' || v === '1' || v === 'all') return ['a', 'b', 'c', 'd'];
  if (v === 'false' || v === '0' || v === 'none') return [];
  return [...new Set(v.split(/[\s,]+/).filter((x) => ['a', 'b', 'c', 'd'].includes(x)))];
}

const procs = new Map(); // tag -> ChildProcess
let stopping = false;

function prefixLines(tag, stream, out) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      out.write(`[${tag}] ${buf.slice(0, i)}\n`);
      buf = buf.slice(i + 1);
    }
  });
  stream.on('end', () => buf && out.write(`[${tag}] ${buf}\n`));
}

function start(svc, backoffMs = 1000) {
  if (stopping) return;
  const child = spawn(process.execPath, svc.args, { cwd: ROOT, env: svc.env, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.set(svc.tag, child);
  prefixLines(svc.tag, child.stdout, process.stdout);
  prefixLines(svc.tag, child.stderr, process.stderr);
  const startedAt = Date.now();
  child.on('exit', (code, signal) => {
    procs.delete(svc.tag);
    if (stopping) return;
    if (svc.critical) {
      console.error(`[start-all] ${svc.tag} exited (${signal || code}); stopping everything so the platform restarts the container`);
      return shutdown(1);
    }
    // a bridge that ran for a while starts over at 1 s; one that keeps crashing backs off to 30 s
    const next = Date.now() - startedAt > 60000 ? 1000 : Math.min(backoffMs * 2, 30000);
    console.error(`[start-all] ${svc.tag} exited (${signal || code}); restarting in ${backoffMs / 1000}s`);
    setTimeout(() => start(svc, next), backoffMs).unref?.();
  });
}

async function waitForCloud(timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

/** RSS in MB from /proc (Linux containers); null elsewhere. */
function rssMb(pid) {
  try {
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch {
    return null;
  }
}

function logMemory() {
  const rows = [['start-all', process.pid], ...[...procs].map(([tag, p]) => [tag, p.pid])].map(([tag, pid]) => [tag, rssMb(pid)]);
  if (rows.some(([, mb]) => mb === null)) return console.log('[start-all] memory: RSS not available on this OS');
  const total = rows.reduce((a, [, mb]) => a + mb, 0);
  console.log(`[start-all] memory RSS: ${rows.map(([t, mb]) => `${t} ${mb} MB`).join(', ')} — total ${total} MB${total > 600 ? ' (over the 600 MB budget: lower BRIDGE_MAX_OLD_SPACE_MB)' : ''}`);
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const p of procs.values()) p.kill('SIGTERM');
  setTimeout(() => process.exit(code), 1500).unref();
  if (!procs.size) process.exit(code);
  let left = procs.size;
  for (const p of procs.values()) p.on('exit', () => --left === 0 && process.exit(code));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));
  const sims = demoSocieties();
  console.log(`[start-all] PORT ${PORT}, data in ${DATA}, simulated bridges: ${sims.length ? sims.join(', ').toUpperCase() : 'none'} -> ${CLOUD_WS_URL}${env.DEMO_PUBLIC === '1' ? ', DEMO_PUBLIC=1' : ''}`);
  start(SERVICES[0]);
  if (!(await waitForCloud())) {
    console.error('[start-all] cloud did not become healthy in 20 s');
    shutdown(1);
  } else {
    for (const svc of SERVICES.slice(1)) if (sims.includes(svc.tag)) start(svc);
    setTimeout(logMemory, 8000).unref();
  }
}
