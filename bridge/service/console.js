// Local status console for the office PC: http://127.0.0.1:7070 (Malayalam + English).
//
// It listens on 127.0.0.1 ONLY. On top of that, every request must name a local host (blocks DNS
// rebinding), POSTs must be JSON, come from this page's origin and carry the per-process console
// token (blocks other web pages in the clerk's browser). Re-pair needs two steps: enter the code,
// then click to confirm; nothing remote can trigger it. The pairing token is never sent here in full.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { savePairing } from './config.js';
import { normalizeCode, normalizeCloudUrl, resolvePairingCode, PairingError } from './pairing.js';
import { CONSOLE_HTML, CONSOLE_JS } from './consolePage.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/** Office desk build (web/vite.office.config.js): next to the .exe when bundled, else bridge/service/office-dist. */
export function defaultOfficeDir() {
  if (typeof __SAHAKARI_BUNDLE__ !== 'undefined') return join(dirname(process.execPath), 'office'); // eslint-disable-line no-undef
  return fileURLToPath(new URL('./office-dist', import.meta.url));
}
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const CONFIRM_TTL_MS = 5 * 60 * 1000;

/**
 * @param {object} o
 * @param {ReturnType<import('./runtime.js').createBridgeService>} o.service
 */
export function startConsole({ service, office = null, officeDir = defaultOfficeDir(), port = 7070, host = '127.0.0.1', log = () => {}, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
  if (host !== '127.0.0.1') throw new Error('the console binds to 127.0.0.1 only');
  const token = randomBytes(24).toString('base64url');
  const pending = new Map(); // confirmId -> { code, cloudUrl, at }
  let busy = false;

  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'",
    });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };

  // ---- Office desk (ADR-04): same server, same Host / Origin / token checks, plus a staff session.
  const officeHtml = () => {
    const f = join(officeDir, 'office.html');
    return existsSync(f) ? readFileSync(f, 'utf8').replace('__TOKEN__', token) : null;
  };
  /** /office/assets/x.js, /office/fonts/y.woff2 -> file inside officeDir, or null (no path escapes). */
  const officeFile = (pathname) => {
    const rel = decodeURIComponent(pathname.slice('/office/'.length));
    if (!/^(assets|fonts|icons)\/[\w.-]+$/.test(rel)) return null;
    const f = normalize(join(officeDir, rel));
    if (!f.startsWith(normalize(officeDir) + sep) || !existsSync(f) || !statSync(f).isFile()) return null;
    return f;
  };

  const hostOk = (req) => {
    const h = String(req.headers.host || '').toLowerCase();
    const m = /^(127\.0\.0\.1|localhost)(?::(\d+))?$/.exec(h);
    return Boolean(m && LOCAL_HOSTS.has(m[1]));
  };
  const originOk = (req) => {
    const o = req.headers.origin;
    if (!o) return true; // same-origin fetch may omit it; the token still has to match
    try {
      const u = new URL(o);
      return u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname) && Number(u.port || 80) === server.address().port;
    } catch {
      return false;
    }
  };
  const tokenOk = (req) => {
    const t = String(req.headers['x-console-token'] || '');
    return t.length === token.length && timingSafeEqual(Buffer.from(t), Buffer.from(token));
  };

  const readJson = (req) =>
    new Promise((done, fail) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 4096) {
          fail(new Error('too large'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        try {
          done(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
        } catch {
          fail(new Error('bad json'));
        }
      });
      req.on('error', fail);
    });

  async function handle(req, res) {
    if (!hostOk(req)) return send(res, 403, { error: 'local access only' });
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET') {
      if (url.pathname === '/') return send(res, 200, CONSOLE_HTML.replace('__TOKEN__', token), 'text/html; charset=utf-8');
      if (url.pathname === '/console.js') return send(res, 200, CONSOLE_JS, 'text/javascript; charset=utf-8');
      if (url.pathname === '/api/status') return send(res, 200, service.status());
      if (office && (url.pathname === '/office' || url.pathname.startsWith('/office/'))) {
        const f = officeFile(url.pathname);
        if (f) return send(res, 200, readFileSync(f), TYPES[extname(f)] || 'application/octet-stream');
        if (/^\/office\/(assets|fonts|icons)\//.test(url.pathname)) return send(res, 404, { error: 'not found' });
        const html = officeHtml();
        return html ? send(res, 200, html, 'text/html; charset=utf-8') : send(res, 503, 'The Office desk is not built. Run npm run build:web.', 'text/plain; charset=utf-8');
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json') || !originOk(req) || !tokenOk(req)) return send(res, 403, { error: 'refused' });
    let body;
    try {
      body = await readJson(req);
    } catch {
      return send(res, 400, { error: 'bad request' });
    }

    if (url.pathname === '/api/test') return send(res, 200, await service.testConnection());

    if (office && url.pathname.startsWith('/api/office/')) {
      const r = await office.handle(url.pathname, body, req.headers['x-office-session']);
      return send(res, r.status, r.body);
    }

    // Re-pair, step 1: check the code's shape and ask for a confirmation click. No network yet,
    // so a code is never used up by mistake.
    if (url.pathname === '/api/repair/start') {
      const code = normalizeCode(body.code);
      if (!code) return send(res, 400, { error: 'That is not a pairing code (it looks like SKV-XXXX-XXXX).' });
      const cloudUrl = body.cloudUrl ? normalizeCloudUrl(body.cloudUrl) : normalizeCloudUrl(service.config.cloudWsUrl);
      if (!cloudUrl) return send(res, 400, { error: 'The cloud address is not valid.' });
      for (const [id, p] of pending) if (now() - p.at > CONFIRM_TTL_MS) pending.delete(id);
      const confirmId = randomBytes(16).toString('base64url');
      pending.set(confirmId, { code, cloudUrl, at: now() });
      return send(res, 200, { confirmId, code, cloudHost: new URL(cloudUrl).host });
    }

    // Re-pair, step 2: the clerk clicked "Yes, re-pair". Resolve the code once, save, restart.
    if (url.pathname === '/api/repair/confirm') {
      const p = pending.get(String(body.confirmId || ''));
      pending.delete(String(body.confirmId || ''));
      if (!p || now() - p.at > CONFIRM_TTL_MS) return send(res, 400, { error: 'This confirmation has expired. Enter the code again.' });
      if (busy) return send(res, 409, { error: 'Re-pairing is already running.' });
      busy = true;
      try {
        const r = await resolvePairingCode({ code: p.code, cloudUrl: p.cloudUrl, fetchImpl });
        savePairing(service.config.home, r);
        service.reconfigure(r);
        log(`[console] re-paired with code ${p.code.slice(0, 8)}…`);
        return send(res, 200, { ok: true, societyId: r.societyId, societyName: r.societyName, tier: r.tier });
      } catch (e) {
        if (e instanceof PairingError) return send(res, 400, { error: e.message });
        log(`[console] re-pair failed: ${e.message}`);
        return send(res, 500, { error: 'Re-pairing failed. See the log.' });
      } finally {
        busy = false;
      }
    }
    return send(res, 404, { error: 'not found' });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      log(`[console] error: ${e.message}`);
      if (!res.headersSent) send(res, 500, { error: 'error' });
    });
  });
  server.on('error', (e) => log(`[console] cannot listen on ${host}:${port}: ${e.code || e.message} (the bridge keeps running)`));
  server.listen(port, host, () => log(`[console] status console on http://${host}:${server.address().port}`));
  return {
    server,
    close: () => new Promise((done) => server.close(() => done())),
  };
}
