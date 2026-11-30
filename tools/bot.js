// Headless "efficient player" bot. Drives the exact same sim code as the browser game.
// Used by the balance report (tools/balance.js), the thaw tuner (tools/tune.js) and tests.
//
// Decision model: production P (pieces/s), collection C (pieces/s) and burn capacity B
// (pieces/s the heap can burn when full). Income ≈ min(P, C)·value, warmth ≈ min(P − C, B).
// The bot buys whatever maximises Δ[ln income + ln warmth] per cinder.
import {
  BUILDINGS, UNIT_TYPES, HOARD_X, CRACK_HEAT_COST, CRACK_MULT, MAX_THAW, SUNSPIRE_COST, HEAT_YIELD, MAX_BURROWS,
  PERKS, thawThreshold, STOKE_MAX,
} from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { poke } from '../src/sim/world.js';
import { tick } from '../src/sim/game.js';
import { computeStats, idleNubs, count } from '../src/sim/stats.js';
import * as E from '../src/sim/economy.js';

const UPS = {
  hoard: ['pit', 'polish'],
  bonk: ['heads', 'legs', 'double'],
  haul: ['baskets', 'feet', 'sleds'],
  sling: ['packed', 'arm', 'freeze'],
  bellows: ['lungs', 'insul', 'sear'],
  kite: ['scoop', 'frames', 'tail'],
  dig: ['claws', 'hotrock', 'twin'],
  boulder: ['heavy', 'downhill', 'packing'],
  wisp: ['bright', 'fresh', 'swarm'],
};
const HEARTH_PRIORITY = ['deep', 'fever', 'emberheart', 'huddle', 'bigheap', 'ashfall', 'molten', 'tunnels', 'whisper', 'avalanche', 'frostbite', 'secondwind', 'golden'];

function heatEq(st) {
  return Math.min(100, st.heatGain / Math.max(1e-9, st.heatDecay)) * 0.8;
}

export function flow(S, st) {
  const h = heatEq(st);
  let crack = 0;
  if (count(S, 'sling') > 0 && h >= 40) {
    const hits = st.dpsSling / Math.max(1e-9, st.slingDmg);
    const budget = Math.max(0, st.heatGain - st.heatDecay * 45) / CRACK_HEAT_COST;
    crack = Math.min(hits, budget) * st.slingDmg * 45 * CRACK_MULT * st.crackMult;
  }
  const chillMult = count(S, 'sling') > 0 ? 1 + 0.08 * Math.min(st.maxChill, count(S, 'sling') * 0.33 * st.chillPerHit / 0.35) : 1;
  const P = (st.dpsBonk * chillMult + st.dpsSling + st.dpsBoulder + crack) * (1 + (HEAT_YIELD * h) / 100);

  const far = 2 * (HOARD_X - 300);
  const tripH = far / 2 / st.haulSpeed + far / 2 / (st.haulSpeed * st.sledMult) + 0.7;
  const haul = (count(S, 'haul') * st.haulCap) / tripH;
  const tripK = 520 / st.kiteSpeed + 0.6;
  const kite = (count(S, 'kite') * st.kiteCap * (1 - st.kiteSpill * 0.6)) / tripK;
  const dig = count(S, 'dig') * st.digRate;
  const wisp = count(S, 'wisp') * st.wispRate * st.wispCap * 0.9;
  const C = haul + kite + dig + wisp;
  const B = st.heapCap * st.burnRate * (1 + h / 100);
  return { P, C, B, wispValue: wisp * (st.wispFresh - 1) };
}

export function objective(S, st) {
  const f = flow(S, st);
  // Carried cinders are banked, except the share the Foreman sends to the fire (stoke).
  // Spills off a full heap give a little Warmth too.
  const carried = Math.min(f.P, f.C);
  const spill = Math.max(0, f.P - f.C - f.B);
  const income = (carried * (1 - st.stoke) + f.wispValue) * st.valuePerPiece;
  const heapBurn = Math.max(0.03 * f.P, Math.min(Math.max(0, f.P - f.C), f.B));
  const warmth = (heapBurn + spill * st.spillWarmth + carried * st.stoke) * st.warmthMult;
  return Math.log(Math.max(1e-6, income)) + Math.log(Math.max(1e-6, warmth));
}

function evalGain(S, mutate, unmutate) {
  const before = objective(S, computeStats(S));
  mutate();
  const after = objective(S, computeStats(S));
  unmutate();
  S._dirty = true;
  return after - before;
}

export function candidates(S) {
  const out = [];
  for (const b of UNIT_TYPES) {
    if (!S.b[b].built) continue;
    const needBurrow = idleNubs(S) < 1;
    if (needBurrow && !E.checkBurrow(S).ok && S.cinders >= E.burrowCost(S)) continue; // hillside full
    if (needBurrow && S.burrows >= MAX_BURROWS) continue;
    const cost = E.hireCost(S, b) + (needBurrow ? E.burrowCost(S) : 0);
    let gain = evalGain(S, () => { S.b[b].count++; S.burrows += needBurrow ? 1 : 0; },
      () => { S.b[b].count--; S.burrows -= needBurrow ? 1 : 0; });
    if (S.b[b].count === 0) gain = Math.max(gain, 0.05) * 3; // curiosity: try every unit type
    out.push({ kind: 'hire', b, cost, gain, needBurrow });
  }
  for (const b of Object.keys(UPS)) {
    if (!S.b[b].built) continue;
    for (const id of UPS[b]) {
      const def = E.upgradeDef(b, id);
      const lv = S.b[b].up[id] || 0;
      if (lv >= E.upgradeMax(S, def)) continue;
      const cost = E.upgradeCost(def, lv);
      const gain = evalGain(S, () => { S.b[b].up[id] = lv + 1; }, () => { if (lv) S.b[b].up[id] = lv; else delete S.b[b].up[id]; });
      out.push({ kind: 'up', b, id, cost, gain });
    }
  }
  for (const c of out) c.roi = c.gain / c.cost;
  return out.filter((c) => c.gain > 1e-9).sort((a, b) => b.roi - a.roi);
}

function label(c) {
  return c.kind === 'hire' ? `hire ${c.b}` : `${c.b}.${c.id}`;
}

function doBuy(S, c) {
  if (c.kind === 'hire') {
    if (c.needBurrow && !E.buildBurrow(S).ok) return false;
    return E.hire(S, c.b).ok;
  }
  return E.buyUpgrade(S, c.b, c.id).ok;
}

export function runBot(opts = {}) {
  const seed = opts.seed ?? 1;
  const dt = opts.dt ?? 1 / 20;
  const maxSec = (opts.maxHours ?? 14) * 3600;
  const pokeUntil = (opts.pokeMinutes ?? 5) * 60;
  const pokeRate = opts.pokeRate ?? 3;
  const stopAt = opts.stopAtSec ?? Infinity;
  const onTick = opts.onTick;
  const S = createState(seed);
  const log = [];
  const shares = {};
  let winDmg = {};
  let winDep = {};
  let winT = 0;
  let nextPoke = 0;
  let nextDecide = 0;
  let lastLoggedThaw = 0;
  let lastThawAt = 0;
  const contrib = (map, cat) => {
    let tot = 0;
    for (const k in map) tot += map[k];
    if (tot <= 0) return;
    for (const k in map) {
      const key = `${cat}:${k}`;
      shares[key] = Math.max(shares[key] || 0, map[k] / tot);
    }
  };

  while (S.time < maxSec && S.time < stopAt && !S.ended) {
    const runT = S.stats.playTime - S.runStart;
    if (!S.meta.perks.autopoke && runT < pokeUntil && S.time >= nextPoke) {
      poke(S, 120, 262);
      nextPoke = S.time + 1 / pokeRate;
    }
    tick(S, dt);
    for (const ev of S.events) {
      if (ev.type === 'hit') {
        const src = ev.src === 'bonk2' ? 'bonk' : ev.src === 'crack' ? 'sling' : ev.src;
        winDmg[src] = (winDmg[src] || 0) + ev.dmg;
      } else if (ev.type === 'dep') {
        winDep[ev.src] = (winDep[ev.src] || 0) + ev.amt;
      }
    }
    S.events.length = 0;
    if (onTick) onTick(S);
    winT += dt;
    if (winT >= 120) {
      delete winDmg.poke;
      contrib(winDmg, 'dmg');
      contrib(winDep, 'dep');
      winDmg = {};
      winDep = {};
      winT = 0;
    }
    if (S.thaw !== lastLoggedThaw) {
      if (S.thaw > lastLoggedThaw) {
        log.push({ t: S.stats.playTime, kind: 'thaw', what: `Thaw ${S.thaw}`, thaw: S.thaw, run: S.meta.runs });
        lastThawAt = S.stats.playTime;
      }
      lastLoggedThaw = S.thaw;
    }
    if (S.time < nextDecide) continue;
    nextDecide = S.time + 1;
    if (opts.rekindle !== false && shouldRekindle(S, lastThawAt, opts.schedule)) {
      const before = S.thaw;
      const r = E.rekindle(S);
      if (r.ok) {
        log.push({ t: S.stats.playTime, kind: 'rekindle', what: `Rekindle at Thaw ${before} (+${r.gain}✦)`, thaw: before });
        lastLoggedThaw = S.thaw;
        lastThawAt = S.stats.playTime;
      }
    }
    buyPerks(S, log);
    decide(S, log, S.runStart + pokeUntil);
  }
  return { S, log, shares, st: computeStats(S), finished: !!S.ended, time: S.stats.playTime };
}

/**
 * Rekindle policy. Follows a planned schedule of target Thaws per run (default 4 → 6 → 8,
 * then push to the end), with a fallback: rekindle whenever the next Thaw is far away
 * (progress has stalled) and the Starlight gain is meaningful.
 */
export function shouldRekindle(S, lastThawAt, schedule = [4, 6, 8]) {
  if (!E.checkRekindle(S).ok) return false;
  const now = S.stats.playTime;
  if (now - lastThawAt < 120) return false; // let the post-thaw shopping settle first
  const runIdx = S.meta.runs - 1;
  if (runIdx < schedule.length && S.thaw >= schedule[runIdx]) return true;
  if (S.thaw >= 9) return false;
  const wps = Math.max(1e-9, S.rate.wps);
  const eta = Math.max(0, thawThreshold(S.thaw) - S.warmth) / wps;
  const gain = E.rekindleGain(S);
  return eta > 100 * 60 && gain >= 0.5 * S.meta.starlightEarned;
}

const PERK_ORDER = PERKS.map((p) => p.id);
const AUTO_PERKS = PERKS.filter((p) => p.cat === 'auto').map((p) => p.id);

export function buyPerks(S, log) {
  // A sensible player grabs automation as soon as it is affordable, then the cheapest perk.
  for (const id of AUTO_PERKS) {
    if (E.checkPerk(S, id).ok) {
      const cost = E.perkCost(E.perkDef(id), 0);
      E.buyPerk(S, id);
      log.push({ t: S.stats.playTime, kind: 'perk', what: `perk ${id}`, cost });
    }
  }
  for (let i = 0; i < 30; i++) {
    let best = null;
    let bestCost = Infinity;
    for (const id of PERK_ORDER) {
      if (!E.checkPerk(S, id).ok) continue;
      const c = E.perkCost(E.perkDef(id), S.meta.perks[id] || 0);
      if (c < bestCost) {
        bestCost = c;
        best = id;
      }
    }
    if (!best) return;
    E.buyPerk(S, best);
    log.push({ t: S.stats.playTime, kind: 'perk', what: `perk ${best}`, cost: bestCost });
  }
}

/** Pick the stoke share (0..STOKE_MAX in steps) that maximises the objective right now. */
function chooseStoke(S) {
  if (!S.b.haul.up.foreman) return;
  const keep = S.stoke;
  let best = keep;
  let bestV = -Infinity;
  for (let k = 0; k <= 15; k++) {
    const s = Math.min(STOKE_MAX, k * 0.05);
    S.stoke = s;
    S._dirty = true;
    const v = objective(S, computeStats(S));
    if (v > bestV + 1e-9) {
      bestV = v;
      best = s;
    }
  }
  S.stoke = keep;
  E.setStoke(S, best);
}

function record(S, log, what, cost) {
  log.push({ t: S.stats.playTime, kind: 'buy', what, cost });
}

export function decide(S, log, pokeUntil) {
  if (S.ended) return;
  if (E.checkSunspire(S).ok) {
    E.buildSunspire(S);
    record(S, log, 'SUNSPIRE', 0);
    return;
  }
  for (const b of Object.keys(BUILDINGS)) {
    if (!S.b[b].built && E.checkBuild(S, b).ok) {
      E.build(S, b);
      record(S, log, `build ${b}`, BUILDINGS[b].buildCost);
    }
  }
  // Foreman's Whistle: cheap, and the stoke lever is worth having early.
  if (!S.b.haul.up.foreman && E.checkUpgrade(S, 'haul', 'foreman').ok && E.upgradeCost(E.upgradeDef('haul', 'foreman'), 0) <= S.cinders * 0.25) {
    E.buyUpgrade(S, 'haul', 'foreman');
    record(S, log, 'haul.foreman', 250);
  }
  chooseStoke(S);
  for (const id of HEARTH_PRIORITY) {
    if (E.checkHearth(S, id).ok) {
      E.buyHearth(S, id);
      record(S, log, `hearth ${id}`, 0);
    }
  }
  // At Thaw 10 the only goal is the Sunspire: only buy cheap things that speed up income.
  const budgetCap = S.thaw >= MAX_THAW ? SUNSPIRE_COST * 0.02 : Infinity;

  for (let k = 0; k < 8; k++) {
    const pool = candidates(S).filter((c) => c.cost <= budgetCap);
    if (S.stats.playTime < pokeUntil && !S.meta.perks.autopoke) {
      const sd = E.upgradeDef('hoard', 'stick');
      const sl = S.b.hoard.up.stick || 0;
      const cost = E.upgradeCost(sd, sl);
      if (sl < E.upgradeMax(S, sd) && cost <= S.cinders * 0.5) {
        E.buyUpgrade(S, 'hoard', 'stick');
        record(S, log, 'hoard.stick', cost);
      }
    }
    const best = pool[0];
    if (!best) break;
    let bought = false;
    if (S.cinders >= best.cost) {
      bought = doBuy(S, best);
      if (bought) record(S, log, label(best), best.cost);
    } else {
      // While saving for the best item, take anything affordable that is ≥ 60% as efficient.
      const side = pool.find((c) => c.cost <= S.cinders && c.roi >= best.roi * 0.6);
      if (side) {
        bought = doBuy(S, side);
        if (bought) record(S, log, label(side), side.cost);
      }
    }
    if (!bought) break;
  }
}

export function summarize(res) {
  const { S, log } = res;
  const thaws = S.stats.thawTimes;
  const runs = [];
  let prev = 0;
  for (const l of log) if (l.kind === 'rekindle') { runs.push({ thaw: l.thaw, min: +((l.t - prev) / 60).toFixed(1) }); prev = l.t; }
  runs.push({ thaw: S.thaw, min: +((res.time - prev) / 60).toFixed(1), final: true });
  const events = log.map((l) => l.t).sort((a, b) => a - b);
  let maxGap = 0;
  let gapAt = 0;
  for (let i = 1; i < events.length; i++) {
    const g = events[i] - events[i - 1];
    if (g > maxGap) {
      maxGap = g;
      gapAt = events[i - 1];
    }
  }
  const buys = log.filter((l) => l.kind === 'buy');
  const units = {};
  for (const b of UNIT_TYPES) units[b] = S.b[b].count;
  return {
    finished: res.finished,
    hours: res.time / 3600,
    runs,
    starlight: S.meta.starlightEarned,
    perks: { ...S.meta.perks },
    thaws: thaws.map((t) => +(t / 60).toFixed(1)),
    firstBuy: buys[0]?.t ?? null,
    buysIn3min: buys.filter((b) => b.t <= 180).length,
    maxGapMin: +(maxGap / 60).toFixed(1),
    maxGapAtMin: +(gapAt / 60).toFixed(1),
    purchases: buys.length,
    units,
    burrows: S.burrows,
    heartcoals: S.heartcoalsEarned,
    cinders: S.cinders,
    lifetime: S.stats.lifetime,
  };
}
