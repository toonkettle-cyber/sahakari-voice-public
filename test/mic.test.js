// Every microphone failure the app can report has a Malayalam + English message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIC_ERRORS, micErrorKind } from '../web/src/speech.js';
import { LANG } from '../cloud/lang.js';

test('each mic error code maps to a message in both languages', () => {
  for (const kind of [...MIC_ERRORS, 'other']) {
    assert.ok(LANG.ml.ui.micErrors[kind], `ml ${kind}`);
    assert.ok(LANG.en.ui.micErrors[kind], `en ${kind}`);
  }
  assert.equal(micErrorKind('not-allowed'), 'not-allowed');
  assert.equal(micErrorKind('bad-grammar'), 'other');
  assert.equal(micErrorKind(undefined), 'other');
  for (const st of ['starting', 'audio', 'speech']) assert.ok(LANG.ml.ui.micStages[st] && LANG.en.ui.micStages[st]);
});

test('recognition with no result asks again (same retry + 3 examples as low confidence)', async () => {
  const { recognitionOutcome, noResultReply, NO_RESULT_ERRORS } = await import('../web/src/speech.js');
  assert.deepEqual(NO_RESULT_ERRORS, ['no-speech', 'audio-capture']);
  // no-speech / audio-capture / empty transcript -> no-result
  assert.deepEqual(recognitionOutcome({ errorCode: 'no-speech' }), { kind: 'no-result', code: 'no-speech' });
  assert.deepEqual(recognitionOutcome({ errorCode: 'audio-capture' }), { kind: 'no-result', code: 'audio-capture' });
  assert.deepEqual(recognitionOutcome({ finalText: '', lastText: '   ' }), { kind: 'no-result', code: 'no-speech' });
  assert.deepEqual(recognitionOutcome(), { kind: 'no-result', code: 'no-speech' });
  // a transcript wins (final first, else the last interim text)
  assert.deepEqual(recognitionOutcome({ finalText: ' ലോൺ എത്ര ', errorCode: 'no-speech' }), { kind: 'final', text: 'ലോൺ എത്ര' });
  assert.deepEqual(recognitionOutcome({ lastText: 'loan ethra' }), { kind: 'final', text: 'loan ethra' });
  // other errors keep their own message
  assert.deepEqual(recognitionOutcome({ errorCode: 'not-allowed' }), { kind: 'error', code: 'not-allowed' });

  const r = noResultReply(LANG.ml, LANG.en);
  assert.equal(r.kind, 'retry');
  assert.equal(r.textMl, 'ഒന്നുകൂടി പറയാമോ?');
  assert.equal(r.textEn, 'Could you say that again?');
  assert.equal(r.examples.length, 3);
  for (const ex of r.examples) assert.ok(ex.ml && ex.en);
});

test('no-result reply matches the server low-confidence reply', async () => {
  const { noResultReply } = await import('../web/src/speech.js');
  const { createCloud } = await import('../cloud/app.js');
  const { createTenantStore } = await import('../cloud/tenants.js');
  const { quiet } = await import('./helpers.js');
  const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', mode: 'STRICT', pairingToken: 't' }]);
  const cloud = createCloud({ tenants, log: quiet });
  const { port } = await cloud.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  try {
    const post = (path, body, cookie) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    const login = await post('/api/login/pin', { societyId: 'A', phone: '9847012041', memberId: 'A1001', pin: '4826' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const server = await (await post('/api/ask', { transcript: 'zzz qqq' }, cookie)).json();
    const local = noResultReply(LANG.ml, LANG.en);
    assert.equal(server.kind, 'retry');
    assert.deepEqual({ textMl: local.textMl, textEn: local.textEn, examples: local.examples }, { textMl: server.textMl, textEn: server.textEn, examples: server.examples });
  } finally {
    await cloud.close();
  }
});
