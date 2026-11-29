// Tiny 3×5 pixel font for in-world numbers (damage, deposits).
const G = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
  '.': ['...', '...', '...', '...', '.#.'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '-': ['...', '...', '###', '...', '...'],
  '!': ['.#.', '.#.', '.#.', '...', '.#.'],
  K: ['#.#', '##.', '#..', '##.', '#.#'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  Q: ['###', '#.#', '#.#', '##.', '.##'],
  a: ['...', '.##', '#.#', '#.#', '.##'],
  i: ['.#.', '...', '.#.', '.#.', '.#.'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  x: ['...', '#.#', '.#.', '#.#', '...'],
  p: ['...', '##.', '#.#', '##.', '#..'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  c: ['...', '.##', '#..', '#..', '.##'],
  N: ['#.#', '###', '###', '###', '#.#'],
  o: ['...', '.#.', '#.#', '#.#', '.#.'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  e: ['...', '.#.', '###', '#..', '.##'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  k: ['#..', '#.#', '##.', '#.#', '#.#'],
};

const textCache = new Map();

/** Draws text with a 1px dark outline, via a small cache of pre-rendered labels. `scale` is a
 *  whole-number pixel multiplier (nearest-neighbour), so the pixel font stays crisp. */
export function drawPixelText(ctx, text, x, y, color, scale = 1) {
  const key = `${color}|${text}`;
  let c = textCache.get(key);
  if (!c) {
    const w = textWidth(text);
    c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (!c) return w;
    c.width = w + 2;
    c.height = 7;
    renderText(c.getContext('2d'), text, w / 2 + 1, 1, color);
    if (textCache.size > 400) textCache.delete(textCache.keys().next().value);
    textCache.set(key, c);
  }
  const s = Math.max(1, Math.round(scale));
  ctx.drawImage(c, Math.round(x - (c.width * s) / 2), Math.round(y) - s, c.width * s, c.height * s);
  return (c.width - 2) * s;
}

function renderText(ctx, text, x, y, color, outline = 'rgba(0,0,0,0.65)') {
  const w = textWidth(text);
  let cx = Math.round(x - w / 2);
  const cy = Math.round(y);
  for (const ch of String(text)) {
    const g = G[ch];
    if (!g) {
      cx += 2;
      continue;
    }
    if (outline) {
      ctx.fillStyle = outline;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '#') ctx.fillRect(cx + c - 1, cy + r - 1, 3, 3);
    }
    cx += 4;
  }
  cx = Math.round(x - w / 2);
  ctx.fillStyle = color;
  for (const ch of String(text)) {
    const g = G[ch];
    if (!g) {
      cx += 2;
      continue;
    }
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '#') ctx.fillRect(cx + c, cy + r, 1, 1);
    cx += 4;
  }
  return w;
}

export function textWidth(text) {
  let w = 0;
  for (const ch of String(text)) w += G[ch] ? 4 : 2;
  return Math.max(0, w - 1);
}
