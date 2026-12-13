// Judge view (DEMO_PUBLIC on a desktop browser): when it shows, and what "Use this member" may carry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { showJudgeView, isEmbedded, readUseMember, useMemberMessage, JUDGE_MIN_WIDTH, EMBED_URL } from '../web/src/judgeView.js';

test('judge view only in DEMO_PUBLIC, at >= 1024 px, and never inside the phone frame', () => {
  assert.equal(JUDGE_MIN_WIDTH, 1024);
  assert.equal(showJudgeView({ isPublic: true, width: 1440, embedded: false }), true);
  assert.equal(showJudgeView({ isPublic: true, width: 1024, embedded: false }), true);
  assert.equal(showJudgeView({ isPublic: true, width: 1023, embedded: false }), false, 'below 1024: the normal app');
  assert.equal(showJudgeView({ isPublic: true, width: 390, embedded: false }), false, 'mobile unchanged');
  assert.equal(showJudgeView({ isPublic: false, width: 1440, embedded: false }), false, 'DEMO_PUBLIC off: unchanged');
  assert.equal(showJudgeView({ isPublic: true, width: 1440, embedded: true }), false, 'the framed app is the normal app');
  assert.equal(isEmbedded('?embed=1'), true);
  assert.equal(isEmbedded(''), false);
  assert.equal(isEmbedded('?embed=0'), false);
  assert.equal(EMBED_URL, '/?embed=1');
});

test('"Use this member" carries society + phone only (no PIN), and malformed messages are ignored', () => {
  const msg = useMemberMessage({ societyId: 'C', phone: '9415000101', pin: '6148', members: [] });
  assert.deepEqual(Object.keys(msg).sort(), ['phone', 'societyId', 'type']);
  assert.deepEqual(readUseMember(msg), { societyId: 'C', phone: '9415000101' });
  for (const bad of [null, 'x', {}, { ...msg, type: 'other' }, { ...msg, phone: '12' }, { ...msg, societyId: '<script>' }, { ...msg, phone: 9415000101 }])
    assert.equal(readUseMember(bad), null, JSON.stringify(bad));
});

test('the framed app only accepts messages from its own origin and parent; the frame may use the mic', () => {
  const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /e\.origin !== window\.location\.origin \|\| e\.source !== window\.parent/);
  const judge = readFileSync(new URL('../web/src/Judge.jsx', import.meta.url), 'utf8');
  assert.match(judge, /allow="microphone; autoplay"/);
  assert.match(judge, /postMessage\(useMemberMessage\(p\), window\.location\.origin\)/);
});
