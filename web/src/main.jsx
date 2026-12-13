import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Admin from './Admin.jsx';
import DemoAdmin from './DemoAdmin.jsx';
import Phone from './Phone.jsx';
import Operator from './Operator.jsx';
import { captureInstallPrompt } from './InstallHint.jsx';
import { DemoBanner, useDemo } from './demo.jsx';
import Judge from './Judge.jsx';
import { isEmbedded, showJudgeView, JUDGE_MIN_WIDTH } from './judgeView.js';
import { useEffect, useState } from 'react';
import './styles.css';

captureInstallPrompt();

// Service worker caches the app shell only (see public/sw.js). Needs a secure context (localhost or https).
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

const embedded = isEmbedded(window.location.search);
// Inside the judge view's device frame: hide scrollbars (content still scrolls by touch / wheel).
if (embedded) document.documentElement.classList.add('embed');
const wideQuery = `(min-width: ${JUDGE_MIN_WIDTH}px)`;

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(wideQuery).matches);
  useEffect(() => {
    const mq = window.matchMedia(wideQuery);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** /admin: the clean society admin (S-A1); the public demo (Railway) keeps its judge's demo admin. */
function AdminRoute() {
  const demo = useDemo();
  if (demo.loading) return null;
  return demo.public ? <DemoAdmin /> : <Admin />;
}

/** "/": the judge view in DEMO_PUBLIC on a wide screen; otherwise the normal member app. */
function Home() {
  const demo = useDemo();
  const wide = useWide();
  if (!embedded && wide && demo.loading) return null; // don't flash the narrow app before we know
  if (showJudgeView({ isPublic: demo.public, width: wide ? JUDGE_MIN_WIDTH : 0, embedded })) return <Judge demo={demo} />;
  return <App embedded={embedded} />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {!embedded && <DemoBanner />}
    {window.location.pathname.startsWith('/operator') ? <Operator /> : window.location.pathname.startsWith('/admin') ? <AdminRoute /> : window.location.pathname.startsWith('/phone') ? <Phone /> : <Home />}
  </StrictMode>,
);
