// S-M0 opening scene (M-OPEN-01, v5): shown on first launch and after "Next judge"; language tiles
// only for enabled languages; the choice decides the society language / English talking language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsOpening, openingLanguages, chooseOpeningLanguage, initialTalkLang, OPENING_KEY, TALK_LANG_KEY } from '../web/src/opening.js';
import { resetDeviceForNextJudge, JUDGE_FLAGS, KEPT_FLAGS } from '../web/src/judgeReset.js';

const SOC = [
  { societyId: 'A', lang: 'ml' },
  { societyId: 'B', lang: 'ml' },
  { societyId: 'C', lang: 'hi' },
  { societyId: 'D', lang: 'en' },
];

test('S-M0 shows on first launch, not once chosen, never in the public demo or the judge frame', () => {
  const empty = () => null;
  assert.equal(needsOpening(empty), true);
  assert.equal(needsOpening((k) => (k === OPENING_KEY ? '1' : null)), false);
  assert.equal(needsOpening(empty, { demoPublic: true }), false);
  assert.equal(needsOpening(empty, { embedded: true }), false);
});

test('S-M0 tiles: only the societies\' languages, in a fixed order, English always there and first', () => {
  assert.deepEqual(openingLanguages(SOC), ['en', 'ml', 'hi']); // English leads
  assert.deepEqual(openingLanguages([{ lang: 'ml' }]), ['en', 'ml']);
  assert.deepEqual(openingLanguages([{ lang: 'hi' }, {}]), ['en', 'ml', 'hi']); // no lang = ml
  assert.ok(!openingLanguages(SOC).includes('kn'), 'Kannada stays hidden until a Kannada society exists');
});

test('S-M0 choice: own language keeps the society; English talks English; another language goes to the list', () => {
  assert.deepEqual(chooseOpeningLanguage('ml', null), { uiLang: 'ml', talkLang: null, keepSociety: false });
  assert.deepEqual(chooseOpeningLanguage('ml', SOC[1]), { uiLang: 'ml', talkLang: null, keepSociety: true });
  assert.deepEqual(chooseOpeningLanguage('en', SOC[1]), { uiLang: 'ml', talkLang: 'en', keepSociety: true });
  assert.deepEqual(chooseOpeningLanguage('hi', SOC[1]), { uiLang: 'hi', talkLang: null, keepSociety: false });
  assert.deepEqual(chooseOpeningLanguage('en', SOC[3]), { uiLang: 'en', talkLang: null, keepSociety: true });
});

test('S-M0: the saved English choice starts the conversation in English (not for English societies)', () => {
  assert.equal(initialTalkLang('en', 'ml'), 'en');
  assert.equal(initialTalkLang('en', 'hi'), 'en');
  assert.equal(initialTalkLang('en', 'en'), null);
  assert.equal(initialTalkLang(null, 'ml'), null);
});

test('S-M0: "Next judge" clears the opening and the talking language, keeps society + uiLang', () => {
  assert.ok(JUDGE_FLAGS.includes(OPENING_KEY));
  assert.ok(JUDGE_FLAGS.includes(TALK_LANG_KEY));
  assert.ok(KEPT_FLAGS.includes('uiLang'));
  const m = new Map([
    ['sahakari.' + OPENING_KEY, '1'],
    ['sahakari.' + TALK_LANG_KEY, 'en'],
    ['sahakari.societyId', 'B'],
    ['sahakari.uiLang', 'ml'],
  ]);
  const s = {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
  resetDeviceForNextJudge(s);
  assert.equal(s.getItem('sahakari.' + OPENING_KEY), null);
  assert.equal(s.getItem('sahakari.' + TALK_LANG_KEY), null);
  assert.equal(s.getItem('sahakari.societyId'), 'B');
  assert.equal(s.getItem('sahakari.uiLang'), 'ml');
});

test('S-M0 wording exists in ml, hi and en; v5 look (no orb), wired before the login', () => {
  for (const l of ['ml', 'hi', 'en']) {
    const o = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8')).v5.opening;
    for (const k of ['tagline', 'talkIn', 'change', 'label']) assert.ok(o?.[k], `${l} opening.${k}`);
  }
  const jsx = readFileSync(new URL('../web/src/Opening.jsx', import.meta.url), 'utf8');
  assert.ok(!/orb/i.test(jsx.replace(/\/\/.*$/gm, '')), 'no orb in the v5 opening');
  const tjsx = readFileSync(new URL('../web/src/t.jsx', import.meta.url), 'utf8');
  assert.match(tjsx, /store\.get\(TALK_LANG_KEY\) === 'en'/, 'English chosen at the opening adds the English line beneath on v5 screens');
  const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
  assert.ok(app.indexOf('showOpening) screen = <Opening') < app.indexOf('<MemberLogin'), 'opening comes before the login');
});
