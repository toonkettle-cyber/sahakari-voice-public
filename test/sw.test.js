// Runs the real web/public/sw.js in a VM sandbox with fake caches/fetch and checks
// that API, WebSocket and other non-shell traffic is never intercepted or cached.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'http://localhost:8080';

function loadSw({ cacheKeys = [] } = {}) {
  const listeners = {};
  const puts = [];
  const added = [];
  const deleted = [];
  const store = new Map();
  const cache = {
    put: async (req, res) => {
      const key = typeof req === 'string' ? req : req.url;
      puts.push(key);
      store.set(key, res);
    },
    addAll: async (list) => added.push(...list),
  };
  const caches = {
    open: async () => cache,
    match: async (req) => store.get(typeof req === 'string' ? req : req.url) ?? store.get(new URL(req.url ?? req, ORIGIN).pathname),
    keys: async () => cacheKeys,
    delete: async (k) => deleted.push(k),
  };
  const fetched = [];
  const fetch = async (req) => {
    fetched.push(req.url);
    return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => (listeners[type] = fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(SRC, { self, caches, fetch, URL, Response, Promise, console });
  return { listeners, puts, added, deleted, fetched };
}

const req = (url, { method = 'GET', mode = 'cors', headers = {} } = {}) => ({
  url: new URL(url, ORIGIN).href,
  method,
  mode,
  headers: new Headers(headers),
});

async function dispatchFetch(sw, request) {
  let responded = null;
  sw.listeners.fetch({ request, respondWith: (p) => (responded = p), waitUntil: () => {} });
  if (responded) await responded;
  await new Promise((r) => setImmediate(r)); // let any cache.put settle
  return responded !== null;
}

const NEVER = [
  ['POST /api/query', req('/api/query', { method: 'POST', headers: { 'content-type': 'application/json' } })],
  ['POST /api/ask', req('/api/ask', { method: 'POST' })],
  ['GET /api/societies', req('/api/societies')],
  ['GET /api/health', req('/api/health')],
  ['GET /api (bare)', req('/api')],
  ['ws://…/bridge', req('ws://localhost:8080/bridge')],
  ['wss://…/bridge', req('wss://localhost:8080/bridge')],
  ['GET /bridge with Upgrade: websocket', req('/bridge', { headers: { upgrade: 'websocket', connection: 'Upgrade' } })],
  ['any URL with Upgrade header', req('/socket', { headers: { upgrade: 'websocket' } })],
  ['event stream', req('/events', { headers: { accept: 'text/event-stream' } })],
  ['GET /ivr/webhook', req('/ivr/webhook')],
  ['/test navigation', req('/test', { mode: 'navigate' })],
  ['/operator navigation (G3, basic auth)', req('/operator', { mode: 'navigate' })],
  ['/operator/card navigation', req('/operator/card', { mode: 'navigate' })],
  ['/admin navigation (basic auth)', req('/admin', { mode: 'navigate' })],
  ['cross-origin script', req('https://cdn.example.com/x.js')],
];

for (const [name, request] of NEVER) {
  test(`service worker never intercepts or caches: ${name}`, async () => {
    const sw = loadSw();
    const intercepted = await dispatchFetch(sw, request);
    assert.equal(intercepted, false, 'respondWith must not be called');
    assert.deepEqual(sw.puts, [], 'nothing may be cached');
  });
}

test('install pre-caches only the app shell (no /api, no member data)', async () => {
  const sw = loadSw();
  let p;
  sw.listeners.install({ waitUntil: (x) => (p = x) });
  await p;
  assert.ok(sw.added.includes('/'));
  assert.ok(sw.added.includes('/manifest.webmanifest'));
  for (const u of sw.added) assert.ok(!/^\/(api|bridge|ivr|test)/.test(u), u);
});

test('hashed build assets are cached, navigations to / refresh the shell copy', async () => {
  const sw = loadSw();
  assert.equal(await dispatchFetch(sw, req('/assets/index-abc123.js')), true);
  assert.equal(await dispatchFetch(sw, req('/', { mode: 'navigate' })), true);
  assert.deepEqual(sw.puts.sort(), ['/', `${ORIGIN}/assets/index-abc123.js`].sort());
});

test('a no-store response is never cached even on a shell path', async () => {
  const sw = loadSw();
  const listeners = sw.listeners;
  // re-run with a fetch that returns no-store
  const puts = [];
  const self = { location: { origin: ORIGIN }, addEventListener: (t, fn) => (listeners[t] = fn), skipWaiting() {}, clients: { claim() {} } };
  const caches = { open: async () => ({ put: async (k) => puts.push(k) }), match: async () => undefined };
  const fetch = async () => new Response('x', { headers: { 'cache-control': 'no-store' } });
  vm.runInNewContext(SRC, { self, caches, fetch, URL, Response, Promise });
  await dispatchFetch({ listeners }, req('/assets/a.js'));
  assert.deepEqual(puts, []);
});

test('activate deletes old shell caches only', async () => {
  const sw = loadSw({ cacheKeys: ['sahakari-shell-v0', 'sahakari-shell-v1', 'sahakari-shell-v2', 'other-app'] });
  let p;
  sw.listeners.activate({ waitUntil: (x) => (p = x) });
  await p;
  assert.deepEqual(sw.deleted, ['sahakari-shell-v0', 'sahakari-shell-v1']);
});

test('B9.1: the self-hosted fonts are part of the app shell (text renders offline), and exist', async () => {
  const { existsSync } = await import('node:fs');
  const sw = loadSw();
  let p;
  sw.listeners.install({ waitUntil: (x) => (p = x) });
  await p;
  for (const f of ['noto-sans-malayalam', 'noto-sans-devanagari', 'roboto-latin']) {
    assert.ok(sw.added.includes(`/fonts/${f}.woff2`), f);
    assert.ok(existsSync(new URL(`../web/public/fonts/${f}.woff2`, import.meta.url)), `${f}.woff2 shipped`);
  }
  assert.equal(await dispatchFetch(sw, req('/fonts/noto-sans-malayalam.woff2')), true, 'font requests served cache-first');
  assert.equal(await dispatchFetch(sw, req('/api/fonts')), false, '/api is still never intercepted');
});
