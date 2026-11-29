// Runs one bot game and prints a JSON summary. Used by tools/tune.js to run seeds in
// parallel. Usage: node tools/bot-run.js <seed> [dt] [maxHours]   (THAW_TABLE via env)
import { THAW_TABLE } from '../src/config.js';
import { runBot, summarize } from './bot.js';

if (process.env.THAW_TABLE) {
  const t = JSON.parse(process.env.THAW_TABLE);
  for (let i = 0; i < t.length; i++) THAW_TABLE[i] = t[i];
}
const seed = Number(process.argv[2] ?? 1);
const dt = Number(process.argv[3] ?? 1 / 20);
const maxHours = Number(process.argv[4] ?? 14);
const r = runBot({ seed, dt, maxHours });
const s = summarize(r);
const t10 = r.S.stats.thawTimes[9];
process.stdout.write(JSON.stringify({
  seed, thawTimes: r.S.stats.thawTimes, finished: r.finished, time: r.time, runs: s.runs, maxGapMin: s.maxGapMin,
  events: r.log.filter((l) => l.kind === 'thaw' || l.kind === 'rekindle').map((l) => ({ k: l.kind, thaw: l.thaw, t: l.t })),
  cpsEnd: r.S.rate.cps, t10ToEndMin: t10 ? (r.time - t10) / 60 : null, perks: r.S.meta.perks, starlight: r.S.meta.starlightEarned,
}));
