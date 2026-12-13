// Member app: which society the home-screen icon opens on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSociety } from '../web/src/society.js';

const list = [{ societyId: 'A', tier: 'STANDARD' }, { societyId: 'B', tier: 'LITE' }];

test('remembered society opens straight to login; unknown or missing goes to the picker', () => {
  assert.equal(resolveSociety(list, 'B').tier, 'LITE');
  assert.equal(resolveSociety(list, 'A').societyId, 'A');
  assert.equal(resolveSociety(list, 'Z'), null);
  assert.equal(resolveSociety(list, null), null);
  assert.equal(resolveSociety(null, 'A'), null, 'still loading');
});

