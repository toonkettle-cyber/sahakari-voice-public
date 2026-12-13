import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudCache, DEFAULT_TTL_MS } from '../cloud/cache.js';

const T0 = Date.parse('2026-11-27T11:30:00Z'); // 5:00 pm IST closing
const fig = { savings: 27500, loanOutstanding: 37000, nextDue: '2026-12-05', asOf: new Date(T0).toISOString() };
const clock = (start = T0) => {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
};

test('cache holds only savings, loanOutstanding, nextDue (+ asOf)', () => {
  const c = createCloudCache({ now: clock().now });
  assert.ok(c.put('B', 'B2001', { ...fig, name: 'ജാനകി', phone: '9846112233', emi: 2000, rate: 10, lastTxns: [{ amount: 1 }] }));
  assert.deepEqual(c.get('B', 'B2001'), fig);
  assert.equal(DEFAULT_TTL_MS, 24 * 3600 * 1000);
});

test('entries expire 24h after the data asOf (fake clock)', () => {
  const k = clock();
  const c = createCloudCache({ now: k.now });
  c.put('B', 'B2001', fig);
  k.advance(23 * 3600e3 + 59 * 60e3);
  assert.ok(c.get('B', 'B2001'), 'still valid at 23h59m');
  assert.equal(c.count('B'), 1);
  k.advance(60e3);
  assert.equal(c.get('B', 'B2001'), null, 'expired at 24h');
  assert.equal(c.count('B'), 0);
  assert.equal(c._raw.size, 0, 'expired entry removed');
  // figures already older than the TTL are never stored
  assert.equal(c.put('B', 'B2002', fig), false);
});

test('encrypted at rest: no plaintext figures, bound to the member, tamper-evident', () => {
  const c = createCloudCache({ now: clock().now, key: 'k1' });
  c.put('B', 'B2001', fig);
  const raw = c._raw.get('B:B2001');
  const dump = Buffer.concat([raw.iv, raw.tag, raw.ct]).toString('latin1') + JSON.stringify(raw);
  for (const s of ['37000', '27500', '2026-12-05', 'loanOutstanding']) assert.ok(!dump.includes(s), `plaintext ${s} at rest`);
  // moving the ciphertext to another member fails authentication
  c._raw.set('B:B2002', raw);
  assert.equal(c.get('B', 'B2002'), null);
  // flipping one byte fails authentication
  c.put('B', 'B2003', fig);
  c._raw.get('B:B2003').ct[0] ^= 1;
  assert.equal(c.get('B', 'B2003'), null);
  // a different key cannot read it
  const other = createCloudCache({ now: clock().now, key: 'k2' });
  other._raw.set('B:B2001', raw);
  assert.equal(other.get('B', 'B2001'), null);
});

test('an older figure never overwrites a newer one; purge clears one society only', () => {
  const k = clock();
  const c = createCloudCache({ now: k.now });
  c.put('B', 'B2001', fig);
  assert.equal(c.put('B', 'B2001', { ...fig, loanOutstanding: 99999, asOf: new Date(T0 - 3600e3).toISOString() }), false);
  assert.equal(c.get('B', 'B2001').loanOutstanding, 37000);
  c.put('A', 'A1001', { savings: 1, loanOutstanding: 2, nextDue: null, asOf: fig.asOf });
  assert.equal(c.purgeSociety('B'), 1);
  assert.equal(c.count('A'), 1);
  assert.equal(c.put('B', 'not-an-id', fig), false);
  assert.equal(c.put('B', 'B2001', { ...fig, savings: 'x' }), false);
});
