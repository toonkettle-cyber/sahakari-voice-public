// B9.6 office pass (S-M15), B9.7 voice guide once per member per device (S-M12a), B9.8 hold-to-hear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hashId, guideKey, needsGuide, markGuideDone, clearGuides } from '../web/src/onboarding.js';
import { pressOutcome, labelOf, HOLD_MS, TIP_MS } from '../web/src/holdToHear.js';

/** Minimal Storage stand-in (the browser's localStorage API). */
function memStorage() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
const blocked = {
  get length() {
    throw new Error('SecurityError');
  },
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('SecurityError');
  },
};

test('S-M12a guide: once per member per device; the key is a hash, not the member id', () => {
  const s = memStorage();
  assert.equal(needsGuide('A1001', s), true);
  markGuideDone('A1001', s);
  assert.equal(needsGuide('A1001', s), false, 'not again for Lakshmi on this device');
  assert.equal(needsGuide('A1002', s), true, 'Ammini on the same family phone still gets it');
  assert.ok(!guideKey('A1001').includes('A1001'));
  assert.match(hashId('A1001'), /^[0-9a-f]{8}$/);
  assert.notEqual(hashId('A1001'), hashId('A1002'));
});

test('S-M12a guide: blocked storage never throws (shown, not crashed); Next judge clears every flag', () => {
  assert.equal(needsGuide('A1001', blocked), true);
  assert.doesNotThrow(() => markGuideDone('A1001', blocked));
  assert.equal(clearGuides(blocked), 0);
  const s = memStorage();
  s.setItem('sahakari.quietMode', 'on');
  markGuideDone('A1001', s);
  markGuideDone('B2001', s);
  assert.equal(clearGuides(s), 2);
  assert.equal(needsGuide('A1001', s), true);
  assert.equal(s.getItem('sahakari.quietMode'), 'on', 'other device settings untouched');
});

test('S-M12a guide: Skip on the screen, slow speech by default (F5: for ml societies), replay from the account sheet', () => {
  const src = readFileSync(new URL('../web/src/Onboarding.jsx', import.meta.url), 'utf8');
  assert.match(src, /guide\.skip/);
  assert.match(src, /ratePref\(chosen, lang\)/, 'F5: her choice, else slow for Malayalam societies and normal otherwise');
  const ask = readFileSync(new URL('../web/src/AskScreen.jsx', import.meta.url), 'utf8');
  assert.match(ask, /menu\.replayGuide/);
  const prefs = readFileSync(new URL('../web/src/prefs.js', import.meta.url), 'utf8');
  assert.match(prefs, /speechRate/);
});

test('B9.8 hold-to-hear: ≥ 500 ms speaks and swallows the click; a tap acts; moving or Quiet cancels', () => {
  assert.equal(HOLD_MS, 500);
  assert.equal(TIP_MS, 2000);
  assert.equal(pressOutcome({ downAt: 0, upAt: 120 }), 'tap');
  assert.equal(pressOutcome({ downAt: 0, upAt: 500 }), 'hold');
  assert.equal(pressOutcome({ downAt: 0, upAt: 900, moved: 40 }), 'cancel', 'scrolling is not a hold');
  assert.equal(pressOutcome({ downAt: 0, upAt: 900, quiet: true }), 'tap', 'off in Quiet mode');
  const el = (aria, text) => ({ getAttribute: (k) => (k === 'aria-label' ? aria : null), textContent: text });
  assert.equal(labelOf(el('സംസാരിക്കൂ', '')), 'സംസാരിക്കൂ', 'aria-label first (icon buttons)');
  assert.equal(labelOf(el(null, '  ലോണിൽ ഇനി\n  എത്ര  ')), 'ലോണിൽ ഇനി എത്ര');
});

test('S-M15 office pass: re-fetches GET_LOAN, running seconds clock, closes after 2 minutes', () => {
  const src = readFileSync(new URL('../web/src/ShowPass.jsx', import.meta.url), 'utf8');
  assert.match(src, /query\('GET_LOAN'\)/, 'never a stale copy of the last answer');
  assert.match(src, /seconds: true/);
  assert.match(src, /PASS_MS = 2 \* 60 \* 1000/);
  assert.match(src, /answer\.chipSaved/, 'saved figures show their time instead of the live chip');
});
