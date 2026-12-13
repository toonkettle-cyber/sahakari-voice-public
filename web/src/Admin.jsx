// /admin — S-A1 society admin: what a real client sees (ADR-10, T-15). Overview (service health in
// plain words, today, recent member questions without names or amounts), Notices, Members &
// phones, Settings. No demo levers here: simulation toggles, reset, new-bridge codes and the drill are
// in the operator console. Login: ADMIN_PASSWORD_HASH (the operator's password opens it too).
// In the public demo (DEMO_PUBLIC=1, Railway) /admin keeps the judge's demo admin (DemoAdmin.jsx).
import { useCallback, useEffect, useState } from 'react';
import { Icon, Mark } from './ui.jsx';
import { localFor } from './strings.js';

const MAX_NOTICE = 300;
const LANG_EN = { ml: 'Malayalam', hi: 'Hindi', en: 'English' };
const SECTIONS = [
  ['overview', 'Overview', 'gauge'],
  ['notices', 'Notices', 'speaker'],
  ['members', 'Members & phones', 'users'],
  ['settings', 'Settings', 'edit'],
];

const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const ago = (iso) => {
  if (!iso) return null;
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : m < 120 ? `${m} minutes ago` : `${Math.round(m / 60)} hours ago`;
};

/** Service health in plain words, from the bridge status and the society's mode. -> { level, title, text } */
export function healthWords(o) {
  const b = o.bridge || {};
  const sim = b.sim || {};
  const resilient = o.society.mode === 'RESILIENT';
  const read = o.lastLiveAt ? ` · records last read ${ago(o.lastLiveAt)}` : '';
  const offRule = resilient ? 'If the office PC goes off, members hear the last saved figures (up to 24 hours old), clearly labelled.' : 'If the office PC goes off, members are told the office hours; nothing is saved outside the office.';
  if (b.online && sim.serverPower === 'off') return { level: 'warn', title: 'Power cut at the office', text: "The Bridge Box is running on its battery. Members hear today's closing figures, with the time." };
  if (b.online && sim.internet === '4g') return { level: 'warn', title: 'Working, on mobile internet', text: `Office PC connected over 4G${read}. Answers are live, a little slower.` };
  if (b.online) return { level: 'ok', title: 'Working normally', text: `${o.society.tier === 'STANDARD' ? 'Bridge Box' : 'Office PC'} connected${read}. ${offRule}` };
  return resilient
    ? { level: 'warn', title: 'Office PC not connected', text: 'Members hear the last saved figures (up to 24 hours old), clearly labelled with the time. Live answers come back when the office PC is on again.' }
    : { level: 'bad', title: 'Office PC not connected', text: 'Members are told the office hours. Live answers come back when the office PC is on again.' };
}

function Overview({ o }) {
  const h = healthWords(o);
  return (
    <>
      <section className="of-card of-health">
        <span className={`of-tile-icon${h.level === 'ok' ? '' : ` ${h.level}`}`}>
          <Icon name={h.level === 'ok' ? 'check' : h.level === 'warn' ? 'clock' : 'offline'} size={24} />
        </span>
        <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="of-label">SERVICE HEALTH</span>
          <span className="of-big">{h.title}</span>
          <p className="of-muted">{h.text}</p>
        </div>
      </section>
      <div className="of-row">
        <div className="of-stat">
          <span>Members helped today</span>
          <b>{o.today.answered}</b>
          <span>
            By app {o.today.app} · by missed call {o.today.ivr}
          </span>
        </div>
        <div className="of-stat">
          <span>Office visits or calls avoided</span>
          <b>{o.visitsAvoided}</b>
          <span>Estimated</span>
        </div>
        <div className="of-stat">
          <span>Notices heard</span>
          <b>{o.noticesHeardWeek}</b>
          <span>This week</span>
        </div>
      </div>
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>Recent member questions</h2>
          <span className="of-muted">No names or amounts are kept</span>
        </div>
        <div className="of-table">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Channel</th>
                <th>Asked about</th>
                <th>Answered from</th>
              </tr>
            </thead>
            <tbody>
              {o.recent.map((r, i) => (
                <tr key={i}>
                  <td>{hhmm(r.ts)}</td>
                  <td>{r.channel}</td>
                  <td>{r.asked}</td>
                  <td>{r.from}</td>
                </tr>
              ))}
              {!o.recent.length && (
                <tr>
                  <td colSpan={4} className="of-muted">
                    No member questions yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// The society speaks first: a notice to everyone (plain textarea: the Secretary can dictate into it
// with Wispr Flow, which types into any field; no Wispr API) and due-date reminders (first name +
// date only, never a balance).
function Notices({ o }) {
  const s = o.society;
  const L = localFor(s.lang).notice;
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
    } catch (e) {
      setMsg({ ok: false, text: `Not sent: ${e.message}` });
    } finally {
      setBusy(false);
    }
  };
  const send = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api(`/api/admin/societies/${s.societyId}/notice`, { text });
      setText('');
      return `Notice sent to all ${r.recipients} members. They hear it when they next open the app or call.`;
    });
  };
  const reminders = () =>
    run(async () => {
      const r = await api(`/api/admin/societies/${s.societyId}/reminders`, {});
      return `Due-date reminders sent to ${r.sent} of ${r.checked} members (due within 10 days). First name and date only, never a balance.`;
    });
  return (
    <div className="of-row">
      <form className="of-card" style={{ flex: '1 1 420px' }} onSubmit={send}>
        <h2>Message members</h2>
        <label className="of-field">
          <span>Dictate with Wispr Flow, or type (max {MAX_NOTICE} characters)</span>
          <span lang={s.lang} className="of-muted">
            {L.dictate}
          </span>
          <textarea rows={4} value={text} maxLength={MAX_NOTICE} lang={s.lang} onChange={(e) => setText(e.target.value.slice(0, MAX_NOTICE))} placeholder="The office will be closed on 25 December." />
        </label>
        <p className="of-muted">Don't dictate balances or account numbers. Reminders are created automatically.</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="of-muted">
            {text.length}/{MAX_NOTICE}
          </span>
          <button type="submit" className="of-btn primary" disabled={busy || !text.trim()}>
            <Icon name="check" size={18} />
            Send to all members
          </button>
        </div>
      </form>
      <section className="of-card" style={{ flex: '1 1 300px' }}>
        <h2>Due reminders</h2>
        <p className="of-muted">Members whose instalment is due within 10 days hear “{'{first name}'}, your next instalment is due on {'{date}'}.” Never a balance.</p>
        <div>
          <button type="button" className="of-btn" onClick={reminders} disabled={busy}>
            <Icon name="calendar" size={18} />
            Send due reminders now
          </button>
        </div>
      </section>
      {msg && <p className={msg.ok ? 'of-ok' : 'of-err'}>{msg.text}</p>}
    </div>
  );
}

function Members({ o }) {
  const [roster, setRoster] = useState(null);
  useEffect(() => {
    api(`/api/admin/societies/${o.society.societyId}/members`)
      .then((r) => setRoster(r.members))
      .catch(() => setRoster([]));
  }, [o.society.societyId]);
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="of-muted">Phones are linked to members at the office; each member sets her own PIN there. One family phone can serve up to 5 members, each with her own PIN. Numbers are shown by their last 4 digits only.</p>
      <div className="of-table">
        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th>Member no.</th>
              <th>Phone</th>
              <th>Members on this phone</th>
            </tr>
          </thead>
          <tbody>
            {(roster || []).map((m) => (
              <tr key={m.memberId}>
                <td>
                  <span lang={o.society.lang}>{m.nameMl}</span> <span className="of-muted">{m.nameEn}</span>
                </td>
                <td>••{m.acctLast4}</td>
                <td>{m.phoneMasked}</td>
                <td>{m.householdSize > 1 ? `${m.householdSize} (shared family phone)` : '1'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Settings({ o, onChanged }) {
  const s = o.society;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const setMode = async (mode) => {
    if (mode === s.mode) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/admin/societies/${s.societyId}/mode`, { mode });
      await onChanged();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const choice = (mode, title, sub) => (
    <label className={`of-choice${s.mode === mode ? ' on' : ''}`}>
      <input type="radio" name="mode" checked={s.mode === mode} disabled={busy} onChange={() => setMode(mode)} />
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </label>
  );
  return (
    <section className="of-card" style={{ maxWidth: 560 }}>
      <h2>When the office PC is off</h2>
      {choice('RESILIENT', 'Keep answering from saved figures', 'Up to 24 h, clearly labelled (recommended)')}
      {choice('STRICT', 'Only answer live', 'Nothing saved outside the office (strictest)')}
      {err && <p className="of-err">{err}</p>}
      <div className="of-kv">
        <span>Languages</span>
        <span>{[LANG_EN[s.lang] || s.lang, 'English'].join(', ')}</span>
      </div>
      <div className="of-kv">
        <span>Due reminders</span>
        <span>On · 10 days before</span>
      </div>
      <div className="of-kv">
        <span>Office hours</span>
        <span>10 am – 5 pm</span>
      </div>
      {s.officePhone && (
        <div className="of-kv">
          <span>Office phone (told to members when Sahakari cannot help)</span>
          <span>{s.officePhone}</span>
        </div>
      )}
    </section>
  );
}

export default function Admin() {
  const [societies, setSocieties] = useState(null);
  const [sid, setSid] = useState(null);
  const [o, setO] = useState(null);
  const [err, setErr] = useState(null);
  const [section, setSection] = useState(() => (SECTIONS.some(([k]) => `#${k}` === window.location.hash) ? window.location.hash.slice(1) : 'overview'));

  useEffect(() => {
    api('/api/societies')
      .then((list) => {
        setSocieties(list);
        setSid((cur) => cur || list[0]?.societyId || null);
      })
      .catch((e) => setErr(e.message));
  }, []);
  const refresh = useCallback(async () => {
    if (!sid) return;
    try {
      setO(await api(`/api/admin/societies/${sid}/overview`));
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  }, [sid]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  const go = (k) => {
    setSection(k);
    window.history.replaceState(null, '', `#${k}`);
  };
  const title = SECTIONS.find(([k]) => k === section)?.[1];

  return (
    <div className="of">
      <nav className="of-nav" aria-label="Society admin">
        <div className="of-brand">
          <Mark size={32} />
          <span>Sahakari Voice · Society admin</span>
        </div>
        {societies && societies.length > 1 ? (
          <select className="of-sub" value={sid || ''} onChange={(e) => (setO(null), setSid(e.target.value))} aria-label="Society" style={{ margin: '0 6px 14px' }}>
            {societies.map((s) => (
              <option key={s.societyId} value={s.societyId}>
                {s.nameEn}
              </option>
            ))}
          </select>
        ) : (
          <span className="of-sub">{o?.society.nameEn}</span>
        )}
        {SECTIONS.map(([k, label, icon]) => (
          <button key={k} type="button" className="of-link" aria-current={section === k ? 'page' : undefined} onClick={() => go(k)}>
            <Icon name={icon} size={20} />
            {label}
          </button>
        ))}
      </nav>
      <div className="of-body">
        <header className="of-head">
          <h1>{title}</h1>
          <span className="of-who">Secretary</span>
        </header>
        <main className="of-main">
          {err && <p className="of-err">Cannot load: {err}</p>}
          {!o && !err && <p className="of-muted">Loading…</p>}
          {o && section === 'overview' && <Overview o={o} />}
          {o && section === 'notices' && <Notices o={o} />}
          {o && section === 'members' && <Members o={o} />}
          {o && section === 'settings' && <Settings o={o} onChanged={refresh} />}
        </main>
      </div>
    </div>
  );
}
