// B9.8 hold-to-hear: long-press (≥ 500 ms) on any button, link or row speaks its label in the society's
// language and shows a dark tooltip for 2 s. It never triggers the action; a normal tap is unchanged.
// Off while Quiet mode is on. One shared hook, attached once at the app root.
import { useEffect } from 'react';
import { speak } from './speech.js';
import { store } from './storage.js';

export const HOLD_MS = 500;
export const TIP_MS = 2000;
export const MOVE_PX = 10;

/** What a held element says: its aria-label, else its visible text (one line). */
export function labelOf(el) {
  if (!el) return '';
  const aria = el.getAttribute?.('aria-label');
  return String(aria || el.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pure decision for one press: 'tap' (let the click through) or 'hold' (speak, swallow the click). */
export function pressOutcome({ downAt, upAt, moved = 0, quiet = false }) {
  if (quiet) return 'tap';
  if (moved > MOVE_PX) return 'cancel';
  return upAt - downAt >= HOLD_MS ? 'hold' : 'tap';
}

const TARGET = 'button, a[href], [role="button"], .sv-row';

export function useHoldToHear(rootRef, { lang = 'ml' } = {}) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let timer = null;
    let start = null;
    let held = false;
    let tip = null;

    const clear = () => {
      clearTimeout(timer);
      timer = null;
      start = null;
    };
    const showTip = (el, text) => {
      tip?.remove();
      tip = document.createElement('div');
      tip.className = 'sv-hold-tip';
      tip.setAttribute('role', 'status');
      tip.textContent = text;
      const r = el.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 248, r.left + r.width / 2 - 120))}px`;
      tip.style.top = `${Math.max(8, r.top - 56)}px`;
      document.body.appendChild(tip);
      const mine = tip;
      setTimeout(() => mine.remove(), TIP_MS);
    };

    const down = (e) => {
      const el = e.target.closest?.(TARGET);
      if (!el || !root.contains(el) || store.get('quietMode') === 'on') return;
      held = false;
      start = { x: e.clientX, y: e.clientY, el };
      timer = setTimeout(() => {
        const text = labelOf(el);
        if (!text) return;
        held = true;
        navigator.vibrate?.(15);
        showTip(el, text);
        Promise.resolve(lang === 'en' ? speak({ textEn: text, lang: 'en' }) : speak({ textLocal: text, textEn: text, lang })).catch(() => {});
      }, HOLD_MS);
    };
    const move = (e) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_PX) clear();
    };
    const click = (e) => {
      if (!held) return;
      held = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const ctx = (e) => {
      if (start || held) e.preventDefault(); // no long-press menu on Android while holding
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', clear);
    root.addEventListener('pointercancel', clear);
    root.addEventListener('click', click, true);
    root.addEventListener('contextmenu', ctx);
    return () => {
      clear();
      tip?.remove();
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', clear);
      root.removeEventListener('pointercancel', clear);
      root.removeEventListener('click', click, true);
      root.removeEventListener('contextmenu', ctx);
    };
  }, [rootRef, lang]);
}
