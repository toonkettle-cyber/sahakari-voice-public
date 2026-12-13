// Sahakari Bridge for Windows (bridge/service) and the cloud's pairing codes:
// bridge.json loading, the local console (127.0.0.1 only, local-only re-pair, masked token),
// log redaction, pairing codes (single use, expiry, unknown rejected), and the full installer path:
// admin code -> --pair writes bridge.json -> service connects -> the old bridge is locked out.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { loadConfig, validateConfig, maskToken, httpBaseFromWs, ConfigError, pairingStatePath } from '../bridge/service/config.js';
import { normalizeCode, normalizeCloudUrl } from '../bridge/service/pairing.js';
import { createFileLogger } from '../bridge/service/logger.js';
import { createBridgeService } from '../bridge/service/runtime.js';
import { startConsole } from '../bridge/service/console.js';
import { pairAndWrite, parseArgs, main } from '../bridge/service/main.js';
import { createPairingCodes, createTokenHashFile } from '../cloud/pairingCodes.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createCloud } from '../cloud/app.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { seedSocietyB } from '../seed/seed.js';
import { waitFor, quiet, NO_LIMITS } from './helpers.js';

const TOKEN = 'tok-secret-1234567890-abcd';
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-svc-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
};
const baseCfg = (dir, over = {}) => ({ cloudWsUrl: 'ws://127.0.0.1:9/bridge', pairingToken: TOKEN, societyId: 'B', societyName: 'Periyar', tier: 'LITE', adapter: 'csv', exportFolder: join(dir, 'export'), ...over });
const silentLog = () => {
  const lines = [];
  const log = (m) => lines.push(m);
  log.lines = lines;
  return log;
};

/** Raw HTTP so we can set any Host / Origin header. */
function raw(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => done({ status: res.statusCode, body: data }));
    });
    req.on('error', fail);
    if (body) req.write(body);
    req.end();
  });
}

describe('bridge.json', () => {
  test('loads, validates and applies the console re-pair override', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    writeFileSync(join(dir, 'bridge.json'), '\uFEFF' + JSON.stringify(baseCfg(dir))); // BOM from Notepad
    const c = loadConfig({ home: dir });
    assert.equal(c.societyId, 'B');
    assert.equal(c.consolePort, 7070);
    assert.equal(c.csvProfile, 'standard');
    assert.equal(c.pairedBy, 'installer');
    mkdirSync(join(dir, 'state'));
    writeFileSync(pairingStatePath(dir), JSON.stringify({ pairingToken: 'new-token-abcdefgh', societyId: 'D', cloudWsUrl: 'wss://x.example/bridge' }));
    const c2 = loadConfig({ home: dir });
    assert.equal(c2.societyId, 'D');
    assert.equal(c2.pairingToken, 'new-token-abcdefgh');
    assert.equal(c2.pairedBy, 'console');
  });

  test('rejects bad configs with a message that never contains the token', () => {
    const bad = [
      { cloudWsUrl: 'http://x/bridge' },
      { pairingToken: 'short' },
      { tier: 'MEDIUM' },
      { adapter: 'odbc' },
      { exportFolder: 'relative\\path' },
      { societyId: '../etc' },
      { consolePort: 80 },
    ];
    for (const over of bad) {
      assert.throws(() => validateConfig(baseCfg('C:\\x', over)), (e) => e instanceof ConfigError && !e.message.includes(TOKEN), JSON.stringify(over));
    }
  });

  test('helpers: masked token, http base, code and URL normalising', () => {
    assert.equal(maskToken(TOKEN), '••••abcd');
    assert.equal(maskToken('abc'), '••••');
    assert.equal(httpBaseFromWs('wss://sahakari.example/bridge'), 'https://sahakari.example');
    assert.equal(httpBaseFromWs('ws://localhost:8080/bridge'), 'http://localhost:8080');
    assert.equal(normalizeCode(' skv 7k2m-q9xd '), 'SKV-7K2M-Q9XD');
    assert.equal(normalizeCode('7K2MQ9XD'), 'SKV-7K2M-Q9XD');
    assert.equal(normalizeCode('SKV-0O1I-AAAA'), null); // ambiguous letters are not in the alphabet
    assert.equal(normalizeCode('SKV-AAAA'), null);
    assert.equal(normalizeCloudUrl('sahakari.example'), 'https://sahakari.example');
    assert.equal(normalizeCloudUrl('wss://sahakari.example/bridge'), 'https://sahakari.example');
    assert.equal(normalizeCloudUrl('javascript:alert(1)'), null);
    assert.deepEqual(parseArgs(['--pair', 'SKV-AAAA-BBBB', '--tier=LITE', '--version']), { pair: 'SKV-AAAA-BBBB', tier: 'LITE', version: true });
  });
});

describe('log files', () => {
  test('daily files, 7 kept, the token is redacted wherever it appears', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    let day = Date.parse('2026-12-01T10:00:00Z');
    const log = createFileLogger({ logsDir: dir, now: () => new Date(day), echo: () => {} });
    log.redact(TOKEN);
    for (let i = 0; i < 10; i++) {
      log(`hello ${i} token=${TOKEN} ws://x?t=${TOKEN}`);
      day += 24 * 3600 * 1000;
    }
    const files = readdirSync(dir).sort();
    assert.equal(files.length, 7);
    assert.equal(files.at(-1), 'bridge-20261210.log');
    const text = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('');
    assert.ok(!text.includes(TOKEN));
    assert.match(text, /token=\[redacted\]/);
    log('power OFF — snapshot · token ••abcd');
    const last = readFileSync(join(dir, readdirSync(dir).sort().at(-1)), 'utf8').trim().split('\n').at(-1);
    assert.match(last, /power OFF - snapshot \| token \*\*abcd$/);
  });
});

describe('local console', () => {
  async function setup(t, { fetchImpl } = {}) {
    const { dir, cleanup } = tmp();
    seedSocietyB(join(dir, 'export'));
    writeFileSync(join(dir, 'bridge.json'), JSON.stringify(baseCfg(dir)));
    const log = silentLog();
    const service = createBridgeService({ config: loadConfig({ home: dir }), log, version: '9.9.9', bridgeOpts: { minBackoffMs: 50, maxBackoffMs: 100 } });
    service.start();
    const c = startConsole({ service, port: 0, log, fetchImpl });
    await new Promise((r) => (c.server.listening ? r() : c.server.once('listening', r)));
    const port = c.server.address().port;
    t.after(async () => {
      service.stop();
      await c.close();
      cleanup();
    });
    const page = await raw(port, { headers: { host: `127.0.0.1:${port}` } });
    const consoleToken = /name="console-token" content="([^"]+)"/.exec(page.body)[1];
    const post = (path, body, headers = {}) =>
      raw(port, { method: 'POST', path, body: JSON.stringify(body), headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', 'x-console-token': consoleToken, origin: `http://127.0.0.1:${port}`, ...headers } });
    return { dir, port, page, post, service, log };
  }

  test('binds to 127.0.0.1 only, and refuses any other host', async (t) => {
    const { port } = await setup(t);
    assert.throws(() => startConsole({ service: {}, host: '0.0.0.0' }), /127\.0\.0\.1 only/);
    assert.equal((await raw(port, { path: '/api/status', headers: { host: 'evil.example' } })).status, 403);
    assert.equal((await raw(port, { path: '/api/status', headers: { host: `localhost:${port}` } })).status, 200);
  });

  test('status shows society, tier, members, export files; token only as last 4', async (t) => {
    const { port, page } = await setup(t);
    const s = JSON.parse((await raw(port, { path: '/api/status', headers: { host: `127.0.0.1:${port}` } })).body);
    assert.equal(s.societyId, 'B');
    assert.equal(s.tier, 'LITE');
    assert.equal(s.members, 10);
    assert.equal(s.token, '••••abcd');
    assert.equal(s.version, '9.9.9');
    assert.deepEqual(s.exportFiles.map((f) => f.name), ['members.csv', 'loans.csv']);
    assert.ok(s.exportFiles.every((f) => f.modifiedAt));
    assert.ok(['reconnecting', 'connected'].includes(s.state));
    for (const body of [JSON.stringify(s), page.body]) assert.ok(!body.includes(TOKEN));
    assert.match(page.body, /സഹകാരി ബ്രിഡ്ജ്/);
  });

  test('re-pair rejects requests from other pages: no token, wrong origin, form post', async (t) => {
    const { post, port } = await setup(t);
    assert.equal((await post('/api/repair/start', { code: 'SKV-AAAA-BBBB' }, { 'x-console-token': 'nope' })).status, 403);
    assert.equal((await post('/api/repair/start', { code: 'SKV-AAAA-BBBB' }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await post('/api/repair/start', { code: 'SKV-AAAA-BBBB' }, { 'content-type': 'text/plain' })).status, 403);
    assert.equal((await post('/api/repair/start', { code: 'SKV-AAAA-BBBB' }, { host: 'evil.example' })).status, 403);
    assert.equal((await raw(port, { method: 'POST', path: '/api/repair/confirm', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' }, body: '{}' })).status, 403);
  });

  test('re-pair needs the confirmation step; the code is used only on confirm', async (t) => {
    let calls = 0;
    const fetchImpl = async (url, init) => {
      calls++;
      assert.equal(url, 'https://cloud.example/api/pair/resolve');
      assert.deepEqual(JSON.parse(init.body), { code: 'SKV-AAAA-BBBB' });
      return new Response(JSON.stringify({ societyId: 'D', societyName: 'Demo', tier: 'LITE', pairingToken: 'brand-new-token-wxyz', cloudWsUrl: 'ws://127.0.0.1:9/bridge' }), { status: 200 });
    };
    const { post, dir, service, log } = await setup(t, { fetchImpl });
    const s1 = JSON.parse((await post('/api/repair/start', { code: 'skv-aaaa-bbbb', cloudUrl: 'cloud.example' })).body);
    assert.equal(s1.code, 'SKV-AAAA-BBBB');
    assert.equal(s1.cloudHost, 'cloud.example');
    assert.equal(calls, 0); // nothing used up before the click
    assert.equal((await post('/api/repair/confirm', { confirmId: 'made-up' })).status, 400);
    const r = await post('/api/repair/confirm', { confirmId: s1.confirmId });
    assert.equal(r.status, 200);
    assert.ok(!r.body.includes('brand-new-token-wxyz'));
    assert.equal(calls, 1);
    assert.equal(service.config.societyId, 'D');
    assert.equal(JSON.parse(readFileSync(pairingStatePath(dir), 'utf8')).pairingToken, 'brand-new-token-wxyz');
    assert.equal((await post('/api/repair/confirm', { confirmId: s1.confirmId })).status, 400); // one click, one use
    assert.ok(log.lines.every((l) => !l.includes('brand-new-token-wxyz') && !l.includes(TOKEN)));
  });

  test('a bad code is refused before anything is sent', async (t) => {
    const { post } = await setup(t, { fetchImpl: () => assert.fail('must not call the cloud') });
    const r = await post('/api/repair/start', { code: 'hello' });
    assert.equal(r.status, 400);
    assert.match(r.body, /SKV-XXXX-XXXX/);
  });

  test('waits (does not crash) while the export folder is empty, then starts when files appear', async (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    writeFileSync(join(dir, 'bridge.json'), JSON.stringify(baseCfg(dir)));
    const service = createBridgeService({ config: loadConfig({ home: dir }), log: silentLog(), dataRetryMs: 30, bridgeOpts: { minBackoffMs: 50, maxBackoffMs: 100 } });
    t.after(() => service.stop());
    service.start();
    assert.equal(service.status().state, 'waiting');
    assert.match(service.status().problem, /waiting for members\.csv/);
    seedSocietyB(join(dir, 'export'));
    await waitFor(() => service.status().state !== 'waiting', { timeoutMs: 2000 });
    assert.equal(service.status().members, 10);
  });
});

describe('cloud pairing codes', () => {
  const tenants = () => createTenantStore([{ societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: 'old-token-123456' }]);

  test('single use; rotates the token; the old token stops working', () => {
    const T = tenants();
    const p = createPairingCodes({ tenants: T });
    const { code } = p.create('B');
    assert.match(code, /^SKV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.ok(T.verifyToken('B', 'old-token-123456')); // nothing changes when a code is only created
    const r = p.resolve(code.toLowerCase());
    assert.equal(r.societyId, 'B');
    assert.equal(r.tier, 'LITE');
    assert.ok(T.verifyToken('B', r.pairingToken));
    assert.ok(!T.verifyToken('B', 'old-token-123456'));
    assert.equal(p.resolve(code), null); // used
  });

  test('expires after 24 h; unknown and malformed codes are rejected; unknown society gets no code', () => {
    let now = 0;
    const p = createPairingCodes({ tenants: tenants(), now: () => now });
    const { code } = p.create('B');
    now += 24 * 3600 * 1000 + 1;
    assert.equal(p.resolve(code), null);
    assert.equal(p.resolve('SKV-AAAA-BBBB'), null);
    assert.equal(p.resolve("SKV-AAAA-BBBB' OR 1=1"), null);
    assert.equal(p.resolve(undefined), null);
    assert.equal(p.create('Z'), null);
  });

  test('the rotated token hash (never the token) survives a restart via CLOUD_DATA_DIR', (t) => {
    const { dir, cleanup } = tmp();
    t.after(cleanup);
    const p = createPairingCodes({ tenants: tenants(), store: createTokenHashFile(dir), publicBaseUrl: 'https://sahakari.example' });
    const r = p.resolve(p.create('B').code);
    assert.equal(r.cloudWsUrl, 'wss://sahakari.example/bridge');
    assert.ok(!readFileSync(join(dir, 'pairing-tokens.json'), 'utf8').includes(r.pairingToken));
    const T2 = tenants();
    createPairingCodes({ tenants: T2, store: createTokenHashFile(dir) });
    assert.ok(T2.verifyToken('B', r.pairingToken));
    assert.ok(!T2.verifyToken('B', 'old-token-123456'));
  });
});

test('installer path end to end: admin code -> --pair writes bridge.json -> service online -> old bridge locked out', async (t) => {
  const { dir, cleanup } = tmp();
  const tenants = createTenantStore([{ societyId: 'B', nameMl: 'പെരിയാർ', nameEn: 'Periyar', tier: 'LITE', pairingToken: 'old-token-123456' }]);
  const cloud = createCloud({ tenants, log: quiet, cacheKey: 'test-key', env: {}, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  // the simulated bridge that runs today with the old token
  const exp = join(dir, 'export');
  seedSocietyB(exp);
  const oldAdapter = createCsvExportAdapter({ exportDir: exp, copyDir: join(dir, 'old-copy'), refreshMs: 0, log: quiet });
  const oldBridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'B', token: 'old-token-123456', tier: 'LITE', adapter: oldAdapter, log: quiet, minBackoffMs: 30, maxBackoffMs: 60 });
  let service;
  t.after(async () => {
    service?.stop();
    oldBridge.stop();
    oldAdapter.close();
    await cloud.close();
    cleanup();
  });
  await waitFor(() => cloud.hub.isOnline('B'));

  const code = (await (await fetch(`${base}/api/admin/societies/B/pairing-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()).code;
  const out = [];
  const rc = await main(['--pair', code, '--cloud', base, '--tier', 'LITE', '--adapter', 'csv', '--export-folder', exp, '--out', join(dir, 'bridge.json')], { stdout: (s) => out.push(s), stderr: (s) => out.push(s) });
  assert.equal(rc, 0, out.join('\n'));
  assert.ok(!out.join('\n').includes(JSON.parse(readFileSync(join(dir, 'bridge.json'), 'utf8')).pairingToken));
  // the same code cannot be used twice (exit 3 = pairing failed)
  assert.equal(await main(['--pair', code, '--cloud', base, '--export-folder', exp, '--out', join(dir, 'b2.json')], { stdout: () => {}, stderr: () => {} }), 3);
  assert.ok(!existsSync(join(dir, 'b2.json')));

  service = createBridgeService({ config: loadConfig({ configPath: join(dir, 'bridge.json'), home: dir }), log: silentLog(), bridgeOpts: { minBackoffMs: 30, maxBackoffMs: 60 } });
  service.start();
  await waitFor(() => service.status().state === 'connected', { timeoutMs: 3000 });
  // the old bridge was replaced and, on reconnecting, is refused
  await waitFor(() => oldBridge.lastCloseCode === 4001, { timeoutMs: 3000 });
  assert.equal(cloud.hub.isOnline('B'), true);
  assert.equal(service.status().state, 'connected');
  assert.ok(pairAndWrite); // also exported for the installer's own checks
});

test('public demo: no pairing codes and no resolve', async (t) => {
  const tenants = createTenantStore([{ societyId: 'B', nameMl: 'x', nameEn: 'x', tier: 'LITE', pairingToken: 'old-token-123456' }]);
  const cloud = createCloud({ tenants, log: quiet, cacheKey: 'test-key', env: { DEMO_PUBLIC: '1' }, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  t.after(() => cloud.close());
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(`${base}/api/admin/societies/B/pairing-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/pair/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"code":"SKV-AAAA-BBBB"}' })).status, 404);
});
