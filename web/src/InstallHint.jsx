// One-time "Add to home screen" hint, shown after the first successful answer.
import { useEffect, useState } from 'react';
import { EN, localFor } from './strings.js';
import { store } from './storage.js';

let deferredPrompt = null;
const listeners = new Set();

/** Call once at startup: Chrome fires beforeinstallprompt early, before React mounts. */
export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => store.set('installHintDone', '1'));
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent);

export default function InstallHint({ trigger, lang = 'ml' }) {
  const ML = localFor(lang).ui;
  const two = lang !== 'en';
  const [open, setOpen] = useState(false);
  const [, rerender] = useState(0);

  useEffect(() => {
    const fn = () => rerender((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);

  useEffect(() => {
    if (!trigger || isStandalone() || store.get('installHintDone')) return;
    store.set('installHintDone', '1'); // one time only, even if ignored
    setOpen(true);
  }, [trigger]);

  if (!open) return null;

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null;
    setOpen(false);
  };

  return (
    <aside className="install-hint" role="dialog" aria-label={EN.installTitle}>
      <img src="/icons/icon-192.png" alt="" width="48" height="48" />
      <div className="install-text">
        <strong>{ML.installTitle}</strong>
        {two && <span className="en">{EN.installTitle}</span>}
        <span>{ML.installBody}</span>
        {!deferredPrompt && (
          <span className="en">{isIos() ? EN.installIos : 'Browser menu ⋮ → Add to Home screen'}</span>
        )}
      </div>
      <div className="install-actions">
        {deferredPrompt && (
          <button type="button" className="btn btn-small" onClick={install}>
            {ML.install}
            {two && <small>{EN.install}</small>}
          </button>
        )}
        <button type="button" className="link" onClick={() => setOpen(false)}>
          {two ? `${ML.dismiss} / ${EN.dismiss}` : EN.dismiss}
        </button>
      </div>
    </aside>
  );
}
