// SocietyLedger (DEMO) web app: Members, Member page, Counter entry (+ receipt), Day close.
// Meant for the clerk's own PC: binds to 127.0.0.1 outside Docker. Even so, every POST needs the
// per-process form token, and requests must name a local (or explicitly allowed) host, so a web
// page elsewhere can't post entries through the clerk's browser (CSRF / DNS rebinding).
import express from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { LedgerError, KINDS, istDay } from './store.js';
import * as V from './views.js';

// The only script (receipt Print button). Served from code so the bundled .exe needs no extra files.
const LEDGER_JS = `document.addEventListener('click', (e) => {
  if (e.target.closest('[data-print]')) window.print();
});
`;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * @param {object} o
 * @param {ReturnType<import('./store.js').openLedgerStore>} o.store
 * @param {ReturnType<import('./csvSync.js').createCsvSync> | null} o.sync  csv mode only
 * @param {{ nameEn: string, nameMl: string }} o.society
 * @param {'sql'|'csv'} o.mode
 */
export function createLedgerApp({ store, sync = null, society, mode, exportOnEntry = true, allowedHosts = [], importKey = null, log = () => {} }) {
  const app = express();
  app.disable('x-powered-by');
  const csrf = randomBytes(24).toString('base64url');
  const hosts = new Set([...LOCAL_HOSTS, ...allowedHosts.map((h) => h.toLowerCase())]);

  const sourceNote = mode === 'sql' ? 'records in the society database (legacy SQL)' : `own data file, CSV export to ${sync?.exportDir}`;
  const ctx = () => ({ society, day: store.day(), mode, sourceNote });
  const page = (res, { title, active, body, status = 200 }) => res.status(status).type('html').send(V.layout({ title, active, ctx: ctx(), body }));

  app.use((req, res, next) => {
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (!hosts.has(host)) return res.status(403).type('text').send('SocietyLedger: unknown host');
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });

  app.get('/healthz', (_req, res) => res.json({ ok: true, app: 'societyledger-demo', mode }));
  app.get('/static/ledger.js', (_req, res) => res.type('text/javascript').send(LEDGER_JS));
  app.use(express.urlencoded({ extended: false, limit: '4kb' }));

  // csv mode: take in outside changes to the export (demo clerk, Reset demo) before every page.
  app.use((_req, _res, next) => {
    try {
      if (sync?.checkExternal()) log('export changed outside SocietyLedger: re-imported');
    } catch (e) {
      log(`re-import failed, keeping current data: ${e.message}`);
    }
    next();
  });

  const tokenOk = (t) => typeof t === 'string' && t.length === csrf.length && timingSafeEqual(Buffer.from(t), Buffer.from(csrf));
  const guardPost = (req, res, next) => {
    if (!tokenOk(req.body?._csrf)) return page(res, { title: 'Refused', body: V.errorPage({ status: 'Form expired', text: 'This form is out of date. Go back, reload the page and try again.' }), status: 403 });
    next();
  };

  const exportIfCsv = (why) => {
    if (!sync) return;
    sync.exportNow();
    log(`export written (${why})`);
  };

  app.get('/', (_req, res) => res.redirect('/members'));

  app.get('/members', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    page(res, { title: 'Members', active: 'members', body: V.membersPage({ members: store.listMembers(q), q }) });
  });

  app.get('/members/:id', (req, res) => {
    const m = store.getMember(req.params.id);
    if (!m) return page(res, { title: 'Not found', body: V.errorPage({ status: 'Not found', text: 'No member with that number.' }), status: 404 });
    page(res, { title: `Member ${m.memberId}`, active: 'members', body: V.memberPage({ m, history: store.history(m.memberId, 10) }) });
  });

  const entryForm = (res, { memberId = '', kind = KINDS.LOAN_REPAYMENT, amount = '', error = null, status = 200 } = {}) =>
    page(res, { title: 'Counter entry', active: 'entry', status, body: V.entryPage({ members: store.listMembers(), memberId, kind, amount, error, day: store.day(), csrf }) });

  app.get('/entry', (req, res) => entryForm(res, { memberId: typeof req.query.member === 'string' ? req.query.member : '' }));

  // Demo of a VENDOR IMPORT path (ADR-05): the Sahakari Office desk pushes the Secretary-approved day book
  // here, the way a real vendor's own import / API would take it. Off unless an import key is set; the
  // key must come in the x-import-key header (local host only, as every request). Each day-book ref is
  // imported once (no double keying, T-13). SocietyLedger writes its own entries and receipts.
  const imported = new Set();
  app.post('/api/import', express.json({ limit: '32kb' }), (req, res) => {
    const k = String(req.headers['x-import-key'] || '');
    if (!importKey || k.length !== importKey.length || !timingSafeEqual(Buffer.from(k), Buffer.from(importKey))) return res.status(403).json({ error: 'import not allowed' });
    const entries = Array.isArray(req.body?.entries) ? req.body.entries.slice(0, 500) : [];
    const results = [];
    for (const e of entries) {
      const ref = String(e?.ref || '').slice(0, 40);
      if (!ref || imported.has(ref)) {
        results.push({ ref, ok: false, error: 'DUPLICATE' });
        continue;
      }
      try {
        const r = store.post({ memberId: String(e.memberId || ''), kind: String(e.kind || ''), amount: Number(e.amount) });
        imported.add(ref);
        results.push({ ref, ok: true, receiptNo: r.receiptNo });
        log(`imported ${ref} as ${r.receiptNo}`);
      } catch (err) {
        if (!(err instanceof LedgerError)) throw err;
        results.push({ ref, ok: false, error: err.code });
      }
    }
    try {
      if (results.some((r) => r.ok)) exportIfCsv('day-book import');
    } catch (err) {
      log(`export after import failed: ${err.message}`);
    }
    res.json({ posted: results.filter((r) => r.ok).length, results });
  });

  app.post('/entry', guardPost, (req, res) => {
    const { memberId = '', kind = '', amount: raw = '' } = req.body;
    const amount = /^\d{1,7}$/.test(String(raw).trim()) ? Number(String(raw).trim()) : NaN;
    try {
      const e = store.post({ memberId: String(memberId), kind: String(kind), amount });
      log(`posted ${e.receiptNo}: ${e.kind} for ${e.memberId}`);
      try {
        if (exportOnEntry) exportIfCsv(`entry ${e.receiptNo}`);
      } catch (err) {
        log(`export after ${e.receiptNo} failed: ${err.message}`); // the entry stands; the next export catches up
      }
      res.redirect(303, `/receipt/${e.no}`);
    } catch (err) {
      if (!(err instanceof LedgerError)) throw err;
      entryForm(res, { memberId: String(memberId), kind: String(kind), amount: String(raw).slice(0, 10), error: err.message, status: err.code === 'DAY_CLOSED' ? 409 : 400 });
    }
  });

  app.get('/receipt/:no', (req, res) => {
    const e = /^\d{1,9}$/.test(req.params.no) ? store.entry(req.params.no) : null;
    if (!e) return page(res, { title: 'Not found', body: V.errorPage({ status: 'Not found', text: 'No receipt with that number.' }), status: 404 });
    page(res, { title: `Receipt ${e.receiptNo}`, active: 'entry', body: V.receiptPage({ e, m: store.getMember(e.memberId), society }) });
  });

  const dayView = (res, notice = null, status = 200) =>
    page(res, { title: 'Day close', active: 'day', status, body: V.dayPage({ day: store.day(), totals: store.todaysTotals(), mode, lastExportAt: sync?.lastExportAt(), exportDir: sync?.exportDir, csrf, notice }) });

  app.get('/day', (_req, res) => dayView(res));

  app.post('/day/close', guardPost, (_req, res) => {
    try {
      store.closeDay();
    } catch (err) {
      if (err instanceof LedgerError) return dayView(res, err.message, 409);
      throw err;
    }
    let note = `Day ${istDay().dmy} closed. No more entries until the day is opened.`;
    try {
      if (sync) {
        exportIfCsv('day close');
        note += ' Export written.';
      }
    } catch (err) {
      note += ` Export FAILED: ${err.message}`;
    }
    log('day closed');
    dayView(res, note);
  });

  app.post('/day/open', guardPost, (_req, res) => {
    store.openDay();
    log('day opened');
    dayView(res, 'Day opened. Entries are allowed.');
  });

  app.use((_req, res) => page(res, { title: 'Not found', body: V.errorPage({ status: 'Not found', text: 'There is no such page.' }), status: 404 }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    log(`error: ${err.message}`);
    page(res, { title: 'Error', body: V.errorPage({ status: 'Error', text: 'Something went wrong. The entry was not posted.' }), status: 500 });
  });

  return app;
}
