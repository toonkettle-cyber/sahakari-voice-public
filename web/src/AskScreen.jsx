// S-M5 home + S-M6 answers + S-M7 unclear / boundary + S-M10 account sheet (v5 "native Android").
// Layout: top app bar · the conversation (scrolls, gets most of the screen) · the voice dock (the
// only fixed element). Conversation mode (on by default): after an answer is spoken it asks
// "വേറെ എന്തെങ്കിലും അറിയണോ?" and listens again by itself, until she says "മതി", stays silent
// twice, or taps the mic. Tap while speaking = barge-in.
import { useEffect, useRef, useState } from 'react';
import { EN, AGE, fill, LANG_EN, localFor } from './strings.js';
import { useSpeechRecognition, canListen, speak, stopSpeaking, primeSpeech, micErrorKind, noResultReply, ratePref, chooseSpeechRate } from './speech.js';
import { afterSpeaking, idleExpired, needsSpeechNotice, LISTEN_DELAY_MS, isEcho, onLoopSilence, escalation, shouldOfferQuietTip } from './convo.js';
import { ask, getInbox, markHeard } from './api.js';
import { askWithRetry, speechErrorAction } from './resilience.js';
import { store } from './storage.js';
import { initialTalkLang, TALK_LANG_KEY } from './opening.js';
import InstallHint from './InstallHint.jsx';
import Trace from './Trace.jsx';
import { usePref } from './prefs.js';
import { useDemo } from './demo.jsx';
import { listenLang, speechFor, ENGLISH_CHIPS } from './guideRules.js';
import { AppBar, Row, RowList, Button, Icon, VoiceDock, Sheet, Avatar, TextButton } from './ui.jsx';
import { dockState, fabAction, dockLabelKey } from './dock.js';
import { answerCards, sourceChip, helpRows, rowIcon } from './answerView.js';
import { Card } from './Cards.jsx';
import { ListeningSheet, SpeechNotice } from './Login.jsx';
import { makeT, useJudgeEnglish } from './t.jsx';
import { clock } from './fmt.js';
import Onboarding from './Onboarding.jsx';
import ShowPass from './ShowPass.jsx';
import { needsGuide, markGuideDone } from './onboarding.js';

/** "2 മിനിറ്റ്" / "2 min", "3 മണിക്കൂർ" / "3 h" — same units as the spoken freshness phrase. */
export function age(iso, lang, nowMs = Date.now()) {
  const mins = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000));
  const A = AGE[lang] || localFor(lang).age;
  if (mins < 1) return A.justNow;
  return mins < 60 ? fill(A.min, { n: mins }) : fill(A.hour, { n: Math.floor(mins / 60) });
}

const localText = (r) => r.textLocal ?? r.textMl;
let nextId = 1;
const tel = (p) => `tel:${String(p).replace(/[^0-9+]/g, '')}`;

export default function AskScreen({ society, member, onLogout, onSessionEnded, onSafeLogout = onLogout, onSwitchMember = onLogout, extraCards, accountExtras, onAnswered }) {
  const lang = society.lang || 'ml';
  const L = localFor(lang);
  const LU = L.ui;
  const t = makeT(lang);
  const judgeEn = useJudgeEnglish();

  const [thread, setThread] = useState([]); // [{ id, who: 'me' | 'bot', text?, reply? }]
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [netError, setNetError] = useState(false);
  const [slow, setSlow] = useState(false); // A4: "The society system is slow. Trying again…"
  const [typing, setTyping] = useState(!canListen);
  const [typed, setTyped] = useState('');
  const [voice, setVoice] = useState(null); // 'ml' | 'hi' | 'en' | 'none'
  const [answered, setAnswered] = useState(false);
  const [stopped, setStopped] = useState(false); // loop stopped after silence, or M-ASK-05 paused
  const [openTrace, setOpenTrace] = useState(null); // id of the turn whose trace is open
  const [menu, setMenu] = useState(false);
  // B9.7 S-M12a: the voice guide, once per member per device (replay from the account sheet)
  const [guide, setGuide] = useState(() => needsGuide(member.memberId));
  // B9.6 S-M15: the office pass
  const [pass, setPass] = useState(false);
  const [convoMode, setConvoMode] = useState(() => store.get('convoMode') !== 'off');
  const convoRef = useRef(convoMode);
  convoRef.current = convoMode;
  const demo = useDemo();
  const [answerPref] = usePref('answerLang');
  // S-M11: "Show how it works" — ask for the answer trace (the public demo always sends one).
  const [showHow, setShowHow] = usePref('showHow');
  const showHowRef = useRef(showHow);
  showHowRef.current = showHow;
  // F5: her speaking speed (slow by default for Malayalam societies), kept on the device and in the session.
  const [chosenRate] = usePref('speechRate');
  const rate = ratePref(chosenRate, lang);
  const setRate = chooseSpeechRate;
  useEffect(() => {
    if (chosenRate) chooseSpeechRate(chosenRate); // a choice made on this device reaches the new session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // M-ASK-05 language switch / S-M10 language: 'en' = she speaks (and hears) English; null = society language.
  const [talkLang, setTalkLang] = useState(() => initialTalkLang(store.get(TALK_LANG_KEY), lang)); // S-M0 choice
  const answerLang = (demo.public && answerPref === 'en') || talkLang === 'en' ? 'en' : 'member';
  const answerLangRef = useRef(answerLang);
  answerLangRef.current = answerLang;
  const say = (r) => speechFor(r, answerLangRef.current, lang);
  // P2: Quiet mode — answers shown, not spoken. Remembered on this device.
  const [quiet, setQuiet] = useState(() => store.get('quietMode') === 'on');
  const quietRef = useRef(quiet);
  quietRef.current = quiet;
  const [quietTipAt, setQuietTipAt] = useState(null); // turn id the one-time tip sits under
  const quietTipShown = useRef(false);
  // P4: one-time notice before the mic is first used on this device.
  const [speechNotice, setSpeechNotice] = useState(false);
  const noticeOk = useRef(false); // also accepted for this screen if browser storage is blocked
  const noticeDeclined = useRef(false); // "Type instead": ask again only when she taps the mic
  const mustShowNotice = () => !noticeOk.current && needsSpeechNotice(store.get('speechNotice'));
  // P3: logout after 3 minutes with no question.
  const lastActivity = useRef(Date.now());
  const touch = () => (lastActivity.current = Date.now());
  const active = useRef(false); // the hands-free loop is running
  const gen = useRef(0); // bumped on barge-in / stop: pending continuations check it and give up
  const silent = useRef(0); // consecutive no-speech results
  const spokenRef = useRef([]); // what Sahakari said last (to ignore its own voice coming back through the mic)
  const endRef = useRef(null);
  const micRef = useRef(null);
  const typeRef = useRef(null);

  // The society speaks first: unread reminders / notices. Tapping it is the user gesture that lets
  // the phone speak; afterwards the conversation carries on from it.
  const [inbox, setInbox] = useState([]);
  useEffect(() => {
    getInbox()
      .then((r) => setInbox(r.items || []))
      .catch(() => {});
  }, []);
  async function hear(item) {
    touch();
    primeSpeech();
    gen.current++;
    stopSpeaking();
    setInbox((x) => x.filter((i) => i.id !== item.id));
    await markHeard(item.id).catch(() => {}); // also sets the conversation topic: "ethra?" = instalment
    const r = { kind: 'notice', textLocal: item.textLocal, textEn: item.textEn || '' };
    push({ who: 'bot', reply: r });
    active.current = convoRef.current;
    silent.current = 0;
    await sayAndContinue(r);
  }

  const push = (m) => {
    const id = nextId++;
    setThread((x) => [...x.slice(-19), { id, ...m }]);
    return id;
  };
  const lastBot = [...thread].reverse().find((m) => m.who === 'bot');

  /** Speak a reply, then follow the loop rules. Gives up if a newer action bumped gen. */
  async function sayAndContinue(r) {
    const my = ++gen.current;
    spokenRef.current = [r.textLocal ?? r.textMl, r.textEn].filter(Boolean);
    if (!quietRef.current) {
      setSpeaking(true);
      await speak(say(r), { onVoice: setVoice });
      if (gen.current !== my) return;
      setSpeaking(false);
    }
    if (r.kind === 'end') return onSafeLogout(); // "മതി": closing line, then logged out
    const next = afterSpeaking({ kind: r.kind, convoMode: convoRef.current, active: active.current, quiet: quietRef.current });
    if (next === 'stop') {
      active.current = false;
      return;
    }
    if (next === 'follow-up') {
      setSpeaking(true);
      spokenRef.current.push(L.convo.followUp, LANG_EN.convo.followUp);
      await speak(say({ textLocal: L.convo.followUp, textEn: LANG_EN.convo.followUp }));
      if (gen.current !== my) return;
      setSpeaking(false);
    }
    if (mustShowNotice()) {
      active.current = false;
      return noticeDeclined.current ? undefined : setSpeechNotice(true);
    }
    await new Promise((res) => setTimeout(res, LISTEN_DELAY_MS)); // let the phone's own voice die away
    if (gen.current !== my || !active.current) return;
    micRef.current?.start();
  }

  async function submit(transcript, { handsFree = false, spoken = false } = {}) {
    const text = transcript.trim();
    if (!text) return;
    touch();
    if (!handsFree) active.current = false;
    silent.current = 0;
    setStopped(false);
    push({ who: 'me', text, spoken });
    setBusy(true);
    setNetError(false);
    gen.current++;
    stopSpeaking();
    let r;
    try {
      // A4: 8 s timeout; one automatic retry for read questions (never END or a deposit).
      r = await askWithRetry((signal) => ask({ transcript: text, trace: showHowRef.current === 'on', recLang: spoken ? micRef.current?.lang : undefined }, signal), text, { onRetry: () => setSlow(true) });
    } catch (e) {
      setBusy(false);
      setSlow(false);
      if (e.status === 401) return onSessionEnded(); // expired, logged out elsewhere, or locked
      setNetError(true);
      active.current = false;
      return;
    }
    setBusy(false);
    setSlow(false);
    const id = push({ who: 'bot', reply: r });
    if (r.kind === 'answer' && r.outcome === 'OK') {
      setAnswered(true);
      onAnswered?.(r);
      if (shouldOfferQuietTip({ stored: store.get('quietTip'), shownThisVisit: quietTipShown.current, quiet: quietRef.current })) {
        quietTipShown.current = true; // one-time: never offered twice, even if storage is blocked
        setQuietTipAt(id);
      }
    }
    if ((r.kind === 'retry' && !active.current) || r.offerType) setTyping(true);
    // M-ASK-05, 3rd miss in a row: pause the mic (no more listening loops); tapping the mic resumes.
    if (r.pauseMic) {
      active.current = false;
      setStopped(true);
    }
    await sayAndContinue(r);
  }

  // Nothing heard (no-speech / audio-capture / empty transcript): never leave the screen unchanged.
  // In the loop: ask again once, then stop after 2 silences in a row.
  function noResult() {
    silent.current += 1;
    setNetError(false);
    if (active.current) {
      if (onLoopSilence(silent.current) === 'stop') {
        active.current = false;
        setStopped(true);
        return;
      }
      const my = gen.current;
      setTimeout(() => gen.current === my && active.current && micRef.current?.start(), 300);
      return;
    }
    const r = noResultReply(L, LANG_EN);
    push({ who: 'bot', reply: r });
    if (!active.current) setTyping(true);
    sayAndContinue(r);
  }

  function onHeard(heardText) {
    // The mic caught Sahakari's own voice (end of the answer or the "anything else?" prompt): ignore it.
    if (active.current && isEcho(heardText, spokenRef.current)) return noResult();
    submit(heardText, { handsFree: active.current, spoken: true });
  }

  const mic = useSpeechRecognition({ onFinal: onHeard, onNoResult: noResult, lang: listenLang(answerLang, lang), server: true }); // F1: Sarvam when the key is set
  micRef.current = mic;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread, busy]);
  useEffect(
    () => () => {
      gen.current++;
      active.current = false;
      stopSpeaking();
    },
    [],
  );

  // P3: no question for 3 minutes -> logged out by itself.
  useEffect(() => {
    const id = setInterval(() => {
      if (idleExpired(lastActivity.current, Date.now())) onSafeLogout();
    }, 10000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (mic.listening || speaking || busy) touch();
  }, [mic.listening, speaking, busy]);

  function toggleQuiet() {
    const on = !quiet;
    setQuiet(on);
    store.set('quietMode', on ? 'on' : 'off');
    store.set('quietTip', 'seen');
    setQuietTipAt(null);
    if (on) {
      gen.current++;
      stopSpeaking();
      setSpeaking(false);
    }
  }
  function dismissQuietTip() {
    store.set('quietTip', 'seen');
    setQuietTipAt(null);
  }

  function acceptSpeechNotice() {
    store.set('speechNotice', 'ok');
    noticeOk.current = true;
    setSpeechNotice(false);
    onMic();
  }

  const dock = dockState({ listening: mic.listening, busy: busy || mic.transcribing, speaking, paused: stopped });
  function onMic() {
    touch();
    const action = fabAction(dock);
    if (action === 'none') return;
    if (!mic.listening && mustShowNotice()) return setSpeechNotice(true);
    if (action === 'stop-listening') {
      // Tap while listening: stop the loop (whatever she already said is still answered once).
      active.current = false;
      return mic.stop();
    }
    // Tap while speaking = barge-in: stop the speech and listen now. The first tap also unlocks speech.
    gen.current++;
    stopSpeaking();
    primeSpeech();
    setSpeaking(false);
    setStopped(false);
    silent.current = 0;
    active.current = convoRef.current;
    mic.start();
  }

  function toggleConvo() {
    const on = !convoMode;
    setConvoMode(on);
    store.set('convoMode', on ? 'on' : 'off');
    if (!on) active.current = false;
  }

  /** M-ASK-05 third miss / S-M10: switch the listening + speaking language. */
  function switchTalk(to) {
    const next = to === 'en' ? 'en' : null;
    setTalkLang(next);
    store.set(TALK_LANG_KEY, next); // remembered on the device, like the opening scene's choice
    answerLangRef.current = next === 'en' || (demo.public && answerPref === 'en') ? 'en' : 'member';
    const r = { kind: 'note', textLocal: t(next ? 'unclear.switched' : 'unclear.switchedBack'), textEn: t.en(next ? 'unclear.switched' : 'unclear.switchedBack') };
    push({ who: 'bot', reply: r });
    active.current = false;
    sayAndContinue(r);
  }

  function hearAgain(reply) {
    gen.current++;
    active.current = false;
    touch();
    primeSpeech();
    if (quietRef.current) return;
    setSpeaking(true);
    const my = gen.current;
    speak(say(reply), { onVoice: setVoice }).then(() => gen.current === my && setSpeaking(false));
  }

  const askRow = (q) => {
    primeSpeech();
    active.current = convoMode;
    submit(q, { handsFree: convoMode });
  };

  const voiceNote = voice === 'none' ? 'none' : voice === 'en' && lang !== 'en' && answerLang !== 'en' ? 'en' : null;
  // A quiet moment in the hands-free loop is not an error: no-speech shows only once the loop has stopped.
  const micAction = mic.error && mic.error !== 'unsupported' && !(mic.error === 'no-speech' && active.current) ? speechErrorAction(mic.error) : null;
  const name = member.nameLocal || member.nameMl;
  const firstName = String(name || '').split(' ')[0];
  const homeRows = [...L.examples, t('home.rowTxns')];

  return (
    <>
      <AppBar brand={t('brand')} sub={society.nameLocal || society.nameMl} avatarName={name} avatarLabel={t('accountOf', { name })} onAvatar={() => setMenu(true)} />

      <div className="sv-main sv-convo" aria-live="polite">
        {inbox[0] && (
          <button type="button" className="sv-inbox" onClick={() => hear(inbox[0])}>
            <span className="sv-tile">
              <Icon name="speaker" />
            </span>
            <span className="sv-row-text">
              <span className="sv-row-title">{L.notice.cardTitle}</span>
              <span className="sv-row-sub">
                {L.notice.tapToHear}
                {inbox.length > 1 ? ` (+${inbox.length - 1})` : ''}
              </span>
            </span>
          </button>
        )}

        {!thread.length && (
          <section className="sv-home">
            <div className="sv-intro">
              <h1>{t('home.hello', { name: firstName })}</h1>
              <p className="sv-lead">{t('home.what')}</p>
              {judgeEn && <p className="sv-en">{t.en('home.what')}</p>}
            </div>
            <h2 className="sv-section">{t('home.askLike')}</h2>
            <RowList>
              {homeRows.map((q, i) => (
                <Row key={q} icon={rowIcon(q)} title={q} sub={judgeEn ? [...LANG_EN.examples, LANG_EN.v5.home.rowTxns][i] : null} onClick={() => askRow(q)} disabled={busy} />
              ))}
            </RowList>
            <p className="sv-note">
              <Icon name="shield" size={20} /> {LU.principle}
            </p>
          </section>
        )}

        {thread.map((m) =>
          m.who === 'me' ? (
            <p key={m.id} className="sv-bubble-me">
              {m.spoken && <Icon name="mic" size={18} />}
              <span>{m.text}</span>
            </p>
          ) : (
            <Turn
              key={m.id}
              reply={m.reply}
              latest={m === lastBot}
              speakingNow={m === lastBot && speaking}
              t={t}
              lang={lang}
              en={judgeEn || talkLang === 'en'}
              member={member}
              society={society}
              escal={escalation(m.reply, { societyLang: lang, talkLang })}
              onAsk={askRow}
              onHearAgain={() => hearAgain(m.reply)}
              traceOpen={openTrace === m.id}
              onTrace={() => setOpenTrace(openTrace === m.id ? null : m.id)}
              onShowPass={() => setPass(true)}
              onType={() => (setTyping(true), setTimeout(() => typeRef.current?.focus(), 0))}
              onSwitch={switchTalk}
              voiceNote={m === lastBot && voiceNote}
              extraCards={extraCards}
              quietTip={quietTipAt === m.id}
              onQuietOn={toggleQuiet}
              onQuietDismiss={dismissQuietTip}
              LU={LU}
            />
          ),
        )}
        {(busy || mic.transcribing) && (
          <p className="sv-thinking" role="status">
            <span className="sv-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {slow ? LU.slowRetry : LU.thinking}
          </p>
        )}
        {mic.note === 'phone' && (
          <p className="sv-note" role="status">
            {LU.phoneVoice}
          </p>
        )}
        {netError && (
          <div className="sv-banner sv-banner-error" role="alert">
            <Icon name="info" />
            <span>{LU.slowFail}</span>
          </div>
        )}
        {micAction && !mic.listening && (
          <div className="sv-banner sv-banner-neutral sv-mic-error" role="alert">
            <Icon name="mic" />
            <span>
              {LU.micErrors[micErrorKind(micAction.kind)]}
              {demo.public && (
                <code lang="en">
                  {' '}
                  ({mic.error}, {mic.lang})
                </code>
              )}
              {micAction.offerType && !typing && (
                <Button kind="tonal" icon="keyboard" className="sv-btn-inline" onClick={() => (setTyping(true), setTimeout(() => typeRef.current?.focus(), 0))}>
                  {LU.typeInstead}
                </Button>
              )}
            </span>
          </div>
        )}
        {!canListen && (
          <p className="sv-note">
            <Icon name="info" size={20} /> {LU.noMic}
          </p>
        )}
        {demo.public && (
          <div className="sv-try-en" lang="en" aria-label="Try saying (English)">
            <p className="sv-try-en-title">Try saying{answerLang === 'en' ? '' : ' (English works too)'}:</p>
            <div className="sv-try-en-list">
              {ENGLISH_CHIPS.map((c) => (
                <button key={c.text} type="button" className="sv-try-en-item" disabled={busy} onClick={() => askRow(c.text)}>
                  “{c.text}”
                </button>
              ))}
            </div>
            <p className="sv-try-en-note">Saying “that’s all” logs you out — that’s a privacy feature.</p>
          </div>
        )}
        <InstallHint trigger={answered} lang={lang} />
        <div ref={endRef} className="sv-end" />
      </div>

      <VoiceDock
        state={dock}
        label={t(`dock.${dockLabelKey(dock)}`)}
        fabLabel={dock === 'speaking' ? t('dock.stop') : dock === 'listening' ? t('sheet.stopListening') : t('dock.speak')}
        typeLabel={t('dock.type')}
        onMic={onMic}
        onType={() => {
          const open = !typing;
          setTyping(open);
          if (open) setTimeout(() => typeRef.current?.focus(), 0);
        }}
        typeOpen={typing}
        disabled={!canListen}
      >
        {quiet && (
          <p className="sv-dock-quiet">
            <Icon name="quiet" size={18} /> {t('quiet.on')}
          </p>
        )}
        {typing && (
          <form
            className="sv-typebox"
            onSubmit={(e) => {
              e.preventDefault();
              submit(typed);
              setTyped('');
            }}
          >
            <input ref={typeRef} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={300} lang={lang} placeholder={t('type.placeholder')} aria-label={t('type.label')} enterKeyHint="send" />
            <Button type="submit" disabled={busy || !typed.trim()}>
              {t('type.send')}
            </Button>
          </form>
        )}
      </VoiceDock>

      {mic.listening && <ListeningSheet t={t} en={judgeEn} mic={mic} onCancel={() => ((active.current = false), mic.cancel())} onDone={() => ((active.current = false), mic.stop())} />}
      {speechNotice && <SpeechNotice lang={lang} onOk={acceptSpeechNotice} onType={() => ((noticeDeclined.current = true), setSpeechNotice(false), setTyping(true))} />}
      {guide && (
        <Onboarding
          t={t}
          lang={lang}
          onDone={() => {
            markGuideDone(member.memberId);
            setGuide(false);
          }}
        />
      )}
      {pass && <ShowPass t={t} lang={lang} member={member} society={society} onClose={() => setPass(false)} onSessionEnded={onSessionEnded} />}
      {menu && (
        <AccountSheet
          t={t}
          member={member}
          society={society}
          onClose={() => setMenu(false)}
          rate={rate}
          onRate={() => setRate(rate === 'normal' ? 'slow' : 'normal')}
          talkLang={talkLang}
          onLang={() => (setMenu(false), switchTalk(talkLang === 'en' ? lang : 'en'))}
          quiet={quiet}
          onQuiet={toggleQuiet}
          convoMode={convoMode}
          onConvo={toggleConvo}
          showHow={!demo.public ? showHow : null}
          onShowHow={() => setShowHow(showHow === 'on' ? 'off' : 'on')}
          onSwitchMember={onSwitchMember}
          onLogout={onLogout}
          onReplayGuide={() => (setMenu(false), setGuide(true))}
          onShowPass={() => (setMenu(false), setPass(true))}
          extras={accountExtras}
        />
      )}
    </>
  );
}

/** One Sahakari turn: spoken sentence (+ "reading aloud"), cards, help rows, boundary card, trace. */
function Turn({ reply, latest, speakingNow, t, lang, en, member, society, escal, onAsk, onHearAgain, traceOpen, onTrace, onShowPass, onType, onSwitch, voiceNote, extraCards, quietTip, onQuietOn, onQuietDismiss, LU }) {
  const cards = answerCards(reply);
  const chip = sourceChip(reply);
  const text = localText(reply);
  const rows = latest ? helpRows(reply) : [];
  const office = reply.officePhone || society.officePhone;
  const actions = (
    <>
      <TextButton icon="replay" onClick={onHearAgain}>
        {t('answer.hearAgain')}
      </TextButton>
      {reply.trace && (
        <TextButton icon="help" onClick={onTrace} aria-expanded={traceOpen}>
          {t('answer.how')}
        </TextButton>
      )}
      {cards.some((c) => c.type === 'loan' || c.type === 'journey') && (
        <TextButton icon="pass" onClick={onShowPass}>
          {t('answer.show')}
        </TextButton>
      )}
    </>
  );
  const [main, rest] = splitSentence(text);
  return (
    <article className={`sv-turn kind-${reply.kind} ${latest ? 'is-latest' : 'is-older'}`}>
      {chip?.kind === 'saved' && (
        <p className="sv-banner sv-banner-amber" role="status">
          <Icon name="clock" />
          <span>{t('answer.savedBanner', { time: clock(reply.asOf) })}</span>
        </p>
      )}
      {chip?.kind === 'snapshot' && (
        <p className="sv-banner sv-banner-amber" role="status">
          <Icon name="clock" />
          <span>{t('answer.snapshotBanner', { time: clock(reply.asOf) })}</span>
        </p>
      )}
      {speakingNow && (
        <span className="sv-speaking">
          <Icon name="speaker" size={18} /> {t('answer.speaking')}
        </span>
      )}
      {escal?.warning && latest && (
        <p className={`sv-banner ${escal.level >= 3 ? 'sv-banner-amber' : 'sv-banner-neutral'}`} role="status">
          <span className="sv-miss-dots" aria-hidden="true">
            {[1, 2, 3].map((i) => (
              <i key={i} className={i <= escal.level ? 'on' : ''} />
            ))}
          </span>
          <span>{text}</span>
        </p>
      )}
      {!(escal?.warning && latest) && (
        <p className="sv-say" lang={lang}>
          {main}
          {rest && <span className="sv-say-rest"> {rest}</span>}
        </p>
      )}
      {en && reply.textEn && reply.textEn !== text && (
        <p className="sv-en" lang="en">
          {reply.textEn}
        </p>
      )}
      {chip?.kind === 'saved' && <p className="sv-note">{t('answer.notIncluded', { time: clock(reply.asOf) })}</p>}

      {cards.map((c, i) => (
        <Card key={i} card={c} chip={chip} t={t} lang={lang} acctLast4={member.acctLast4} actions={latest && i === cards.length - 1 ? actions : null} extra={extraCards} />
      ))}
      {cards.length > 0 && (
        <p className="sv-from">
          {t('answer.from', { time: '' }).replace(/\s*·\s*$/, '')} · <span lang="en">{clock(reply.asOf || new Date().toISOString())}</span>
        </p>
      )}

      {reply.kind === 'boundary' && (
        <section className="sv-card sv-boundary">
          <p className="sv-card-label">{t('boundary.cardTitle')}</p>
          {office && (
            <a className="sv-btn sv-btn-filled sv-btn-block" href={tel(office)}>
              <Icon name="phone" size={22} /> <span>{LU.callOffice}</span>
            </a>
          )}
          <p className="sv-boundary-hours">
            {t('boundary.hours')}
            {office && (
              <>
                {' · '}
                <span lang="en">{office}</span>
              </>
            )}
          </p>
        </section>
      )}
      {latest && reply.kind === 'boundary' && (
        <>
          <h2 className="sv-section">{t('boundary.canAsk')}</h2>
          <RowList>
            {L_rows(lang).map((q) => (
              <Row key={q} icon={rowIcon(q)} title={q} onClick={() => onAsk(q)} />
            ))}
          </RowList>
        </>
      )}

      {rows.length > 0 && (
        <>
          {reply.kind === 'retry' && <h2 className="sv-section">{t('unclear.tapOne')}</h2>}
          <div className="sv-card sv-card-rows">
            <RowList>
              {rows.map((r) => (
                <Row key={r.text} icon={rowIcon(r.text)} title={r.text} onClick={() => onAsk(r.ask)} />
              ))}
            </RowList>
          </div>
        </>
      )}
      {latest && reply.kind === 'retry' && escal?.level === 1 && <p className="sv-note">{t('unclear.orSay')}</p>}
      {latest && escal && (escal.offerType || escal.switchTo || escal.callOffice) && (
        <div className="sv-escalate">
          {escal.switchTo && (
            <Button kind="outlined" icon="globe" onClick={() => onSwitch(escal.switchTo)}>
              {t(`unclear.switchTo.${escal.switchTo}`)}
            </Button>
          )}
          {escal.offerType && (
            <Button kind="tonal" icon="keyboard" onClick={onType}>
              {LU.typeInstead}
            </Button>
          )}
          {escal.callOffice && (
            <a className="sv-btn sv-btn-tonal" href={tel(reply.officePhone)}>
              <Icon name="phone" size={22} /> <span>{LU.callOffice}</span>
            </a>
          )}
        </div>
      )}

      {!cards.length && latest && reply.kind !== 'retry' && reply.kind !== 'end' && (
        <div className="sv-turn-actions">
          {reply.kind !== 'boundary' && actions}
          {reply.kind === 'boundary' && reply.trace && (
            <TextButton icon="help" onClick={onTrace} aria-expanded={traceOpen}>
              {t('answer.how')}
            </TextButton>
          )}
        </div>
      )}
      {traceOpen && reply.trace && <Trace steps={reply.trace} lang={lang} english={en} />}

      {voiceNote === 'en' && (
        <p className="sv-note">
          <Icon name="info" size={20} /> {LU.noMlVoice}
        </p>
      )}
      {voiceNote === 'none' && (
        <p className="sv-note">
          <Icon name="info" size={20} /> {LU.noVoice}
        </p>
      )}
      {quietTip && (
        <div className="sv-banner sv-banner-neutral sv-quiet-tip" role="status">
          <Icon name="quiet" />
          <span>
            {t('quiet.tip')}
            <span className="sv-quiet-actions">
              <button type="button" className="sv-link-btn" onClick={onQuietOn}>
                {t('quiet.turnOn')}
              </button>
              <button type="button" className="sv-link-btn" onClick={onQuietDismiss}>
                {t('quiet.ok')}
              </button>
            </span>
          </span>
        </div>
      )}
    </article>
  );
}

/** The two things she can still ask after a boundary (loan left, next due). */
const L_rows = (lang) => localFor(lang).examples.filter((_, i) => i !== 1);

/** "Lakshmi, ₹42,500 is left. Next instalment …" -> [first sentence, the rest] (the rest in muted ink). */
export function splitSentence(text = '') {
  const m = /^(.+?[.?!।])\s+(.+)$/s.exec(String(text));
  return m ? [m[1], m[2]] : [text, ''];
}

/** S-M10 account sheet: replay guide, speed, language, quiet, switch member, call office, sign out. */
function AccountSheet({ t, member, society, onClose, rate, onRate, talkLang, onLang, quiet, onQuiet, convoMode, onConvo, showHow, onShowHow, onSwitchMember, onLogout, onReplayGuide, onShowPass, extras }) {
  const name = member.nameLocal || member.nameMl;
  const lang = society.lang || 'ml';
  const office = society.officePhone;
  const langName = (c) => t(`menu.langNames.${c}`);
  const onOff = (v) => t(v ? 'menu.on' : 'menu.off');
  return (
    <Sheet label={t('accountOf', { name })} onClose={onClose} className="sv-account">
      <div className="sv-account-head">
        <Avatar name={name} size={48} />
        <span className="sv-row-text">
          <span className="sv-row-title">{name}</span>
          <span className="sv-row-sub">
            {society.nameLocal || society.nameMl} · <span lang="en">••{member.acctLast4}</span>
          </span>
        </span>
      </div>
      <RowList className="sv-menu">
        {extras?.top?.(onClose)}
        <Row icon="pass" title={t('answer.show')} onClick={onShowPass} />
        <Row icon="replay" title={t('menu.replayGuide')} onClick={onReplayGuide} />
        <Row icon="gauge" title={t('menu.speed')} trailing={t(rate === 'normal' ? 'menu.normal' : 'menu.slow')} onClick={onRate} />
        <Row icon="globe" title={t('menu.language')} trailing={langName(talkLang === 'en' ? 'en' : lang)} onClick={onLang} />
        <Row icon="quiet" title={t('menu.quiet')} trailing={onOff(quiet)} onClick={onQuiet} />
        <Row icon="mic" title={t('menu.talk')} trailing={onOff(convoMode)} onClick={onConvo} />
        {showHow != null && <Row icon="help" title={t('menu.showHow')} trailing={onOff(showHow === 'on')} onClick={onShowHow} />}
        <Row icon="users" title={t('menu.switchMember')} onClick={onSwitchMember} />
        {office && (
          <a className="sv-row" href={tel(office)}>
            <span className="sv-tile">
              <Icon name="phone" />
            </span>
            <span className="sv-row-text">
              <span className="sv-row-title">{t('menu.callOffice')}</span>
              <span className="sv-row-sub" lang="en">
                {office}
              </span>
            </span>
          </a>
        )}
        <Row icon="logout" title={t('menu.signOut')} onClick={onLogout} trailing={null} />
      </RowList>
    </Sheet>
  );
}

export { EN };
