// /admin in the PUBLIC DEMO only (DEMO_PUBLIC=1, Railway, remote judges; kept unchanged by G2).
// Everywhere else /admin is the clean society admin (Admin.jsx, S-A1) and the demo levers live in
// the operator console (Operator.jsx).
// Per society: tier badge, bridge status, STRICT/RESILIENT, simulation toggles,
// query counts, demo "counter clerk" repayment edit, enrollment (phone + PIN), events; audit log at
// the bottom. Members are shown as name + ••last4; phones as ••last4.
import { useCallback, useEffect, useRef, useState } from 'react';
import { localFor } from './strings.js';
import { usePref } from './prefs.js';
import { drillSteps, latestAnswerSince, auditMark } from './drill.js';

/** One-line help under a control (public demo, guide open). */
const Hint = ({ show, children }) => (show ? <p className="admin-hint">{children}</p> : null);

const MAX_NOTICE = 300;
const EN_DICTATE = 'Dictate with Wispr Flow, or type';

const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—');

const TIER_NOTE = { LITE: 'Bridge service on the office PC — no hardware', STANDARD: 'Bridge Box with its own UPS' };

function Segmented({ label, value, options, onChange, busy }) {
  return (
    <div className="seg-row">
      <span className="seg-label">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" className={v === value ? 'on' : ''} aria-pressed={v === value} disabled={busy} onClick={() => v !== value && onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Society roster for the clerk forms: [{ memberId, nameMl, nameEn, acctLast4, phoneMasked, householdSize }] */
function useRoster(societyId) {
  const [roster, setRoster] = useState([]);
  const reload = useCallback(() => {
    api(`/api/admin/societies/${societyId}/members`)
      .then((r) => setRoster(r.members))
      .catch(() => setRoster([]));
  }, [societyId]);
  useEffect(reload, [reload]);
  return [roster, reload];
}

const MemberSelect = ({ roster, value, onChange }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)}>
    {roster.map((m) => (
      <option key={m.memberId} value={m.memberId}>
        {m.nameEn} ••{m.acctLast4}
      </option>
    ))}
  </select>
);

function RepaymentForm({ society, roster, onDone, guide = false }) {
  const [memberId, setMemberId] = useState('');
  const [amount, setAmount] = useState('2500');
  const [msg, setMsg] = useState(null);
  const chosen = memberId || roster[0]?.memberId || '';
  const who = roster.find((m) => m.memberId === chosen);
  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      await api(`/api/admin/societies/${society.societyId}/repayment`, { memberId: chosen, amount: Number(amount) });
      setMsg({ ok: true, text: `Recorded ₹${Number(amount).toLocaleString('en-IN')} for ${who?.nameEn} ••${who?.acctLast4} in the legacy ${society.tier === 'LITE' ? 'export CSV' : 'database'}. Now ask in the app: “Why did my loan balance go down?”` });
      onDone();
    } catch (err) {
      setMsg({ ok: false, text: `Not recorded: ${err.message}` });
    }
  };
  return (
    <form className="clerk" onSubmit={submit}>
      <h4>Counter clerk: record a repayment <small>(writes directly to the legacy {society.tier === 'LITE' ? 'export CSV' : 'SQLite DB'}, via the bridge)</small></h4>
      <Hint show={guide}>Writes straight into the society’s own records, like the clerk at the counter. The next answer in the app changes.</Hint>
      <div className="clerk-row">
        <label>
          Member
          <MemberSelect roster={roster} value={chosen} onChange={setMemberId} />
        </label>
        <label>
          Amount ₹
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" size={7} />
        </label>
        <button type="submit" disabled={!chosen || !amount}>
          Record
        </button>
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
    </form>
  );
}

// The counter clerk works in the society's own software. In the demo that is SocietyLedger, a
// fictional core-banking app; Sahakari only reads its records through the read-only Bridge.
function LedgerLink({ society, guide = false }) {
  return (
    <div className="clerk ledger-link">
      <h4>
        Counter clerk: <a href={society.ledgerUrl} target="_blank" rel="noopener noreferrer">open SocietyLedger ↗</a>{' '}
        <small>(the society’s own counter software, demo; {society.tier === 'LITE' ? 'writes the CSV export the bridge reads' : 'writes the legacy SQL database the bridge reads'})</small>
      </h4>
      <Hint show={guide}>Post a repayment at the counter in SocietyLedger, then ask again in the app: the answer changes. Sahakari never writes to these records.</Hint>
    </div>
  );
}

// Pair a new bridge (Windows installer / local console on the office PC): one-time code, 24 h.
function PairingPanel({ society, onDone }) {
  const [code, setCode] = useState(null);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(false);
  const make = async () => {
    setErr(null);
    setCopied(false);
    try {
      setCode(await api(`/api/admin/societies/${society.societyId}/pairing-code`, {}));
      onDone();
    } catch (e) {
      setErr(e.message);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="clerk pairing">
      <h4>
        Pair a new bridge <small>(Windows installer on the office PC)</small>
      </h4>
      {!code && (
        <button type="button" onClick={make}>
          Get a pairing code
        </button>
      )}
      {code && (
        <div className="clerk-row">
          <code className="pair-code" style={{ fontSize: '1.5em', letterSpacing: '0.08em' }}>{code.code}</code>
          <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          <button type="button" onClick={make}>New code</button>
        </div>
      )}
      {code && (
        <p className="muted small">
          Single use, valid until {new Date(code.expiresAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}. When a bridge uses it, this society gets a new token and the bridge connected now stops working.
        </p>
      )}
      {err && <p className="err">{err}</p>}
    </div>
  );
}

// The society speaks first: due-date reminders (first name + date only) and a notice to everyone.
// The notice box is a plain textarea, so the Secretary can dictate into it with Wispr Flow (which
// types into any text field) — no Wispr integration code, no Wispr API.
function MessagePanel({ society, onDone, guide = false }) {
  const L = localFor(society.lang).notice;
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      onDone();
    } catch (err) {
      setMsg({ ok: false, text: `Not sent: ${err.message}` });
    } finally {
      setBusy(false);
    }
  };
  const reminders = () =>
    run(async () => {
      const r = await api(`/api/admin/societies/${society.societyId}/reminders`, {});
      return `Due-date reminders sent to ${r.sent} of ${r.checked} members (due within 10 days). First name + date only, never a balance.`;
    });
  const notice = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api(`/api/admin/societies/${society.societyId}/notice`, { text });
      setText('');
      return `Notice sent to all ${r.recipients} members. They hear it when they open the app.`;
    });
  };
  return (
    <div className="clerk messages">
      <h4>Message members <small>(the society speaks first)</small></h4>
      <Hint show={guide}>Reminders say only “first name + due date” to members due within 10 days — never a balance. Then open the app as Ramya (Society B) to hear hers.</Hint>
      <button type="button" onClick={reminders} disabled={busy}>
        Send due-date reminders
      </button>
      <form onSubmit={notice}>
        <label className="notice-label">
          <span>Notice to all members — {EN_DICTATE}</span>
          <span className="ml">{L.dictate}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, MAX_NOTICE))} rows={3} maxLength={MAX_NOTICE} lang={society.lang} placeholder={EN_DICTATE} />
        </label>
        <p className="hint">Don't dictate balances or account numbers. Reminders are created automatically.</p>
        <div className="clerk-row">
          <small className="muted">
            {text.length}/{MAX_NOTICE}
          </small>
          <button type="submit" disabled={busy || !text.trim()}>
            Send
          </button>
        </div>
      </form>
      {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
    </div>
  );
}

// Super-admin (demo stand-in for the office clerk): link a member to a phone, the member sets her PIN.
function EnrollForm({ society, roster, onDone }) {
  const [memberId, setMemberId] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(null);
  const chosen = memberId || roster[0]?.memberId || '';
  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api(`/api/admin/societies/${society.societyId}/enroll`, { memberId: chosen, phone, pin });
      setMsg({ ok: true, text: `Linked ${r.member} to phone ${r.phone} (${r.householdSize} member${r.householdSize > 1 ? 's' : ''} on it). PIN set.` });
      setPin('');
      onDone();
    } catch (err) {
      setMsg({ ok: false, text: `Not enrolled: ${err.message}` });
    }
  };
  return (
    <form className="clerk" onSubmit={submit}>
      <h4>Enroll: link phone ↔ member <small>(max 5 members per phone, PINs unique on a phone, stored hashed)</small></h4>
      <div className="clerk-row">
        <label>
          Member
          <MemberSelect roster={roster} value={chosen} onChange={setMemberId} />
        </label>
        <label>
          Phone
          <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" size={11} placeholder="10 digits" />
        </label>
        <label>
          PIN
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" type="password" size={4} autoComplete="off" />
        </label>
        <button type="submit" disabled={!chosen || phone.length !== 10 || pin.length !== 4}>
          Enroll
        </button>
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
    </form>
  );
}

function SocietyCard({ s, refresh, demo, guide = false }) {
  const pub = Boolean(demo?.public);
  const [roster, reloadRoster] = useRoster(s.societyId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const b = s.bridge;
  const act = async (path, body) => {
    setBusy(true);
    setErr(null);
    try {
      await api(path, body);
      await refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const q = s.queries;
  const status = b.online ? 'online' : b.link === 'sim' ? 'offline (simulated)' : 'offline';
  const snapAt = b.lastSnapshot?.closedAt || b.snapshotAt;

  return (
    <section className="card society-card">
      <header>
        <div>
          <h2>
            {s.nameEn} <span className="ml">{s.nameMl}</span>
          </h2>
          <span className={`tier tier-${s.tier.toLowerCase()}`}>{s.tier}</span> <span className="muted">{TIER_NOTE[s.tier]}</span>
          {s.state && <span className="state-badge">{s.state} · {({ ml: "മലയാളം", hi: "हिन्दी", en: "English" })[s.lang] || s.lang}</span>}
        </div>
        <span className={`pill ${b.online ? 'pill-on' : 'pill-off'}`}>{status}</span>
      </header>

      <dl className="facts">
        {pub ? (
          <div><dt>Society system</dt><dd>{b.online ? 'connected' : status}{b.adapter ? ` (${b.adapter === 'csv' ? 'reads its nightly export' : 'reads its database'})` : ''}</dd></div>
        ) : (
          <div><dt>Bridge</dt><dd>{status}{b.adapter ? ` · ${b.adapter}` : ''}</dd></div>
        )}
        <div><dt>Internet</dt><dd>{b.sim.internet}{b.sim.internet === 'offline' && b.retryAttempts ? ` · retry #${b.retryAttempts}` : ''}</dd></div>
        <div><dt>Server power</dt><dd>{b.sim.serverPower.toUpperCase()}</dd></div>
        <div><dt>Last snapshot</dt><dd>{snapAt ? `${clock(snapAt)}${b.lastSnapshot ? ` · ${b.lastSnapshot.members} pushed` : ' · on box'}` : '—'}</dd></div>
        <div><dt>Cloud cache</dt><dd>{s.mode === 'RESILIENT' ? `${s.cacheEntries} member${s.cacheEntries === 1 ? '' : 's'} (encrypted, 24h)` : 'none (STRICT)'}</dd></div>
      </dl>

      {s.revertAt && <Countdown until={s.revertAt} />}

      <Segmented label="Mode" value={s.mode} busy={busy} options={[['STRICT', 'STRICT'], ['RESILIENT', 'RESILIENT']]} onChange={(mode) => act(`/api/admin/societies/${s.societyId}/mode`, { mode })} />
      <Hint show={guide}>Strict: no answers when the society is offline. Resilient: 3 figures (savings, loan balance, next due) cached for 24 h.</Hint>
      <Segmented label="Server power" value={b.sim.serverPower} busy={busy || !b.reachable} options={[['on', 'On'], ['off', 'Off']]} onChange={(v) => act(`/api/admin/societies/${s.societyId}/sim`, { serverPower: v })} />
      <Hint show={guide}>{s.tier === 'STANDARD' ? 'Off = power cut. The Bridge Box runs on its own UPS and answers from “Today’s close”.' : 'Off = the office PC is switched off. It sends a final snapshot first; answers then come from the cache.'}</Hint>
      <Segmented label="Internet" value={b.sim.internet} busy={busy || !b.reachable} options={[['broadband', 'Broadband'], ['4g', '4G (+300ms)'], ['offline', 'Offline']]} onChange={(v) => act(`/api/admin/societies/${s.societyId}/sim`, { internet: v })} />
      <Hint show={guide}>4G adds about 0.3 s. Offline = the society’s internet is down; the bridge keeps retrying.</Hint>
      {!b.reachable && <p className="err">Bridge not reachable — is its container running?</p>}
      {err && <p className="err">{err}</p>}

      <div className="counts">
        <div><b>{q.bySource.live}</b>{pub ? <abbr className="q" title="Answered from the society’s system just now">Live <span aria-hidden="true">?</span></abbr> : 'Live'}</div>
        <div><b>{q.bySource.snapshot}</b>{pub ? <abbr className="q" title="Server off: the Bridge Box answered from its closing figures (own UPS)">Today’s close <span aria-hidden="true">?</span></abbr> : 'Today’s close'}</div>
        <div><b>{q.bySource.cache}</b>{pub ? <abbr className="q" title="Society offline: answered from the encrypted 24 h cloud copy (3 figures)">Cached <span aria-hidden="true">?</span></abbr> : 'Cached'}</div>
        <div><b>{q.bySource.offline}</b>{pub ? <abbr className="q" title="Society offline and nothing cached: she was told the office hours">Offline msg <span aria-hidden="true">?</span></abbr> : 'Offline msg'}</div>
        <div><b>{q.byChannel.app}</b>App</div>
        <div><b>{q.byChannel.ivr}</b>IVR</div>
        <div><b>{q.byChannel.notice ?? 0}</b>Notices</div>
        <div className="avoided"><b>{q.officeVisitsAvoided}</b>Office visits avoided</div>
      </div>

      {s.ledgerUrl && <LedgerLink society={s} guide={guide} />}
      {s.clerkEdit !== false && <RepaymentForm society={s} roster={roster} onDone={refresh} guide={guide} />}
      <MessagePanel society={s} onDone={refresh} guide={guide} />
      {s.pairing?.enabled && <PairingPanel society={s} onDone={refresh} />}
      {demo?.public ? <p className="muted small">Enrollment is disabled in the public demo.</p> : <EnrollForm society={s} roster={roster} onDone={() => (reloadRoster(), refresh())} />}

      <details className="events" open>
        <summary>Bridge events</summary>
        <ul>
          {s.events.map((e, i) => (
            <li key={i}>
              <time>{clock(e.ts)}</time> {e.text}
            </li>
          ))}
          {!s.events.length && <li className="muted">No events yet</li>}
        </ul>
      </details>
    </section>
  );
}

/** Public demo: toggles go back to normal by themselves. */
function Countdown({ until }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((Date.parse(until) - now) / 1000));
  return (
    <p className="revert">
      ⏱ Public demo: these toggles go back to normal in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </p>
  );
}

function SuggestedDemo() {
  return (
    <section className="card suggested">
      <h3>Suggested demo</h3>
      <ol>
        <li>
          <b>Edit Lakshmi’s repayment</b> (Society A, Counter clerk), then in the app ask “Why did my loan balance go down?”
        </li>
        <li>
          Society A <b>Server power → Off</b>, then ask again: the answer says “Today’s close”.
        </li>
        <li>
          Society B <b>Server power → Off</b> (the office PC), then ask as Ramya: “Cached”.
        </li>
        <li>
          Society B <b>Send due-date reminders</b>, then open the app as Ramya: a message card.
        </li>
        <li>
          <b>Reset demo</b> when done. Toggles also turn themselves back after 5 minutes.
        </li>
      </ol>
    </section>
  );
}

function DemoBar({ demo, refresh }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const reset = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api('/api/admin/reset', {});
      const bad = Object.entries(r.societies || {}).filter(([, v]) => v !== 'ok');
      setMsg(bad.length ? `Reset done; not re-seeded: ${bad.map(([k, v]) => `${k} (${v})`).join(', ')}` : 'Demo reset: all three societies re-seeded, PIN locks, cache, notices and counters cleared.');
      await refresh();
    } catch (e) {
      setMsg(`Reset failed: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card demo-bar">
      <button type="button" onClick={reset} disabled={busy}>
        {busy ? 'Resetting…' : 'Reset demo'}
      </button>
      <span className="muted">
        Public demo: toggles revert after {demo.revertMinutes} minutes · clerk edits capped at ₹1,00,000 · rate limits {demo.limits.perMember}/hour per member and {demo.limits.perPhone}/hour per phone (production defaults: {demo.productionLimits.perMember} and {demo.productionLimits.perPhone}).
      </span>
      {msg && <p className="ok">{msg}</p>}
    </section>
  );
}

const SOURCE_EN = { live: 'Live', snapshot: "Today's close (Bridge Box on its UPS)", cache: 'Saved copy in the cloud', offline: 'Offline (office hours message)', none: 'Not answered' };

/** A5: public demo only. Steps through the existing toggles; shows the source of each answer. */
function ResilienceDrill({ societies, audit, refresh }) {
  const [sid, setSid] = useState(societies[0]?.societyId);
  const [step, setStep] = useState(-1);
  const [since, setSince] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const initial = useRef({});
  const s = societies.find((x) => x.societyId === sid) || societies[0];
  if (!s) return null;
  if (!(s.societyId in initial.current)) initial.current[s.societyId] = s.mode;
  const steps = drillSteps(s, initial.current[s.societyId]);
  const run = async (i) => {
    setBusy(true);
    setErr(null);
    try {
      for (const a of steps[i].actions) await api(a.path, a.body);
      setStep(i);
      setSince(auditMark(audit, s.societyId));
      await refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const got = step >= 0 ? latestAnswerSince(audit, s.societyId, since) : null;
  const cur = steps[step];
  return (
    <section className="card drill">
      <h3>
        Resilience drill <small className="muted">(existing toggles only · ask on the phone after each step)</small>
      </h3>
      <label>
        Society{' '}
        <select
          value={s.societyId}
          disabled={busy}
          onChange={(e) => {
            setSid(e.target.value);
            setStep(-1);
          }}
        >
          {societies.map((x) => (
            <option key={x.societyId} value={x.societyId}>
              {x.societyId} · {x.nameEn} ({x.tier})
            </option>
          ))}
        </select>
      </label>
      <ol className="drill-steps">
        {steps.map((st, i) => (
          <li key={st.id} className={i === step ? 'current' : i < step ? 'done' : ''}>
            <button type="button" onClick={() => run(i)} disabled={busy}>
              {st.title}
            </button>{' '}
            <span className="muted">expect: {SOURCE_EN[st.expect]}</span>
          </li>
        ))}
      </ol>
      {cur && (
        <p className="drill-now">
          {cur.say}
          <br />
          <b>Latest answer:</b>{' '}
          {got ? (
            <>
              <span className={`src src-${got.source}`}>{SOURCE_EN[got.source] || got.source}</span> {got.source === cur.expect ? '✓ as expected' : `(expected ${SOURCE_EN[cur.expect]})`} · {got.intent} · {got.channel}
            </>
          ) : (
            <span className="muted">waiting for a question…</span>
          )}
        </p>
      )}
      {err && <p className="err">{err}</p>}
    </section>
  );
}

export default function Admin() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [guideOpen] = usePref('guideOpen');
  const guide = Boolean(data?.demo?.public) && guideOpen !== 'closed';
  const refresh = useCallback(async () => {
    try {
      setData(await api('/api/admin/state'));
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <main className="admin">
      <header className="admin-head">
        <h1>Sahakari admin</h1>
        <span className="muted">Demo controls · simulated society systems · updates every 2s</span>
        {data && <span className={`pill ${data.ivr?.mode === 'provider' ? 'pill-on' : 'pill-sim'}`}>IVR: {data.ivr?.mode === 'provider' ? 'provider key set' : 'simulator mode'}</span>}
        {data?.speech && <span className={`pill ${data.speech.label === 'Speech: Sarvam' ? 'pill-on' : 'pill-sim'}`}>{data.speech.label}</span>}
        {data?.ai && <span className={`pill ${data.ai.chain?.length ? 'pill-on' : 'pill-sim'}`} title="AI understands the question. Numbers come only from the society's records. Shadow Guard decides what may leave.">{data.ai.label}</span>}
        {data?.ai?.guardTts && <span className="pill pill-sim" title="GUARD_TTS: what text may go to the speech provider">Voice text: {data.ai.guardTts}</span>}
        <a href="/phone">Missed-call phone →</a>
        <a href="/">Member app →</a>
      </header>
      {err && <p className="err">Cannot load admin state: {err}</p>}
      {data?.demo?.public && <DemoBar demo={data.demo} refresh={refresh} />}
      {guide && <SuggestedDemo />}
      {data?.demo?.public && <ResilienceDrill societies={data.societies} audit={data.audit} refresh={refresh} />}
      {!data && !err && <p>Loading…</p>}
      <div className="society-grid">{data?.societies.map((s) => <SocietyCard key={s.societyId} s={s} refresh={refresh} demo={data.demo} guide={guide} />)}</div>

      {data && (
        <section className="card">
          <h3>Audit log <small className="muted">(latest 40 · no balances are ever logged)</small></h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th><th>Society</th><th>Member</th><th>Phone</th><th>Channel</th><th>Intent</th><th>Source</th><th>Outcome</th><th>ms</th>
                </tr>
              </thead>
              <tbody>
                {data.audit.map((r, i) => (
                  <tr key={i}>
                    <td>{clock(r.ts)}</td><td>{r.societyId}</td><td>{r.member}</td><td>{r.phone || '—'}</td><td>{r.channel}</td><td>{r.intent}</td>
                    <td><span className={`src src-${r.source}`}>{r.source}</span></td><td>{r.outcome}</td><td>{r.latencyMs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
