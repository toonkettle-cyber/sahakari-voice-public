// A2: off-script phrase corpus (01 success measure: >= 95%). Malayalam script, Manglish, Hindi,
// Hinglish, Indian English and speech-recognition noise, each with the intent it must give.
// Items that expect OUT_OF_SCOPE / UNKNOWN / CAPABILITIES / END must never give a balance answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectIntents } from '../cloud/intent.js';
import { TOPIC_OF } from '@sahakari/shared/intent';
import { QUERY_TYPES, DERIVED_INTENTS } from '@sahakari/shared';

const CORPUS = JSON.parse(readFileSync(new URL('./fixtures/offscript.json', import.meta.url), 'utf8'));
const TARGET = 0.95;
const ANSWERS = new Set([...QUERY_TYPES, ...Object.keys(DERIVED_INTENTS), 'DEPOSIT']);
const NOT_ANSWERS = new Set(['OUT_OF_SCOPE', 'UNKNOWN', 'CAPABILITIES', 'END']);

/** What the cloud would do with this utterance: "GET_LOAN", "GET_LOAN+GET_NEXT_DUE", "UNKNOWN", ... */
export async function labelOf(text, after) {
  const convo = after ? { lastIntent: after, lastTopic: TOPIC_OF[after] || null, turns: 1 } : null;
  const r = await detectIntents(text, convo);
  if (r.intents.length > 1) return r.intents.join('+');
  return r.intent || 'UNKNOWN';
}

test(`off-script corpus: at least 120 utterances, every language, at least 20 must-not-match`, () => {
  assert.ok(CORPUS.length >= 120, `${CORPUS.length} utterances`);
  for (const lang of ['ml', 'manglish', 'hi', 'hinglish', 'en', 'asr']) assert.ok(CORPUS.some((c) => c.lang === lang), lang);
  assert.ok(CORPUS.filter((c) => c.expect === 'OUT_OF_SCOPE' || c.expect === 'UNKNOWN').length >= 20);
  assert.ok(CORPUS.some((c) => c.after), 'context follow-ups');
});

test(`off-script corpus scores >= ${TARGET * 100}%`, async () => {
  const misses = [];
  for (const c of CORPUS) {
    const got = await labelOf(c.text, c.after);
    if (got !== c.expect) misses.push({ ...c, got });
  }
  const score = (CORPUS.length - misses.length) / CORPUS.length;
  console.log(`[offscript] ${CORPUS.length - misses.length}/${CORPUS.length} = ${(score * 100).toFixed(1)}%`);
  for (const m of misses) console.log(`[offscript] miss (${m.lang}) "${m.text}"${m.after ? ` after ${m.after}` : ''}: expected ${m.expect}, got ${m.got}`);
  assert.ok(score >= TARGET, `score ${(score * 100).toFixed(1)}%`);
});

test('no false positives: boundary, chit-chat and closing words never give a balance answer', async () => {
  for (const c of CORPUS.filter((x) => NOT_ANSWERS.has(x.expect))) {
    const got = await labelOf(c.text, c.after);
    assert.ok(!got.split('+').some((g) => ANSWERS.has(g)), `"${c.text}" gave ${got}`);
  }
});
