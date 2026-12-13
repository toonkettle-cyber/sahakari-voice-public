// v5 login (S-M1 society, S-M2 phone, S-M3 who is speaking, S-M4 PIN / locked).
// Voice for the society and the phone number (M-LOGIN-01/02, read back and confirmed); the PIN is
// keypad only and never spoken (ADR-07). P1: before the PIN only the masked label is shown.
import { useEffect, useRef, useState } from 'react';
import { lookupPhone, loginPin } from './api.js';
import { useDemo } from './demo.jsx';
import { store } from './storage.js';
import { useSpeechRecognition, canListen, speak, primeSpeech, serverSttLive } from './speech.js';
import { needsSpeechNotice } from './convo.js';
import { matchSociety, digitsFromSpeech, readBackDigits, groupPhone } from './voiceLogin.js';
import { AppBar, Row, RowList, Button, Icon, PinPad, VoiceDock, Avatar, Sheet } from './ui.jsx';
import { makeT, Say, useJudgeEnglish } from './t.jsx';
import { localFor, LANG_EN, fill } from './strings.js';

const recLang = (lang, en) => (en ? 'en-IN' : `${lang}-IN`);

/** P4 speech notice before the first mic use on this device (OK / Type instead). */
export function SpeechNotice({ lang, onOk, onType }) {
  const LU = localFor(lang).ui;
  const text = serverSttLive() ? LU.speechNoticeSarvam : LU.speechNotice; // T-17: name the provider when one is used
  return (
    <Sheet label={text} onClose={onType}>
      <div className="sv-sheet-body">
        <p className="sv-sheet-text">
          <Icon name="shield" /> {text}
        </p>
        <div className="sv-btn-row">
          <Button kind="tonal" icon="keyboard" onClick={onType}>
            {LU.typeInstead}
          </Button>
          <Button onClick={onOk}>{LU.ok}</Button>
        </div>
      </div>
    </Sheet>
  );
}

/** Mic for a login screen: notice gate + recogniser + dock state. */
function useLoginMic({ lang, en, onHeard }) {
  const [notice, setNotice] = useState(false);
  const accepted = useRef(false);
  const mic = useSpeechRecognition({ onFinal: onHeard, onNoResult: () => {}, lang: recLang(lang, en) });
  const start = () => {
    if (mic.listening) return mic.stop();
    if (!accepted.current && needsSpeechNotice(store.get('speechNotice'))) return setNotice(true);
    primeSpeech();
    mic.start();
  };
  const accept = () => {
    store.set('speechNotice', 'ok');
    accepted.current = true;
    setNotice(false);
    primeSpeech();
    mic.start();
  };
  return { mic, start, notice, accept, dismiss: () => setNotice(false) };
}

/** Listening sheet shared by login and ask (S-M5L): live transcript, level rings, Cancel / Done. */
export function ListeningSheet({ t, en, mic, onCancel, onDone }) {
  return (
    <Sheet label={t('dock.listening')} onClose={onCancel} className="sv-listen">
      <p className="sv-listen-title">
        <Icon name="speaker" size={20} /> <Say t={t} k="sheet.listenTitle" en={en} />
      </p>
      <p className="sv-listen-text" aria-live="polite">
        {mic.interim || ' '}
        <span className="sv-caret" aria-hidden="true" />
      </p>
      <div className={`sv-rings ${mic.stage === 'speech' ? 'is-hearing' : ''}`}>
        <span className="sv-ring sv-ring-outer" aria-hidden="true" />
        <span className="sv-ring sv-ring-inner" aria-hidden="true" />
        <button type="button" className="sv-fab" onClick={onDone} aria-label={t('sheet.stopListening')}>
          <Icon name="mic" size={38} />
        </button>
      </div>
      <div className="sv-btn-row sv-listen-actions">
        <Button kind="tonal" onClick={onCancel}>
          {t('sheet.cancel')}
        </Button>
        <Button onClick={onDone}>{t('sheet.done')}</Button>
      </div>
    </Sheet>
  );
}

function LoginDock({ t, mic, onMic, onType, typeOpen }) {
  const state = mic.listening ? 'listening' : 'ready';
  return <VoiceDock state={state} label={t(mic.listening ? 'dock.listening' : 'dock.speak')} fabLabel={t('dock.speak')} typeLabel={t('dock.type')} onMic={onMic} onType={onType} typeOpen={typeOpen} disabled={!canListen} />;
}

const statusOf = (s, t) => (s.bridge?.online ? null : t('society.officeOff'));

/** S-M1 Choose society: say its name (voice-match confirm card) or search / tap the list. */
export function SocietyScreen({ societies, error, lang = 'ml', onPick }) {
  const t = makeT(lang);
  const en = useJudgeEnglish();
  const [q, setQ] = useState('');
  const [heard, setHeard] = useState(null); // { text, match }
  const searchRef = useRef(null);
  const lm = useLoginMic({
    lang,
    en,
    onHeard: (text) => {
      const match = matchSociety(text, societies || []);
      setHeard({ text, match });
      if (match) speak({ textLocal: t('society.confirm', { name: match.nameLocal || match.nameMl }), textEn: t.en('society.confirm', { name: match.nameEn }), lang }).catch(() => {});
    },
  });
  const shown = (societies || []).filter((s) => !q.trim() || [s.nameLocal, s.nameMl, s.nameEn, s.state].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <AppBar brand={t('brand')} />
      <div className="sv-main">
        <div className="sv-intro">
          <h1>
            <Say t={t} k="society.title" en={en} />
          </h1>
          <p className="sv-lead">
            <Say t={t} k="society.hint" en={en} />
          </p>
        </div>
        {error && (
          <p className="sv-banner sv-banner-error" role="alert">
            {localFor(lang).ui.netError}
          </p>
        )}
        {heard && (
          <section className="sv-confirm" aria-live="polite">
            <p className="sv-confirm-heard">
              <Icon name="mic" size={18} /> {t('society.heard', { text: heard.text })}
            </p>
            {heard.match ? (
              <>
                <p className="sv-confirm-q">{t('society.confirm', { name: heard.match.nameLocal || heard.match.nameMl })}</p>
                <div className="sv-btn-row">
                  <Button icon="check" onClick={() => onPick(heard.match)}>
                    {localFor(lang).ui.ok}
                  </Button>
                  <Button kind="outlined" onClick={() => setHeard(null)}>
                    {t('society.no')}
                  </Button>
                </div>
              </>
            ) : (
              <p className="sv-confirm-q">{t('society.noMatch')}</p>
            )}
          </section>
        )}
        <h2 className="sv-section">
          <Say t={t} k="society.orList" en={en} />
        </h2>
        <label className="sv-search">
          <Icon name="search" size={22} />
          <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('society.search')} aria-label={t('society.search')} />
        </label>
        {!societies && !error && <p className="muted">…</p>}
        <RowList>
          {shown.map((s) => (
            <Row key={s.societyId} icon="bank" title={<span lang={s.lang}>{s.nameLocal || s.nameMl}</span>} sub={[s.nameEn !== (s.nameLocal || s.nameMl) ? s.nameEn : null, s.state, s.lang === 'en' ? 'English' : null, statusOf(s, t)].filter(Boolean).join(' · ')} onClick={() => onPick(s)} />
          ))}
        </RowList>
      </div>
      <LoginDock t={t} mic={lm.mic} onMic={lm.start} onType={() => searchRef.current?.focus()} />
      {lm.mic.listening && <ListeningSheet t={t} en={en} mic={lm.mic} onCancel={lm.mic.cancel} onDone={lm.mic.stop} />}
      {lm.notice && <SpeechNotice lang={lang} onOk={lm.accept} onType={() => (lm.dismiss(), searchRef.current?.focus())} />}
    </>
  );
}

function DemoHint({ children }) {
  return (
    <p className="sv-demo-hint" lang="en">
      {children}
    </p>
  );
}

/** Login after the society: phone -> (who is speaking) -> PIN, or the locked screen. */
export function MemberLogin({ society, notice, onLogin, onChangeSociety, initialPhone = '', autoLookup = false }) {
  const lang = society.lang || 'ml';
  const t = makeT(lang);
  const LU = localFor(lang).ui;
  const en = useJudgeEnglish();
  const demo = useDemo();
  const bookFor = (ph) => demo.phoneBook?.find((x) => x.societyId === society.societyId && x.phone === ph)?.members || [];
  const persona = demo.personas?.find((x) => x.societyId === society.societyId);
  const [phone, setPhone] = useState(initialPhone);
  const [readBack, setReadBack] = useState(null); // digits heard, waiting for Yes / Fix
  const [household, setHousehold] = useState(null);
  const [member, setMember] = useState(null);
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(notice ? notice.ml : null);
  const [locked, setLocked] = useState(null); // ISO lockedUntil
  const [forgot, setForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const phoneRef = useRef(null);

  const msgOf = (key, vars = {}) => fill(LU[key], vars);

  const submitPhone = async (p = phone) => {
    if (busy) return;
    if (p.length !== 10) return setMsg(msgOf('badPhone'));
    setBusy(true);
    setMsg(null);
    try {
      const { members } = await lookupPhone({ societyId: society.societyId, phone: p });
      if (!members.length) return setMsg(msgOf('notRegistered'));
      setHousehold(members);
      if (members.length === 1) setMember(members[0]);
    } catch (e) {
      setMsg(e.status === 429 ? msgOf('tooManyTries') : e.status === 400 ? msgOf('badPhone') : msgOf('netError'));
    } finally {
      setBusy(false);
    }
  };
  // T-03: on the PIN screen the note is spoken as well as written: "never say your PIN aloud" (not in Quiet mode).
  useEffect(() => {
    if (!member || store.get('quietMode') === 'on') return;
    speak({ textLocal: t('pin.never'), textEn: t.en('pin.never'), lang }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.memberId]);
  useEffect(() => {
    if (autoLookup && initialPhone.length === 10) submitPhone(initialPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lm = useLoginMic({
    lang,
    en,
    onHeard: (text) => {
      const d = digitsFromSpeech(text);
      if (d.length !== 10) {
        setReadBack(null);
        return setMsg(t('phone.notDigits'));
      }
      setMsg(null);
      setPhone(d);
      setReadBack(d);
      const words = t('phone.digits');
      speak({ textLocal: t('phone.readBack', { digits: readBackDigits(d, words) }), textEn: t.en('phone.readBack', { digits: readBackDigits(d, t.en('phone.digits')) }), lang }).catch(() => {});
    },
  });

  const submitPin = async (value) => {
    if (value.length !== 4 || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await loginPin({ societyId: society.societyId, phone, memberId: member.memberId, pin: value });
      onLogin(r.member, phone);
    } catch (e) {
      const b = e.body || {};
      if (e.status === 401 && b.error === 'BAD_PIN') setMsg(msgOf('pinWrong', { left: b.attemptsLeft }));
      else if (e.status === 423) setLocked(b.lockedUntil || new Date(Date.now() + 15 * 60000).toISOString());
      else if (e.status === 401) {
        setMsg(msgOf('notRegistered'));
        setHousehold(null);
        setMember(null);
      } else setMsg(msgOf('netError'));
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  const typeDigit = (d) => {
    if (pin.length >= 4) return;
    const v = pin + d;
    setPin(v);
    setMsg(null);
    if (v.length === 4) submitPin(v);
  };

  const toPicker = () => {
    setMember(null);
    setPin('');
    setMsg(null);
    setLocked(null);
    if (!(household?.length > 1)) {
      setHousehold(null);
      setTimeout(() => phoneRef.current?.focus(), 0);
    }
  };
  const back = () => {
    if (member) return toPicker();
    if (household) {
      setHousehold(null);
      setMsg(null);
      return;
    }
    onChangeSociety();
  };
  const sub = society.nameLocal || society.nameMl;
  const bar = <AppBar brand={t('brand')} sub={sub} onBack={back} backLabel={t('back')} />;
  const office = society.officePhone;

  // ---- S-M4 locked (this member only) ----
  if (member && locked)
    return (
      <>
        {bar}
        <Locked t={t} en={en} until={locked} office={office} hasOthers={household?.length > 1} onOther={toPicker} onRetry={() => setLocked(null)} LU={LU} />
      </>
    );

  // ---- S-M4 PIN ----
  if (member)
    return (
      <>
        {bar}
        <div className="sv-main sv-pin-screen">
          <div className="sv-pin-who">
            <Avatar name={member.label} size={56} />
            <span className="sv-pin-name">{member.label}</span>
            {household?.length > 1 && (
              <button type="button" className="sv-link-btn" onClick={toPicker}>
                <Icon name="users" size={20} /> {t('pin.notMe')}
              </button>
            )}
          </div>
          <p className="sv-pin-title">
            <Say t={t} k="pin.title" en={en} />
          </p>
          <div className="sv-pin-dots" role="img" aria-label={t('pin.dots', { n: pin.length })}>
            {[0, 1, 2, 3].map((i) => (
              <i key={i} className={i < pin.length ? 'on' : ''} />
            ))}
          </div>
          {msg ? (
            <p className="sv-pin-msg" role="alert">
              {msg}
            </p>
          ) : (
            <p className="sv-pin-never">
              <Icon name="shield" size={18} /> {t('pin.never')}
            </p>
          )}
          <PinPad onDigit={typeDigit} onErase={() => setPin(pin.slice(0, -1))} onForgot={() => setForgot(true)} forgotLabel={t('pin.forgot')} eraseLabel={t('pin.erase')} disabled={busy} />
          {demo.public &&
            bookFor(phone)
              .filter((b) => b.memberId === member.memberId)
              .map((b) => (
                <DemoHint key={b.memberId}>
                  {b.nameEn}’s PIN is <b className="nowrap">{b.pin}</b> (fictional). Typed on the keypad, never spoken.
                </DemoHint>
              ))}
        </div>
        {forgot && (
          <Sheet label={t('pin.forgot')} onClose={() => setForgot(false)}>
            <div className="sv-sheet-body">
              <p className="sv-sheet-text">{t('pin.forgotHelp')}</p>
              <div className="sv-btn-row">
                {office && (
                  <a className="sv-btn sv-btn-filled" href={`tel:${office.replace(/[^0-9+]/g, '')}`}>
                    <Icon name="phone" size={22} /> <span>{t('menu.callOffice')}</span>
                  </a>
                )}
                <Button kind="tonal" onClick={() => setForgot(false)}>
                  {LU.ok}
                </Button>
              </div>
            </div>
          </Sheet>
        )}
      </>
    );

  // ---- S-M3 who is speaking ----
  if (household)
    return (
      <>
        {bar}
        <div className="sv-main">
          <div className="sv-intro">
            <h1>
              <Say t={t} k="picker.title" en={en} />
            </h1>
            <p className="sv-lead">{t('picker.count', { n: household.length })}</p>
          </div>
          {msg && (
            <p className="sv-banner sv-banner-error" role="alert">
              {msg}
            </p>
          )}
          <RowList>
            {household.map((m) => (
              <Row key={m.memberId} tall avatar={m.label} title={m.label} sub={en ? m.labelEn : null} onClick={() => (setMember(m), setMsg(null))} />
            ))}
          </RowList>
          {demo.public &&
            bookFor(phone).map((b) => (
              <DemoHint key={b.memberId}>
                Pick <b>{b.label} / {b.labelEn}</b> ({b.nameEn}) — PIN <b className="nowrap">{b.pin}</b>
              </DemoHint>
            ))}
        </div>
      </>
    );

  // ---- S-M2 phone number ----
  return (
    <>
      {bar}
      <div className="sv-main">
        <div className="sv-intro">
          <h1>
            <Say t={t} k="phone.title" en={en} />
          </h1>
          <p className="sv-lead">
            <Say t={t} k="phone.hint" en={en} />
          </p>
        </div>
        <form
          className="sv-phone"
          onSubmit={(e) => {
            e.preventDefault();
            submitPhone();
          }}
        >
          <label className="sv-field">
            <span className="sv-field-label">{t('phone.field')}</span>
            <span className="sv-field-row">
              <span className="sv-field-prefix" lang="en">
                +91
              </span>
              <input
                ref={phoneRef}
                className="sv-field-input"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={11}
                value={groupPhone(phone)}
                onChange={(e) => {
                  setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setReadBack(null);
                  setMsg(null);
                }}
                aria-label={t('phone.field')}
              />
            </span>
          </label>
          {msg && (
            <p className="sv-banner sv-banner-error" role="alert">
              {msg}
            </p>
          )}
          {readBack ? (
            <section className="sv-card sv-readback" aria-live="polite">
              <p className="sv-readback-head">
                <Icon name="speaker" size={18} /> {t('phone.heard')}
              </p>
              <p className="sv-readback-text">{t('phone.readBack', { digits: readBackDigits(readBack, t('phone.digits')) })}</p>
              <div className="sv-btn-row">
                <Button icon="check" onClick={() => submitPhone(readBack)} disabled={busy}>
                  {LU.ok}
                </Button>
                <Button
                  kind="tonal"
                  icon="edit"
                  onClick={() => {
                    setReadBack(null);
                    phoneRef.current?.focus();
                  }}
                >
                  {t('phone.fix')}
                </Button>
              </div>
            </section>
          ) : (
            <Button className="sv-btn-block" type="submit" disabled={busy || phone.length !== 10}>
              {t('phone.next')}
            </Button>
          )}
        </form>
        <p className="sv-note">
          <Icon name="users" size={20} /> {t('phone.shared')}
        </p>
        {demo.public && persona && (
          <DemoHint>
            Try <b>{groupPhone(persona.phone)}</b> — {persona.members.map((m) => m.nameEn).join(' and ')} ({society.nameEn}). Fictional.
          </DemoHint>
        )}
      </div>
      <LoginDock t={t} mic={lm.mic} onMic={lm.start} onType={() => phoneRef.current?.focus()} />
      {lm.mic.listening && <ListeningSheet t={t} en={en} mic={lm.mic} onCancel={lm.mic.cancel} onDone={lm.mic.stop} />}
      {lm.notice && <SpeechNotice lang={lang} onOk={lm.accept} onType={() => (lm.dismiss(), phoneRef.current?.focus())} />}
    </>
  );
}

/** mm:ss until `until` (ISO). */
export function countdown(until, nowMs = Date.now()) {
  const s = Math.max(0, Math.ceil((Date.parse(until) - nowMs) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Locked({ t, en, until, office, hasOthers, onOther, onRetry, LU }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const over = Date.parse(until) <= now;
  return (
    <div className="sv-main sv-locked">
      <span className="sv-locked-icon">
        <Icon name="lock" size={32} />
      </span>
      <h1>
        <Say t={t} k="locked.title" en={en} />
      </h1>
      <p className="sv-lead">{t('locked.body')}</p>
      <section className="sv-card sv-locked-card">
        <span className="sv-card-label">{t('locked.retryIn')}</span>
        <span className="sv-amount" role="timer" aria-live="off">
          {countdown(until, now)}
        </span>
        <div className="sv-locked-actions">
          {over ? (
            <Button onClick={onRetry}>{t('locked.tryAgain')}</Button>
          ) : (
            office && (
              <a className="sv-btn sv-btn-filled" href={`tel:${office.replace(/[^0-9+]/g, '')}`}>
                <Icon name="phone" size={22} /> <span>{t('menu.callOffice')}</span>
              </a>
            )
          )}
          <Button kind="tonal" icon="users" onClick={onOther}>
            {hasOthers ? t('locked.other') : LU.changePhone}
          </Button>
        </div>
      </section>
      <p className="sv-note">{t('locked.onlyThis')}</p>
    </div>
  );
}

