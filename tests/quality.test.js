// Balance determinism (B5), numeric safety (U2), performance (P1, P2), palettes (U6), code rules (C1, C2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runBot } from '../tools/bot.js';
import { computeStats } from '../src/sim/stats.js';
import { createState } from '../src/sim/state.js';
import { step, poke, spawnUnit } from '../src/sim/world.js';
import { palette } from '../src/render/palette.js';
import { fmt, fmtTime, fmtPct, fmtClock } from '../src/ui/format.js';
import { MAX_SPARKS, NCOLS, UNIT_TYPES } from '../src/config.js';

test('B5: same seed → identical results', () => {
  const a = runBot({ seed: 5, stopAtSec: 900, rekindle: false });
  const b = runBot({ seed: 5, stopAtSec: 900, rekindle: false });
  assert.equal(a.S.cinders, b.S.cinders);
  assert.equal(a.S.acc.spawned, b.S.acc.spawned);
  assert.deepEqual(a.log, b.log);
});

test('B5: thaw timing is robust to the timestep (dt 1/20 vs 1/60, 6 seeds, within ±10%)', () => {
  const mean = (dt) => {
    let t1 = 0;
    let t2 = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = runBot({ seed, dt, stopAtSec: 2000, rekindle: false });
      t1 += r.S.stats.thawTimes[0];
      t2 += r.S.stats.thawTimes[1];
    }
    return [t1 / 6, t2 / 6];
  };
  const [a1, a2] = mean(1 / 60);
  const [b1, b2] = mean(1 / 20);
  assert.ok(Math.abs(b1 / a1 - 1) < 0.1, `thaw1 ${a1} vs ${b1}`);
  assert.ok(Math.abs(b2 / a2 - 1) < 0.1, `thaw2 ${a2} vs ${b2}`);
});

test('U2: computeStats stays finite and in-range through a long bot run; sparks stay capped (P2)', () => {
  let checks = 0;
  let maxSparks = 0;
  runBot({
    seed: 3,
    maxHours: 3,
    onTick: (S) => {
      if (S.sparks.length > maxSparks) maxSparks = S.sparks.length;
      if (Math.floor(S.time * 20) % 1200 !== 0) return;
      checks++;
      const st = computeStats(S);
      for (const [k, v] of Object.entries(st)) {
        if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k}=${v}`);
      }
      for (const k of ['cinders', 'warmth', 'heat', 'chill', 'heapTotal']) assert.ok(Number.isFinite(S[k]) && S[k] >= 0, k);
      assert.ok(S.heat <= 100);
      for (let c = 0; c < NCOLS; c++) assert.ok(S.heap[c] >= -1e-9);
    },
  });
  assert.ok(checks > 50);
  assert.ok(maxSparks <= MAX_SPARKS, `sparks ${maxSparks}`);
});

test('P1: a late-game sim step averages < 2 ms', () => {
  const S = createState(9);
  S.thaw = 8;
  S.burrows = 150;
  const counts = { bonk: 60, haul: 60, sling: 40, bellows: 20, kite: 30, dig: 30, boulder: 20, wisp: 30 };
  for (const b of UNIT_TYPES) {
    S.b[b].built = true;
    S.b[b].count = counts[b];
    S.b[b].up = {};
  }
  S.b.haul.count = counts.haul;
  S.units.length = 0;
  for (const b of UNIT_TYPES) for (let i = 0; i < counts[b]; i++) spawnUnit(S, b, true);
  for (const b of UNIT_TYPES) S.b[b].up = b === 'bonk' ? { heads: 30 } : {};
  S._dirty = true;
  for (let i = 0; i < 600; i++) {
    poke(S, 100, 260);
    step(S, 1 / 60);
    S.events.length = 0;
  }
  const N = 1200;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) {
    step(S, 1 / 60);
    S.events.length = 0;
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  assert.ok(S.units.length >= 250);
  assert.ok(ms < 2, `avg step ${ms.toFixed(3)} ms`);
});

test('U6: eleven distinct palettes', () => {
  const skies = new Set();
  for (let k = 0; k <= 10; k++) {
    const p = palette(k);
    skies.add(`${p.sky0}${p.snow}${p.cinder}`);
    for (const v of Object.values(p)) if (typeof v === 'string' && v.startsWith('#')) assert.match(v, /^#[0-9a-f]{6}$/);
  }
  assert.equal(skies.size, 11);
});

test('U2: number formatting never shows NaN/Infinity/undefined', () => {
  const vals = [0, 0.5, 1, 9.99, 999, 1000, 999999, 1e6, 1.5e9, 1e15, 1e40, 1e300, -12, NaN, Infinity, undefined, null, 'x'];
  for (const v of vals) {
    for (const f of [fmt, fmtTime, fmtPct, fmtClock]) {
      const s = f(v);
      assert.equal(typeof s, 'string');
      assert.ok(!/NaN|undefined|null/.test(s), `${f.name}(${v}) = ${s}`);
    }
  }
  // Three significant digits with zeros kept (stable width), always rounded down.
  assert.equal(fmt(1234), '1.23K');
  assert.equal(fmt(1000), '1.00K');
  assert.equal(fmt(999999), '999K');
  assert.equal(fmt(2.5e9), '2.50B');
  assert.equal(fmt(9.99), '9.9');
  assert.equal(fmt(0.7 * 3), '2.1');
});

test('C1: zero runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('C2: the sim is pure (no DOM, wall clock or Math.random)', () => {
  const dir = new URL('../src/sim/', import.meta.url).pathname;
  for (const f of readdirSync(dir)) {
    const src = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '');
    for (const bad of ['Math.random', 'Date.now', 'performance.now', 'document.', 'window.', 'localStorage']) {
      assert.ok(!src.includes(bad), `${f} uses ${bad}`);
    }
  }
});
