// Public demo mode (DEMO_PUBLIC=1 on the server): judge's guide + "DEMO · fictional data" banner.
import { useEffect, useState } from 'react';
import { usePref } from './prefs.js';

/** The banner's "? Guide" on /: open the guide drawer (phone width) or scroll the judge view's guide up. */
export const GUIDE_EVENT = 'sahakari:show-guide';

let pending = null;
/** -> { public: false } | { public: true, personas, limits, productionLimits, revertMinutes } */
export function loadDemo() {
  pending ||= fetch('/api/demo', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : { public: false }))
    .catch(() => ({ public: false }));
  return pending;
}

export function useDemo() {
  const [demo, setDemo] = useState({ public: false, loading: true });
  useEffect(() => {
    let live = true;
    loadDemo().then((d) => live && setDemo(d));
    return () => {
      live = false;
    };
  }, []);
  return demo;
}

/**
 * Public demo banner on every page (G1): what this is, a "? Guide" button (shows / hides the page's
 * guide) and the "Answers in" switch (member's language | English), both remembered on the device.
 */
export function DemoBanner() {
  const demo = useDemo();
  const [answerLang, setAnswerLang] = usePref('answerLang');
  const [guideOpen, setGuideOpen] = usePref('guideOpen');
  if (!demo.public) return null;
  const open = guideOpen !== 'closed';
  return (
    <div className="demo-banner" role="region" aria-label="Demo controls">
      <span className="db-title">DEMO · fictional data</span>
      <span className="db-lang" role="group" aria-label="Answers in">
        <span className="db-label">Answers in:</span>
        <button type="button" className={answerLang !== 'en' ? 'on' : ''} aria-pressed={answerLang !== 'en'} onClick={() => setAnswerLang('member')}>
          Member’s language
        </button>
        <button type="button" className={answerLang === 'en' ? 'on' : ''} aria-pressed={answerLang === 'en'} onClick={() => setAnswerLang('en')}>
          English
        </button>
      </span>
      <button
        type="button"
        className={open ? 'db-guide on' : 'db-guide'}
        aria-pressed={open}
        onClick={() => {
          // On / the guide is a screen / drawer: ask it to show. On /phone and /admin: show or hide the panels.
          if (window.location.pathname === '/') window.dispatchEvent(new CustomEvent(GUIDE_EVENT));
          else setGuideOpen(open ? 'closed' : 'open');
        }}
      >
        ? Guide
      </button>
    </div>
  );
}
