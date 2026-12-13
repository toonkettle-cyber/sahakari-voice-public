// Judge view (public demo, desktop width): an introduction for a cold visitor and the guide on the
// left; the real member app in a phone frame on the right. The framed app is the normal app at
// /?embed=1 — same keypad, mic, chat, privacy behaviour and APIs. "Use this member" only pre-fills
// the phone; the PIN is typed in the frame.
import { useEffect, useRef, useState } from 'react';
import { getSocieties } from './api.js';
import { EMBED_URL, useMemberMessage } from './judgeView.js';
import { localFor, LANG_EN } from './strings.js';
import { setPref } from './prefs.js';
import { GUIDE_EVENT } from './demo.jsx';
import { Icon, Mark } from './ui.jsx';

const LANG_LABEL = { ml: 'മലയാളം · Malayalam', hi: 'हिन्दी · Hindi', en: 'English' };
const fmtPhone = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;

export function Intro() {
  return (
    <div className="intro">
      <p>
        <b>The problem.</b> 32 crore Indians belong to co-operative societies; to learn a loan balance she must phone or visit the office.
      </p>
      <p>
        <b>Sahakari Voice.</b> She asks by voice, in her own language, and hears a live answer from her society’s own records.
      </p>
    </div>
  );
}

/** B4: what makes it different, as four icon tiles. */
export const DIFFERENT = [
  ['bank', 'No new software at the society', 'A small bridge reads the books they already use.'],
  ['shield', 'Ledgers never leave the office', 'Read-only, allowlisted questions; no balances in the cloud.'],
  ['phone', 'Any phone', 'App by voice, or a missed call from a basic phone.'],
  ['offline', 'Works when the office is offline', 'Today’s close or saved figures, always labelled.'],
];

export function Tiles() {
  return (
    <ul className="judge-tiles">
      {DIFFERENT.map(([icon, title, sub]) => (
        <li key={title}>
          <span className="sv-tile">
            <Icon name={icon} />
          </span>
          <b>{title}</b>
          <span>{sub}</span>
        </li>
      ))}
    </ul>
  );
}

/** All three societies, one row per member: phone, the masked label she picks, PIN, an example. */
export function MembersTable({ demo, societies, onUse, compact = false }) {
  const nameOf = (id) => societies?.find((s) => s.societyId === id);
  return (
    <div className={`members ${compact ? 'members-compact' : ''}`}>
      {demo.personas.map((p) => {
        const s = nameOf(p.societyId);
        const L = localFor(p.lang);
        return (
          <section key={p.societyId} className="members-society">
            <header className="ms-head">
              <div className="ms-name">
                <b className="ms-local">{s?.nameMl || `Society ${p.societyId}`}</b>
                <span className="ms-en">{s?.nameEn}</span>
                <span className="ms-meta">
                  Society {p.societyId} · {p.state} · {LANG_LABEL[p.lang] || p.lang} · <span className={`tier tier-${p.tier.toLowerCase()}`}>{p.tier}</span>
                </span>
              </div>
              <p className="ms-example">
                <span lang={p.lang}>“{L.examples[0]}”</span> — <i>{LANG_EN.examples[0]}</i>
              </p>
            </header>
            <ul className="ms-rows">
              {p.members.map((m) => (
                <li key={m.memberId} className="ms-row">
                  <span className="ms-who">
                    <b>{m.nameEn}</b> <span className="muted">{m.nameLocal}</span>
                    {m.featurePhone && <span className="ms-fp" title="Feature phone: try /phone"> · basic phone</span>}
                  </span>
                  <span className="ms-phone">
                    <code>{fmtPhone(p.phone)}</code>
                    {p.members.length > 1 && <small> shared</small>}
                  </span>
                  <span className="ms-pick">
                    pick <b>{m.label} / {m.labelEn}</b>
                  </span>
                  <span className="ms-pin nowrap">
                    PIN <code>{m.pin}</code>
                  </span>
                  <button type="button" className="btn btn-small ms-use" onClick={() => onUse(p)} disabled={!s}>
                    Use this member
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function GuideLinks({ demo }) {
  return (
    <div className="judge-links">
      <a className="btn" href="/phone">
        Missed-call phone (/phone)
      </a>
      <a className="btn btn-secondary" href="/admin">
        Admin (/admin)
      </a>
      <a className="btn btn-secondary" href={demo.links?.github} target="_blank" rel="noopener">
        GitHub
      </a>
      <a className="btn btn-secondary" href={demo.links?.deck} target="_blank" rel="noopener">
        Pitch deck
      </a>
    </div>
  );
}

export function TrySteps({ onFirst, firstLabel = 'Use Lakshmi' }) {
  return (
    <ol className="try-steps">
      <li>
        <span>
          <b>Pick a member</b> in the table and press “Use this member”. Best on Chrome; allow the microphone when asked.
        </span>
        {onFirst && (
          <button type="button" className="btn btn-small" onClick={onFirst}>
            {firstLabel}
          </button>
        )}
      </li>
      <li>
        <span>
          <b>Enter the PIN</b> on the keypad (it is in the table, and shown under the keypad).
        </span>
      </li>
      <li>
        <span>
          <b>Tap the mic and ask — English is fine:</b> “What is my loan balance?”, then “When is my next instalment?”. Malayalam: “ലോണിൽ ഇനി
          എത്ര അടക്കണം?” (How much is left on my loan?) · Hindi: “मेरा लोन कितना बाकी है?” (How much of my loan is left?). Say “that’s all” to
          finish.
        </span>
        <button type="button" className="btn btn-small btn-secondary" onClick={() => setPref('answerLang', 'en')}>
          Answers in English
        </button>
      </li>
      <li>
        <span>
          <b>Then</b> open the missed-call phone, or the admin to change data live and ask again.
        </span>
        <span className="step-btns">
          <a className="btn btn-small btn-secondary" href="/phone">
            /phone
          </a>
          <a className="btn btn-small btn-secondary" href="/admin">
            /admin
          </a>
        </span>
      </li>
    </ol>
  );
}

export const LAPTOP_NOTE =
  'On a laptop, Malayalam answers may be read in English (Chrome often has no Malayalam voice) — the Malayalam text stays on screen. Hindi voices are usually built in. 3 wrong PINs lock that member for 15 minutes: use Reset demo on /admin.';

export default function Judge({ demo }) {
  const frame = useRef(null);
  const [societies, setSocieties] = useState(null);
  const [used, setUsed] = useState(null);
  useEffect(() => {
    getSocieties()
      .then(setSocieties)
      .catch(() => setSocieties([]));
  }, []);

  const guideRef = useRef(null);
  useEffect(() => {
    const show = () => guideRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    window.addEventListener(GUIDE_EVENT, show);
    return () => window.removeEventListener(GUIDE_EVENT, show);
  }, []);

  const use = (p) => {
    frame.current?.contentWindow?.postMessage(useMemberMessage(p), window.location.origin);
    setUsed(p.societyId);
  };

  const byId = (id) => demo.personas.find((p) => p.societyId === id);
  const [ml, hi] = [byId('A') || demo.personas[0], byId('C') || demo.personas.at(-1)];
  return (
    <main className="judge judge-v5">
      <section className="judge-guide" ref={guideRef} aria-label="Introduction and judge's guide">
        <header className="judge-head">
          <Mark />
          <h1>Sahakari Voice — ask your co-operative society, by voice</h1>
        </header>
        <Intro />
        <div className="judge-hero">
          <button type="button" className="sv-btn sv-btn-filled" onClick={() => use(ml)}>
            <Icon name="mic" /> <span>Try in Malayalam ({ml?.members[0]?.nameEn})</span>
          </button>
          <button type="button" className="sv-btn sv-btn-filled" onClick={() => use(hi)}>
            <Icon name="mic" /> <span>Try in Hindi ({hi?.members[0]?.nameEn})</span>
          </button>
          <a className="sv-btn sv-btn-tonal" href="/phone">
            <Icon name="phone" /> <span>Call from a basic phone</span>
          </a>
        </div>
        {used ? (
          <p className="used-note">Phone filled in on the right — tap her name, type the PIN shown under the keypad, then tap the mic. English is fine.</p>
        ) : (
          <p className="judge-how">Press a button, type the PIN shown under the keypad, tap the mic and ask “What is my loan balance?”. Say “that’s all” to finish.</p>
        )}

        <h2 className="judge-h2">What makes it different</h2>
        <Tiles />

        <details className="judge-members">
          <summary>All test members (phones, PINs, examples)</summary>
          <MembersTable demo={demo} societies={societies} onUse={use} />
          <p className="judge-note">{LAPTOP_NOTE}</p>
        </details>
        <GuideLinks demo={demo} />
      </section>

      <section className="judge-device" aria-label="Member app on a phone">
        <div className="phone-frame">
          <iframe ref={frame} src={EMBED_URL} title="Sahakari member app" allow="microphone; autoplay" />
        </div>
        <p className="judge-device-caption">The real member app — same as on a phone</p>
      </section>
    </main>
  );
}
