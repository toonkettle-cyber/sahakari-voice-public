// Prints an ADMIN_PASSWORD_HASH (or OPERATOR_PASSWORD_HASH: run it again with a different password)
// value for the cloud (scrypt), so the plain admin password never has
// to be stored in the hosting dashboard. The password is read from stdin, not from the command line
// (which would land in shell history).
//
//   node scripts/hash-password.mjs            then type the password and press Enter
import { randomBytes, scryptSync } from 'node:crypto';
import { basename } from 'node:path';

export function hashPassword(password, { N = 32768, r = 8, p = 1 } = {}) {
  if (typeof password !== 'string' || password.length < 12) throw new Error('use at least 12 characters');
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
  return `scrypt:${N}:${r}:${p}:${salt.toString('base64url')}:${hash.toString('base64url')}`;
}

if (process.argv[1] && basename(process.argv[1]) === 'hash-password.mjs') {
  if (process.stdin.isTTY) process.stderr.write('Password (at least 12 characters), then Enter: ');
  let input = '';
  let done = false;
  // Finish at the first line break (Enter on a terminal) or at end of input (a pipe without a newline).
  const finish = () => {
    if (done) return;
    done = true;
    process.stdin.pause();
    try {
      process.stdout.write(hashPassword(input.split(/\r?\n/)[0]) + '\n');
    } catch (e) {
      process.stderr.write(`\n${e.message}\n`);
      process.exit(1);
    }
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => {
    input += c;
    if (/\r?\n/.test(input)) finish();
  });
  process.stdin.on('end', finish);
}
