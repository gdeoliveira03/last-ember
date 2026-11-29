// Seeded PRNG (mulberry32). The generator state lives on the sim state object so that
// saving/loading and the headless bot are fully deterministic.

export function rand(S) {
  let t = (S.rng = (S.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(S, a, b) {
  return a + (b - a) * rand(S);
}

export function randInt(S, n) {
  return Math.floor(rand(S) * n);
}
