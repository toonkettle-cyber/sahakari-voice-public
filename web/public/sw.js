// Sahakari service worker: caches the APP SHELL ONLY.
// It never caches API answers, member data, WebSocket traffic or the IVR/test pages.
// Anything that is not a shell request is not intercepted at all (no respondWith),
// so the browser handles it normally and nothing is stored.
const CACHE = 'sahakari-shell-v2';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
  // B9.1: self-hosted fonts, so Malayalam / Hindi text renders offline
  '/fonts/noto-sans-malayalam.woff2',
  '/fonts/noto-sans-devanagari.woff2',
  '/fonts/roboto-latin.woff2',
];
const NEVER = [/^\/api(\/|$)/, /^\/bridge(\/|$)/, /^\/ws(\/|$)/, /^\/ivr(\/|$)/, /^\/test(\/|$)/, /^\/admin(\/|$)/, /^\/operator(\/|$)/]; // admin / operator: behind basic auth, the browser handles the login

function isShellRequest(request) {
  if (!request || request.method !== 'GET') return false;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false; // ws:, wss:, chrome-extension:, ...
  if (url.origin !== self.location.origin) return false;
  if (NEVER.some((re) => re.test(url.pathname))) return false;
  const h = request.headers;
  if (h && h.get && (h.get('upgrade') || (h.get('accept') || '').includes('text/event-stream'))) return false;
  if (request.mode === 'navigate') return true;
  return url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || SHELL.includes(url.pathname);
}

function storable(response) {
  if (!response || !response.ok || response.type === 'opaque') return false;
  return !/no-store/i.test(response.headers.get('cache-control') || '');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sahakari-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!isShellRequest(req)) return; // not ours: pass straight through, never cached

  const path = new URL(req.url).pathname;

  if (req.mode === 'navigate') {
    // Network first so members always get the latest app; cached shell only when offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (path === '/' && storable(res)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  // Hashed build assets and icons: cache first.
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (storable(res)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
