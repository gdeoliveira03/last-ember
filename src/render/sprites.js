// Procedural pixel sprites, rendered once into small cached canvases.
export const NUB_COLORS = {
  body: '#f1e6d4',
  hi: '#ffffff',
  shade: '#c8b49c',
  eye: '#1a1420',
  outline: '#1a1420',
  accent: {
    bonk: '#e0533d', haul: '#c08a4a', sling: '#4fa3e0', bellows: '#f28a2e', kite: '#f2d23c',
    dig: '#e8c84a', boulder: '#dfe9f6', wisp: '#9ff3ff',
  },
};

const FRAMES = {
  stand: ['..###..', '.##h##.', '###w#w#', '#######', '.#####.', '.#...#.'],
  walkB: ['..###..', '.##h##.', '###w#w#', '#######', '.#####.', '..#.#..'],
  squash: ['.######.', '###w#w##', '########', '.######.', '.#....#.'],
  stretch: ['..##..', '.#hh#.', '##w#w#', '######', '######', '.####.', '..##..'],
  act: ['..###.#', '.##h##.', '###w#w#', '#######', '.#####.', '.#...#.'],
};

// Kinship scarf colours: picked to stand out from each Nub's own accent (Slingers and Rollers
// already wear their colour on the scarf row).
const SCARF = { bonk: '#9a2a1e', haul: '#7a4a24', sling: '#e8b84a', bellows: '#9a3a12', kite: '#4fa3e0', dig: '#8a5a2a', boulder: '#4f72b8' };

// Accent rows per unit type (row index in the 'stand' frame; adapted per frame by name).
const ACCENT_ROW = { bonk: 1, sling: 3, bellows: 4, kite: 1, dig: 0, boulder: 3, haul: -1 };

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// tier: Kinship look. 1 = a matching scarf (the row under the eyes, with a tail at the back),
// 2 = scarf plus a little crown above the head (the canvas grows upward; feet stay anchored).
function paint(map, type, flip, tier = 0) {
  const h = map.length;
  const w = map[0].length;
  const pad = (type === 'haul' ? 2 : 0) + 1; // +1 for the outline
  const top = tier >= 2 ? 3 : 0;
  const c = makeCanvas(w + pad * 2, h + 2 + top);
  const g = c.getContext('2d');
  const acc = NUB_COLORS.accent[type] || NUB_COLORS.hi;
  let accRow = ACCENT_ROW[type] ?? -1;
  if (map.length === 7 && accRow >= 0) accRow += 1; // stretch frame is one row taller
  if (map.length === 5 && accRow >= 1) accRow -= 1; // squash frame is one row shorter
  const px = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = map[y][flip ? w - 1 - x : x];
      if (ch === '.') continue;
      let col = NUB_COLORS.body;
      if (ch === 'h') col = NUB_COLORS.hi;
      if (ch === 'w') col = NUB_COLORS.eye;
      if (ch === '#' && y >= h - 2) col = NUB_COLORS.shade;
      if (y === accRow && ch === '#') col = acc;
      px.push([x + pad, y + 1 + top, col]);
    }
  }
  if (tier >= 1) {
    const eye = map.findIndex((row) => row.includes('w'));
    const row = eye + 1;
    if (row > 0 && row < h) {
      const scarf = SCARF[type] || shade(acc, -0.3);
      for (let x = 0; x < w; x++) {
        if (map[row][flip ? w - 1 - x : x] === '.') continue;
        const i = px.findIndex(([a, b]) => a === x + pad && b === row + 1 + top);
        if (i >= 0) px[i][2] = scarf;
      }
      // the scarf's tail flutters at the back (the side away from the face)
      const back = flip ? w - 1 : 0;
      px.push([back + pad + (flip ? 1 : -1), row + 2 + top, scarf]);
    }
    if (tier >= 2) {
      const cx = Math.floor(w / 2) + pad;
      const gold = '#ffd34a';
      // a tiny crown: two points over a three-pixel band, just above the head
      px.push([cx - 1, top - 2, gold], [cx + 1, top - 2, gold], [cx - 1, top - 1, gold], [cx, top - 1, gold], [cx + 1, top - 1, gold]);
    }
  }
  if (type === 'haul') {
    const bx = flip ? w + pad : pad - 2;
    for (let yy = 3; yy < 6; yy++) for (let xx = 0; xx < 2; xx++) px.push([bx + xx, yy + top, yy === 5 ? '#7a5428' : acc]);
  }
  // 1px dark outline so Nubs read on both night snow and bright spring skies
  const solid = new Set(px.map(([x, y]) => `${x},${y}`));
  g.fillStyle = NUB_COLORS.outline;
  for (const [x, y] of px) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!solid.has(`${x + dx},${y + dy}`)) g.fillRect(x + dx, y + dy, 1, 1);
    }
  }
  for (const [x, y, col] of px) {
    g.fillStyle = col;
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

const cache = {};

/** Returns a canvas for a nub of `type` in `frame`, facing right (face=1) or left. */
export function nubSprite(type, frame, face, tier = 0) {
  const t = cache[type] || (cache[type] = {});
  const f = t[frame] || (t[frame] = [null, null, null, null, null, null]);
  const i = (face > 0 ? 1 : 0) + 2 * (tier || 0);
  return f[i] || (f[i] = paint(FRAMES[frame] || FRAMES.stand, type, face < 0, tier || 0));
}

// ---------------------------------------------------------------- the Ember
function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Ember sprite: two layers — the dark crust and the glowing cracks (drawn additively). */
export function emberSprites(R) {
  const size = R * 2 + 2;
  const crust = makeCanvas(size, size);
  const glow = makeCanvas(size, size);
  const g1 = crust.getContext('2d');
  const g2 = glow.getContext('2d');
  const crustCols = ['#1a1014', '#2a161a', '#3a1d1c', '#4d2620', '#5e3024'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - R - 0.5;
      const dy = y - R - 0.5;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      // shading: lit from upper-left
      const light = (-dx - dy) / (R * 2.8) + 0.5;
      const n = vnoise(x / 5, y / 5, 7) * 0.6 + vnoise(x / 2, y / 2, 11) * 0.4;
      let idx = Math.floor((light * 0.7 + n * 0.5) * crustCols.length);
      idx = Math.max(0, Math.min(crustCols.length - 1, idx));
      if (d > R - 1.2) idx = 0;
      g1.fillStyle = crustCols[idx];
      g1.fillRect(x, y, 1, 1);
      // cracks: thin ridges of a second noise field
      const cn = Math.abs(vnoise(x / 7, y / 7, 3) - 0.5) + Math.abs(vnoise(x / 3.5, y / 3.5, 5) - 0.5) * 0.5;
      if (cn < 0.07 && d < R - 1.5) {
        g2.fillStyle = cn < 0.035 ? '#fff1b0' : '#ff9a3a';
        g2.fillRect(x, y, 1, 1);
      }
    }
  }
  return { crust, glow, size };
}

// ---------------------------------------------------------------- heap texture
export function heapTexture(width, height, base) {
  const c = makeCanvas(width, height);
  const g = c.getContext('2d');
  // Mostly dark embers with glowing specks in the tier colour.
  // dark ember body is fixed; the glowing specks carry the value-tier colour
  const shades = ['#1e0f0c', '#33170f', '#4e2414', shade(base, -0.25), base, shade(base, 0.5)];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = hash(x, y, 17);
      const clump = vnoise(x / 3, y / 3, 23);
      let i = Math.floor(Math.pow(n, 1.6) * 3 + clump * 2.2);
      if (n > 0.965) i = 5;
      i = Math.max(0, Math.min(5, i));
      g.fillStyle = shades[i];
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

export function shade(hexCol, amt) {
  const n = parseInt(hexCol.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt < 0) {
    r *= 1 + amt;
    g *= 1 + amt;
    b *= 1 + amt;
  } else {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  }
  return `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
}

export { makeCanvas, hash, vnoise };

// ---------------------------------------------------------------- UI portraits
const iconCache = {};

/** A still 16×16 portrait of a Nub type with its tell-tale prop, for the UI (scale it up with
 *  image-rendering: pixelated). Cached; callers should copy it (drawImage) rather than insert it. */
export function unitIcon(type) {
  if (iconCache[type]) return iconCache[type];
  const c = makeCanvas(16, 16);
  const g = c.getContext('2d');
  const put = (x, y, w, h, col, a = 1) => {
    g.globalAlpha = a;
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
    g.globalAlpha = 1;
  };
  if (type === 'wisp') {
    put(3, 11, 1, 1, '#a0f5ff', 0.3);
    put(4, 10, 1, 1, '#a0f5ff', 0.45);
    put(6, 4, 4, 8, '#a0f5ff', 0.25);
    put(4, 6, 8, 4, '#a0f5ff', 0.25);
    put(5, 5, 6, 6, '#a0f5ff', 0.25);
    put(6, 6, 4, 4, '#a0f5ff', 0.5);
    put(7, 7, 2, 2, '#dffcff');
  } else {
    const spr = nubSprite(type, type === 'sling' ? 'act' : 'stand', 1);
    let x = Math.round((16 - spr.width) / 2);
    const y = 16 - spr.height;
    if (type === 'bellows') {
      x -= 2;
      put(x + spr.width - 1, y + 3, 4, 3, '#7a4a26');
      put(x + spr.width + 3, y + 4, 2, 1, '#4a2a16');
    } else if (type === 'boulder') {
      x += 3;
      put(1, 11, 4, 4, '#a9bfd8');
      put(1, 11, 3, 3, '#eef6ff');
      put(1, 11, 1, 1, '#ffffff');
    } else if (type === 'kite') {
      x -= 3;
      const k = NUB_COLORS.accent.kite;
      put(12, 0, 3, 1, k);
      put(11, 1, 5, 2, k);
      put(12, 3, 3, 1, k);
      put(13, 4, 1, 2, k);
      put(13, 1, 1, 2, '#e0533d');
      for (let i = 0; i < 4; i++) put(x + 5 + i, y + 2 - i * 2 + 6, 1, 1, '#ffffff', 0.5);
    } else if (type === 'sling') {
      put(x + spr.width - 2, y - 1, 2, 2, '#9fb8d4');
    }
    g.drawImage(spr, x, y);
  }
  iconCache[type] = c;
  return c;
}
