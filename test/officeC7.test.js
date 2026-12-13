// C7 — v5 office look (04 § v5, v5-o-*.html): same tokens as the member app, left nav on #F1F4F2 with the
// seven desk items, active item on the primary container (12 px, not a pill), "Bridge online · runs on
// this office PC" at the foot, top bar with title + staff + Lock, outlined cards, plain tables, amber
// banner for earlier unmatched entries. No gradients, no pills, no emoji.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../web/src/${f}`, import.meta.url), 'utf8');
const office = read('office/Office.jsx');
const css = read('office/office.css') + read('styles.css');

test('C7 nav: the seven desk items in order, then Committee minutes (coming soon)', () => {
  const labels = [...office.slice(0, office.indexOf('];')).matchAll(/\['(\w+)', '([^']+)', '\w+'\]/g)].map((m) => m[2]);
  assert.deepEqual(labels, ['Today', 'Ask the books', 'Counter slip', 'Day book', 'Notices & reminders', 'Activity log', 'What left the office', 'Committee minutes']);
  assert.match(office, /Bridge online/);
  assert.match(office, /runs on this office PC/);
  assert.match(office, />\s*Lock\s*</);
});

test('C7 tokens: nav on the container colour, active item 12 px radius, amber banner, tabular figures', () => {
  assert.match(css, /--container: #f1f4f2/i);
  assert.match(css, /\.of-nav \{[^}]*background: var\(--container\)/);
  assert.match(css, /\.of-nav a, \.of-nav button\.of-link \{[^}]*border-radius: 12px/);
  assert.match(css, /\.of-banner-amber \{[^}]*background: var\(--amber\)/);
  assert.match(css, /\.of-table td \{[^}]*tabular-nums/);
  const officeCss = read('office/office.css');
  assert.ok(!/gradient/i.test(officeCss), 'no gradients');
  assert.ok(!/border-radius:\s*(999|50)px/.test(officeCss), 'no pills');
  for (const f of ['office/Office.jsx', 'office/pages.jsx', 'office/daybook.jsx', 'office/voice.jsx']) assert.ok(!/\p{Extended_Pictographic}/u.test(read(f)), `${f}: no emoji`);
});

test('C7: staff UI in English; the Malayalam heard is shown as heard with the English underneath', () => {
  const voice = read('office/voice.jsx');
  assert.match(voice, /className="heard"/);
  assert.match(voice, /Understood: \{understood\}/);
  assert.match(voice, /Dictate with Wispr Flow, or type/);
});
