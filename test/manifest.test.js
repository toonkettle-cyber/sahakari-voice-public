// PWA manifest validity: required fields, exact brief values, real PNG icons of the right size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../web/public/', import.meta.url));
const DIST = fileURLToPath(new URL('../web/dist/', import.meta.url));
const manifest = JSON.parse(readFileSync(PUBLIC + 'manifest.webmanifest', 'utf8'));

function pngSize(path) {
  const b = readFileSync(path);
  assert.deepEqual([...b.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${path} is a PNG`);
  assert.equal(b.subarray(12, 16).toString('ascii'), 'IHDR');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('manifest has the required fields with the brief values', () => {
  assert.equal(manifest.name, 'സഹകാരി');
  assert.equal(manifest.short_name, 'Sahakari');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.equal(manifest.lang, 'ml');
  assert.ok(manifest.short_name.length <= 12, 'short_name fits under a home-screen icon');
});

test('icons: separate "any" and "maskable" entries, 192 and 512, real PNGs of the stated size', () => {
  const { icons } = manifest;
  assert.ok(Array.isArray(icons) && icons.length >= 3);
  for (const icon of icons) {
    assert.equal(icon.type, 'image/png');
    assert.ok(['any', 'maskable'].includes(icon.purpose), `purpose "${icon.purpose}" must be a single value`);
    assert.match(icon.src, /^\//);
    const file = PUBLIC + icon.src.slice(1);
    assert.ok(existsSync(file), `${icon.src} exists`);
    const [w, h] = pngSize(file);
    assert.equal(`${w}x${h}`, icon.sizes, `${icon.src} real size matches "sizes"`);
  }
  const has = (purpose, size) => icons.some((i) => i.purpose === purpose && i.sizes === `${size}x${size}`);
  assert.ok(has('any', 192), 'any 192');
  assert.ok(has('any', 512), 'any 512');
  assert.ok(has('maskable', 512), 'maskable 512');
  const anySrc = new Set(icons.filter((i) => i.purpose === 'any').map((i) => i.src));
  for (const m of icons.filter((i) => i.purpose === 'maskable')) assert.ok(!anySrc.has(m.src), 'maskable uses its own padded file');
});

test('index.html links the manifest, sets theme-color and an apple-touch-icon', () => {
  const html = readFileSync(fileURLToPath(new URL('../web/index.html', import.meta.url)), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, new RegExp(`<meta name="theme-color" content="${manifest.theme_color}"`));
  assert.match(html, /rel="apple-touch-icon"/);
  assert.match(html, /<html lang="ml">/);
});

test('the web build ships the manifest, service worker and icons', () => {
  assert.ok(existsSync(DIST + 'index.html'), 'run npm run build:web first (test:all does this)');
  for (const f of ['manifest.webmanifest', 'sw.js', ...manifest.icons.map((i) => i.src.slice(1))]) {
    assert.ok(existsSync(DIST + f), f);
  }
  assert.match(readFileSync(DIST + 'index.html', 'utf8'), /manifest\.webmanifest/);
});
