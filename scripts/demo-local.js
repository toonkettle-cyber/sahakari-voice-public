// D2: run the whole public demo on this laptop, without Docker (Windows, macOS or Linux, Node 22).
//
//   npm run demo:local                 build web/, then start-all with DEMO_PUBLIC=1 on http://localhost:8080
//   npm run demo:local -- --no-build   skip the web build (web/dist already built)
//
// The cloud and the three simulated society bridges (A, B, C) run as child processes of
// scripts/start-all.js. Data lives in data/demo-local/ (git-ignored; re-seeded if missing; "Reset demo"
// in /admin re-seeds it). No .env and no keys are needed. Nothing here needs the internet: only the
// browser's own speech recognition does, and typing and the /phone keypad work without it.
// localhost counts as a secure origin, so Chrome allows the microphone on http://localhost:8080.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

if (!args.includes('--no-build')) {
  console.log('[demo:local] building the web app (npm run build:web)…');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['run', 'build:web'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    console.error('[demo:local] web build failed');
    process.exit(r.status || 1);
  }
}

const env = {
  ...process.env,
  DEMO_PUBLIC: process.env.DEMO_PUBLIC ?? '1',
  PORT: process.env.PORT || '8080',
  DATA_DIR: process.env.DATA_DIR || join(ROOT, 'data', 'demo-local'),
};

// Another server already on the port would answer start-all's health check and the bridges would
// pair with it, so stop early with a clear message instead.
const free = await new Promise((resolve) => {
  const srv = createServer().once('error', () => resolve(false)).once('listening', () => srv.close(() => resolve(true)));
  srv.listen(Number(env.PORT), '0.0.0.0');
});
if (!free) {
  console.error(`[demo:local] port ${env.PORT} is already in use. Stop the other server (an earlier demo, npm run start:cloud, docker compose) or run with another port, e.g. PORT=8090.`);
  process.exit(1);
}
console.log(`[demo:local] open http://localhost:${env.PORT}/  (admin: /admin, feature phone: /phone)  — Ctrl+C stops everything`);
const child = spawn(process.execPath, [join(ROOT, 'scripts', 'start-all.js')], { cwd: ROOT, env, stdio: 'inherit' });
const stop = () => child.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
