// Balance report: runs the efficient-player bot on several seeds and checks the
// balance acceptance criteria (B1–B4, B6). Usage: node tools/balance.js [seeds] [--verbose]
import { runBot, summarize } from './bot.js';
import { UNIT_TYPES, PERKS } from '../src/config.js';

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const nSeeds = Number(args.find((a) => /^\d+$/.test(a)) ?? 3);

const fmtT = (s) => `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
let allPass = true;

for (let seed = 1; seed <= nSeeds; seed++) {
  const t0 = Date.now();
  const res = runBot({ seed, maxHours: 16 });
  const sum = summarize(res);
  const ms = Date.now() - t0;
  console.log(`\n=== seed ${seed} (${(ms / 1000).toFixed(1)}s wall) ===`);
  console.log(`finished: ${sum.finished}  time: ${fmtT(res.time)}  purchases: ${sum.purchases}`);
  console.log(`runs: ${sum.runs.map((r) => `T${r.thaw} in ${r.min}m`).join(' → ')}  starlight earned: ${sum.starlight}`);
  console.log(`perks: ${JSON.stringify(sum.perks)}`);
  console.log(`thaw first-reach minutes: ${sum.thaws.join(', ')}`);
  const intervals = sum.thaws.map((t, i) => +(t - (i ? sum.thaws[i - 1] : 0)).toFixed(1));
  console.log(`thaw intervals: ${intervals.join(', ')}`);
  console.log(`first buy: ${sum.firstBuy?.toFixed(1)}s  buys in 3 min: ${sum.buysIn3min}  max gap: ${sum.maxGapMin} min (at ${sum.maxGapAtMin} min)`);
  console.log(`units: ${JSON.stringify(sum.units)} burrows: ${sum.burrows}`);
  const shares = Object.entries(res.shares).map(([k, v]) => `${k}=${(v * 100).toFixed(0)}%`).join(' ');
  console.log(`max shares: ${shares}`);
  if (verbose) {
    for (const l of res.log) console.log(`  ${fmtT(l.t)} ${l.kind} ${l.what} ${l.cost ? Math.round(l.cost) : ''}`);
  }

  const checks = [];
  const hours = res.time / 3600;
  checks.push(['B1 finish 6–11h', sum.finished && hours >= 6 && hours <= 11]);
  checks.push(['B2 first buy ≤20s', sum.firstBuy !== null && sum.firstBuy <= 20]);
  checks.push(['B2 ≥5 buys in 3min', sum.buysIn3min >= 5]);
  checks.push(['B2 first thaw 8–20min', sum.thaws[0] >= 8 && sum.thaws[0] <= 20]);
  checks.push(['B3 max gap ≤25min', sum.maxGapMin <= 25]);
  const allUsed = UNIT_TYPES.every((b) => res.S.b[b].count >= 1);
  checks.push(['B4 every building used', allUsed]);
  const dmgTypes = ['bonk', 'sling', 'boulder'];
  const depTypes = ['haul', 'kite', 'dig', 'wisp'];
  const contributes = dmgTypes.every((t) => (res.shares[`dmg:${t}`] || 0) >= 0.03) &&
    depTypes.every((t) => (res.shares[`dep:${t}`] || 0) >= 0.03);
  checks.push(['B4 every type ≥3% share', contributes]);
  checks.push(['B7 uses Rekindle (≥ 3 runs)', sum.runs.length >= 3]);
  const autos = PERKS.filter((p) => p.cat === 'auto').map((p) => p.id);
  checks.push(['B7 all automation perks owned by the end', autos.every((id) => (sum.perks[id] || 0) > 0)]);
  if (seed === 1) {
    const solo = runBot({ seed, maxHours: 16, rekindle: false });
    const soloH = solo.finished ? solo.time / 3600 : Infinity;
    console.log(`no-Rekindle playthrough: ${solo.finished ? fmtT(solo.time) : 'did not finish in 16h'} (thaw ${solo.S.thaw})`);
    checks.push(['B7 Rekindling is necessary (no-Rekindle ≥ 1.5× slower)', soloH >= 1.5 * hours]);
  }
  // B6 judges the intervals the thresholds control: each Thaw's first reach measured from the
  // previous Thaw *in the same run* (re-climbing after a Rekindle is excluded).
  const within = [];
  let prevT = 0;
  for (const l of res.log) {
    if (l.kind === 'rekindle') prevT = l.t;
    else if (l.kind === 'thaw') {
      if (within[l.thaw - 1] === undefined) within[l.thaw - 1] = +((l.t - prevT) / 60).toFixed(1);
      prevT = l.t;
    }
  }
  console.log(`within-run first-reach intervals: ${within.join(', ')}`);
  let smooth = within.length === 10;
  for (let i = 1; i < within.length; i++) if (within[i] < within[i - 1] * 0.5) smooth = false;
  checks.push(['B6 thaw intervals smooth', smooth]);
  for (const [name, ok] of checks) {
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) allPass = false;
  }
}
console.log(allPass ? '\nALL BALANCE CHECKS PASS' : '\nSOME BALANCE CHECKS FAILED');
process.exitCode = allPass ? 0 : 1;
