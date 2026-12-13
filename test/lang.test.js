import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANG, fill, formatInr, formatDate } from '../cloud/lang.js';
import { QUERY_TYPES } from '@sahakari/shared';

const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, p + k + '.') : [p + k]));

test('ml.json, hi.json and en.json have exactly the same keys and cover every query type', () => {
  assert.deepEqual(keys(LANG.ml).sort(), keys(LANG.en).sort());
  assert.deepEqual(keys(LANG.hi).sort(), keys(LANG.en).sort());
  for (const lang of ['ml', 'hi']) {
    for (const q of QUERY_TYPES) assert.ok(LANG[lang].answers[q], `${lang} ${q}`);
    assert.equal(LANG[lang].months.length, 12);
  }
});

test('Indian number grouping, dates and placeholder fill', () => {
  assert.equal(formatInr(4500000), '45,00,000');
  assert.equal(formatInr(50000), '50,000');
  assert.equal(formatDate('2026-12-10', 'ml'), 'ഡിസംബർ 10');
  assert.equal(formatDate('2026-12-10', 'en'), '10 December 2026');
  assert.equal(fill('{a} and {b}', { a: 1 }), '1 and {b}');
});
