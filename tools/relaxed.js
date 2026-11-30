// Relaxed-player pacing: how many real days does a casual schedule take to finish?
// The balance bot plays every second; real players check in now and then and let the valley
// run offline between visits (50% speed, at most 12 h and one Thaw per absence, unless the
// Second Wind Hearth item is owned). This drives the same sim with schedules of visits; while
// visiting, the player makes the bot's choices every few seconds and pokes for the first
// minutes of a visit. Usage: node tools/relaxed.js [seed]
import { createState } from '../src/sim/state.js';
import { tick } from '../src/sim/game.js';
import { applyOffline, poke } from '../src/sim/world.js';
import * as E from '../src/sim/economy.js';
import { decide, buyPerks, shouldRekindle } from './bot.js';

const H = 3600;
// Each profile is one day: [start hour, visit minutes] pairs. Days repeat until the finish.
export const PROFILES = {
  'Focused weekend (2 × 4 h)': [[10, 240], [16, 240]],
  'Evenings (1 × 2 h)': [[19, 120]],
  'Check-ins (4 × 20 min)': [[8, 20], [12.5, 20], [17.5, 20], [21.5, 20]],
  'Work-day glances (hourly 5 min + 1 h evening)': [[9, 5], [10, 5], [11, 5], [12, 5], [13, 5], [14, 5], [15, 5], [16, 5], [17, 5], [20, 60]],
};

export function runRelaxed(profile, seed = 1, maxDays = 30) {
  const S = createState(seed);
  const log = [];
  const DT = 0.1;
  let clock = 0; // real seconds since day 1, 00:00
  let lastThawAt = 0;
  let lastThaw = 0;
  const watchThaw = () => {
    if (S.thaw > lastThaw) lastThawAt = S.stats.playTime;
    lastThaw = S.thaw;
  };
  for (let day = 0; day < maxDays && !S.ended; day++) {
    for (const [hour, minutes] of profile) {
      const start = day * 24 * H + hour * H;
      if (start > clock) {
        const r = applyOffline(S, start - clock);
        S.events.length = 0;
        if (r) watchThaw();
        clock = start;
      }
      const end = start + minutes * 60;
      let nextDecide = 0;
      let nextPoke = 0;
      const pokeUntil = S.time + 3 * 60;
      while (clock < end && !S.ended) {
        if (!S.meta.perks.autopoke && S.time < pokeUntil && S.time >= nextPoke) {
          poke(S, 120, 262);
          nextPoke = S.time + 1 / 3;
        }
        tick(S, DT);
        S.events.length = 0;
        clock += DT;
        watchThaw();
        if (S.time >= nextDecide) {
          nextDecide = S.time + 5;
          if (shouldRekindle(S, lastThawAt)) {
            if (E.rekindle(S).ok) {
              lastThaw = S.thaw;
              lastThawAt = S.stats.playTime;
            }
          }
          buyPerks(S, log);
          decide(S, log, pokeUntil);
        }
      }
      if (S.ended) break;
    }
  }
  return { finished: !!S.ended, days: clock / (24 * H), activeHours: S.stats.playTime / H, runs: S.meta.runs, thaw: S.thaw };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seed = Number(process.argv[2] ?? 1);
  for (const [name, profile] of Object.entries(PROFILES)) {
    const t0 = Date.now();
    const r = runRelaxed(profile, seed);
    console.log(`${name.padEnd(48)} ${r.finished ? 'finished' : 'NOT finished'} in ${r.days.toFixed(1)} days · ${r.activeHours.toFixed(1)} h played · ${r.runs} runs (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
}
