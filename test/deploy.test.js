// Part C (Coolify on the VPS): admin password hash, proxy trust, DEMO_SOCIETIES, the data backup,
// and the shape of docker-compose.coolify.yml (no host ports, health check, data volume, required vars).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCloud, passwordHashChecker, adminGuard } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { hashPassword } from '../scripts/hash-password.mjs';
import { backupData } from '../scripts/backup-data.mjs';
import { demoSocieties, SERVICES } from '../scripts/start-all.js';
import { quiet, NO_LIMITS } from './helpers.js';

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-deploy-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
};
const basic = (pw) => `Basic ${Buffer.from(`admin:${pw}`).toString('base64')}`;

describe('ADMIN_PASSWORD_HASH', () => {
  test('hash-password output checks the right password only; no "$" in it', () => {
    const h = hashPassword('correct horse battery', { N: 16384 });
    assert.match(h, /^scrypt:16384:8:1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    assert.ok(!h.includes('$'));
    const check = passwordHashChecker(h);
    assert.equal(check('correct horse battery'), true);
    assert.equal(check('correct horse batterY'), false);
    assert.equal(check(''), false);
    assert.throws(() => hashPassword('short'), /12 characters/);
  });

  test('malformed or weak specs are refused, and the guard will not start with one', () => {
    for (const bad of ['', 'scrypt:1024:8:1:AAAAAAAAAAAAAAAAAAAAAA:' + 'A'.repeat(43), 'sha256:abc', 'scrypt:16384:8:1:short:short', 'scrypt:30000:8:1:AAAAAAAAAAAAAAAAAAAAAA:' + 'A'.repeat(43)]) {
      assert.equal(passwordHashChecker(bad), null, bad);
    }
    assert.throws(() => adminGuard({ passwordHash: 'nonsense' }), /malformed/);
  });

  test('the cloud admin uses the hash: 401 without, 200 with the password; public demo stays open', async (t) => {
    const tenants = () => createTenantStore([{ societyId: 'A', nameMl: 'x', nameEn: 'x', tier: 'STANDARD', pairingToken: 'tok-aaaaaaaa' }]);
    const hash = hashPassword('the admin password 1', { N: 16384 });
    const cloud = createCloud({ tenants: tenants(), log: quiet, cacheKey: 'k', env: { ADMIN_PASSWORD_HASH: hash }, rateLimits: NO_LIMITS });
    const { port } = await cloud.listen(0, '127.0.0.1');
    t.after(() => cloud.close());
    const url = `http://127.0.0.1:${port}/api/admin/state`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { authorization: basic('wrong password here') } })).status, 401);
    assert.equal((await fetch(url, { headers: { authorization: basic('the admin password 1') } })).status, 200);
    // pairing-code creation is an admin route, so it is behind the same password
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/admin/societies/A/pairing-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  });
});

test('TRUST_PROXY=1: rate limits key on X-Forwarded-For, so one client cannot lock out everyone behind the proxy', async (t) => {
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'x', nameEn: 'x', tier: 'STANDARD', pairingToken: 'tok-aaaaaaaa' }]);
  const cloud = createCloud({ tenants, log: quiet, cacheKey: 'k', env: { TRUST_PROXY: '1' }, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  t.after(() => cloud.close());
  const tryCode = (ip) => fetch(`http://127.0.0.1:${port}/api/pair/resolve`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: '{"code":"SKV-AAAA-BBBB"}' });
  for (let i = 0; i < 10; i++) assert.equal((await tryCode('203.0.113.7')).status, 404);
  assert.equal((await tryCode('203.0.113.7')).status, 429); // that client is limited
  assert.equal((await tryCode('198.51.100.9')).status, 404); // another client is not
});

test('DEMO_SOCIETIES: default all, false none, or a list', () => {
  assert.deepEqual(demoSocieties(undefined), ['a', 'b', 'c', 'd']);
  assert.deepEqual(demoSocieties('true'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(demoSocieties(''), ['a', 'b', 'c', 'd']);
  assert.deepEqual(demoSocieties('A,C,D'), ['a', 'c', 'd']);
  assert.deepEqual(demoSocieties('false'), []);
  assert.deepEqual(demoSocieties('none'), []);
  assert.deepEqual(demoSocieties('A,C'), ['a', 'c']);
  assert.deepEqual(demoSocieties(' c , a ,x'), ['c', 'a']);
});

test('backup-data: dated copy of the data volume, 7 kept, backups and tmp files not copied into themselves', (t) => {
  const { dir, cleanup } = tmp();
  t.after(cleanup);
  writeFileSync(join(dir, 'pairing-tokens.json'), '{"B":"ab"}');
  writeFileSync(join(dir, 'pairing-tokens.json.tmp'), 'half');
  for (let d = 1; d <= 9; d++) backupData({ dataDir: dir, now: new Date(Date.UTC(2026, 11, d, 21)) });
  const days = readdirSync(join(dir, 'backups')).sort();
  assert.equal(days.length, 7);
  assert.equal(days[0], '2026-12-03');
  assert.equal(days.at(-1), '2026-12-09');
  assert.deepEqual(readdirSync(join(dir, 'backups', '2026-12-09')), ['pairing-tokens.json']);
  assert.equal(readFileSync(join(dir, 'backups', '2026-12-09', 'pairing-tokens.json'), 'utf8'), '{"B":"ab"}');
  assert.throws(() => backupData({ dataDir: join(dir, 'missing') }), /not found/);
});

test('docker-compose.coolify.yml: no host ports, /healthz check, data volume, secrets required, nothing real in it', () => {
  const y = readFileSync(new URL('../docker-compose.coolify.yml', import.meta.url), 'utf8');
  assert.ok(!/^\s+ports:/m.test(y), 'no host ports: Traefik routes to the container');
  assert.match(y, /expose:\s*\n\s*- "8080"/);
  assert.match(y, /dockerfile: Dockerfile\.cloud/);
  assert.match(y, /http:\/\/127\.0\.0\.1:8080\/healthz/);
  assert.match(y, /sahakari-cloud-data:\/data\/cloud/);
  assert.match(y, /CLOUD_DATA_DIR: \/data\/cloud/);
  assert.match(y, /TRUST_PROXY: "1"/);
  for (const v of ['PUBLIC_BASE_URL', 'CACHE_KEY', 'ADMIN_PASSWORD_HASH', 'SOCIETY_A_PAIRING_TOKEN', 'SOCIETY_B_PAIRING_TOKEN', 'SOCIETY_C_PAIRING_TOKEN']) {
    assert.match(y, new RegExp(`\\$\\{${v}:\\?`), `${v} must be required`);
  }
  assert.ok(!/railway\.app|toonkettle|\d+\.\d+\.\d+\.\d+:/.test(y.replace(/127\.0\.0\.1:8080/g, '')), 'no real hosts or IPs');
  // the image creates /data/cloud owned by node, so the new volume is writable
  assert.match(readFileSync(new URL('../Dockerfile.cloud', import.meta.url), 'utf8'), /mkdir -p [^\n]*\/data\/cloud[^\n]*chown -R node:node \/data/);
  assert.ok(existsSync(new URL('../deploy/coolify/RUNBOOK.md', import.meta.url)));
  const ex = readFileSync(new URL('../deploy/coolify/.env.example', import.meta.url), 'utf8');
  for (const v of ['PUBLIC_BASE_URL', 'CACHE_KEY', 'ADMIN_PASSWORD_HASH', 'DEMO_PUBLIC', 'DEMO_SOCIETIES']) assert.match(ex, new RegExp(`^${v}=`, 'm'));
});

test('D1: start-all forwards every cloud variable of docker-compose.coolify.yml (DEMO_MODE, OPERATOR_PASSWORD_HASH, ...)', () => {
  const y = readFileSync(new URL('../docker-compose.coolify.yml', import.meta.url), 'utf8');
  const src = readFileSync(new URL('../scripts/start-all.js', import.meta.url), 'utf8');
  // start-all itself reads these (or sets them for the cloud / the bridges)
  const own = new Set(['PORT', 'NODE_ENV', 'DEMO_SOCIETIES', 'BRIDGE_MAX_OLD_SPACE_MB', 'SOCIETY_A_PAIRING_TOKEN', 'SOCIETY_B_PAIRING_TOKEN', 'SOCIETY_C_PAIRING_TOKEN']);
  const vars = [...y.matchAll(/^ {6}([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]).filter((v) => !own.has(v));
  assert.ok(vars.includes('DEMO_MODE') && vars.includes('OPERATOR_PASSWORD_HASH'), vars.join(','));
  for (const v of vars) assert.ok(src.includes(`'${v}'`), `start-all must pass ${v} to the cloud`);
  assert.equal(SERVICES[0].tag, 'cloud');
});
