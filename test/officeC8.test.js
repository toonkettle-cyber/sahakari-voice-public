// C8 — Turn the screen to the member (S-O9, O-TURN-01): after a single-member answer, a full-screen view of
// HER figures only (no nav, no totals, no other names); Esc / strip button / 60 s idle return to the desk;
// logged locally without amounts; nothing over the cloud socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { members as B } from '../seed/society-b.js';
import { langOfName } from '../bridge/office/turnRoutes.js';
import { startOfficeHarness, raw } from './officeHarness.js';

const src = (f) => readFileSync(new URL(`../web/src/office/${f}`, import.meta.url), 'utf8');

test('C8 O-TURN-01: the member view holds only that member; no other id or name; logged without amounts; nothing to the cloud', async (t) => {
  const h = await startOfficeHarness();
  t.after(h.cleanup);
  const sid = await h.signIn();
  const before = h.cloud.frames.length;
  const r = await h.api('/api/office/member-view', { memberId: 'B2002' }, sid);
  assert.equal(r.status, 200);
  const m = r.body.member;
  assert.equal(m.memberMasked, '••2002');
  assert.equal(m.name, 'രമ്യ');
  assert.equal(m.lang, 'ml');
  assert.deepEqual(Object.keys(r.body), ['member']);
  const text = JSON.stringify(r.body);
  for (const o of B.filter((x) => x.memberId !== 'B2002')) {
    assert.ok(!text.includes(o.memberId), `no ${o.memberId}`);
    assert.ok(!text.includes(o.nameMl) && !text.includes(o.nameEn), `no ${o.nameEn}`);
  }
  assert.ok(!text.includes('B2002'), 'member no. is masked');
  assert.ok(!/total|count|rows/.test(Object.keys(m).join(' ')), 'no totals');
  await h.api('/api/office/member-view/close', { why: 'esc' }, sid);
  const rows = h.desk.audit.all().filter((x) => x.intent === 'O-TURN-01');
  assert.deepEqual(rows.map((x) => x.outcome), ['shown to member', 'turned back (esc)']);
  for (const x of rows) assert.ok(!('amount' in x));
  assert.equal((await h.api('/api/office/member-view', { memberId: 'B2002' })).status, 401, 'needs a staff session');
  assert.equal((await raw(h.port, { path: '/office/member-view', headers: { host: 'evil.example' } })).status, 403, 'same Host check');
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(h.cloud.frames.slice(before), []);
});

test('C8 UI: F2 / "Show to member" open it; Esc, the strip button or 60 s idle return; no nav in the view', () => {
  const v = src('memberView.jsx');
  assert.match(v, /IDLE_RETURN_MS = 60 \* 1000/);
  assert.match(v, /e\.key === 'Escape'\) back\('esc'\)/);
  assert.match(v, /back\('timeout'\)/);
  assert.match(v, /Turn back to me · Esc/);
  assert.match(v, /സംഘത്തിന്റെ കണക്കിൽ നിന്ന്, ഇപ്പോൾ/);
  assert.match(v, /ഉറക്കെ കേൾക്കാം/);
  assert.ok(!/of-nav|NAV/.test(v), 'no navigation in the member view');
  const p = src('pages.jsx');
  assert.match(p, /e\.key === 'F2'/);
  assert.match(p, /Show to member/);
  const o = src('Office.jsx');
  assert.match(o, /if \(page === 'member-view'\) return <Page/, 'rendered outside the desk shell');
  assert.equal(langOfName('ജാനകി'), 'ml');
  assert.equal(langOfName('कमला'), 'hi');
  assert.equal(langOfName('Mary'), 'en');
});
