// /phone — feature-phone IVR simulator. The call itself is a server-side state machine
// (cloud/ivr/session.js); this page only draws the phone, sends key presses and speaks the
// prompts it gets back (ml-IN speechSynthesis) with captions on the phone screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { speak, stopSpeaking } from './speech.js';
import { useDemo } from './demo.jsx';
import { usePref } from './prefs.js';
import { PHONE_STEPS, phoneStep, cheatSheetFor, pressNow } from './guideRules.js';
import { TraceTimeline } from './Trace.jsx';

/** S-P1 "Behind the call": the trace of the last answer, next to the phone. */
function BehindTheCall({ steps }) {
  return (
    <section className="behind-call" aria-label="Behind the call">
      <h2>Behind the call</h2>
      {steps?.length ? <TraceTimeline steps={steps} /> : <p className="muted small">Press a menu key after the PIN: each step of the answer shows here.</p>}
    </section>
  );
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const SUB = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz', 0: '+' };
const POLL_MS = 400;

const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

const fmtPhone = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;
const phoneLabel = (p) =>
  p.unregistered
    ? `Unregistered number — ${fmtPhone(p.phone)}`
    : `${p.namesMl.join(' + ')} (${p.namesEn.join(' + ')})${p.shared ? ' · shared family phone' : ''} — ${fmtPhone(p.phone)} · Society ${p.societyId}`;

/** Tiny WebAudio beeps: DTMF-ish key tone and the incoming-call ring. Created on the first tap. */
function useTones() {
  const ctx = useRef(null);
  const ensure = () => {
    if (!ctx.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx.current = new AC();
    }
    return ctx.current;
  };
  const tone = useCallback((freqs, ms, gain = 0.08) => {
    const c = ctx.current;
    if (!c) return;
    const g = c.createGain();
    g.gain.value = gain;
    g.connect(c.destination);
    for (const f of freqs) {
      const o = c.createOscillator();
      o.frequency.value = f;
      o.connect(g);
      o.start();
      o.stop(c.currentTime + ms / 1000);
    }
  }, []);
  return { ensure, key: () => tone([770, 1336], 120), ring: () => tone([440, 480], 900, 0.1) };
}

export default function Phone() {
  const [phones, setPhones] = useState(null);
  const [mode, setMode] = useState(null);
  const [pick, setPick] = useState(0);
  const [call, setCall] = useState(null); // { callId, ...view }
  const [err, setErr] = useState(null);
  const spokenSeq = useRef(0);
  const tones = useTones();
  const demo = useDemo();
  const pub = Boolean(demo.public);
  const [answerLang, setAnswerLang] = usePref('answerLang'); // public demo: call language
  const [guideOpen] = usePref('guideOpen');
  const [showHow, setShowHow] = usePref('showHow'); // S-P1: ask for the "Behind the call" trace
  const englishCall = pub && answerLang === 'en';
  const englishRef = useRef(englishCall);
  englishRef.current = englishCall;

  useEffect(() => {
    api('/api/ivr/sim/phones')
      .then((r) => {
        setPhones(r.phones);
        setMode(r.mode);
      })
      .catch((e) => setErr(e.message));
    return () => stopSpeaking();
  }, []);

  // Speak each new prompt once (not the missed-call / ringing screens: those are tones).
  useEffect(() => {
    if (!call || call.seq === spokenSeq.current) return;
    spokenSeq.current = call.seq;
    if (call.state === 'missed_call' || call.state === 'ringing' || !call.prompt) return;
    if (call.endReason === 'NO_ANSWER') return;
    // F3: the same server voice as the app (Sarvam when the key is set); the live call id lets it speak.
    const opts = { callId: call.callId, societyLang: call.prompt.lang || 'ml' };
    if (englishRef.current && call.prompt.en) speak({ textLocal: call.prompt.en, textEn: call.prompt.en, lang: 'en' }, opts);
    else speak({ textLocal: call.prompt.local ?? call.prompt.ml, textEn: call.prompt.en, lang: call.prompt.lang || 'ml' }, opts);
  }, [call]);

  // While waiting for the call-back, poll; ring while ringing.
  useEffect(() => {
    if (!call || (call.state !== 'missed_call' && call.state !== 'ringing')) return;
    if (call.state === 'ringing') tones.ring();
    const t = setInterval(async () => {
      try {
        const v = await api(`/api/ivr/sim/calls/${call.callId}`);
        if (v.state === 'ringing') tones.ring();
        setCall((c) => (c && c.callId === call.callId ? { ...c, ...v } : c));
      } catch {
        setCall(null);
      }
    }, call.state === 'ringing' ? 1500 : POLL_MS);
    return () => clearInterval(t);
  }, [call?.callId, call?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (ev) => {
    if (!call) return;
    try {
      const v = await api(`/api/ivr/sim/calls/${call.callId}/events`, ev);
      setCall((c) => (c && c.callId === call.callId ? { ...c, ...v } : c));
    } catch (e) {
      setErr(e.message);
    }
  };

  const green = async () => {
    tones.ensure();
    setErr(null);
    if (!call || call.ended) {
      const p = phones?.[pick];
      if (!p) return;
      stopSpeaking();
      spokenSeq.current = 0;
      try {
        setCall(await api('/api/ivr/sim/calls', { societyId: p.societyId, callerId: p.phone, ...(showHow === 'on' ? { trace: true } : {}) }));
      } catch (e) {
        setErr(e.message);
      }
    } else if (call.state === 'ringing') {
      send({ type: 'ANSWER' });
    }
  };

  const red = () => {
    stopSpeaking();
    if (call && !call.ended) send({ type: 'HANGUP' });
    else setCall(null);
  };

  const press = (k) => {
    tones.ensure();
    tones.key();
    if (!call || call.ended || ['idle', 'missed_call', 'ringing'].includes(call.state)) return;
    stopSpeaking(); // barge-in: a key press cuts the prompt
    send({ type: 'DTMF', digit: k });
  };

  const live = call && !call.ended;
  const p = phones?.[pick];

  let status;
  if (!call) status = 'Ready · press green to give the society a missed call';
  else if (call.state === 'missed_call') status = '📵 Missed call';
  else if (call.state === 'ringing') status = '📞 Incoming…';
  else if (call.ended) status = 'Call ended';
  else status = `📞 ${call.member ? call.member.nameEn : 'In call'}`;


  const device = (
    <div className={`fphone ${call?.state === 'ringing' ? 'ringing' : ''}`}>
      <div className="fphone-ear" />
      <div className="fphone-screen" aria-live="polite">
        <div className="fphone-status">
          <span>{status}</span>
          <span>{p ? fmtPhone(p.phone) : ''}</span>
        </div>
        {call?.prompt && (
          <div className="fphone-caption">
            <p className="ml" lang={call.prompt.lang}>{call.prompt.local ?? call.prompt.ml}</p>
            <p className="en">{call.prompt.en}</p>
          </div>
        )}
        {call?.state === 'ringing' && <p className="fphone-hint">Press green to answer</p>}
        {call?.state === 'pin' && <p className="fphone-pin" aria-label={`${call.pinLength} of 4 digits`}>{'•'.repeat(call.pinLength).padEnd(4, '–')}</p>}
      </div>
      <div className="fphone-calls">
        <button type="button" className="fkey-green" aria-label="Green: call / answer" onClick={green} disabled={live && call.state !== 'ringing'}>
          📞
        </button>
        <button type="button" className="fkey-red" aria-label="Red: end call" onClick={red}>
          ✆
        </button>
      </div>
      <div className="fphone-pad" role="group" aria-label="Keypad">
        {KEYS.map((k) => (
          <button key={k} type="button" className="fkey" onClick={() => press(k)}>
            {k}
            <small>{SUB[k] || ''}</small>
          </button>
        ))}
      </div>
    </div>
  );
  const owner = (
    <label className="phone-owner">
      This phone belongs to…
      <select value={pick} disabled={live} onChange={(e) => setPick(Number(e.target.value))}>
        {phones?.map((ph, i) => (
          <option key={`${ph.societyId}:${ph.phone}`} value={i}>
            {phoneLabel(ph)}
          </option>
        ))}
      </select>
    </label>
  );

  if (pub) {
    // Public demo (judges): plain-language heading, live English caption + "Press now:" next to the
    // phone, numbered steps with the current one highlighted, and a PIN cheat sheet for this phone.
    const members = p && !p.unregistered ? cheatSheetFor(demo.phoneBook, p.societyId, p.phone) : [];
    const step = phoneStep(call);
    return (
      <main className="phone-page pub">
        <header className="phone-head pub-head">
          <h1>
            Missed-call line — for members with feature phones
            <small>No app, no data, no reading. Simulated here.</small>
          </h1>
          <nav className="phone-nav">
            <a href="/">← Start</a>
            <a href="/admin">Admin →</a>
          </nav>
        </header>

        <div className="phone-device">{device}</div>

        <div className="phone-guide">
          <section className="phone-live" aria-live="polite">
            <h2>English: what the phone just said</h2>
            <p className="live-en">{call?.prompt?.en || (call?.state === 'ringing' ? 'Incoming call from the society…' : call?.state === 'missed_call' ? 'Missed call sent… call cut. You paid nothing.' : '—')}</p>
            <p className="press-now">
              <b>Press now:</b> {pressNow(call, members)}
            </p>
          </section>

          {owner}
          <div className="call-lang" role="group" aria-label="Call language">
            <span>Call language:</span>
            <button type="button" className={answerLang !== 'en' ? 'on' : ''} aria-pressed={answerLang !== 'en'} onClick={() => setAnswerLang('member')}>
              Member’s language
            </button>
            <button type="button" className={answerLang === 'en' ? 'on' : ''} aria-pressed={answerLang === 'en'} onClick={() => setAnswerLang('en')}>
              English
            </button>
          </div>
          {err && <p className="err">{err}</p>}
          <BehindTheCall steps={call?.lastTrace} />

          {guideOpen !== 'closed' && (
            <>
              <section className="cheat" aria-label="PIN cheat sheet">
                <h2>On this phone (fictional)</h2>
                {members.length ? (
                  <table>
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Member</th>
                        <th>PIN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((m) => (
                        <tr key={m.memberId} className={call?.member?.nameEn === m.nameEn ? 'current' : ''}>
                          <td>
                            <b>{members.length > 1 ? m.key : '—'}</b>
                          </td>
                          <td>
                            {m.nameEn} <span className="muted">{m.nameLocal}</span>
                          </td>
                          <td>
                            <code>{m.pin}</code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="muted">{p?.unregistered ? 'Nobody: this number is not registered, so the call ends at once.' : '—'}</p>
                )}
                {members.length === 1 && <p className="muted small">One member on this phone: no name to pick, straight to the PIN.</p>}
              </section>

              <ol className="phone-steps">
                {PHONE_STEPS.map((t, i) => (
                  <li key={i} className={i === step ? 'current' : i < step ? 'done' : ''}>
                    {t}
                  </li>
                ))}
              </ol>
            </>
          )}
          <p className="phone-foot">
            <span className={`pill small ${mode === 'provider' ? 'pill-on' : 'pill-sim'}`}>IVR: {mode === 'provider' ? 'provider key set' : 'simulator mode'}</span>
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="phone-page">
      <div className="phone-side">
      <header className="phone-head">
        <h1>IVR simulator <small>— feature phone, missed call, no data</small></h1>
        <span className={`pill ${mode === 'provider' ? 'pill-on' : 'pill-sim'}`}>IVR: {mode === 'provider' ? 'provider key set' : 'simulator mode'}</span>
        <a href="/admin">Admin →</a>
      </header>

      <label className="phone-owner">
        This phone belongs to…
        <select value={pick} disabled={live} onChange={(e) => setPick(Number(e.target.value))}>
          {phones?.map((ph, i) => (
            <option key={`${ph.societyId}:${ph.phone}`} value={i}>
              {phoneLabel(ph)}
            </option>
          ))}
        </select>
      </label>
      {err && <p className="err">{err}</p>}
      </div>

      <div className={`fphone ${call?.state === 'ringing' ? 'ringing' : ''}`}>
        <div className="fphone-ear" />
        <div className="fphone-screen" aria-live="polite">
          <div className="fphone-status">
            <span>{status}</span>
            <span>{p ? fmtPhone(p.phone) : ''}</span>
          </div>
          {call?.prompt && (
            <div className="fphone-caption">
              <p className="ml" lang={call.prompt.lang}>{call.prompt.local ?? call.prompt.ml}</p>
              <p className="en">{call.prompt.en}</p>
            </div>
          )}
          {call?.state === 'ringing' && <p className="fphone-hint">Press green to answer</p>}
          {call?.state === 'pin' && <p className="fphone-pin" aria-label={`${call.pinLength} of 4 digits`}>{'•'.repeat(call.pinLength).padEnd(4, '–')}</p>}
        </div>
        <div className="fphone-calls">
          <button type="button" className="fkey-green" aria-label="Green: call / answer" onClick={green} disabled={live && call.state !== 'ringing'}>
            📞
          </button>
          <button type="button" className="fkey-red" aria-label="Red: end call" onClick={red}>
            ✆
          </button>
        </div>
        <div className="fphone-pad" role="group" aria-label="Keypad">
          {KEYS.map((k) => (
            <button key={k} type="button" className="fkey" onClick={() => press(k)}>
              {k}
              <small>{SUB[k] || ''}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="phone-side">
        <label className="show-how">
          <input type="checkbox" checked={showHow === 'on'} onChange={(e) => setShowHow(e.target.checked ? 'on' : 'off')} /> Show how it works (next call)
        </label>
        {call && 'lastTrace' in call && <BehindTheCall steps={call.lastTrace} />}
      </div>
      <p className="phone-help phone-side">
        Green on idle = missed call to the society (free). The society calls back in ~2 s: press green to answer. Shared family phone? Pick
        who is calling first. The PIN is entered on the keypad only (shown as ••••, never spoken). Menu: 1 loan · 2 savings · 3 next due ·
        4 interest · 5 last transactions · 9 hear again · 0 menu · red ends the call.
      </p>
    </main>
  );
}
