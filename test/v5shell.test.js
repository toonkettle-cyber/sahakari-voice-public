// B9.2 · v5 shell: voice dock states (S-M5 / 03 "Voice states") and the client formatters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dockState, fabAction, dockLabelKey, DOCK_STATES } from '../web/src/dock.js';
import { readFileSync } from 'node:fs';

const LANG = Object.fromEntries(['ml', 'hi', 'en'].map((l) => [l, JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'))]));

test('B9.2 dock: READY -> LISTENING -> THINKING -> SPEAKING, plus PAUSED (M-ASK-05 third miss)', () => {
  assert.equal(dockState({}), 'ready');
  assert.equal(dockState({ listening: true, busy: true, speaking: true }), 'listening', 'listening wins');
  assert.equal(dockState({ busy: true, speaking: true }), 'thinking');
  assert.equal(dockState({ speaking: true }), 'speaking');
  assert.equal(dockState({ paused: true }), 'paused');
  assert.equal(dockState({ paused: true, speaking: true }), 'speaking', 'the warning is spoken first, then the dock shows paused');
});

test('B9.2 dock: a tap while speaking is barge-in; while thinking does nothing; paused resumes listening', () => {
  assert.equal(fabAction('ready'), 'listen');
  assert.equal(fabAction('paused'), 'listen');
  assert.equal(fabAction('listening'), 'stop-listening');
  assert.equal(fabAction('speaking'), 'barge-in');
  assert.equal(fabAction('thinking'), 'none');
});

test('B9.2 dock: every state has a label in ml, hi and en; no ear button in the web build', () => {
  for (const s of DOCK_STATES) for (const l of ['ml', 'hi', 'en']) assert.ok(LANG[l].v5.dock[dockLabelKey(s)], `${l} ${s}`);
  assert.equal(LANG.ml.v5.dock.speak, 'സംസാരിക്കൂ');
  assert.equal(LANG.ml.v5.dock.type, 'ടൈപ്പ്');
  const ui = readFileSync(new URL('../web/src/ui.jsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('ചെവിയിൽ'), 'hold-to-ear is native-only (deck)');
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(ui), 'no emoji in the v5 components');
});
