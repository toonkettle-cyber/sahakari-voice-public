// Turns a bundled CommonJS file into a Windows single executable (Node SEA):
//   1. node --experimental-sea-config  -> preparation blob
//   2. copy this machine's node.exe    -> <out>.exe
//   3. postject the blob into the copy (the copy's Authenticode signature becomes invalid; the
//      installer is unsigned for now anyway, see README: code signing comes before production)
//
//   node packaging/windows/make-sea.mjs <bundle.cjs> <out.exe>
import { execFileSync } from 'node:child_process';
import { copyFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const [bundle, out] = process.argv.slice(2).map((p) => p && resolve(p));
if (!bundle || !out) {
  console.error('usage: node make-sea.mjs <bundle.cjs> <out.exe>');
  process.exit(4);
}
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node ${process.versions.node} is too old: need >= 22.13 (SEA + node:sqlite without a flag)`);
  process.exit(1);
}
const dir = dirname(out);
const blob = join(dir, 'sea-prep.blob');
const cfg = join(dir, 'sea-config.json');
writeFileSync(cfg, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', cfg], { stdio: 'inherit' });
rmSync(out, { force: true });
copyFileSync(process.execPath, out);
const postject = createRequire(import.meta.url)('postject');
await postject.inject(out, 'NODE_SEA_BLOB', (await import('node:fs')).readFileSync(blob), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  machoSegmentName: undefined,
  overwrite: true,
});
rmSync(blob, { force: true });
console.log(`[sea] ${out} (${(statSync(out).size / 1048576).toFixed(1)} MB, Node ${process.versions.node})`);
