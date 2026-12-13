// Sahakari Bridge for Windows: runs the SAME bridge (bridge.js + adapters) as the Docker bridges,
// configured from bridge.json instead of env vars, and keeps what the local console shows.
// Read-only and outbound-only, as everywhere: no inbound port except the console on 127.0.0.1.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CLOSE } from '@sahakari/shared';
import { startBridge } from '../bridge.js';
import { createCsvExportAdapter, EXPORT_FILES } from '../adapters/csvExport.js';
import { createSqlViewAdapter } from '../adapters/sqlView.js';
import { httpBaseFromWs, maskToken } from './config.js';
import { createLocalLog } from '../office/localLog.js';

/** C9 "What left the office": one row per RESULT sent to the cloud, in the bridge state folder. */
export const outboundLogPath = (home) => join(home, 'state', 'office', 'outbound.jsonl');

export const DATA_RETRY_MS = 15000;

/** Log files stay plain ASCII (older Windows tools mis-show UTF-8): "...abcd". */
const logMask = (t) => `...${maskToken(t).replace(/^•+/, '')}`;

/**
 * @param {object} o
 * @param {ReturnType<import('./config.js').loadConfig>} o.config
 * @param {(m: string) => void & { redact?: Function }} o.log
 * @param {string} o.version
 */
export function createBridgeService({ config, log, version = '0.0.0', now = () => new Date(), fetchImpl = globalThis.fetch, bridgeOpts = {}, dataRetryMs = DATA_RETRY_MS }) {
  let cfg = config;
  let adapter = null;
  let bridge = null;
  let dataError = null;
  let retryTimer = null;
  let lastConnectedAt = null;
  let lastQueryAt = null;
  let stopped = false;
  const outbound = createLocalLog(outboundLogPath(cfg.home || '.'));

  log.redact?.(cfg.pairingToken);

  function openAdapter() {
    if (cfg.adapter === 'csv') {
      return createCsvExportAdapter({ exportDir: cfg.exportFolder, copyDir: join(cfg.home, 'bridge-copy'), refreshMs: 15000, log, profile: cfg.csvProfile });
    }
    return createSqlViewAdapter(cfg.dbPath);
  }

  /** Count the queries the cloud sends us (time only, never what was asked). */
  const watched = (a) => ({
    ...a,
    kind: a.kind,
    getSummary(id) {
      lastQueryAt = now().toISOString();
      return a.getSummary(id);
    },
    listMemberIds: () => a.listMemberIds(),
    refresh: a.refresh ? () => a.refresh() : undefined,
    close: () => a.close(),
  });

  function start() {
    if (stopped) return;
    clearTimeout(retryTimer);
    try {
      adapter = openAdapter();
      dataError = null;
    } catch (e) {
      adapter = null;
      dataError = cfg.adapter === 'csv' ? `waiting for ${EXPORT_FILES.join(' + ')} in ${cfg.exportFolder}` : `cannot open the society database ${cfg.dbPath}`;
      log(`[service] ${dataError} (${e.message}); retrying in ${Math.round(dataRetryMs / 1000)}s`);
      retryTimer = setTimeout(start, dataRetryMs);
      retryTimer.unref?.();
      return;
    }
    log(`[service] society ${cfg.societyId} | ${cfg.tier} | ${cfg.adapter} | cloud ${new URL(cfg.cloudWsUrl).host} | token ${logMask(cfg.pairingToken)}`);
    bridge = startBridge({ cloudUrl: cfg.cloudWsUrl, societyId: cfg.societyId, token: cfg.pairingToken, tier: cfg.tier, adapter: watched(adapter), clerk: null, log, onSent: (row) => outbound.append(row), ...bridgeOpts });
    bridge.onState((s) => {
      if (s === 'online') lastConnectedAt = now().toISOString();
    });
  }

  function stopBridge() {
    clearTimeout(retryTimer);
    bridge?.stop();
    adapter?.close();
    bridge = null;
    adapter = null;
  }

  function exportFiles() {
    if (cfg.adapter !== 'csv') return [];
    return EXPORT_FILES.map((name) => {
      const f = join(cfg.exportFolder, name);
      return existsSync(f) ? { name, modifiedAt: statSync(f).mtime.toISOString() } : { name, modifiedAt: null };
    });
  }

  /** connected | reconnecting | offline | waiting | stopped — what the status light shows. */
  function light() {
    if (stopped) return 'stopped';
    if (!bridge) return 'waiting';
    if (bridge.state === 'online') return 'connected';
    if (bridge.sim.link === 'sim' || bridge.state === 'stopped') return 'offline';
    return 'reconnecting';
  }

  const service = {
    start,
    get config() {
      return cfg;
    },
    /** Office desk (ADR-04): the raw read-only adapter, read locally; null while the data is not readable. */
    officeAdapter: () => adapter,
    /** The bridge's cloud link (for the Office desk's receipt-ready message and its nav status). */
    get bridge() {
      return bridge;
    },
    /** Everything the console shows. No token (last 4 only), no member data. */
    outbound,
    status() {
      let members = null;
      try {
        members = adapter ? adapter.listMemberIds().length : null;
      } catch {
        members = null;
      }
      const rejected = bridge?.lastCloseCode === CLOSE.BAD_TOKEN;
      return {
        state: light(),
        problem: rejected ? 'The cloud did not accept this pairing code. Re-pair with a new code.' : dataError,
        societyId: cfg.societyId,
        societyName: cfg.societyName,
        tier: cfg.tier,
        adapter: cfg.adapter,
        internet: bridge?.sim.internet ?? null,
        cloudHost: new URL(cfg.cloudWsUrl).host,
        token: maskToken(cfg.pairingToken),
        pairedBy: cfg.pairedBy,
        lastConnectedAt,
        lastQueryAt,
        lastSyncAt: cfg.adapter === 'csv' ? (adapter?.copiedAt ?? null) : lastQueryAt,
        exportFolder: cfg.exportFolder,
        exportFiles: exportFiles(),
        members,
        logsDir: log.dir || join(cfg.home, 'logs'),
        version,
        cloudMode: bridge?.cloudMode ?? null,
      };
    },
    /** "Test connection": can this PC reach the cloud over HTTPS right now? */
    async testConnection({ timeoutMs = 5000 } = {}) {
      const url = `${httpBaseFromWs(cfg.cloudWsUrl)}/healthz`;
      const t0 = Date.now();
      try {
        const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
        return { reachable: r.ok, httpStatus: r.status, ms: Date.now() - t0, state: light() };
      } catch (e) {
        return { reachable: false, error: e.name === 'TimeoutError' ? 'timed out' : 'could not connect', ms: Date.now() - t0, state: light() };
      }
    },
    /** Re-pair: restart the bridge with new pairing details (already saved by the caller). */
    reconfigure(next) {
      stopBridge();
      cfg = { ...cfg, ...next, pairedBy: 'console' };
      log.redact?.(cfg.pairingToken);
      lastConnectedAt = null;
      log(`[service] re-paired: society ${cfg.societyId}, token ${logMask(cfg.pairingToken)}`);
      start();
    },
    stop() {
      stopped = true;
      stopBridge();
    },
  };
  return service;
}
