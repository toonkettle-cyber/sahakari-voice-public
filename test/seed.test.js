import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { members, SHARED_PHONE } from '../seed/society-a.js';
import { tempSeededDb } from './helpers.js';

test('seed data: 10 members within the brief ranges', () => {
  assert.equal(members.length, 10);
  for (const m of members) {
    assert.match(m.nameMl, /[ഀ-ൿ]/, `${m.memberId} has a Malayalam name`);
    assert.ok(m.savings >= 2000 && m.savings <= 40000, `${m.memberId} savings`);
    const outstanding = m.sanction - 4 * m.emi;
    assert.ok(outstanding >= 10000 && outstanding <= 100000, `${m.memberId} loan ${outstanding}`);
    assert.ok(m.rate >= 9 && m.rate <= 12, `${m.memberId} rate`);
  }
  assert.equal(members.filter((m) => m.featurePhone).length, 3);
  const shared = members.filter((m) => m.phone === SHARED_PHONE);
  assert.equal(shared.length, 2, 'two members share one phone');
  assert.ok(shared.some((m) => m.featurePhone), 'one of the shared-phone members is a feature-phone member');
});

test('seeded legacy DB has MEMBER_MST, LOAN_LEDGER, 5 txns each, next due Dec 2026', () => {
  const t = tempSeededDb();
  try {
    const db = new DatabaseSync(t.path, { readOnly: true });
    assert.equal(db.prepare('SELECT COUNT(*) n FROM MEMBER_MST').get().n, 10);
    for (const r of db.prepare('SELECT MEM_NO, COUNT(*) n FROM LOAN_LEDGER GROUP BY MEM_NO').all()) assert.equal(r.n, 5, r.MEM_NO);
    for (const r of db.prepare('SELECT NEXT_DUE_ISO d FROM V_MEMBER_SUMMARY').all()) assert.match(r.d, /^2026-12-\d{2}$/);
    db.close();
  } finally {
    t.cleanup();
  }
});

import * as SA from '../seed/society-a.js';
import * as SB from '../seed/society-b.js';
import { tempSocietyBExport } from './helpers.js';

for (const [label, S] of [['A', SA], ['B', SB]]) {
  test(`seed ${label}: brief ranges, 3 feature phones, mother + daughter-in-law share a phone with different PINs`, () => {
    assert.equal(S.members.length, 10);
    for (const m of S.members) {
      assert.ok(m.memberId.startsWith(label), m.memberId);
      assert.match(m.nameMl, /[ഀ-ൿ]/, `${m.memberId} has a Malayalam name`);
      assert.ok(m.savings >= 2000 && m.savings <= 40000, `${m.memberId} savings`);
      const outstanding = m.sanction - 4 * m.emi;
      assert.ok(outstanding >= 10000 && outstanding <= 100000, `${m.memberId} loan ${outstanding}`);
      assert.ok(m.rate >= 9 && m.rate <= 12, `${m.memberId} rate`);
      assert.match(m.phone, /^[6-9]\d{9}$/, `${m.memberId} phone`);
      assert.match(m.demoPin, /^\d{4}$/, `${m.memberId} PIN`);
    }
    assert.equal(S.members.filter((m) => m.featurePhone).length, 3);
    const shared = S.members.filter((m) => m.phone === S.SHARED_PHONE);
    assert.equal(shared.length, 2);
    assert.notEqual(shared[0].demoPin, shared[1].demoPin, 'PINs unique within the shared phone');
    assert.ok(shared.some((m) => m.featurePhone));
    assert.equal(new Set(S.members.map((m) => m.memberId)).size, 10);
    assert.equal(S.members.filter((m) => m.phone !== S.SHARED_PHONE).length, new Set(S.members.filter((m) => m.phone !== S.SHARED_PHONE).map((m) => m.phone)).size, 'other phones are unique');
  });
}

test('societies do not share member ids or phones', () => {
  const ids = new Set(SA.members.map((m) => m.memberId));
  const phones = new Set(SA.members.map((m) => m.phone));
  for (const m of SB.members) {
    assert.ok(!ids.has(m.memberId));
    assert.ok(!phones.has(m.phone));
  }
});

test('seed B writes the nightly export (members.csv + loans.csv) and never writes PINs into legacy data', async () => {
  const { readFileSync } = await import('node:fs');
  const t = tempSocietyBExport();
  try {
    const members = readFileSync(`${t.exportDir}/members.csv`, 'utf8');
    const loans = readFileSync(`${t.exportDir}/loans.csv`, 'utf8');
    assert.equal(members.trim().split('\r\n').length, 11, 'header + 10 members');
    assert.equal(loans.trim().split('\r\n').length, 51, 'header + 5 rows each');
    assert.match(members, /12-2026/);
    for (const m of SB.members) assert.ok(!members.includes(m.demoPin) && !loans.includes(m.demoPin), `${m.memberId} PIN leaked`);
  } finally {
    t.cleanup();
  }
  const ta = tempSeededDb();
  try {
    const db = new DatabaseSync(ta.path, { readOnly: true });
    const dump = JSON.stringify(db.prepare('SELECT * FROM MEMBER_MST').all());
    db.close();
    for (const m of SA.members) assert.ok(!dump.includes(m.demoPin), `${m.memberId} PIN leaked into legacy DB`);
  } finally {
    ta.cleanup();
  }
});
