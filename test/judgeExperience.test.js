// Step J + section 13: English mode, the /phone guide (steps, PIN cheat sheet, "Press now:"),
// English IVR prompts, and the judge-guide data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keywordIntent } from '@sahakari/shared/intent';
import { ENGLISH_CHIPS, speechFor, listenLang, PHONE_STEPS, phoneStep, pressNow, cheatSheetFor } from '../web/src/guideRules.js';
import { demoPhoneBook, demoLinks, GITHUB_URL } from '../cloud/demo.js';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createCsvExportAdapter } from '../bridge/adapters/csvExport.js';
import { startBridge } from '../bridge/bridge.js';
import { tempSocietyCExport, waitFor, quiet, NO_LIMITS } from './helpers.js';

for (const c of ENGLISH_CHIPS) {
  test(`English chip "${c.text}" -> ${c.intent}`, () => {
    const r = keywordIntent(c.text);
    assert.equal(r.intent, c.intent);
    assert.equal(r.confidence, 1);
  });
}

test('English mode: listen in en-IN and speak the English line; otherwise the member language', () => {
  const reply = { textLocal: 'पूजा जी, आपके लोन में अभी 50,000 रुपये बाकी हैं।', textEn: 'Pooja, you still have ₹50,000 to pay on your loan.' };
  assert.equal(listenLang('en', 'hi'), 'en-IN');
  assert.equal(listenLang('member', 'hi'), 'hi-IN');
  assert.equal(listenLang('member', 'ml'), 'ml-IN');
  assert.deepEqual(speechFor(reply, 'en', 'hi'), { textLocal: reply.textEn, textEn: reply.textEn, lang: 'en' });
  assert.equal(speechFor(reply, 'member', 'hi').lang, 'hi');
  assert.equal(speechFor(reply, 'member', 'hi').textLocal, reply.textLocal);
  assert.equal(speechFor({ textLocal: 'x' }, 'en', 'ml').lang, 'ml', 'no English line: falls back to the member language');
});

test('/phone guide: the PIN cheat sheet follows IVR picker order; "Press now:" and the step follow the call', () => {
  const book = demoPhoneBook();
  const c = cheatSheetFor(book, 'C', '9415000101');
  assert.deepEqual(c.map((m) => [m.key, m.nameEn, m.pin]), [[1, 'Kamla Devi', '2719'], [2, 'Pooja', '6148']]);
  assert.deepEqual(cheatSheetFor(book, 'A', '9847012041').map((m) => m.nameEn), ['Lakshmi', 'Ammini']);
  assert.equal(cheatSheetFor(book, 'B', '9000000000').length, 0);
  assert.equal(PHONE_STEPS.length, 6);
  assert.equal(phoneStep(null), 1);
  assert.equal(phoneStep({ state: 'ringing' }), 2);
  assert.equal(phoneStep({ state: 'member_pick' }), 3);
  assert.equal(phoneStep({ state: 'pin' }), 4);
  assert.equal(phoneStep({ state: 'menu' }), 5);
  assert.match(pressNow(null), /Green = give the society a missed call/);
  assert.match(pressNow({ state: 'ringing' }), /Green = answer/);
  assert.equal(pressNow({ state: 'member_pick' }, c), '1 = Kamla Devi · 2 = Pooja');
  assert.equal(pressNow({ state: 'pin', member: { nameEn: 'Pooja' } }, c), 'Type Pooja’s PIN 6148 on the keypad.');
  assert.match(pressNow({ state: 'menu' }, c), /^1 = loan balance · 2 = savings · 3 = next due · 4 = interest · 5 = recent transactions · 9 = repeat · 0 = menu/);
  assert.match(pressNow({ state: 'inbox' }, c), /^1 = hear the society’s message/);
});

test('judge-guide links: GitHub, and the deck from DEMO_DECK_URL (else the README)', () => {
  assert.deepEqual(demoLinks({}), { github: GITHUB_URL, deck: `${GITHUB_URL}#readme` });
  assert.equal(demoLinks({ DEMO_DECK_URL: 'https://example.org/deck.pdf' }).deck, 'https://example.org/deck.pdf');
});

test('admin wording: plural fixed, next step after a repayment, suggested demo and plain-language hints', () => {
  const admin = readFileSync(new URL('../web/src/DemoAdmin.jsx', import.meta.url), 'utf8'); // public demo admin (G2 kept it for DEMO_PUBLIC)
  assert.match(admin, /member\$\{s\.cacheEntries === 1 \? '' : 's'\}/);
  assert.ok(admin.includes('Now ask in the app: “Why did my loan balance go down?”'));
  assert.ok(admin.includes('Missed-call phone →'));
  assert.ok(admin.includes('Suggested demo'));
  assert.ok(admin.includes('Strict: no answers when the society is offline. Resilient: 3 figures'));
  assert.ok(admin.includes('reads its nightly export'));
});

// ---- over HTTP: /api/demo extras and English IVR prompts for Society C --------------------------
let cloud, base, exp, adapter, bridge;
before(async () => {
  exp = tempSocietyCExport();
  const tenants = createTenantStore([{ societyId: 'C', nameMl: 'गोमती', nameEn: 'Gomti', tier: 'LITE', pairingToken: 't', lang: 'hi', state: 'Uttar Pradesh' }]);
  cloud = createCloud({ tenants, log: quiet, env: { DEMO_PUBLIC: '1' }, ivrRingDelayMs: 10, rateLimits: NO_LIMITS });
  const { port } = await cloud.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
  adapter = createCsvExportAdapter({ exportDir: exp.exportDir, copyDir: exp.copyDir, refreshMs: 0, log: quiet, profile: 'gomti' });
  bridge = startBridge({ cloudUrl: `ws://127.0.0.1:${port}/bridge`, societyId: 'C', token: 't', tier: 'LITE', adapter, log: quiet });
  await waitFor(() => cloud.hub.isOnline('C'));
});
after(async () => {
  bridge?.stop();
  adapter?.close();
  await cloud?.close();
  exp?.cleanup();
});

test('/api/demo (public) carries the phone book and links for the guides', async () => {
  const d = await (await fetch(base + '/api/demo')).json();
  assert.ok(d.phoneBook.some((p) => p.societyId === 'C' && p.phone === '9415000101' && p.members[1].pin === '6148'));
  assert.equal(d.links.github, GITHUB_URL);
});

test('IVR, Society C: every prompt has an English line (spoken in English mode), Devanagari only in the local line', async () => {
  const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const c = await post('/api/ivr/sim/calls', { societyId: 'C', callerId: '9415000101' });
  const id = c.callId;
  await waitFor(async () => (await (await fetch(`${base}/api/ivr/sim/calls/${id}`)).json()).state === 'ringing');
  const seen = [];
  const ev = async (type, digit) => {
    const v = await post(`/api/ivr/sim/calls/${id}/events`, { type, digit });
    seen.push(v);
    return v;
  };
  await ev('ANSWER');
  await ev('DTMF', '2');
  for (const d of '6148') await ev('DTMF', d);
  await ev('DTMF', '1');
  for (const v of seen.filter((x) => x.prompt)) {
    assert.ok(v.prompt.en, `${v.state} has an English line`);
    assert.doesNotMatch(v.prompt.en, /[ऀ-ॿ]/, `${v.state}: English line is English`);
    assert.match(v.prompt.local, /[ऀ-ॿ]/, `${v.state}: local line is Hindi`);
  }
  assert.deepEqual([...new Set(seen.map((v) => v.state))], ['member_pick', 'pin', 'menu', 'answer']);
  assert.match(seen.at(-1).prompt.en, /Pooja, you still have ₹50,000/);
});
