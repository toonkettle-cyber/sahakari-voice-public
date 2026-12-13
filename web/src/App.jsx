// Screens: choose society -> phone number -> (who are you? on a shared phone) -> PIN -> ask.
// The society choice is remembered on the device so the home-screen icon opens straight to login.
import { useEffect, useReducer, useRef, useState } from 'react';
import { readUseMember } from './judgeView.js';
import { EN, localFor } from './strings.js';
import { getSocieties, getSession, logout, ping, NET_FAIL_EVENT } from './api.js';
import { store } from './storage.js';
import { resolveSociety } from './society.js';
import AskScreen from './AskScreen.jsx';
import { SocietyScreen, MemberLogin } from './Login.jsx';
import { Icon } from './ui.jsx';
import { useHoldToHear } from './holdToHear.js';
import { setSpeechSociety } from './speech.js';
import Guide from './Guide.jsx';
import Opening from './Opening.jsx';
import { needsOpening, chooseOpeningLanguage, OPENING_KEY, TALK_LANG_KEY } from './opening.js';
import { useDemo, GUIDE_EVENT } from './demo.jsx';
import { connectivity, showOfflineBanner, INITIAL_CONNECTIVITY, HEALTH_PING_MS } from './resilience.js';
import { checkJudgeEpoch, JUDGE_POLL_MS } from './judgeReset.js';

/** Language names in their own script, for the state badge. */
export const LANG_NAMES = { ml: 'മലയാളം', hi: 'हिन्दी', en: 'English' };

// embedded: running inside the judge view's phone frame (/?embed=1): the guide is on the left there.
export default function App({ embedded = false }) {
  const [societies, setSocieties] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [societyId, setSocietyId] = useState(() => store.get('societyId'));
  const [member, setMember] = useState(null); // { nameMl, nameEn, acctLast4 } while logged in
  const rootRef = useRef(null);
  const [notice, setNotice] = useState(null); // shown on the login screen (e.g. session ended)

  useEffect(() => {
    getSocieties()
      .then(setSocieties)
      .catch(() => setLoadError(true));
    // reopened tab / home-screen icon: carry on if the session is still alive
    getSession()
      .then((s) => {
        if (s.societyId === store.get('societyId')) setMember(s.member);
      })
      .catch(() => {});
  }, []);

  const society = resolveSociety(societies, societyId);
  const endSession = (why) => {
    logout();
    setMember(null);
    setNotice(why || null);
  };
  const demo = useDemo();
  const [guideDone, setGuideDone] = useState(embedded);
  const [prefill, setPrefill] = useState('');
  const [afterLogout, setAfterLogout] = useState(false); // P3: back to this phone's PIN step
  // Public demo, phone width: the banner's "? Guide" opens the guide as a drawer over any screen.
  const [drawer, setDrawer] = useState(false);
  // S-M0 opening scene: first launch and after "Next judge" (not in the public demo or the judge frame).
  const [openingSeen, setOpeningSeen] = useState(() => !needsOpening(store.get, { embedded }));
  useEffect(() => {
    if (embedded) return undefined;
    const open = () => setDrawer(true);
    window.addEventListener(GUIDE_EVENT, open);
    return () => window.removeEventListener(GUIDE_EVENT, open);
  }, [embedded]);
  // G-v5: the operator's "Next judge" -> forget this device's onboarding + one-time flags and start
  // again at the login (the server has already ended every session).
  const memberRef = useRef(member);
  memberRef.current = member;
  useEffect(() => {
    if (embedded) return undefined;
    let stop = false;
    const check = () =>
      checkJudgeEpoch().then((r) => {
        if (stop || r !== 'reset') return;
        if (memberRef.current) window.location.replace('/');
        else (setPrefill(''), setAfterLogout(false), setNotice(null), setOpeningSeen(false));
      });
    check();
    const t = setInterval(check, JUDGE_POLL_MS);
    const vis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', vis);
    return () => ((stop = true), clearInterval(t), document.removeEventListener('visibilitychange', vis));
  }, [embedded]);
  const pickSociety = (s) => {
    store.set('societyId', s?.societyId ?? null);
    setSocietyId(s?.societyId ?? null);
    if (member) endSession();
  };

  // Judge view: "Use this member" (same origin only) -> that society's login with the phone pre-filled.
  // Only the phone number travels; the PIN is still typed on the keypad.
  const latest = useRef({});
  latest.current = { societies, member, pickSociety };
  useEffect(() => {
    if (!embedded) return undefined;
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      const use = readUseMember(e.data);
      const s = use && latest.current.societies?.find((x) => x.societyId === use.societyId);
      if (!s) return;
      setAfterLogout(false);
      setPrefill(use.phone);
      latest.current.pickSociety(s);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [embedded]);

  const chooseLanguage = (lang) => {
    const c = chooseOpeningLanguage(lang, society);
    store.set('uiLang', c.uiLang);
    store.set(TALK_LANG_KEY, c.talkLang);
    store.set(OPENING_KEY, '1');
    if (society && !c.keepSociety) pickSociety(null);
    setOpeningSeen(true);
  };
  const showOpening = !openingSeen && !member && !demo.public;

  let screen;
  if (showOpening && demo.loading) screen = null; // wait a moment: the public demo shows its own guide instead
  else if (showOpening) screen = <Opening societies={societies} error={loadError} lang={store.get('uiLang') || society?.lang || 'ml'} onChoose={chooseLanguage} />;
  else if (!society && demo.public && !guideDone)
    screen = (
      <Guide
        demo={demo}
        societies={societies}
        onSkip={() => setGuideDone(true)}
        onUse={(p) => {
          setPrefill(p.phone);
          setGuideDone(true);
          pickSociety(societies?.find((s) => s.societyId === p.societyId) || null); // societies may not have loaded yet
        }}
      />
    );
  else if (!society) screen = <SocietyScreen societies={societies} error={loadError} lang={store.get('uiLang') || 'ml'} onPick={(s) => (setPrefill(''), store.set('uiLang', s.lang || 'ml'), pickSociety(s))} />;
  else if (!member)
    screen = <MemberLogin key={society.societyId + prefill} society={society} notice={notice} initialPhone={prefill} autoLookup={afterLogout} onLogin={(m, phone) => (setNotice(null), setAfterLogout(false), setPrefill(phone), setMember(m))} onChangeSociety={() => (setGuideDone(false), pickSociety(null))} />;
  else
    screen = (
      <AskScreen
        society={society}
        member={member}
        onLogout={() => endSession()}
        onSessionEnded={() => endSession({ ml: localFor(society.lang).ui.sessionEnded, en: EN.sessionEnded })}
        onSwitchMember={() => {
          // S-M10 "Sign in as someone else": logged out, back to this phone's "who is speaking?"
          setAfterLogout(true);
          endSession();
        }}
        onSafeLogout={() => {
          // P3: after "മതി" or 3 minutes with no question: logged out, back to this phone's PIN step
          setAfterLogout(true);
          endSession({ ml: localFor(society.lang).ui.safeLogout, en: EN.safeLogout });
        }}
      />
    );

  // B9.8: long-press any button / row to hear what it is (one shared hook, off in Quiet mode)
  useHoldToHear(rootRef, { lang: society?.lang || 'ml' });
  // F5: the society's language sets the default speaking speed (slow for Malayalam).
  setSpeechSociety(society?.lang || 'ml');
  const guideScreen = !society && demo.public && !guideDone;
  return (
    <main ref={rootRef} className={guideScreen ? 'app' : 'sv'} lang={society?.lang || 'ml'}>
      <OfflineBanner lang={society?.lang || 'ml'} />
      {screen}
      {drawer && demo.public && (
        <div className="guide-drawer" role="dialog" aria-label="Guide">
          <div className="gd-panel">
            <button type="button" className="gd-close" onClick={() => setDrawer(false)}>
              ✕ Close
            </button>
            <Guide
              demo={demo}
              societies={societies}
              onSkip={() => setDrawer(false)}
              onUse={(p) => {
                setDrawer(false);
                setPrefill(p.phone);
                setGuideDone(true);
                pickSociety(societies?.find((s) => s.societyId === p.societyId) || null); // societies may not have loaded yet
              }}
            />
          </div>
        </div>
      )}
    </main>
  );
}

/**
 * A4: offline banner from navigator.onLine + a failed health ping (or a request that never reached
 * the server). While it shows, /api/health is pinged every 15 s; it clears on recovery.
 */
function OfflineBanner({ lang }) {
  const [state, dispatch] = useReducer(connectivity, INITIAL_CONNECTIVITY, (s) => ({ ...s, online: typeof navigator === 'undefined' || navigator.onLine !== false }));
  const show = showOfflineBanner(state);
  useEffect(() => {
    const on = () => {
      dispatch({ type: 'online' });
      ping().then((ok) => dispatch({ type: 'ping', ok }));
    };
    const off = () => dispatch({ type: 'offline' });
    const failed = () => dispatch({ type: 'fetch-failed' });
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener(NET_FAIL_EVENT, failed);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener(NET_FAIL_EVENT, failed);
    };
  }, []);
  useEffect(() => {
    if (!show) return;
    const t = setInterval(() => ping().then((ok) => dispatch({ type: 'ping', ok })), HEALTH_PING_MS);
    return () => clearInterval(t);
  }, [show]);
  if (!show) return null;
  const LU = localFor(lang).ui;
  return (
    <div className="offline-banner sv-banner sv-banner-error" role="alert">
      <Icon name="offline" />
      <span>{LU.offlineBanner}</span>
    </div>
  );
}
