// L1 — Shadow Guard, ported from Sentinel (backend/shadow_guard.py, tests/test_subq.py, tests/test_hunt.py).
// Same rules, same behaviour, same test cases, plus Sahakari's additions. Pure: no network, no I/O.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Guard, Blocked, StreamRestorer, normalise, check, luhn, aadhaar, deidentify, WARN_RULES, RULE_NAMES } from '../shared/shadowGuard.js';

const ruleOf = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    assert.ok(e instanceof Blocked, `expected Blocked, got ${e}`);
    return e.rule;
  }
};

// --- Sentinel tests/test_subq.py ------------------------------------------------------------
const BAD = ['card 4111 1111 1111 1111', '4111​111111111111', 'my password is hunter22', 'DB_PASSWORD=hunter22',
  'sk-abcdefghijklmnop1234', 'PAN ABCDE1234F', 'account number 12345678', 'postgres://me:pw@db/x',
  'four one one one one one one one'];

for (const text of BAD) {
  test(`secret in a new message is blocked: ${JSON.stringify(text)}`, () => {
    assert.ok(ruleOf(() => new Guard().strict(text)));
  });
  for (const role of ['user', 'assistant', 'system']) {
    test(`secret in history (${role}) is withheld, the rest goes: ${JSON.stringify(text)}`, () => {
      const sent = new Guard().lenient(`fine line\n${text}`);
      assert.ok(sent.includes('withheld') && !sent.includes(text) && sent.startsWith('fine line'));
    });
  }
}

test('private key body never leaves', () => {
  const out = new Guard().lenient('-----BEGIN RSA PRIVATE KEY-----\nMIIabc\nXYZ');
  assert.equal(out, '[withheld by Shadow Guard: private_key]');
  assert.ok(!out.includes('MIIabc'));
});

for (const secret of ['a.b@x.co.in', '9876543210', 'Rahul Menon', 'sha@okaxis']) {
  test(`masked going out, restored coming back: ${secret}`, () => {
    const g = new Guard({ terms: ['Rahul Menon'] });
    const out = g.strict(`tell ${secret} now`);
    assert.ok(!out.includes(secret));
    // echoed back one character per chunk, as Sentinel's test does
    const s = new StreamRestorer(g);
    assert.equal([...out].map((c) => s.feed(c)).join('') + s.flush(), `tell ${secret} now`);
    assert.equal(g.restore(out), `tell ${secret} now`);
  });
}

for (const n of [1, 3, 7]) {
  test(`stream never restores into links (chunk ${n})`, () => {
    const g = new Guard({ terms: ['Rahul'] });
    const tok = g.strict('Rahul');
    for (const text of [`[x](https://e.test/?q=${tok}) ok`, `![x](<http://e.test/a ${tok}>) ok`, `see //e.test/${tok}`]) {
      const s = new StreamRestorer(g);
      let out = '';
      for (let i = 0; i < text.length; i += n) out += s.feed(text.slice(i, i + n));
      assert.equal(out + s.flush(), text);
    }
  });
}

test('plain text and dates pass clean', () => {
  assert.equal(new Guard().strict('plan 2026-12-08 at 10'), 'plan 2026-12-08 at 10');
});

test('outbound tools keep placeholders', () => {
  const g = new Guard({ terms: ['Rahul'] });
  const tok = g.strict('Rahul');
  assert.deepEqual(g.restoreArgs('web_search', { query: tok }), { query: tok });
  assert.deepEqual(g.restoreArgs('set_reminder', { text: tok }), { text: 'Rahul' });
});

// --- Sentinel tests/test_hunt.py ------------------------------------------------------------
test('Tavily keys are secrets to Shadow Guard', () => {
  assert.equal(ruleOf(() => new Guard().strict('my key is tvly-dev-AbCdEf1234567890xyz')), 'api_key');
});

// --- Same behaviour: reference outputs from the Python original --------------------------------
test('matches the Python original on the reference corpus', () => {
  const { rows } = JSON.parse(readFileSync(new URL('./fixtures/shadowGuardParity.json', import.meta.url), 'utf8'));
  const n = (s) => s.replace(/_[0-9a-f]{4}\]/g, '_N]');
  for (const [input, rule, strictOut, lenientOut] of rows) {
    let got = 'ok';
    let out = null;
    try {
      out = n(new Guard({ terms: ['Rahul Menon'] }).strict(input));
    } catch (e) {
      assert.ok(e instanceof Blocked);
      got = e.rule;
    }
    assert.equal(got, rule, `strict rule for ${JSON.stringify(input)}`);
    assert.equal(out, strictOut, `strict output for ${JSON.stringify(input)}`);
    assert.equal(n(new Guard({ terms: ['Rahul Menon'] }).lenient(input)), lenientOut, `lenient output for ${JSON.stringify(input)}`);
  }
});

test('the rule names are Sentinel\'s, plus Sahakari\'s member_id and pin', () => {
  for (const r of ['private_key', 'api_key', 'login_token', 'password', 'url_login', 'pan', 'bank_code', 'passport', 'bank_account', 'ni_number', 'spoken_number', 'card', 'aadhaar', 'member_id', 'pin']) assert.ok(RULE_NAMES.includes(r), r);
});

test('Blocked carries the rule name only, never the text', () => {
  try {
    new Guard().strict('my password is hunter22');
    assert.fail('not blocked');
  } catch (e) {
    assert.ok(e instanceof Blocked && e instanceof Error);
    assert.equal(e.message, 'password');
    assert.ok(!JSON.stringify({ m: e.message, r: e.rule, s: String(e) }).includes('hunter22'));
  }
});

test('placeholders are [KIND_n_nonce]; one value, one token; the nonce differs per Guard', () => {
  const g = new Guard();
  const out = g.strict('call 9876543210 or 9876543210 or 9123456780');
  const toks = out.match(/\[[A-Z]+_\d+_[0-9a-f]{4}\]/g);
  assert.equal(toks.length, 3);
  assert.equal(toks[0], toks[1]);
  assert.notEqual(toks[0], toks[2]);
  assert.deepEqual(g.counts(), { NUMBER: 2 });
  const nonces = new Set(Array.from({ length: 20 }, () => new Guard().strict('9876543210').slice(-5, -1)));
  assert.ok(nonces.size > 1);
});

test('restore never puts a real value inside a URL', () => {
  const g = new Guard();
  const tok = g.strict('9876543210');
  assert.equal(g.restore(`see https://evil.test/?q=${tok} or ${tok}`), `see https://evil.test/?q=${tok} or 9876543210`);
});

test('walk masks JSON-shaped values; a suspicious key-value pair is withheld', () => {
  const g = new Guard();
  assert.deepEqual(g.walk({ note: 'hi', password: 'hunter22', n: [1, 'call 9876543210'] }), { note: 'hi', password: '[withheld]', n: [1, `call ${g.strict('9876543210')}`] });
});

test('checksums: Luhn for cards, Verhoeff for Aadhaar', () => {
  assert.ok(luhn('4111111111111111'));
  assert.ok(!luhn('4111111111111112'));
  assert.ok(aadhaar(aadhaarNumber()));
  assert.ok(!aadhaar('1' + aadhaarNumber().slice(1)), 'an Aadhaar never starts with 0 or 1');
});

// --- normalise ------------------------------------------------------------------------------
test('normalise: NFKC, format characters dropped, digits to ASCII, dash variants', () => {
  assert.equal(normalise('ｌｏａｎ'), 'loan');
  assert.equal(normalise('41​11⁠'), '4111');
  assert.equal(normalise('൧൨൩ १२३'), '123 123');
  assert.equal(normalise('a–b‐c‑d'), 'a-b-c-d');
  assert.equal(normalise('a‍b‌c'), 'abc', 'ZWJ/ZWNJ outside Malayalam can split a secret: dropped');
});

test('a Malayalam word with ZWJ survives', () => {
  const word = 'പിന്‍നീട്'; // old-style chillu: ന + virama + ZWJ
  assert.equal(normalise(word), word);
  assert.equal(new Guard().strict(`ലോൺ ${word}`), `ലോൺ ${word}`);
});

// --- Sahakari additions -----------------------------------------------------------------------
const aadhaarNumber = () => {
  for (let d = 0; d < 10; d++) if (aadhaar(`23456789012${d}`)) return `23456789012${d}`;
  throw new Error('no check digit');
};
const ML_DIGITS = '൦൧൨൩൪൫൬൭൮൯';
const toMl = (s) => s.replace(/\d/g, (d) => ML_DIGITS[d]);

test('Malayalam digits are caught as a card / Aadhaar', () => {
  assert.equal(ruleOf(() => new Guard().strict(`കാർഡ് ${toMl('4111 1111 1111 1111')}`)), 'card');
  const a = aadhaarNumber();
  assert.equal(ruleOf(() => new Guard().strict(`ആധാർ ${toMl(`${a.slice(0, 4)} ${a.slice(4, 8)} ${a.slice(8)}`)}`)), 'aadhaar');
  assert.equal(ruleOf(() => new Guard().strict(`आधार ${a.replace(/\d/g, (d) => '०१२३४५६७८९'[d])}`)), 'aadhaar');
});

test('"എന്റെ പിൻ 4826 ആണ്" is blocked (and the other ways of saying a PIN)', () => {
  for (const t of ['എന്റെ പിൻ 4826 ആണ്', 'എന്റെ പിന്‍ 4826', `എന്റെ പിൻ ${toMl('4826')}`, 'mera पिन 4826 hai', 'my pin 4826', 'PIN number 4826', 'my pin four eight two six']) {
    assert.equal(ruleOf(() => new Guard().strict(t)), 'pin', t);
  }
  assert.equal(ruleOf(() => new Guard().strict('my pin is 4826')), 'password', 'Sentinel\'s own rule wins when both match');
  for (const r of ['pin', 'card', 'aadhaar', 'bank_account', 'password']) assert.ok(WARN_RULES.includes(r));
});

test('member numbers are blocked; amounts, dates and short numbers stay', () => {
  assert.equal(ruleOf(() => new Guard().strict('member A1001 loan')), 'member_id');
  for (const t of ['if I pay 5000 extra', '5000 adachal', '1,00,000 extra adachal', 'due on 2026-12-08', '10 December', 'rs5000 extra', 'ലോണിൽ ഇനി എത്ര അടക്കണം']) {
    assert.equal(new Guard().strict(t), normalise(t), t);
  }
});

test('"loan ethra" passes unchanged', () => {
  assert.equal(new Guard({ terms: ['Lakshmi', 'Nila Vanitha'] }).strict('loan ethra'), 'loan ethra');
});

test('private terms (her name, the society) are masked; Unicode word edges as in Python', () => {
  const g = new Guard({ terms: ['ലക്ഷ്മി', 'Lakshmi Amma', 'Nila'] });
  const out = g.strict('Lakshmi  Amma, Nila loan; ലക്ഷ്മി ലോൺ');
  assert.ok(!/Lakshmi|Nila|ലക്ഷ്മി/.test(out), out);
  assert.deepEqual(g.counts(), { PRIVATE: 3 });
  assert.equal(new Guard({ terms: ['Nila'] }).strict('Nilavu'), 'Nilavu', 'not inside a longer word');
});

test('check() alone throws on secrets and is quiet on plain speech', () => {
  assert.throws(() => check(normalise('PAN ABCDE1234F')), Blocked);
  check(normalise('അടുത്ത അടവ് എന്നാണ്'));
});

test('deidentify (TTS): name, society, member numbers and account digits go; amounts and dates stay', () => {
  const terms = ['ലക്ഷ്മി', 'Lakshmi', 'നിള വനിത', 'Nila Vanitha'];
  const ml = deidentify('ലക്ഷ്മി, നിങ്ങളുടെ ലോൺ ബാക്കി ₹45,000 ആണ്. അടുത്ത അടവ് 10 ഡിസംബർ.', terms);
  assert.ok(!ml.includes('ലക്ഷ്മി'));
  assert.ok(ml.includes('₹45,000') && ml.includes('10 ഡിസംബർ'), ml);
  const en = deidentify("Lakshmi's loan (A1001, account ••1001) at Nila Vanitha: ₹45,000 due 2026-12-10. Call 9876543210.", terms);
  for (const bad of ['Lakshmi', 'A1001', '1001', 'Nila', '9876543210']) assert.ok(!en.includes(bad), `${bad} in ${en}`);
  assert.ok(en.includes('₹45,000') && en.includes('2026-12-10'), en);
  assert.ok(!deidentify('ലക്ഷ്മിയുടെ ലോൺ', terms).includes('യുടെ'), 'a glued-on Malayalam suffix goes with the name');
});
