// Shared harness for the Office desk tests (C2-C9): a Society B bridge on a temp CSV export, a SPY
// cloud (a plain WebSocket server that records every frame the bridge sends), the Office desk and the
// local console on 127.0.0.1:0. Nothing here touches a real network beyond 127.0.0.1.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { WebSocketServer } from 'ws';
import { seedSocietyB } from '../seed/seed.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { startConsole } from '../bridge/service/console.js';
import { createOfficeDesk } from '../bridge/office/desk.js';
import { waitFor } from './helpers.js';

/** Raw HTTP so a test can set any Host / Origin header. */
export function raw(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        done({ status: res.statusCode, body: text, json, headers: res.headers });
      });
    });
    req.on('error', fail);
    if (body) req.write(body);
    req.end();
  });
}

/** A spy "cloud": accepts the bridge's hello, answers welcome, records every frame it receives. */
export async function startSpyCloud() {
  const frames = [];
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  const sockets = new Set();
  wss.on('connection', (ws) => {
    sockets.add(ws);
    ws.on('message', (raw) => {
      const text = String(raw);
      frames.push(text);
      let msg = null;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.type === 'hello') ws.send(JSON.stringify({ type: 'welcome', societyId: msg.societyId, role: msg.role }));
    });
  });
  await new Promise((r) => wss.on('listening', r));
  return {
    url: `ws://127.0.0.1:${wss.address().port}/bridge`,
    frames,
    types: () => frames.map((f) => JSON.parse(f).type),
    sendToBridge: (msg) => {
      for (const ws of sockets) ws.send(JSON.stringify(msg));
    },
    close: () => new Promise((r) => {
      for (const ws of sockets) ws.terminate();
      wss.close(() => r());
    }),
  };
}

/**
 * Society B office PC: export + adapter + bridge (to the spy cloud) + Office desk + console.
 * @returns helpers: api(path, body, sid), signIn(id, pin), port, desk, cloud, bridge, adapter, exportDir, cleanup()
 */
export async function startOfficeHarness({ now = () => new Date(), extraDeskOpts = {}, withBridge = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sahakari-office-'));
  const exportDir = join(dir, 'export');
  seedSocietyB(exportDir);
  const adapter = createCsvExportAdapter({ exportDir, copyDir: join(dir, 'bridge-copy'), refreshMs: 0, log: () => {} });
  const cloud = withBridge ? await startSpyCloud() : null;
  const bridge = withBridge ? startBridge({ cloudUrl: cloud.url, societyId: 'B', token: 'tok-b-1234567890', tier: 'LITE', adapter, log: () => {}, ...(extraDeskOpts.bridgeOpts || {}) }) : null;
  if (bridge) await waitFor(() => bridge.state === 'online');
  const dataDir = join(dir, 'state', 'office');
  const desk = createOfficeDesk({ dataDir, getAdapter: () => adapter, status: () => ({ state: bridge?.state === 'online' ? 'connected' : 'offline', societyName: 'Periyar Mahila', tier: 'LITE', adapter: 'csv' }), now, notifyMember: bridge ? (r) => bridge.receiptReady(r) : null, matchEveryMs: 0, ...extraDeskOpts });
  const service = { status: () => ({ state: 'connected' }), testConnection: async () => ({}), config: { cloudWsUrl: 'ws://127.0.0.1:9/bridge', home: dir } };
  const c = startConsole({ service, office: desk, port: 0 });
  await new Promise((r) => (c.server.listening ? r() : c.server.once('listening', r)));
  const port = c.server.address().port;
  const page = await raw(port, { path: '/', headers: { host: `127.0.0.1:${port}` } });
  const token = /name="console-token" content="([^"]+)"/.exec(page.body)[1];
  const api = async (path, body = {}, sid, headers = {}) => {
    const r = await raw(port, { method: 'POST', path, body: JSON.stringify(body), headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', 'x-console-token': token, origin: `http://127.0.0.1:${port}`, ...(sid ? { 'x-office-session': sid } : {}), ...headers } });
    return { status: r.status, body: r.json };
  };
  const signIn = async (id = 'bindu', pin = '2580') => (await api('/api/office/signin', { id, pin })).body.session;
  return {
    dir,
    dataDir,
    exportDir,
    adapter,
    bridge,
    cloud,
    desk,
    port,
    token,
    api,
    signIn,
    cleanup: async () => {
      desk.stop();
      bridge?.stop();
      await c.close();
      await cloud?.close();
      adapter.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
