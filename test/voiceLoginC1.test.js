// C1 (S-M2, M-LOGIN-02): spoken phone number -> 10 digits. Malayalam, Manglish, Hindi, English number words,
// digits in three scripts, "double" / "triple", pauses and fillers. >= 30 cases. Plus T-03: the PIN note is
// written AND spoken on the PIN screen, and the PIN itself is never spoken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digitsFromSpeech } from '../web/src/voiceLogin.js';

const P = '9846112233';
const CASES = [
  ['9846112233', P],
  ['98461 12233', P],
  ['98 46 11 22 33', P],
  ['+91 98461 12233', P],
  ['+91-98461-12233', P],
  ['0 9846112233', P],
  ['09846112233', P],
  ['nine eight four six one one two two three three', P],
  ['nine eight four six double one double two double three', P],
  ['Nine, eight, four, six... one one, two two, three three.', P],
  ['nine eight four six — one one two two three three', P],
  ['9 8 4 6 double 1 double 2 double 3', P],
  ['98 four six 11 two two 33', P],
  ['ഒമ്പത് എട്ട് നാല് ആറ് ഒന്ന് ഒന്ന് രണ്ട് രണ്ട് മൂന്ന് മൂന്ന്', P],
  ['ഒൻപത് എട്ട് നാല് ആറ്, ഡബിൾ ഒന്ന്, ഡബിൾ രണ്ട്, ഡബിൾ മൂന്ന്', P],
  ['ഒമ്പതു എട്ടു നാലു ആറു ഒന്നു ഒന്നു രണ്ടു രണ്ടു മൂന്നു മൂന്നു', P],
  ['൯൮൪൬൧൧൨൨൩൩', P],
  ['ombathu ettu naalu aaru onnu onnu randu randu moonnu moonnu', P],
  ['onpathu ettu nalu aru double onnu double rendu double munnu', P],
  ['नौ आठ चार छह एक एक दो दो तीन तीन', P],
  ['नौ आठ चार छह डबल एक डबल दो डबल तीन', P],
  ['९८४६११२२३३', P],
  ['nau aath char chhah ek ek do do teen teen', P],
  ['nau aat chaar che double ek double do double tin', P],
  ['my number is 98461 12233', P],
  ['umm nine eight four six, uh, one one two two three three', P],
  ['nine eight four six one one two two triple three', '98461122333'],
  ['zero zero', '00'],
  ['nine eight four seven zero one two zero four one', '9847012041'],
  ['nine eight four seven oh one two oh four one', '9847012041'],
  ['ഒമ്പത് എട്ട് നാല് ഏഴ് പൂജ്യം ഒന്ന് രണ്ട് പൂജ്യം നാല് ഒന്ന്', '9847012041'],
  ['नौ आठ चार सात शून्य एक दो शून्य चार एक', '9847012041'],
  ['nine eight four seven triple zero four one', '98470004 1'.replace(' ', '')],
  ['', ''],
  ['hello', ''],
];

test(`C1 phone parser: ${CASES.length} spoken forms`, () => {
  assert.ok(CASES.length >= 30);
  for (const [heard, want] of CASES) assert.equal(digitsFromSpeech(heard), want, heard);
});

test('C1 T-03: the PIN note is written and spoken on the PIN screen; the PIN is never spoken', () => {
  const src = readFileSync(new URL('../web/src/Login.jsx', import.meta.url), 'utf8');
  assert.match(src, /\{t\('pin\.never'\)\}/, 'written');
  assert.match(src, /speak\(\{ textLocal: t\('pin\.never'\)/, 'spoken');
  assert.ok(!/speak\([^)]*\bpin\b[^.]/.test(src.replace(/t\('pin\.never'\)|t\.en\('pin\.never'\)/g, '')), 'the PIN value is never passed to speak');
  for (const l of ['en', 'ml', 'hi']) {
    const j = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    const never = JSON.stringify(j).match(/"never":"[^"]+"/g) || [];
    assert.ok(never.length >= 1, `${l}: pin.never present`);
  }
});
