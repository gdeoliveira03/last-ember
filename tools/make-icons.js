// Generates the app icons (icons/*.png): a pixel-art Ember on the night sky, drawn on a 32×32
// grid and scaled up with nearest-neighbour so it matches the game's look. Zero dependencies:
// PNGs are encoded by hand with node:zlib. Usage: node tools/make-icons.js
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SKY0 = hex('#0d0b14');
const SKY1 = hex('#1d1730');
const CRUST = ['#1a1014', '#2a161a', '#3a1d1c', '#4d2620', '#5e3024'].map(hex);
const GLOW = ['#ff6a2a', '#ff9a3a', '#ffcf6a', '#fff1b8'].map(hex);

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 32×32 RGB grid. `r` is the Ember radius in grid pixels (smaller for maskable icons). */
function drawGrid(r) {
  const N = 32;
  const px = [];
  const cx = 15.5;
  const cy = 16.5;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const t = y / (N - 1);
      let c = SKY0.map((v, i) => Math.round(v + (SKY1[i] - v) * t));
      const d = Math.hypot(x - cx, y - cy);
      // warm halo around the Ember
      if (d > r && d < r + 5) {
        const a = 0.35 * (1 - (d - r) / 5);
        c = c.map((v, i) => Math.round(v + (GLOW[1][i] - v) * a));
      }
      if (d <= r) {
        // crust, lit from the upper left
        const light = (-(x - cx) - (y - cy)) / (r * 2.8) + 0.5 + (hash(x, y, 3) - 0.5) * 0.25;
        c = CRUST[Math.max(0, Math.min(4, Math.floor(light * 5)))];
        // glowing cracks
        const crack = hash(Math.floor(x / 2), Math.floor(y / 2), 7);
        if (crack > 0.72 && d < r - 0.8) c = GLOW[crack > 0.9 ? 2 : crack > 0.8 ? 1 : 0];
        if (d < r * 0.35 && hash(x, y, 11) > 0.55) c = GLOW[3];
      }
      // a few stars
      if (d > r + 5 && hash(x, y, 19) > 0.985) c = [235, 230, 245];
      px.push(c);
    }
  }
  return px;
}

function crc32(buf) {
  let c;
  const table = crc32.t || (crc32.t = Array.from({ length: 256 }, (_, n) => {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  }));
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(grid, size) {
  const scale = size / 32;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const c = grid[Math.floor(y / scale) * 32 + Math.floor(x / scale)];
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = c[0];
      raw[o + 1] = c[1];
      raw[o + 2] = c[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = fileURLToPath(new URL('../icons/', import.meta.url));
mkdirSync(dir, { recursive: true });
const full = drawGrid(10.5);
const safe = drawGrid(8); // maskable icons are cropped to a circle: keep the Ember in the middle 80%
for (const [name, grid, size] of [['icon-192.png', full, 192], ['icon-512.png', full, 512], ['icon-180.png', full, 180], ['maskable-512.png', safe, 512], ['favicon-32.png', full, 32]]) {
  writeFileSync(dir + name, png(grid, size));
}
console.log('icons written to', dir);
