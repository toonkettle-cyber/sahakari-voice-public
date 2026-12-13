// A4 (S-M9, error matrix in 03): client resilience as pure functions — speech errors always have a
// message in all three languages and a one-tap way to type; 8 s ask timeout with one retry for
// read questions only; the offline banner state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speechErrorAction, isRetryable, withTimeout, askWithRetry, connectivity, showOfflineBanner, INITIAL_CONNECTIVITY, ASK_TIMEOUT_MS } from '../web/src/resilience.js';
import { MIC_ERRORS } from '../web/src/speech.js';
import { LANG } from '../cloud/lang.js';

test('every speech error maps to a message in ml, hi and en, and offers typing', () => {
  for (const code of [...MIC_ERRORS, 'bad-grammar', undefined]) {
    const a = speechErrorAction(code);
    assert.ok(a, String(code));
    assert.equal(a.offerType, true, `${code}: type instead in one tap`);
    for (const l of ['ml', 'hi', 'en']) assert.ok(LANG[l].ui.micErrors[a.kind], `${l} ${a.kind}`);
  }
  assert.equal(speechErrorAction('aborted'), null, 'we stopped it ourselves: no message');
  assert.deepEqual(speechErrorAction('network'), { kind: 'network', offerType: true, listenAgain: false });
  assert.equal(speechErrorAction('no-speech').listenAgain, true);
  assert.match(LANG.en.ui.micErrors.network, /Voice needs internet right now/);
  assert.match(LANG.en.ui.micErrors['no-speech'], /I didn't hear anything/);
  assert.match(LANG.en.ui.micErrors['not-allowed'], /Microphone is blocked/);
});

test('resilience messages exist in all three languages', () => {
  for (const l of ['ml', 'hi', 'en']) for (const k of ['slowRetry', 'slowFail', 'offlineBanner', 'noVoice']) assert.ok(LANG[l].ui[k], `${l} ${k}`);
  assert.equal(LANG.en.ui.slowRetry, 'The society system is slow. Trying again…');
  assert.match(LANG.en.ui.noVoice, /Voice not available on this phone/);
});

test('only read questions are retried: never END (logs out) or a deposit', () => {
  for (const t of ['loan balance', 'ലോൺ ബാക്കി എത്ര', 'blah', 'what can I ask']) assert.equal(isRetryable(t), true, t);
  for (const t of ['മതി', "that's all", '500 രൂപ അടക്കണം']) assert.equal(isRetryable(t), false, t);
});

/** Fake timers: setTimeout runs only when fire() is called. */
function fakeTimers() {
  const due = [];
  return { setTimeout: (fn) => (due.push(fn), due.length), clearTimeout: () => {}, fire: () => due.splice(0).forEach((f) => f()) };
}

test('withTimeout: 8 s by default, aborts the request and rejects with TIMEOUT', async () => {
  assert.equal(ASK_TIMEOUT_MS, 8000);
  const timers = fakeTimers();
  let signal;
  const p = withTimeout((s) => ((signal = s), new Promise(() => {})), 8000, timers);
  await Promise.resolve();
  timers.fire();
  await assert.rejects(p, (e) => e.code === 'TIMEOUT');
  assert.equal(signal.aborted, true);
  assert.equal(await withTimeout(async () => 'ok', 8000, fakeTimers()), 'ok');
});

test('askWithRetry: one automatic retry after a timeout or network failure, then gives up', async () => {
  let tries = 0;
  let retried = 0;
  const flaky = async () => {
    tries++;
    if (tries === 1) throw new TypeError('Failed to fetch');
    return { kind: 'answer' };
  };
  assert.deepEqual(await askWithRetry(flaky, 'loan balance', { onRetry: () => retried++, timers: fakeTimers() }), { kind: 'answer' });
  assert.deepEqual([tries, retried], [2, 1]);

  tries = 0;
  const down = async () => {
    tries++;
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(askWithRetry(down, 'loan balance', { timers: fakeTimers() }));
  assert.equal(tries, 2, 'exactly one retry');

  tries = 0;
  await assert.rejects(askWithRetry(down, 'മതി', { timers: fakeTimers() }));
  assert.equal(tries, 1, 'END is never sent twice');

  tries = 0;
  const loggedOut = async () => {
    tries++;
    throw Object.assign(new Error('not logged in'), { status: 401 });
  };
  await assert.rejects(askWithRetry(loggedOut, 'loan balance', { timers: fakeTimers() }), (e) => e.status === 401);
  assert.equal(tries, 1, 'an HTTP answer (401) is not retried');
});

test('offline banner: browser offline or a failed ping shows it; recovery clears it', () => {
  let s = INITIAL_CONNECTIVITY;
  assert.equal(showOfflineBanner(s), false);
  s = connectivity(s, { type: 'offline' });
  assert.equal(showOfflineBanner(s), true);
  s = connectivity(s, { type: 'online' });
  assert.equal(showOfflineBanner(s), false);
  s = connectivity(s, { type: 'fetch-failed' });
  assert.equal(showOfflineBanner(s), true, 'Wi-Fi up but no internet');
  s = connectivity(s, { type: 'ping', ok: false });
  assert.equal(showOfflineBanner(s), true);
  s = connectivity(s, { type: 'ping', ok: true });
  assert.equal(showOfflineBanner(s), false);
  assert.equal(connectivity(s, { type: 'nonsense' }), s);
});
