// G3 / T-16: the operator command grammar is closed and deterministic. Every phrase below is its own
// test; the near-misses must NOT trigger anything (they come back unknown or need a society).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOperatorCommand as parse, societyOfWord, SCENES, HELP_EN } from '../shared/operatorCommands.js';

const scene = (s, id = null) => ({ type: 'scene', scene: s, societyId: id });
const HITS = [
  // the examples from the prompt
  ['use resilient mode for Periyar', scene('RESILIENT', 'B')],
  ['power cut at Periyar', scene('PC_OFF', 'B')],
  ['Periyar on 4G', scene('INTERNET_4G', 'B')],
  ['strict mode for Nila', scene('STRICT', 'A')],
  ['normal day', scene('NORMAL')],
  ['status', { type: 'status' }],
  ['undo', { type: 'undo' }],
  ['next judge', scene('NEXT_JUDGE')],
  // more English
  ['Periyar office PC off', scene('PC_OFF', 'B')],
  ['power cut at Nila.', scene('PC_OFF', 'A')],
  ['Gomti internet on 4G', scene('INTERNET_4G', 'C')],
  ['Periyar offline', scene('INTERNET_OFFLINE', 'B')],
  ['internet down at Gomti', scene('INTERNET_OFFLINE', 'C')],
  ['resilient mode for Nila please', scene('RESILIENT', 'A')],
  ['Strict mode for society B', scene('STRICT', 'B')],
  ['power cut at C', scene('PC_OFF', 'C')],
  ['Normal day, please', scene('NORMAL')],
  ['back to normal', scene('NORMAL')],
  ['busy counter', scene('BUSY_COUNTER')],
  ['Next judge please', scene('NEXT_JUDGE')],
  ['status please', { type: 'status' }],
  ['Yes', { type: 'yes' }],
  ['ok yes', { type: 'yes' }],
  ['cancel', { type: 'no' }],
  ['undo that', { type: 'undo' }],
  // fuzzy society names (browser spellings, one typo)
  ['power cut at Periyaar', scene('PC_OFF', 'B')],
  ['power cut at periar', scene('PC_OFF', 'B')],
  ['strict mode for Neela', scene('STRICT', 'A')],
  ['Gomati on 4G', scene('INTERNET_4G', 'C')],
  ['use resilient mode for Gomthi', scene('RESILIENT', 'C')],
  // Malayalam
  ['പെരിയാറിൽ കറന്റ് പോയി', scene('PC_OFF', 'B')],
  ['നിള സ്ട്രിക്റ്റ് മോഡ്', scene('STRICT', 'A')],
  ['സാധാരണ ദിവസം', scene('NORMAL')],
  ['അടുത്ത ജഡ്ജ്', scene('NEXT_JUDGE')],
  ['അതെ', { type: 'yes' }],
  // Hindi
  ['गोमती में बिजली गई', scene('PC_OFF', 'C')],
  ['पेरियार के लिए रेजिलिएंट मोड', scene('RESILIENT', 'B')],
  ['अगला जज', scene('NEXT_JUDGE')],
  ['हाँ', { type: 'yes' }],
  ['स्थिति', { type: 'status' }],
];

for (const [text, want] of HITS) {
  test(`command: "${text}"`, () => assert.deepEqual(parse(text), want));
}

// near-misses: must not change anything
const MISSES = [
  'resilient', // no society: asks which one
  'power cut', // no society
  'make Periyar richer',
  'power at Periyar',
  'next',
  'judge',
  'undo the strict mode',
  "don't undo",
  'status of my loan',
  'strict mode for Kochi',
  'strict mode for Nila and Periyar',
  'normal day at Periyar',
  'delete all data',
  'transfer money for Nila',
  'the next judge said hello',
  'yes I think so maybe',
  'use a strict mode',
  'nila',
  '',
  'power cut at Periyar and undo',
];
for (const text of MISSES) {
  test(`near-miss does not trigger: "${text}"`, () => {
    const r = parse(text);
    assert.ok(r.type === 'unknown' || r.type === 'need_society', `${text} -> ${JSON.stringify(r)}`);
  });
}

test('missing society: need_society names the scene, so the console can ask "which society?"', () => {
  assert.deepEqual(parse('resilient'), { type: 'need_society', scene: 'RESILIENT' });
  assert.deepEqual(parse('power cut'), { type: 'need_society', scene: 'PC_OFF' });
});

test('unknown -> the "I can do: …" list', () => {
  const r = parse('make tea');
  assert.equal(r.type, 'unknown');
  assert.equal(r.help, HELP_EN);
  assert.match(HELP_EN, /^I can do: /);
  for (const s of Object.values(SCENES)) assert.ok(s.title && s.hint && s.say);
});

test('a society that is not set up is unknown, not another society', () => {
  assert.equal(parse('power cut at Gomti', { societies: ['A', 'B'] }).type, 'unknown');
  assert.equal(societyOfWord('periyar'), 'B');
  assert.equal(societyOfWord('pariyaaru'), null, 'two edits away');
  assert.equal(societyOfWord('people'), null);
});

test('deterministic: the same words give the same command every time', () => {
  for (let i = 0; i < 5; i++) assert.deepEqual(parse('use resilient mode for Periyar'), scene('RESILIENT', 'B'));
});
