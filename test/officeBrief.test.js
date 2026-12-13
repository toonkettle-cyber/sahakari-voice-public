// H1 — spoken morning brief (S-O0, O-BRIEF-01).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { briefText, briefLines, firstPlayToday } from '../web/src/office/brief.js';
import { startOfficeHarness } from './officeHarness.js';

const load = (l) => JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
const LANGS = { ml: load('ml'), en: load('en'), hi: load('hi') };

const SAMPLE = {
  date: '2026-12-13',
  staff: { id: 'bindu', first: 'Bindu' },
  likely: [
    {
      memberId: 'B2001',
      name: 'ജാനകി',
      nameEn: 'Janaki',
      amount: 2500,
      reason: 'due_today',
      days: 0,
    },
    {
      memberId: 'B2005',
      name: 'ലീല',
      nameEn: 'Leela',
      amount: 1600,
      reason: 'overdue',
      days: 3,
    },
  ],
  overdue: { count: 4, total: 9100 },
  open: { count: 1, flagged: 1 },
};

test('O-BRIEF-01: brief text in ml / en / hi from the lang templates, counts only', () => {
  const en = briefText(SAMPLE, LANGS.en.brief);
  assert.equal(
    en,
    'Good morning, Bindu. About 2 members are likely at the counter today. 4 members are overdue, ₹9,100 in all. 1 entries from earlier days are not in the books yet. Please check the day book.',
  );
  for (const l of ['ml', 'hi', 'en']) {
    const t = briefText(SAMPLE, LANGS[l].brief);
    assert.ok(!/\{\w+\}/.test(t), `${l}: every placeholder filled`);
    for (const r of SAMPLE.likely) {
      assert.ok(!t.includes(r.nameEn) && !t.includes(r.name) && !t.includes(r.memberId), `${l}: no member names or numbers in the spoken brief`);
    }
    assert.ok(t.length < 400, `${l}: short enough to say in well under a minute`);
  }
  const lines = briefLines(SAMPLE, LANGS);
  assert.equal(lines.lang, 'ml');
  assert.match(lines.local, /സുപ്രഭാതം, Bindu/);
});

test('O-BRIEF-01: quiet-day wording', () => {
  const quiet = {
    ...SAMPLE,
    likely: [],
    overdue: { count: 0, total: 0 },
    open: { count: 0, flagged: 0 },
  };
  assert.equal(
    briefText(quiet, LANGS.en.brief),
    'Good morning, Bindu. No dues today, so a quiet counter is likely. No one is overdue. Every earlier entry is in the books.',
  );
});

test('O-BRIEF-01: plays once per staff member per day', () => {
  const m = new Map();
  const store = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
  };
  assert.equal(firstPlayToday(store, 'bindu', '2026-12-13'), true);
  assert.equal(firstPlayToday(store, 'bindu', '2026-12-13'), false);
  assert.equal(firstPlayToday(store, 'mercy', '2026-12-13'), true, 'another staff member hears it too');
  assert.equal(firstPlayToday(store, 'bindu', '2026-12-14'), true, 'a new day plays again');
  const broken = {
    getItem: () => {
      throw new Error('no storage');
    },
    setItem: () => {},
  };
  assert.equal(firstPlayToday(broken, 'bindu', '2026-12-13'), true);
});

test('O-BRIEF-01: /api/office/brief answers on the office PC from existing office queries', async (t) => {
  const h = await startOfficeHarness({
    now: () => new Date('2026-12-12T05:00:00Z'),
  });
  t.after(h.cleanup);
  const sid = await h.signIn();
  const r = await h.api('/api/office/brief', {}, sid);
  assert.equal(r.status, 200);
  assert.equal(r.body.date, '2026-12-12');
  assert.equal(typeof r.body.staff.first, 'string');
  assert.ok(Array.isArray(r.body.likely));
  for (const x of r.body.likely) assert.ok(['due_today', 'overdue'].includes(x.reason) && (x.reason === 'due_today' || x.days <= 7));
  assert.equal(typeof r.body.overdue.count, 'number');
  assert.deepEqual(Object.keys(r.body.open).sort(), ['count', 'flagged']);
  const text = briefText(r.body, LANGS.en.brief);
  assert.match(text, /^Good morning, /);
  assert.equal((await h.api('/api/office/brief', {}, null)).status, 401, 'needs a staff sign-in');
});

test('O-BRIEF-01: on a due day the brief lists who is due today, with no cloud connection', async (t) => {
  const h = await startOfficeHarness({
    now: () => new Date('2026-12-05T04:00:00Z'),
  });
  t.after(h.cleanup);
  const sid = await h.signIn();
  const r = await h.api('/api/office/brief', {}, sid);
  assert.equal(r.status, 200);
  assert.ok(r.body.likely.length > 0, 'members due on 5 Dec are likely at the counter');
  assert.ok(r.body.likely.every((x) => x.reason === 'due_today'));
  assert.match(briefText(r.body, LANGS.en.brief), new RegExp(`About ${r.body.likely.length} members`));
});
