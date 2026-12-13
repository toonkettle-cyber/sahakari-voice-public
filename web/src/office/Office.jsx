// Sahakari Voice — Office desk (S-O*, v5 office look). Served by the bridge on the office PC at
// http://127.0.0.1:7070/office. Staff UI in English; Malayalam heard by the mic is shown as heard.
// "Runs on this office PC · nothing sent to the cloud."
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, Mark, PinPad } from '../ui.jsx';
import { office, setSession, hasSession, whenSignedOut } from './api.js';
import { pages } from './pages.jsx';

export const NAV = [
  ['today', 'Today', 'gauge'],
  ['ask', 'Ask the books', 'search'],
  ['slip', 'Counter slip', 'edit'],
  ['daybook', 'Day book', 'list'],
  ['notices', 'Notices & reminders', 'speaker'],
  ['activity', 'Activity log', 'clock'],
  ['out', 'What left the office', 'shield'],
  ['minutes', 'Committee minutes', 'quiet'],
];
const IDLE_MS = 5 * 60 * 1000;

const pageFromPath = () => {
  const p = window.location.pathname.replace(/^\/office\/?/, '').split('/')[0];
  if (p === 'member-view') return 'member-view';
  return NAV.some(([k]) => k === p) ? p : 'today';
};

function SignIn({ onIn }) {
  const [staff, setStaff] = useState([]);
  const [who, setWho] = useState(null);
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    office('staff')
      .then((r) => setStaff(r.staff))
      .catch(() => setMsg('The bridge is not answering. Is the Sahakari Bridge service running?'));
  }, []);
  const tryPin = async (p) => {
    try {
      const r = await office('signin', { id: who.id, pin: p });
      setSession(r.session);
      onIn(r.staff);
    } catch (e) {
      setPin('');
      const b = e.body || {};
      setMsg(b.error === 'LOCKED' ? `Locked after 3 wrong PINs. Try again after ${new Date(b.lockedUntil).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.` : `Wrong PIN. ${b.left ?? ''} ${b.left === 1 ? 'try' : 'tries'} left.`);
    }
  };
  const digit = (d) => {
    if (pin.length >= 6) return;
    const p = pin + d;
    setPin(p);
    setMsg('');
    if (p.length === 4) tryPin(p);
  };
  return (
    <div className="of of-signin">
      <div className="of-card of-signin-card">
        <div className="of-brand">
          <Mark size={32} />
          <span>Sahakari Voice · Office</span>
        </div>
        <p className="of-muted">Runs on this office PC · nothing sent to the cloud.</p>
        {!who ? (
          <>
            <h2>Who is at the desk?</h2>
            <div className="of-staff-list">
              {staff.map((s) => (
                <button key={s.id} type="button" className="of-choice" onClick={() => (setWho(s), setMsg(''))}>
                  <Icon name="users" />
                  <span>
                    <b>{s.label}</b>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>{who.label} — staff PIN</h2>
            <p className="of-muted">PIN on the keypad only. Never say it aloud.</p>
            <div className="of-pin-dots" aria-label={`${pin.length} digits entered`}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={i < pin.length ? 'on' : ''} />
              ))}
            </div>
            <PinPad onDigit={digit} onErase={() => setPin(pin.slice(0, -1))} onForgot={() => (setWho(null), setPin(''))} forgotLabel="Back" eraseLabel="Delete" />
          </>
        )}
        {msg && (
          <p className="of-err" role="alert">
            {msg}
          </p>
        )}
      </div>
    </div>
  );
}

export default function Office() {
  const [me, setMe] = useState(null);
  const [bridge, setBridge] = useState({});
  const [page, setPage] = useState(pageFromPath);
  const [ctx, setCtx] = useState({}); // cross-page hand-offs (e.g. a member to show)
  const lastAct = useRef(Date.now());

  // Lock, sign-out or an expired session: forget the member on screen and go back to Today, so
  // the next staff member to sign in never sees the previous one's member or answer.
  const signedOut = useCallback(() => {
    setMe(null);
    setCtx({});
    setPage('today');
    if (window.location.pathname !== '/office') window.history.replaceState({}, '', '/office');
  }, []);

  const lock = useCallback(async () => {
    try {
      await office('signout');
    } catch {
      /* already out */
    }
    setSession(null);
    signedOut();
  }, [signedOut]);

  useEffect(() => {
    whenSignedOut(signedOut);
    if (hasSession())
      office('me')
        .then((r) => (setMe(r.staff), setBridge(r.bridge || {})))
        .catch(() => setMe(null));
  }, []);

  // idle lock after 5 minutes (O-LOGIN-01); the server locks the session too
  useEffect(() => {
    if (!me) return undefined;
    const touch = () => (lastAct.current = Date.now());
    const ev = ['mousedown', 'keydown', 'touchstart'];
    ev.forEach((e) => window.addEventListener(e, touch));
    const t = setInterval(() => {
      if (Date.now() - lastAct.current > IDLE_MS) lock();
      else office('me').then((r) => setBridge(r.bridge || {})).catch(() => {});
    }, 20000);
    return () => {
      ev.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(t);
    };
  }, [me, lock]);

  useEffect(() => {
    const on = () => setPage(pageFromPath());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);

  const go = useCallback((k, extra) => {
    if (extra) setCtx((c) => ({ ...c, ...extra }));
    window.history.pushState({}, '', k === 'today' ? '/office' : `/office/${k}`);
    setPage(k);
  }, []);

  if (!me) return <SignIn onIn={(s) => (setMe(s), (lastAct.current = Date.now()))} />;

  const Page = pages[page] || pages.today;
  if (page === 'member-view') return <Page me={me} ctx={ctx} go={go} />;
  const title = (NAV.find(([k]) => k === page) || NAV[1])[1];
  const online = bridge.state === 'connected';
  return (
    <div className="of of-office">
      <nav className="of-nav" aria-label="Office desk">
        <div className="of-brand">
          <Mark size={32} />
          <span>
            Sahakari Voice · Office
            <br />
            <small className="of-muted">{bridge.societyName || 'Society office'}</small>
          </span>
        </div>
        <div style={{ height: 12 }} />
        {NAV.map(([k, label, icon]) => (
          <button key={k} type="button" className="of-link" aria-current={page === k ? 'page' : undefined} onClick={() => go(k)}>
            <Icon name={icon} size={20} />
            {label}
          </button>
        ))}
        <div className="of-foot">
          <span className={`of-dot${online ? '' : ' off'}`} />
          {online ? 'Bridge online' : 'Bridge offline'} · runs on this office PC
          <br />
          Office data is never sent to the cloud.
        </div>
      </nav>
      <div className="of-body">
        <header className="of-head">
          <h1>{title}</h1>
          <span className="of-who">{me.label}</span>
          <button type="button" className="of-btn small" onClick={lock}>
            <Icon name="lock" size={18} />
            Lock
          </button>
        </header>
        <main className="of-main">
          <Page me={me} ctx={ctx} go={go} bridge={bridge} />
        </main>
      </div>
    </div>
  );
}
