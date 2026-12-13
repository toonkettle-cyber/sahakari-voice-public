// /operator — S-OP1 operator console (Sahakari staff / demo operator only; separate login, not linked
// from any member or society page). Scenes as outlined tiles, a voice command bar (mic + text),
// act -> announce -> 10 s undo, "next judge" asks for a yes, live status and the command log.
// The words are parsed on the server by the closed grammar in shared/operatorCommands.js.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, Mark } from './ui.jsx';
import { startRecording, canRecord } from './recorder.js';

const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const LANGS = [
  ['en-IN', 'English'],
  ['ml-IN', 'മലയാളം'],
  ['hi-IN', 'हिन्दी'],
];
const MODE = { STRICT: 'strict', RESILIENT: 'resilient' };
const SOURCE = { live: 'live', snapshot: "today's close", cache: 'saved figures', offline: 'office hours msg' };
const TILE_ORDER = ['NORMAL', 'PC_OFF', 'INTERNET_4G', 'INTERNET_OFFLINE', 'RESILIENT', 'STRICT', 'BUSY_COUNTER', 'NEXT_JUDGE'];

/** Spoken announcement (browser voice, en-IN). Resolves when it has finished. */
function announce(text) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth || !text) return resolve();
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    u.onend = u.onerror = () => resolve();
    synth.speak(u);
    setTimeout(resolve, 4000 + text.length * 90);
  });
}

/** One utterance: server speech (Sarvam, when its key is set) or the browser's recognition. */
function listenOnce({ server, lang, onState }) {
  if (server && canRecord) {
    const rec = startRecording({ onSpeech: () => onState('hearing') });
    const done = rec.done.then(async ({ blob, ms, heard, aborted }) => {
      if (aborted || !heard) return '';
      onState('working');
      const r = await fetch(`/api/operator/stt?lang=${encodeURIComponent(lang)}&ms=${Math.round(ms)}`, { method: 'POST', headers: { 'content-type': (blob.type || 'audio/webm').split(';')[0] }, body: blob, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || typeof j.transcript !== 'string') throw new Error(j.error || 'speech service error');
      return j.transcript.trim();
    });
    return { done, stop: rec.stop, abort: rec.abort };
  }
  if (!SR) return { done: Promise.reject(new Error('This browser has no speech recognition: type the command.')), stop() {}, abort() {} };
  const r = new SR();
  r.lang = lang;
  r.interimResults = false;
  r.maxAlternatives = 1;
  const done = new Promise((resolve, reject) => {
    let text = '';
    r.onresult = (e) => (text = e.results[0]?.[0]?.transcript || '');
    r.onerror = (e) => (e.error === 'no-speech' || e.error === 'aborted' ? resolve('') : reject(new Error(`microphone: ${e.error}`)));
    r.onend = () => resolve(text.trim());
  });
  r.start();
  return { done, stop: () => r.stop(), abort: () => r.abort() };
}

function UndoButton({ until, onUndo }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.ceil((Date.parse(until) - Date.now()) / 1000);
  if (left <= 0) return null;
  return (
    <button type="button" className="of-btn primary" onClick={onUndo}>
      <Icon name="replay" size={18} />
      Undo · {left} s
    </button>
  );
}

/** Moved from the society admin (G2): one-time code for a new bridge (Windows installer on an office PC). */
function PairButton({ societyId }) {
  const [code, setCode] = useState(null);
  const [err, setErr] = useState(null);
  const make = async () => {
    setErr(null);
    try {
      setCode(await api(`/api/operator/societies/${societyId}/pairing-code`, {}));
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <span>
      {code ? <code title={`single use, valid until ${new Date(code.expiresAt).toLocaleString('en-IN')}`}>{code.code}</code> : <button type="button" className="of-btn small" onClick={make}>Pairing code</button>}
      {err && <span className="of-err"> {err}</span>}
    </span>
  );
}

function SceneTile({ id, scene, active, societies, onRun, busy }) {
  const on = active === id;
  const body = (
    <>
      <b>{scene.title}</b>
      <span>{scene.hint}</span>
      <q>{scene.say}</q>
    </>
  );
  if (!scene.perSociety)
    return (
      <div className={`op-tile${on ? ' on' : ''}`}>
        <button type="button" className="whole" disabled={busy} onClick={() => onRun({ scene: id })} aria-pressed={on}>
          {body}
        </button>
      </div>
    );
  return (
    <div className={`op-tile${on ? ' on' : ''}`} role="group" aria-label={scene.title}>
      {body}
      <div className="op-socs">
        {societies.map((s) => (
          <button key={s.societyId} type="button" className="of-btn small" disabled={busy} onClick={() => onRun({ scene: id, societyId: s.societyId })}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Operator() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [heard, setHeard] = useState(null);
  const [reply, setReply] = useState(null);
  const [typed, setTyped] = useState('');
  const [mic, setMic] = useState('idle'); // idle | listening | hearing | working
  const [lang, setLang] = useState('en-IN');
  const [busy, setBusy] = useState(false);
  const listening = useRef(null);

  const refresh = useCallback(async () => {
    try {
      setData(await api('/api/operator/state'));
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

  const serverStt = data?.speech?.stt === 'sarvam';

  const listen = useCallback(
    async (then) => {
      if (listening.current) {
        listening.current.stop();
        return;
      }
      setMic('listening');
      setErr(null);
      const l = listenOnce({ server: serverStt, lang, onState: setMic });
      listening.current = l;
      try {
        const text = await l.done;
        if (text) await then(text);
      } catch (e) {
        setErr(e.message);
      } finally {
        listening.current = null;
        setMic('idle');
      }
    },
    [serverStt, lang],
  );

  const run = useCallback(
    async (body) => {
      setBusy(true);
      try {
        const r = await api('/api/operator/command', body);
        setReply(r);
        setData((d) => (d ? { ...d, ...r, log: d.log } : d));
        refresh();
        await announce(r.say);
        // "next judge" by voice: listen once more for the spoken yes
        if (r.confirm && body.by === 'voice') listen((t) => (setHeard(t), run({ text: t, by: 'voice' })));
      } catch (e) {
        setErr(e.message);
      } finally {
        setBusy(false);
      }
    },
    [refresh, listen],
  );

  const onMic = () => listen((t) => (setHeard(t), run({ text: t, by: 'voice' })));
  const onType = (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    setHeard(typed.trim());
    run({ text: typed.trim(), by: 'tap' });
    setTyped('');
  };

  const societies = data?.societies || [];
  const micLabel = { idle: 'Speak a command', listening: 'Listening… tap to stop', hearing: 'Hearing you… tap to stop', working: 'Working it out…' }[mic];

  return (
    <div className="of">
      <nav className="of-nav" aria-label="Operator">
        <div className="of-brand">
          <Mark size={32} />
          <span>Sahakari Voice · Operator</span>
        </div>
        <span className="of-sub">Operator only · separate login · never shown to societies</span>
        <a href="#scenes" aria-current="page">
          <Icon name="gauge" size={20} />
          Scenes
        </a>
        <a href="#societies">
          <Icon name="bank" size={20} />
          Societies
        </a>
        <a href="#log">
          <Icon name="list" size={20} />
          Command log
        </a>
        <a href="/operator/card" target="_blank" rel="noopener">
          <Icon name="pass" size={20} />
          Test-members card
        </a>
        <a href="/admin">
          <Icon name="users" size={20} />
          Society admin
        </a>
        {data && (
          <div className="of-foot">
            {data.speech?.label}
            <br />
            {data.ai?.label}
            <br />
            IVR: {data.ivr?.mode === 'provider' ? 'provider key set' : 'simulator mode'}
          </div>
        )}
      </nav>
      <div className="of-body">
        <header className="of-head">
          <h1>Scenes</h1>
          <span className="of-who">Operator · demo</span>
        </header>
        <main className="of-main">
          <section className="of-card op-bar" aria-live="polite">
            <button type="button" className={`op-mic${mic !== 'idle' ? ' listening' : ''}`} aria-label={micLabel} title={micLabel} onClick={onMic} disabled={busy && mic === 'idle'}>
              <Icon name={mic === 'idle' ? 'mic' : 'close'} size={26} />
            </button>
            <div className="op-said">
              <span className="heard">{mic !== 'idle' ? micLabel : heard ? `Heard “${heard}”` : 'Say a scene name, “status” or “undo”.'}</span>
              <span className="done">{reply?.say || 'Ready.'}</span>
            </div>
            {data?.undoUntil && <UndoButton until={data.undoUntil} onUndo={() => run({ scene: 'UNDO', by: 'tap' })} />}
            {data?.confirmPending && (
              <>
                <button type="button" className="of-btn primary" onClick={() => run({ scene: 'YES', by: 'tap' })} disabled={busy}>
                  Yes, next judge
                </button>
                <button type="button" className="of-btn" onClick={() => run({ scene: 'NO', by: 'tap' })} disabled={busy}>
                  Cancel
                </button>
              </>
            )}
            <form className="op-type" onSubmit={onType}>
              <input type="text" value={typed} onChange={(e) => setTyped(e.target.value.slice(0, 200))} placeholder="Or type a command, e.g. power cut at Periyar" aria-label="Type a command" />
              <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Command language">
                {LANGS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <button type="submit" className="of-btn" disabled={busy || !typed.trim()}>
                Do it
              </button>
            </form>
          </section>
          {err && <p className="of-err">{err}</p>}
          <p className="of-muted" id="scenes">
            Say a scene name, “status” or “undo”. One command changes one scene; “next judge” asks you to say yes.
          </p>
          <div className="op-tiles">
            {data &&
              TILE_ORDER.filter((id) => data.scenes?.[id]).map((id) => <SceneTile key={id} id={id} scene={data.scenes[id]} active={data.active} societies={societies} busy={busy} onRun={(b) => run({ ...b, by: 'tap' })} />)}
          </div>
          <div className="of-row">
            <section className="of-card" style={{ flex: '1 1 360px' }} id="societies">
              <h2>Live status</h2>
              {societies.map((s) => {
                const off = !s.online;
                const warn = s.online && (s.internet === '4g' || s.serverPower === 'off');
                return (
                  <div className="op-status-row" key={s.societyId}>
                    <span>
                      {s.name} ({s.societyId}) · {s.tier === 'STANDARD' ? 'Bridge Box' : 'office PC'}
                    </span>
                    <span>
                      <span className={`of-dot${off ? ' off' : warn ? ' warn' : ''}`} aria-hidden="true" />
                      {off ? 'Offline' : 'Live'}
                      {s.internet === '4g' ? ' · 4G' : ''}
                      {s.serverPower === 'off' ? ' · PC off' : ''} · {MODE[s.mode]}
                      {s.lastSource ? ` · last: ${SOURCE[s.lastSource] || s.lastSource}` : ''}
                    </span>
                  </div>
                );
              })}
              {societies.map((s) => (
                <div className="op-status-row" key={`x${s.societyId}`}>
                  <span className="of-muted">{s.name}: {s.ledgerUrl ? <a href={s.ledgerUrl} target="_blank" rel="noopener noreferrer">counter software (SocietyLedger, demo)</a> : 'no counter software link'}</span>
                  {data?.pairing && <PairButton societyId={s.societyId} />}
                </div>
              ))}
              <div>
                <button type="button" className="of-btn small" onClick={() => run({ scene: 'STATUS', by: 'tap' })} disabled={busy}>
                  <Icon name="speaker" size={18} />
                  Read status aloud
                </button>
              </div>
            </section>
            <section className="of-card" style={{ flex: '1 1 360px' }} id="log">
              <h2>Command log</h2>
              {(data?.log || []).slice(0, 12).map((r, i) => (
                <div className="op-log-row" key={i}>
                  <time>{hhmm(r.ts)}</time>
                  <span className="cmd">
                    {r.by === 'voice' ? `“${r.command}”` : r.command} <span className="of-muted">· {r.outcome.toLowerCase().replace(/_/g, ' ')}</span>
                  </span>
                  <span className="by">{r.by}</span>
                </div>
              ))}
              {!data?.log?.length && <p className="of-muted">No commands yet.</p>}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
