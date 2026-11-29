// Fits THAW_TABLE so the bot (which Rekindles optimally) first reaches each Thaw at the
// TARGET_AT times, then rewrites src/config.js. Seeds run in parallel child processes.
// Usage: node tools/tune.js [iterations] [dt]
import { readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { THAW_TABLE } from '../src/config.js';

// Minutes from Thaw k-1 to Thaw k *within the run* where Thaw k is reached for the first
// time (re-climbing earlier Thaws after a Rekindle is excluded: perks govern that part).
const TARGET_MIN = [12, 18, 25, 30, 26, 34, 30, 34, 34, 40];

/** Within-run interval for the first reach of each thaw. */
function firstReachIntervals(events) {
  const out = [];
  let prevT = 0;
  for (const e of events) {
    if (e.k === 'rekindle') {
      prevT = e.t;
      continue;
    }
    if (out[e.thaw - 1] === undefined) out[e.thaw - 1] = (e.t - prevT) / 60;
    prevT = e.t;
  }
  return out;
}
const iters = Number(process.argv[2] ?? 8);
const dt = Number(process.argv[3] ?? 0.1);
const seeds = [1, 2, 3];
const runner = fileURLToPath(new URL('./bot-run.js', import.meta.url));

function runSeed(seed) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [runner, String(seed), String(dt), '15'], { env: { ...process.env, THAW_TABLE: JSON.stringify(THAW_TABLE) }, maxBuffer: 1 << 24 },
      (err, out) => (err ? reject(err) : resolve(JSON.parse(out))));
  });
}

for (let it = 0; it < iters; it++) {
  const results = await Promise.all(seeds.map(runSeed));
  const line = [];
  for (let k = 0; k < 10; k++) {
    const iv = results.map((r) => firstReachIntervals(r.events)[k]).filter((x) => x !== undefined);
    let f;
    if (iv.length === seeds.length) {
      const actual = iv.reduce((a, b) => a + b, 0) / iv.length;
      f = Math.pow(TARGET_MIN[k] / actual, 0.6);
      line.push(actual.toFixed(1));
    } else {
      f = 0.6;
      line.push('—');
    }
    THAW_TABLE[k] = Math.max(100, Math.round(THAW_TABLE[k] * Math.max(0.2, Math.min(5, f))));
  }
  const fin = results.map((r) => (r.finished ? `${(r.time / 3600).toFixed(2)}h/${r.runs.length}runs` : 'DNF')).join(' ');
  console.log(`iter ${it}: intervals ${line.join(', ')} | ${fin}`);
}
for (let k = 0; k < 10; k++) THAW_TABLE[k] = Number(THAW_TABLE[k].toPrecision(3));
const p = new URL('../src/config.js', import.meta.url);
const src = readFileSync(p, 'utf8').replace(/export const THAW_TABLE = \[[^\]]*\];/, `export const THAW_TABLE = [${THAW_TABLE.join(', ')}];`);
writeFileSync(p, src);
console.log('THAW_TABLE =', JSON.stringify(THAW_TABLE));
