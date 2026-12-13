// Draws the app icons (green tile + white microphone) as PNGs using only node:zlib.
// Run: node scripts/make-icons.js   (outputs are committed in web/public/icons)
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../web/public/icons/', import.meta.url));
const GREEN = [11, 107, 58];
const WHITE = [255, 255, 255];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

// Microphone in unit coordinates (0..1 inside the content box).
function mic(x, y) {
  if (segDist(x, y, 0.5, 0.25, 0.5, 0.47) <= 0.12) return true; // capsule
  const r = Math.hypot(x - 0.5, y - 0.47);
  if (y >= 0.47 && Math.abs(r - 0.22) <= 0.035) return true; // cradle (lower half ring)
  if (Math.abs(x - 0.5) <= 0.035 && y >= 0.68 && y <= 0.8) return true; // stem
  if (segDist(x, y, 0.37, 0.8, 0.63, 0.8) <= 0.035) return true; // base
  return false;
}

// maskable: full-bleed background, mic inside the 80% safe zone. any: rounded tile.
function draw(size, { maskable }) {
  const SS = 4; // supersampling for smooth edges
  const buf = Buffer.alloc(size * size * 4);
  const content = maskable ? 0.62 : 0.78; // share of the icon the mic box uses
  const off = (1 - content) / 2;
  const radius = 0.2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bg = 0, fg = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (px + (sx + 0.5) / SS) / size;
          const v = (py + (sy + 0.5) / SS) / size;
          let inTile = true;
          if (!maskable) {
            const cx = Math.min(Math.max(u, radius), 1 - radius);
            const cy = Math.min(Math.max(v, radius), 1 - radius);
            inTile = Math.hypot(u - cx, v - cy) <= radius;
          }
          if (!inTile) continue;
          bg++;
          if (mic((u - off) / content, (v - off) / content)) fg++;
        }
      }
      const n = SS * SS;
      const a = bg / n, f = bg ? fg / bg : 0;
      const i = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) buf[i + c] = Math.round(GREEN[c] * (1 - f) + WHITE[c] * f);
      buf[i + 3] = Math.round(a * 255);
    }
  }
  return png(size, buf);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(OUT + 'icon-192.png', draw(192, { maskable: false }));
writeFileSync(OUT + 'icon-512.png', draw(512, { maskable: false }));
writeFileSync(OUT + 'icon-512-maskable.png', draw(512, { maskable: true }));
writeFileSync(OUT + 'icon-192-maskable.png', draw(192, { maskable: true }));
console.log('icons written to', OUT);
