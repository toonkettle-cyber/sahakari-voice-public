// Step A: conversation mode — follow-ups, compound questions, END and CAPABILITIES; the hands-free loop rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keywordIntent, keywordIntents, resolveWithContext, isEnd, MIN_CONFIDENCE, CONTEXT_NOTCH } from '@sahakari/shared/intent';
import { afterSpeaking, afterNoResult } from '../web/src/convo.js';

const LOAN = { lastTopic: 'LOAN', lastIntent: 'GET_LOAN' };
const SAV = { lastTopic: 'SAVINGS', lastIntent: 'GET_SAVINGS' };
const turn = (text, convo) => resolveWithContext(keywordIntent(text), convo);

test('follow-ups take the missing topic from the last turn (Malayalam, Manglish, English, Hindi)', () => {
  assert.equal(turn('അത് എന്നാണ് അടക്കേണ്ടത്?', LOAN).intent, 'GET_NEXT_DUE');
  assert.equal(turn('palisha?', LOAN).intent, 'GET_INTEREST');
  assert.equal(turn('athu ethra?', LOAN).intent, 'GET_LOAN');
  assert.equal(turn('athu ethra?', SAV).intent, 'GET_SAVINGS');
  assert.equal(turn('and the due date?', LOAN).intent, 'GET_NEXT_DUE');
  assert.equal(turn('what about that?', LOAN).intent, 'GET_LOAN');
  assert.equal(turn('और अगली किस्त कब है?', LOAN).intent, 'GET_NEXT_DUE');
  assert.equal(turn('उसका कितना?', LOAN).intent, 'GET_LOAN');
});

test('after a due-date reminder, "ethra?" / "kitna?" asks for the instalment (GET_NEXT_DUE)', () => {
  const afterReminder = { lastTopic: 'LOAN', lastIntent: 'GET_NEXT_DUE' };
  for (const t of ['ethra?', 'എത്ര?', 'kitna?', 'कितना?', 'how much?']) assert.equal(turn(t, afterReminder).intent, 'GET_NEXT_DUE', t);
});

test('without context the same words ask again; context never overrides clear words', () => {
  assert.equal(turn('athu ethra?', null).intent, null);
  assert.equal(turn('ethra?', { lastTopic: null, lastIntent: null }).intent, null);
  assert.equal(turn('എന്റെ സമ്പാദ്യം എത്ര', LOAN).intent, 'GET_SAVINGS');
  // A2: off-topic is now a calm boundary answer (OUT_OF_SCOPE), never a balance from context
  assert.equal(turn('ഇന്ന് മഴ പെയ്യുമോ', LOAN).intent, 'OUT_OF_SCOPE', 'off-topic stays off-topic');
});

test('context lifts confidence by at most one notch over the words', () => {
  for (const t of ['ethra?', 'palisha', 'athu', 'due date']) {
    const words = keywordIntent(t);
    const r = turn(t, LOAN);
    if (r.viaContext) {
      assert.ok(r.confidence >= MIN_CONFIDENCE);
      assert.ok(r.confidence <= Math.max(words.confidence, 0.5) + CONTEXT_NOTCH + 1e-9, `${t}: ${r.confidence}`);
    }
  }
});

test('compound questions give up to 2 intents, in a natural order', () => {
  assert.deepEqual(keywordIntents('loan balance-um adutha adavum').map((r) => r.intent), ['GET_LOAN', 'GET_NEXT_DUE']);
  assert.deepEqual(keywordIntents('ലോൺ ബാക്കിയും അടുത്ത അടവും').map((r) => r.intent), ['GET_LOAN', 'GET_NEXT_DUE']);
  assert.deepEqual(keywordIntents('loan balance and next due date').map((r) => r.intent), ['GET_LOAN', 'GET_NEXT_DUE']);
  assert.deepEqual(keywordIntents('savings and interest rate').map((r) => r.intent), ['GET_SAVINGS', 'GET_INTEREST']);
  assert.deepEqual(keywordIntents('loan interest rate').map((r) => r.intent), ['GET_INTEREST'], 'no join word: one intent');
  assert.deepEqual(keywordIntents('weather and cricket').map((r) => r.intent), ['OUT_OF_SCOPE'], 'off-topic: one boundary answer, no compound');
  for (const r of keywordIntents('loan balance and next due date')) assert.ok(r.confidence >= MIN_CONFIDENCE);
  assert.equal(keywordIntent('loan balance-um adutha adavum').intent, 'GET_LOAN', 'keywordIntent is unchanged');
});

test('END only when the whole utterance is a closing phrase', () => {
  for (const t of ['മതി', 'വേണ്ട', 'നന്ദി', 'ഇല്ല', 'മതി, നന്ദി', 'mathi', 'venda', 'nanni', 'illa', "that's all", 'no', 'thanks', 'no thank you', 'bye', 'बस', 'नहीं', 'धन्यवाद', 'bas', 'nahi', 'dhanyavaad', 'बस, धन्यवाद', 'aur kuch nahi'])
    assert.equal(keywordIntent(t).intent, 'END', t);
  for (const t of ['ok', 'loan illa', 'ലോൺ ഇല്ലേ', 'no idea about my loan', 'ഇല്ല, ലോൺ എത്ര'])
    assert.notEqual(keywordIntent(t).intent, 'END', t);
  assert.equal(isEnd('  '), false);
});

test('CAPABILITIES: "what can I ask" in every language', () => {
  for (const t of ['എന്തൊക്കെ ചോദിക്കാം?', 'enthokke chodikkam', 'what can I ask', 'help', 'kya pooch sakti hoon', 'क्या पूछ सकती हूँ?'])
    assert.equal(keywordIntent(t).intent, 'CAPABILITIES', t);
});

test('hands-free loop: follow-up after an answer, listen after a retry, stop on END or when off', () => {
  assert.equal(afterSpeaking({ kind: 'answer', convoMode: true, active: true }), 'follow-up');
  assert.equal(afterSpeaking({ kind: 'info', convoMode: true, active: true }), 'follow-up');
  assert.equal(afterSpeaking({ kind: 'retry', convoMode: true, active: true }), 'listen');
  assert.equal(afterSpeaking({ kind: 'end', convoMode: true, active: true }), 'stop');
  assert.equal(afterSpeaking({ kind: 'answer', convoMode: false, active: true }), 'stop');
  assert.equal(afterSpeaking({ kind: 'answer', convoMode: true, active: false }), 'stop', 'mic tapped / typed');
  assert.equal(afterNoResult(1), 'retry');
  assert.equal(afterNoResult(2), 'stop', '2 silences in a row stop listening');
});

test('step B intents: why (EXPLAIN_CHANGE) and what-if with spoken or written amounts', () => {
  const cases = [
    ['എന്റെ ലോൺ ബാക്കി എന്തുകൊണ്ട് കുറഞ്ഞു?', 'EXPLAIN_CHANGE'],
    ['loan enthukond kuranju', 'EXPLAIN_CHANGE'],
    ['why did my loan go down', 'EXPLAIN_CHANGE'],
    ['मेरा लोन क्यों कम हुआ', 'EXPLAIN_CHANGE'],
    ['loan kyun kam hua', 'EXPLAIN_CHANGE'],
  ];
  for (const [t, want] of cases) assert.equal(keywordIntent(t).intent, want, t);
  const wi = [
    ['ആയിരം രൂപ കൂടുതൽ അടച്ചാൽ ലോൺ എപ്പോ തീരും?', 1000, false],
    ['aayiram roopa kooduthal adachaal loan eppo theerum', 1000, false],
    ['randayiram kooduthal adachal loan eppo theerum', 2000, false],
    ['ella maasavum 500 kooduthal adachal loan eppo theerum', 500, true],
    ['if I pay 2000 extra every month when will my loan finish', 2000, true],
    ['अगर मैं हर महीने 500 रुपये ज़्यादा दूं तो लोन कब खत्म होगा', 500, true],
    ['do hazaar zyada du to karz kab khatam hoga', 2000, false],
  ];
  for (const [t, amount, monthly] of wi) {
    const r = keywordIntent(t);
    assert.deepEqual([r.intent, r.amount, r.monthly], ['WHAT_IF_EXTRA', amount, monthly], t);
  }
  assert.equal(keywordIntent('500 രൂപ അടക്കണം').intent, 'DEPOSIT', 'a plain deposit is still a deposit');
});

test('hands-free: the mic waits after Sahakari speaks, ignores its own voice, and re-listens quietly once', async () => {
  const { isEcho, onLoopSilence, LISTEN_DELAY_MS } = await import('../web/src/convo.js');
  assert.ok(LISTEN_DELAY_MS >= 500, 'a pause before the mic opens');
  const spoken = ['ലക്ഷ്മി, നിങ്ങളുടെ ലോണിൽ ഇനി 50,000 രൂപ അടയ്ക്കാനുണ്ട്.', 'വേറെ എന്തെങ്കിലും അറിയണോ?', 'Anything else?'];
  assert.equal(isEcho('വേറെ എന്തെങ്കിലും അറിയണോ', spoken), true, 'the follow-up prompt heard back');
  assert.equal(isEcho('anything else', spoken), true);
  assert.equal(isEcho('അടയ്ക്കാനുണ്ട്', spoken), true, 'the tail of the answer');
  assert.equal(isEcho('അത് എന്നാണ് അടക്കേണ്ടത്', spoken), false, 'a real follow-up question is not an echo');
  assert.equal(isEcho('മതി', spoken), false);
  assert.equal(isEcho('ok', spoken), false, 'too short to call');
  assert.equal(isEcho('loan', ['Lakshmi, you still have Rs 50,000 to pay on your loan.']), false, 'a short real question that appears in the answer');
  assert.equal(onLoopSilence(1), 'listen-again', 'first silence: listen again, no "say it again"');
  assert.equal(onLoopSilence(2), 'stop');
});
