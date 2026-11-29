// Eleven palettes (Thaw 0..10) interpolated from four hand-picked keyframes.
const KEYS = [
  {
    at: 0,
    sky0: '#070b1e', sky1: '#1d2a52', far: '#18223f', near: '#111a31', tree: '#0d1427', leaf: '#0d1427',
    snow: '#cfdcef', shade: '#8ea2c6', dirt: '#363a52', dirt2: '#22263a', grass: '#cfdcef', flower: '#cfdcef',
    stars: 1, aurora: 1, grassAmt: 0, flowerAmt: 0, fog: 'rgba(120,150,220,0.10)',
  },
  {
    at: 3,
    sky0: '#141331', sky1: '#4f4170', far: '#332d52', near: '#241f3e', tree: '#1b1730', leaf: '#1f2a2a',
    snow: '#b9bccd', shade: '#7c7f98', dirt: '#4a3c39', dirt2: '#2c2422', grass: '#6f8a5a', flower: '#b9bccd',
    stars: 0.65, aurora: 0.45, grassAmt: 0.15, flowerAmt: 0, fog: 'rgba(150,120,190,0.08)',
  },
  {
    at: 6,
    sky0: '#26386a', sky1: '#c38b98', far: '#4c5c86', near: '#34466a', tree: '#26334a', leaf: '#3f6a45',
    snow: '#93b07c', shade: '#5f7e56', dirt: '#4e3a2b', dirt2: '#32251b', grass: '#79a85c', flower: '#f2b8d0',
    stars: 0.25, aurora: 0.1, grassAmt: 0.7, flowerAmt: 0.35, fog: 'rgba(255,190,190,0.06)',
  },
  {
    at: 10,
    sky0: '#4f9fe0', sky1: '#ffd9a6', far: '#7ea4ca', near: '#5c88aa', tree: '#3c5d4a', leaf: '#4f9a52',
    snow: '#79b95a', shade: '#4d8a3d', dirt: '#6b4a2e', dirt2: '#45301e', grass: '#9fd86a', flower: '#ffd36a',
    stars: 0, aurora: 0, grassAmt: 1, flowerAmt: 1, fog: 'rgba(255,240,200,0.05)',
  },
];

function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]) {
  return `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
}

export function mixHex(a, b, t) {
  const A = hex(a);
  const B = hex(b);
  return toHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

export function palette(thaw) {
  const k = Math.max(0, Math.min(10, thaw));
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].at <= k) i++;
  const A = KEYS[i];
  const B = KEYS[i + 1];
  const t = (k - A.at) / (B.at - A.at);
  const out = {};
  for (const key of Object.keys(A)) {
    if (key === 'at') continue;
    const a = A[key];
    const b = B[key];
    if (typeof a === 'number') out[key] = a + (b - a) * t;
    else if (a.startsWith('#')) out[key] = mixHex(a, b, t);
    else out[key] = t < 0.5 ? a : b;
  }
  out.precip = k <= 3 ? 'snow' : k <= 6 ? 'rain' : 'petal';
  out.cinder = CINDER[k];
  out.thaw = k;
  return out;
}

// Cinder colour reflects its value tier (one per thaw).
export const CINDER = [
  '#ff6a2a', '#ff8c2a', '#ffad30', '#ffd040', '#fff070', '#e6ff8a', '#9affc0', '#7ae8ff', '#8ab0ff', '#c08aff', '#ff8ae0',
];
