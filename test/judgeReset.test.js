// G-v5: "Next judge" also clears the member onboarding flags (B9.7) and the one-time device flags,
// so each judge starts at onboarding screen 1. The remembered society stays (the icon opens to it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resetDeviceForNextJudge, checkJudgeEpoch, JUDGE_FLAGS, KEPT_FLAGS } from '../web/src/judgeReset.js';
import { guideKey, needsGuide, markGuideDone } from '../web/src/onboarding.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

const fullDevice = () => {
  const s = memStorage();
  markGuideDone('A1001', s);
  markGuideDone('B2002', s);
  for (const k of [...JUDGE_FLAGS, ...KEPT_FLAGS]) s.setItem(`sahakari.${k}`, k === 'societyId' ? 'B' : '1');
  s.setItem('other.app', 'x');
  return s;
};

test('reset clears every guide and one-time flag, keeps the society, its language and the install hint', () => {
  const s = fullDevice();
  const n = resetDeviceForNextJudge(s);
  assert.equal(n, 2 + JUDGE_FLAGS.length);
  assert.equal(needsGuide('A1001', s), true, 'onboarding screen 1 again');
  assert.equal(needsGuide('B2002', s), true);
  for (const k of JUDGE_FLAGS) assert.equal(s.getItem(`sahakari.${k}`), null, k);
  assert.equal(s.getItem('sahakari.societyId'), 'B');
  assert.equal(s.getItem('sahakari.installHintDone'), '1');
  assert.equal(s.getItem('other.app'), 'x', 'other apps untouched');
  assert.ok(!Object.keys(s.dump()).some((k) => k === guideKey('A1001')));
});

const epochFetch = (epoch) => async () => ({ ok: true, json: async () => ({ epoch }) });

test('epoch: no Next judge yet -> nothing happens; a new epoch -> reset once; the same epoch -> nothing', async () => {
  const s = fullDevice();
  assert.equal(await checkJudgeEpoch({ fetchImpl: epochFetch(null), storage: s }), 'none');
  assert.equal(needsGuide('A1001', s), false);
  assert.equal(await checkJudgeEpoch({ fetchImpl: epochFetch('ab12-1'), storage: s }), 'reset');
  assert.equal(needsGuide('A1001', s), true);
  markGuideDone('A1001', s); // the next judge finishes onboarding
  assert.equal(await checkJudgeEpoch({ fetchImpl: epochFetch('ab12-1'), storage: s }), 'same');
  assert.equal(needsGuide('A1001', s), false, 'not reset twice for one Next judge');
  assert.equal(await checkJudgeEpoch({ fetchImpl: epochFetch('ab12-2'), storage: s }), 'reset');
  assert.equal(needsGuide('A1001', s), true);
});

test('epoch check failures never reset (offline, 5xx)', async () => {
  const s = fullDevice();
  assert.equal(await checkJudgeEpoch({ fetchImpl: async () => ({ ok: false }), storage: s }), 'none');
  assert.equal(await checkJudgeEpoch({ fetchImpl: async () => Promise.reject(new Error('offline')), storage: s }), 'none');
  assert.equal(needsGuide('A1001', s), false);
});

test('the member app polls the epoch and goes back to the login when a member is logged in', () => {
  const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /checkJudgeEpoch\(\)/);
  assert.match(app, /setInterval\(check, JUDGE_POLL_MS\)/);
  assert.match(app, /window\.location\.replace\('\/'\)/);
});
