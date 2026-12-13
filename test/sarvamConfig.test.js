// Prompt F4 — speech config, docs and status (no network: Sarvam is never called here).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { speechStatus } from '../cloud/tts.js';
import { quiet } from './helpers.js';

const KEY = 'sk-test-SECRET-never-in-a-response';
const SARVAM_ENV = { STT_PROVIDER: 'sarvam', STT_API_KEY: KEY, TTS_PROVIDER: 'sarvam' };
const servers = [];
async function start(env) {
  const cloud = createCloud({ tenants: createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: 'tok-a', lang: 'ml' }]), log: quiet, env, speechFetch: () => assert.fail('no network') });
  const { port } = await cloud.listen(0, '127.0.0.1');
  servers.push(cloud);
  return { base: `http://127.0.0.1:${port}` };
}
after(async () => {
  for (const c of servers) await c.close();
});

test('F4: env files, compose, RUNBOOK and README list the speech settings; admin shows the speech line', async () => {
  const files = ['../.env.example', '../deploy/coolify/.env.example', '../docker-compose.yml', '../docker-compose.coolify.yml', '../deploy/coolify/RUNBOOK.md'];
  for (const f of files) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const v of ['STT_PROVIDER', 'STT_API_KEY', 'TTS_PROVIDER', 'TTS_API_KEY']) assert.match(s, new RegExp(v), `${v} in ${f}`);
  }
  for (const f of ['../docker-compose.yml', '../docker-compose.coolify.yml']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(s, /TTS_PROVIDER: \$\{TTS_PROVIDER:-browser\}/, 'optional, browser by default');
  }
  const startAll = readFileSync(new URL('../scripts/start-all.js', import.meta.url), 'utf8');
  assert.match(startAll, /'TTS_PROVIDER', 'TTS_API_KEY'/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /Voice clips are sent to Sarvam AI for transcription and are not stored by Sahakari; account numbers never are\./);
  assert.equal(speechStatus({}).label, 'Speech: browser (key not set)');
  assert.equal(speechStatus(SARVAM_ENV).label, 'Speech: Sarvam');
  const { base } = await start(SARVAM_ENV);
  const r = await fetch(`${base}/api/admin/state`);
  const text = await r.text();
  assert.equal(JSON.parse(text).speech.label, 'Speech: Sarvam');
  assert.ok(!text.includes(KEY));
  const admin = readFileSync(new URL('../web/src/DemoAdmin.jsx', import.meta.url), 'utf8');
  assert.match(admin, /data\.speech\.label/);
  // G3: and on the operator console (the finale admin is the clean client view)
  assert.match(readFileSync(new URL('../web/src/Operator.jsx', import.meta.url), 'utf8'), /data\.speech\?\.label/);
});

test('F4/T-17: the speech notice names Sarvam when clips go there; all three languages have it', () => {
  for (const l of ['ml', 'hi', 'en']) {
    const ui = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8')).ui;
    assert.match(ui.speechNoticeSarvam, /Sarvam AI/, l);
    assert.ok(ui.speechNotice && ui.phoneVoice, l);
  }
  const login = readFileSync(new URL('../web/src/Login.jsx', import.meta.url), 'utf8');
  assert.match(login, /serverSttLive\(\) \? LU\.speechNoticeSarvam : LU\.speechNotice/);
  assert.equal(speechStatus({ STT_PROVIDER: 'wispr', STT_API_KEY: KEY }).label, 'Speech: browser (wispr not wired up)');
  assert.equal(speechStatus({ TTS_PROVIDER: 'sarvam', TTS_API_KEY: KEY }).label, 'Speech: Sarvam (voice; listening: browser)');
});
