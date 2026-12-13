// Fixes from the 13 Dec code check (remaining items are tracked privately).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { createCloud } from '../cloud/app.js';
import { createTenantStore } from '../cloud/tenants.js';
import { createIdentityStore } from '../cloud/identity.js';
import { quiet, postJson } from './helpers.js';

const SHARED_A = '9847012041'; // A1001 Lakshmi (4826)

describe('CC-1: PIN lockout cannot be raced', () => {
  test('ten parallel wrong guesses: two BAD_PIN, then LOCKED, and the right PIN is refused too', async () => {
    const id = createIdentityStore();
    id.link({ societyId: 'A', phone: '9000000001', memberId: 'A9001', nameMl: 'x', nameEn: 'X', pin: '1234' });
    const guesses = ['0000', '0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009'];
    const results = await Promise.all([...guesses.map((p) => id.checkPin('A', 'A9001', p, 'app')), id.checkPin('A', 'A9001', '1234', 'app')]);
    assert.deepEqual(results.slice(0, 2).map((r) => r.reason), ['BAD_PIN', 'BAD_PIN']);
    assert.ok(results.slice(2).every((r) => r.reason === 'LOCKED'), 'every later try, even the right PIN, is locked');
  });

  test('checks for different members still run side by side, and a right PIN resets the count', async () => {
    const id = createIdentityStore();
    id.link({ societyId: 'A', phone: '9000000001', memberId: 'A9001', nameMl: 'x', nameEn: 'X', pin: '1234' });
    id.link({ societyId: 'A', phone: '9000000002', memberId: 'A9002', nameMl: 'y', nameEn: 'Y', pin: '5678' });
    const [a, b] = await Promise.all([id.checkPin('A', 'A9001', '1234', 'app'), id.checkPin('A', 'A9002', '5678', 'app')]);
    assert.ok(a.ok && b.ok);
    assert.equal((await id.checkPin('A', 'A9001', '0000', 'app')).attemptsLeft, 2);
  });
});

describe('over HTTP', () => {
  let cloud, base;
  const post = (path, body) => postJson(base, path, body);

  before(async () => {
    const tenants = createTenantStore([{ societyId: 'A', nameMl: 'നിള', nameEn: 'Nila', tier: 'STANDARD', pairingToken: 'tok-a' }]);
    cloud = createCloud({ tenants, log: quiet, queryTimeoutMs: 500, cacheKey: 'test-key', env: {} });
    const { port } = await cloud.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${port}`;
  });
  after(async () => cloud?.close());

  test('CC-1: PIN tries are limited per client address (30 per 10 minutes)', async () => {
    let last;
    for (let i = 0; i < 31; i++) last = await post('/api/login/pin', { societyId: 'A', phone: SHARED_A, memberId: 'A1003', pin: '0000' });
    assert.equal(last.status, 429);
    assert.equal(last.body.error, 'TOO_MANY_TRIES');
  });

  test('CC-3: simulated missed calls are limited per client address', async () => {
    const codes = [];
    for (let i = 0; i < 31; i++) codes.push((await post('/api/ivr/sim/calls', { societyId: 'A', callerId: SHARED_A })).status);
    assert.equal(codes[0], 201);
    assert.equal(codes[30], 429);
  });

  test('CC-4: a malformed WebSocket upgrade URL is dropped and the cloud keeps running', async () => {
    const { port } = new URL(base);
    await new Promise((resolve) => {
      const s = connect(Number(port), '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'));
      s.on('close', resolve);
      s.on('error', resolve);
    });
    const r = await fetch(base + '/healthz');
    assert.equal(r.status, 200);
  });
});
