// Functional acceptance tests (F1–F11 + prestige/automation) against the pure sim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  thawThreshold, MAX_THAW, SUNSPIRE_COST, HEARTH, PERKS, NUBS_PER_BURROW, starlightFor, UNIT_TYPES,
  BUILDINGS, MAX_SPARKS, OFFLINE_MAX_SEC, STOKE_MAX, SPILL_WARMTH, POKE_HEAT,
} from '../src/config.js';
import { createState, serialize, deserialize } from '../src/sim/state.js';
import { step, poke, clickSunmote, applyOffline, doThaw, inFlightPieces, carriedPieces, heapFill, deposit, thawNeed } from '../src/sim/world.js';
import { ACHIEVEMENTS } from '../src/sim/achievements.js';
import { tick } from '../src/sim/game.js';
import { getStats, computeStats, idleNubs, totalNubs } from '../src/sim/stats.js';
import * as E from '../src/sim/economy.js';
import { runBot } from '../tools/bot.js';

const DT = 1 / 60;
const run = (S, sec, f) => {
  for (let i = 0; i < Math.round(sec / DT); i++) {
    if (f) f(S, i);
    step(S, DT);
    S.events.length = 0;
  }
};

function clone(S) {
  return JSON.stringify({ c: S.cinders, b: S.b, burrows: S.burrows, hearth: S.hearth, coals: S.heartcoals, meta: S.meta, thaw: S.thaw });
}

test('F1: poking spawns sparks proportional to damage; cinders only increase on deposit', () => {
  const S = createState(1);
  const st = getStats(S);
  const before = S.acc.spawned;
  assert.equal(poke(S, 100, 260), true);
  assert.ok(Math.abs(S.acc.spawned - before - st.pokeDmg) < 1e-9, 'pieces spawned == poke damage (no heat)');
  assert.ok(S.sparks.length >= 1);
  // sanity cap: at most 2 player pokes per sim tick
  assert.equal(poke(S, 100, 260), true);
  assert.equal(poke(S, 100, 260), false);
  step(S, DT);
  S.events.length = 0;
  assert.equal(poke(S, 100, 260), true, 'allowed again next tick');
  const c0 = S.cinders;
  for (let i = 0; i < 30 * 60; i++) {
    if (i % 6 === 0) poke(S, 100, 260);
    const before = S.cinders;
    step(S, DT);
    const deposited = S.events.filter((e) => e.type === 'dep').reduce((x, e) => x + e.amt, 0);
    assert.ok(Math.abs(S.cinders - before - deposited) < 1e-9, 'cinders change only by deposits');
    S.events.length = 0;
  }
  assert.ok(S.cinders > c0, 'hauler delivered something');
  assert.ok(S.acc.deposited > 0);
});

test('F2: piece conservation after 20 minutes of bot play', () => {
  const r = runBot({ seed: 7, stopAtSec: 1200, rekindle: false });
  const S = r.S;
  const a = S.acc;
  const accounted = a.deposited + a.burned + a.lost + a.sunk + S.heapTotal + inFlightPieces(S) + carriedPieces(S);
  // heapTotal is refreshed each step; recompute to be exact
  const heap = S.heap.reduce((x, y) => x + y, 0);
  const total = accounted - S.heapTotal + heap;
  const err = Math.abs(total - a.spawned) / a.spawned;
  assert.ok(a.spawned > 1000, 'meaningful amount spawned');
  assert.ok(err < 1e-6, `relative error ${err}`);
});

test('F3: failed purchases do not mutate state; successful ones deduct exactly; costs increase', () => {
  const S = createState(2);
  S.cinders = 0;
  const snap = clone(S);
  assert.equal(E.hire(S, 'bonk').ok, false);
  assert.equal(E.buyUpgrade(S, 'bonk', 'heads').ok, false);
  assert.equal(E.buildBurrow(S).ok, false);
  assert.equal(E.build(S, 'sling').ok, false); // locked
  assert.equal(E.build(S, 'bellows').ok, false); // needs thaw 1
  assert.equal(E.buyHearth(S, 'deep').ok, false);
  assert.equal(E.buyPerk(S, 'autopoke').ok, false);
  assert.equal(E.rekindle(S).ok, false);
  assert.equal(E.buildSunspire(S).ok, false);
  assert.equal(clone(S), snap);

  S.cinders = 1e6;
  const c = E.hireCost(S, 'bonk');
  const before = S.cinders;
  assert.equal(E.hire(S, 'bonk').ok, true);
  assert.equal(S.cinders, before - c);
  assert.ok(E.hireCost(S, 'bonk') > c, 'hire cost increases');
  const def = E.upgradeDef('bonk', 'heads');
  const u0 = E.upgradeCost(def, 0);
  const b2 = S.cinders;
  assert.equal(E.buyUpgrade(S, 'bonk', 'heads').ok, true);
  assert.equal(S.cinders, b2 - u0);
  assert.ok(E.upgradeCost(def, 1) > u0);
  const bc = E.burrowCost(S);
  assert.equal(E.buildBurrow(S).ok, true);
  assert.ok(E.burrowCost(S) > bc);
  // level caps
  S.cinders = 1e30;
  const max = E.upgradeMax(S, def);
  while (E.buyUpgrade(S, 'bonk', 'heads').ok);
  assert.equal(S.b.bonk.up.heads, max);
  assert.match(E.checkUpgrade(S, 'bonk', 'heads').reason, /Max level/);
  // thaw-gated upgrade
  assert.match(E.checkUpgrade(S, 'bonk', 'double').reason, /Thaw 2/);
});

test('Bulk upgrades: buyUpgradeN costs exactly the sum of single buys and never over-buys', () => {
  const A = createState(4);
  const B = createState(4);
  A.cinders = B.cinders = 1e6;
  const def = E.upgradeDef('bonk', 'heads');
  for (let i = 0; i < 5; i++) assert.equal(E.buyUpgrade(A, 'bonk', 'heads').ok, true);
  assert.equal(E.buyUpgradeN(B, 'bonk', 'heads', 5).ok, true);
  assert.equal(B.cinders, A.cinders);
  assert.equal(B.b.bonk.up.heads, 5);
  assert.equal(E.upgradeCostN(def, 0, 5), 1e6 - B.cinders);
  // cannot exceed the level cap; failure does not mutate
  const left = E.upgradeRemaining(B, 'bonk', 'heads');
  const snap = clone(B);
  assert.equal(E.buyUpgradeN(B, 'bonk', 'heads', left + 1).ok, false);
  assert.equal(clone(B), snap);
  // maxUpgrades respects cinders and cap
  B.cinders = E.upgradeCostN(def, 5, 2) + 1;
  assert.equal(E.maxUpgrades(B, 'bonk', 'heads'), Math.min(2, left));
  B.cinders = 0;
  assert.equal(E.maxUpgrades(B, 'bonk', 'heads'), 0);
  assert.match(E.checkUpgradeN(B, 'bonk', 'heads', 3).reason, /Not enough/);
  assert.match(E.checkUpgradeN(B, 'bonk', 'double', 3).reason, /Thaw 2/);
});

test('Every refused action carries a reason code the UI can rely on', () => {
  const S = createState(5);
  S.cinders = 0;
  const codes = new Set([E.FUNDS, E.LOCKED, E.MAX, E.BLOCKED]);
  const is = (r, code, extra = {}) => {
    assert.equal(r.ok, false);
    assert.ok(codes.has(r.code), `unknown code ${r.code}`);
    assert.equal(r.code, code, r.reason);
    for (const [k, v] of Object.entries(extra)) assert.equal(r[k], v);
  };
  // buildings
  is(E.checkBuild(S, 'kite'), E.LOCKED);
  is(E.checkBuild(S, 'sling'), E.LOCKED); // lifetime unlock
  S.stats.lifetime = 1e9;
  is(E.checkBuild(S, 'sling'), E.FUNDS);
  is(E.checkBuild(S, 'bonk'), E.BLOCKED); // already built
  // hiring
  is(E.checkHire(S, 'bonk'), E.FUNDS);
  S.cinders = 1e9;
  while (idleNubs(S) > 0) E.hire(S, 'bonk');
  is(E.checkHire(S, 'bonk'), E.BLOCKED);
  // upgrades
  S.cinders = 0;
  is(E.checkUpgrade(S, 'bonk', 'heads'), E.FUNDS);
  is(E.checkUpgradeN(S, 'bonk', 'heads', 3), E.FUNDS);
  is(E.checkUpgrade(S, 'bonk', 'double'), E.LOCKED);
  is(E.checkUpgradeN(S, 'bonk', 'double', 3), E.LOCKED);
  S.cinders = 1e30;
  while (E.buyUpgrade(S, 'bonk', 'heads').ok);
  is(E.checkUpgrade(S, 'bonk', 'heads'), E.MAX, { rises: true });
  S.thaw = MAX_THAW;
  while (E.buyUpgrade(S, 'bonk', 'legs').ok);
  is(E.checkUpgrade(S, 'bonk', 'legs'), E.MAX, { rises: undefined }); // hard cap: no "rises" hint
  S.thaw = 0;
  // burrows
  S.cinders = 0;
  is(E.checkBurrow(S), E.FUNDS);
  S.burrows = 1e6;
  is(E.checkBurrow(S), E.BLOCKED);
  // Hearth, Sunspire, perks, Rekindle
  const h = HEARTH[0].id;
  is(E.checkHearth(S, h), E.LOCKED);
  S.thaw = 1;
  S.heartcoals = 0;
  is(E.checkHearth(S, h), E.FUNDS);
  S.hearth[h] = 1;
  is(E.checkHearth(S, h), E.MAX);
  is(E.checkSunspire(S), E.LOCKED);
  S.thaw = MAX_THAW;
  is(E.checkSunspire(S), E.FUNDS);
  S.thaw = 0;
  is(E.checkRekindle(S), E.LOCKED);
  S.meta.starlight = 0;
  is(E.checkPerk(S, 'autopoke'), E.FUNDS);
  is(E.checkPerk(S, 'headstart'), E.LOCKED);
  S.meta.perks.autopoke = 1;
  is(E.checkPerk(S, 'autopoke'), E.MAX);
});

test('F4: hiring consumes exactly one idle Nub; burrows add exactly 2', () => {
  const S = createState(3);
  S.cinders = 1e9;
  const idle = idleNubs(S);
  const total = totalNubs(S);
  assert.equal(E.hire(S, 'bonk').ok, true);
  assert.equal(idleNubs(S), idle - 1);
  assert.equal(S.units.filter((u) => u.type === 'bonk').length, 1);
  while (idleNubs(S) > 0) E.hire(S, 'bonk');
  assert.equal(E.checkHire(S, 'bonk').ok, false);
  assert.match(E.checkHire(S, 'bonk').reason, /Burrow/);
  E.buildBurrow(S);
  assert.equal(totalNubs(S), total + NUBS_PER_BURROW);
  assert.equal(E.hire(S, 'bonk', 2).ok, true);
  assert.equal(E.hire(S, 'bonk', 1).ok, false);
});

test('F5: warmth from burning (and a share of spills); thaw at threshold clears heap, ×3 value, +1 coal, unlocks, cap 10', () => {
  const S = createState(4);
  run(S, 10, (s, i) => i % 6 === 0 && poke(s, 100, 260));
  assert.ok(Math.abs(S.warmth - (S.acc.burned + S.acc.lost * SPILL_WARMTH)) < 1e-6, 'warmth == burned + spilled share (×1 mult, no thaw yet)');
  const v0 = getStats(S).valuePerPiece;
  assert.equal(E.isUnlocked(S, 'bellows'), false);
  S.warmth = thawThreshold(0);
  step(S, DT);
  assert.equal(S.thaw, 1);
  assert.equal(S.heap.reduce((a, b) => a + b, 0) < 1, true, 'heap cleared (only new landings)');
  assert.ok(Math.abs(getStats(S).valuePerPiece / v0 - 3) < 1e-9);
  assert.equal(S.heartcoals, 1);
  assert.equal(E.isUnlocked(S, 'bellows'), true);
  assert.ok(S.warmth < thawThreshold(1));
  for (let k = 0; k < 20; k++) doThaw(S);
  assert.equal(S.thaw, MAX_THAW);
  S.warmth = 1e30;
  step(S, DT);
  assert.equal(S.thaw, MAX_THAW);
});

test('F6: Sunspire needs Thaw 10 and its cost; ends the game; play continues', () => {
  const S = createState(5);
  S.cinders = SUNSPIRE_COST * 2;
  assert.equal(E.buildSunspire(S).ok, false);
  S.thaw = MAX_THAW;
  S.cinders = SUNSPIRE_COST - 1;
  assert.equal(E.buildSunspire(S).ok, false);
  S.cinders = SUNSPIRE_COST;
  assert.equal(E.buildSunspire(S).ok, true);
  assert.ok(S.ended && S.ended.playTime >= 0);
  assert.ok(S.events.some((e) => e.type === 'finale'));
  assert.equal(E.buildSunspire(S).ok, false);
  assert.ok(S.meta.finishedAt > 0, 'first finish recorded');
  run(S, 2);
  // After the end the valley can start a new winter, and challenges open.
  assert.equal(E.rekindle(S).ok, true, 'rekindle allowed after the end');
  assert.equal(S.ended, null);
  assert.ok(S.meta.finishedAt > 0, 'finish is remembered');
});

test('Challenges: open after the finish; each rule applies; reaching Thaw 10 completes it', () => {
  const S = createState(21);
  assert.equal(E.startChallenge(S, 'winter').ok, false, 'locked before the first finish');
  S.meta.finishedAt = 100;
  assert.equal(E.startChallenge(S, 'nope').ok, false);
  // Long Winter: 3x Warmth per Thaw
  assert.equal(E.startChallenge(S, 'winter').ok, true);
  assert.equal(S.challenge, 'winter');
  assert.equal(thawNeed(S), thawThreshold(0) * 3);
  // Frozen Hearth
  E.startChallenge(S, 'frozen');
  S.thaw = 3;
  S.heartcoals = 5;
  assert.equal(E.checkHearth(S, 'deep').ok, false);
  // Hamlet: Burrow cap 25, even with Old Friends
  S.meta.perks.startnubs = 5;
  E.startChallenge(S, 'hamlet');
  assert.equal(S.burrows <= 25, true);
  S.cinders = 1e30;
  while (E.buildBurrow(S).ok);
  assert.equal(S.burrows, 25);
  // Bare Hands: perks sleep (stats and automation), but stay owned
  S.meta.perks.dmg = 4;
  S.meta.perks.autopoke = 1;
  E.startChallenge(S, 'bare');
  assert.equal(getStats(S).dmgMult, 1);
  assert.equal(S.meta.perks.dmg, 4, 'still owned');
  for (let i = 0; i < 120; i++) tick(S, 1 / 60);
  assert.equal(S.stats.pokes, 0);
  // completion: reaching Thaw 10 marks it done and awards the achievement
  S.thaw = 9;
  doThaw(S);
  assert.equal(S.meta.challenges.bare, true);
  for (let i = 0; i < 61; i++) tick(S, 1 / 60);
  assert.ok(S.meta.achievements.ch_bare !== undefined);
  // a normal Rekindle ends the challenge
  S.thaw = 4;
  E.rekindle(S);
  assert.equal(S.challenge, null);
  assert.equal(getStats(S).dmgMult > 1, true, 'perks back');
});

test('Achievements: earned once with play time, kept in meta, survive save/load', () => {
  const S = createState(22);
  S.stats.playTime = 42;
  poke(S, 120, 262);
  for (let i = 0; i < 61; i++) tick(S, 1 / 60);
  assert.ok(S.meta.achievements.first_poke >= 42);
  const t = S.meta.achievements.first_poke;
  for (let i = 0; i < 61; i++) tick(S, 1 / 60);
  assert.equal(S.meta.achievements.first_poke, t, 'not re-awarded');
  const T = deserialize(JSON.parse(JSON.stringify(serialize(S))));
  assert.equal(T.meta.achievements.first_poke, t);
  assert.equal(Object.keys(T.meta.achievements).every((id) => ACHIEVEMENTS.some((a) => a.id === id)), true);
});

test('F8: offline progress', () => {
  const S = createState(6);
  S.rate.cps = 100;
  S.rate.wps = 1;
  assert.equal(applyOffline(S, 10), null, 'below 30 s: nothing');
  assert.equal(applyOffline(S, -500), null, 'clock went backwards: nothing');
  assert.equal(applyOffline(S, NaN), null);
  const c0 = S.cinders;
  const r = applyOffline(S, 3600);
  assert.ok(Math.abs(S.cinders - c0 - 100 * 3600 * 0.5) < 1e-6);
  assert.equal(r.eff, 0.5);
  const c1 = S.cinders;
  const r2 = applyOffline(S, 1e9);
  assert.equal(r2.sec, OFFLINE_MAX_SEC);
  assert.ok(Math.abs(S.cinders - c1 - 100 * OFFLINE_MAX_SEC * 0.5) < 1e-3);
  // at most one thaw
  const T = createState(6);
  T.rate.wps = 1e12;
  applyOffline(T, 3600);
  assert.equal(T.thaw, 1);
  // never negative / NaN
  const U = createState(6);
  U.rate.cps = -5;
  U.rate.wps = NaN;
  applyOffline(U, 3600);
  assert.ok(U.cinders >= 0 && Number.isFinite(U.cinders));
});

test('F9: Hearth buy requires coals; respec refunds exactly', () => {
  const S = createState(8);
  assert.equal(E.buyHearth(S, 'deep').ok, false, 'locked before thaw 1');
  S.thaw = 2;
  S.heartcoals = 3;
  S.heartcoalsEarned = 3;
  assert.equal(E.buyHearth(S, 'deep').ok, true);
  assert.equal(E.buyHearth(S, 'emberheart').ok, true);
  assert.equal(S.heartcoals, 0);
  assert.equal(E.buyHearth(S, 'golden').ok, false);
  assert.equal(E.respecHearth(S).ok, true);
  assert.equal(S.heartcoals, 3);
  assert.deepEqual(S.hearth, {});
  const st = getStats(S);
  assert.equal(st.warmthMult, 1);
  const costs = HEARTH.reduce((a, h) => a + h.cost, 0);
  assert.ok(costs > 10, 'more upgrades than one run can afford → real choices');
});

test('F10: sunmotes spawn, can be clicked for a buff, and buffs expire', () => {
  const S = createState(9);
  assert.equal(clickSunmote(S), null);
  run(S, 80);
  assert.ok(S.sunmote.active, 'first sunmote by ~75 s');
  const r = clickSunmote(S);
  assert.ok(r && ['frenzy', 'rush', 'windfall', 'blaze'].includes(r.id));
  assert.equal(S.sunmote.active, null);
  S.buffs.push({ id: 'frenzy', t: 1 });
  S._dirty = true;
  assert.equal(getStats(S).yieldMult, 4);
  run(S, 1.2);
  assert.equal(S.buffs.some((b) => b.id === 'frenzy'), false);
  assert.equal(getStats(S).yieldMult, 1);
  // an unclicked sunmote expires
  const T = createState(9);
  run(T, 80);
  assert.ok(T.sunmote.active);
  run(T, 13);
  assert.equal(T.sunmote.active, null);
});

test('F11: Foreman stoke sends a share of each delivery to the fire as Warmth', () => {
  const S = createState(10);
  S.cinders = 1e9;
  assert.equal(E.setStoke(S, 0.5).ok, false, 'needs the upgrade');
  assert.equal(E.buyUpgrade(S, 'haul', 'foreman').ok, true);
  assert.equal(E.setStoke(S, 0.99).ok, true);
  assert.equal(S.stoke, STOKE_MAX, 'clamped');
  E.setStoke(S, 0.5);
  const st = getStats(S);
  const c0 = S.cinders;
  const w0 = S.warmth;
  deposit(S, st, 100, 'haul', 0);
  assert.ok(Math.abs(S.cinders - c0 - 50 * st.valuePerPiece) < 1e-6, 'half banked');
  assert.ok(Math.abs(S.warmth - w0 - 50 * st.warmthMult) < 1e-6, 'half burned');
  // no stoking at Spring: everything is banked
  S.thaw = MAX_THAW;
  S._dirty = true;
  const c1 = S.cinders;
  deposit(S, getStats(S), 10, 'haul', 0);
  assert.ok(Math.abs(S.cinders - c1 - 10 * getStats(S).valuePerPiece) < 1e-6);
});

test('Spilled cinders give a little Warmth (more with Ashfall); player pokes stoke Heat', () => {
  const S = createState(12);
  // fill the heap, then land more: the extra spills
  const st = getStats(S);
  for (let c = 0; c < S.heap.length; c++) S.heap[c] = 10; // over-full, but far from a Thaw
  const w0 = S.warmth;
  const lost0 = S.acc.lost;
  const burned0 = S.acc.burned;
  S.sparks.length = 0;
  S.sparks.push({ x0: 200, y0: 200, vx: 0, vy: 0, t: 0, dur: 0.01, tx: 200, amt: 100 });
  run(S, 0.1);
  const spilled = S.acc.lost - lost0;
  assert.ok(spilled > 99, 'spilled');
  const fromSpill = S.warmth - w0 - (S.acc.burned - burned0) * st.warmthMult;
  assert.ok(Math.abs(fromSpill - spilled * SPILL_WARMTH * st.warmthMult) < 1e-6, 'spill warmth');
  // pokes: the player's own add Heat, the Poking Pal's do not
  const P = createState(13);
  poke(P, 120, 262);
  assert.ok(Math.abs(P.heat - POKE_HEAT) < 1e-9);
  P.heat = 0;
  P.meta.perks.autopoke = 1;
  for (let i = 0; i < 120; i++) tick(P, 1 / 60);
  assert.ok(P.heat < 0.01, 'Poking Pal does not stoke');
});

test('Thaw gifts: new upgrades and the Spring Fever Hearth item open at their Thaw', () => {
  const S = createState(14);
  S.cinders = 1e30;
  for (const b of ['dig', 'boulder', 'wisp']) S.b[b].built = true;
  S.thaw = 4;
  assert.equal(E.checkUpgrade(S, 'dig', 'twin').code, E.LOCKED);
  S.thaw = 5;
  const r0 = getStats(S).digRate;
  assert.equal(E.buyUpgrade(S, 'dig', 'twin').ok, true);
  assert.ok(Math.abs(getStats(S).digRate / r0 - 1.5) < 1e-9);
  assert.equal(E.checkUpgrade(S, 'boulder', 'packing').code, E.LOCKED);
  assert.equal(E.checkUpgrade(S, 'wisp', 'swarm').code, E.LOCKED);
  S.thaw = 8;
  S._dirty = true;
  assert.equal(E.buyUpgrade(S, 'boulder', 'packing').ok, true);
  assert.equal(E.buyUpgrade(S, 'wisp', 'swarm').ok, true);
  S.heartcoals = 5;
  assert.equal(E.checkHearth(S, 'fever').code, E.LOCKED);
  S.thaw = 9;
  const d0 = getStats(S).dmgMult;
  assert.equal(E.buyHearth(S, 'fever').ok, true);
  assert.ok(Math.abs(getStats(S).dmgMult / d0 - 1.25) < 1e-9);
});

test('Rekindle: grants Σk² starlight, resets the run, keeps meta; perks apply', () => {
  const S = createState(11);
  S.cinders = 1e12;
  E.hire(S, 'bonk', 1);
  S.thaw = 2;
  assert.equal(E.rekindle(S).ok, false, 'needs thaw 3');
  S.thaw = 4;
  S.stats.pokes = 77;
  S.settings.volume = 0.2;
  S.hints.poke = true;
  S.meta.bestThaw = 4;
  const r = E.rekindle(S);
  assert.equal(r.ok, true);
  assert.equal(r.gain, starlightFor(4));
  assert.equal(starlightFor(4), 2 * (1 + 4 + 9 + 16));
  assert.equal(S.meta.starlight, 60);
  assert.equal(S.meta.history.length, 1, 'run recorded');
  assert.equal(S.meta.history[0].thaw, 4);
  assert.equal(S.meta.history[0].gain, 60);
  assert.equal(S.thaw, 0);
  assert.equal(S.cinders < 10, true);
  assert.equal(S.b.bonk.count, 0);
  assert.equal(S.b.haul.count, 1);
  assert.equal(S.units.length, 1);
  assert.equal(S.stats.pokes, 77, 'stats kept');
  assert.equal(S.settings.volume, 0.2, 'settings kept');
  assert.equal(S.hints.poke, true, 'hints kept');
  assert.equal(S.meta.runs, 2);
  // perks
  assert.equal(E.buyPerk(S, 'startnubs').ok, true);
  assert.equal(E.buyPerk(S, 'keepbuild').ok, true);
  assert.equal(E.buyPerk(S, 'autohire').ok, true, 'best thaw 4 reveals Hiring Horn');
  assert.equal(E.buyPerk(S, 'autoup').ok, false, 'needs best thaw 5');
  S.cinders = 1e9;
  S.stats.lifetime = 1000;
  assert.equal(E.build(S, 'sling').ok, true);
  S.thaw = 3;
  E.rekindle(S);
  assert.equal(S.burrows, 1 + 5);
  assert.equal(S.b.sling.built, true, 'Standing Stones keeps buildings');
  const st = getStats(S);
  assert.ok(st.huddle > 1);
});

test('Automation: Poking Pal, Burrow Planner, Hiring Horn and Tinker Guild act on their own', () => {
  const S = createState(12);
  S.meta.perks = { autopoke: 1, autoburrow: 1, autohire: 1, autoup: 1 };
  S.meta.bestThaw = 6;
  S._dirty = true;
  for (let i = 0; i < 60 * 20; i++) {
    tick(S, DT);
    S.events.length = 0;
  }
  assert.equal(S.stats.pokes, 0, 'auto pokes are not counted as player pokes');
  assert.ok(S.acc.spawned > 100, 'Poking Pal produced sparks');
  S.cinders = 1e7;
  for (let i = 0; i < 60 * 10; i++) {
    tick(S, DT);
    S.events.length = 0;
  }
  assert.ok(S.b.bonk.count > 0, 'auto-hired');
  assert.ok(S.burrows > 1, 'auto-burrowed');
  assert.ok((S.b.bonk.up.heads || 0) > 0, 'auto-upgraded');
  // toggles are respected
  const T = createState(12);
  T.meta.perks = { autohire: 1 };
  E.setAuto(T, 'hire', 'bonk', false);
  E.setAuto(T, 'hire', 'haul', false);
  T.cinders = 1e7;
  for (let i = 0; i < 60 * 5; i++) {
    tick(T, DT);
    T.events.length = 0;
  }
  assert.equal(T.b.bonk.count, 0);
  assert.equal(T.b.haul.count, 1);
});

test('Hearth Keeper re-buys remembered Hearth upgrades after a rekindle', () => {
  const S = createState(13);
  S.thaw = 3;
  S.heartcoals = 3;
  S.heartcoalsEarned = 3;
  E.buyHearth(S, 'deep');
  E.buyHearth(S, 'bigheap');
  S.meta.perks.autohearth = 1;
  S.meta.perks.heart = 2; // start with 2 coals
  E.rekindle(S);
  assert.equal(S.heartcoals, 2);
  for (let i = 0; i < 70; i++) {
    tick(S, DT);
    S.events.length = 0;
  }
  // hearth requires thaw >= 1, so nothing yet
  assert.equal(Object.keys(S.hearth).length, 0);
  S.thaw = 1;
  for (let i = 0; i < 70; i++) {
    tick(S, DT);
    S.events.length = 0;
  }
  assert.equal(S.hearth.deep, true);
  assert.equal(S.hearth.bigheap, true);
});

test('Perk definitions are sane and buildings/upgrades reference real ids', () => {
  for (const p of PERKS) {
    assert.ok(p.max >= 1 && p.cost[0] > 0 && p.cost[1] >= 1, p.id);
  }
  for (const b of UNIT_TYPES) assert.ok(BUILDINGS[b].hire && BUILDINGS[b].unit, b);
  assert.ok(MAX_SPARKS <= 900);
});

test('Group 3: start perks, Hearth combos and new Sunmote gifts', () => {
  // Foreman's Line, Heirloom Tools, Heartcoal Pouch apply at the next run's start
  const S = createState(31);
  S.meta.perks.whistle = 1;
  S.meta.perks.tools = 2;
  S.meta.perks.pouch = 1;
  S.thaw = 4;
  S.heartcoals = 5;
  S.heartcoalsEarned = 5;
  assert.equal(E.rekindle(S).ok, true);
  assert.equal(S.b.haul.up.foreman, 1, 'whistle');
  assert.equal(S.b.bonk.up.heads, 2, 'tools: first upgrade');
  assert.equal(S.b.hoard.up.stick, 2);
  assert.equal(S.heartcoals, 2, 'pouch carries 2');
  // Combos: both items needed
  const C = createState(32);
  C.thaw = 3;
  C.heartcoals = 10;
  C.heartcoalsEarned = 10;
  const cap0 = getStats(C).haulCap;
  E.buyHearth(C, 'deep');
  const cap1 = getStats(C).haulCap;
  assert.ok(Math.abs(cap1 / cap0 - 2) < 1e-9, 'deep alone ×2');
  E.buyHearth(C, 'bigheap');
  assert.ok(Math.abs(getStats(C).haulCap / cap1 - 1.5) < 1e-9, 'Big Haul ×1.5 more');
  // Gifts: Harvest delivers the heap; Warm Gust adds a tenth of the Thaw; Rally triples damage
  const G = createState(33);
  for (let c = 0; c < G.heap.length; c++) G.heap[c] = 2;
  const sum = G.heap.reduce((a, b) => a + b, 0);
  G.sunmote.active = { t: 1, ph: 0 };
  const dep0 = G.acc.deposited;
  // force a gift by trying until each kind has been seen
  const seen = new Set();
  for (let i = 0; i < 400 && seen.size < 7; i++) {
    for (let c = 0; c < G.heap.length; c++) G.heap[c] = 2;
    G.warmth = 0;
    G.buffs = [];
    G._dirty = true;
    G.sunmote.active = { t: 1, ph: 0 };
    const d0 = G.acc.deposited;
    const r = clickSunmote(G);
    seen.add(r.id);
    if (r.id === 'harvest') {
      assert.ok(Math.abs(G.acc.deposited - d0 - sum) < 1e-6, 'harvest delivers the heap');
      assert.equal(G.heap.reduce((a, b) => a + b, 0), 0);
    }
    if (r.id === 'gust') assert.ok(Math.abs(G.warmth - thawNeed(G) * 0.1) < 1e-6);
    if (r.id === 'rally') assert.ok(Math.abs(getStats(G).dmgMult - 3) < 1e-9);
  }
  assert.ok(seen.has('harvest') && seen.has('gust') && seen.has('rally'), 'all new gifts appear');
  assert.ok(G.acc.deposited >= dep0);
});

test('Valley events: start after Thaw 1, apply their effect, end, and only use met mechanics', () => {
  const S = createState(41);
  S.valley.timer = 0.01;
  run(S, 1);
  assert.equal(S.valley.id, null, 'nothing before Thaw 1');
  S.thaw = 1;
  S._dirty = true;
  const seen = new Set();
  for (let k = 0; k < 40; k++) {
    S.valley.id = null;
    S.valley.timer = 0.001;
    step(S, 1 / 60);
    const id = S.valley.id;
    assert.ok(id, 'an event started');
    seen.add(id);
    assert.notEqual(id, 'blizzard', 'no Blizzard before any Slinger');
    assert.notEqual(id, 'aurora', 'no Aurora before the first Sunmote');
    if (id === 'warmfront') assert.ok(Math.abs(getStats(S).burnRate / computeStats({ ...S, valley: { id: null } }).burnRate - 2) < 1e-9);
  }
  assert.ok(seen.has('meteor') && seen.has('warmfront'));
  // events end and schedule the next one
  S.valley.id = 'meteor';
  S.valley.t = 0.5;
  const sp0 = S.acc.spawned;
  run(S, 1);
  assert.equal(S.valley.id, null);
  assert.ok(S.valley.timer > 300, 'next one 6–12 min away');
  assert.ok(S.acc.spawned > sp0, 'meteors spawned sparks');
  // saved and restored
  S.valley.id = 'warmfront';
  S.valley.t = 12;
  const T = deserialize(JSON.parse(JSON.stringify(serialize(S))));
  assert.deepEqual({ id: T.valley.id, t: T.valley.t }, { id: 'warmfront', t: 12 });
});

test('Undo: reverses exactly one purchase (or a merged burst), refunds it, keeps accounting', () => {
  const S = createState(51);
  S.cinders = 1e9;
  E.buildBurrow(S, 3);
  const units0 = S.units.length;
  // a hire
  let m = E.purchaseMark(S);
  E.hire(S, 'bonk', 2);
  const d1 = E.purchaseDelta(m, S);
  assert.equal(d1.units.length, 2);
  // an upgrade burst, merged
  m = E.purchaseMark(S);
  E.buyUpgradeN(S, 'bonk', 'heads', 3);
  const d2 = E.purchaseDelta(m, S);
  const d = E.mergeDelta(d1, d2);
  run(S, 1); // the valley keeps going in between
  const before = S.cinders;
  assert.equal(E.undoPurchase(S, d).ok, true);
  assert.ok(Math.abs(S.cinders - before - d.cinders) < 1e-6, 'refund equals what was spent');
  assert.ok(d.cinders > 0);
  assert.equal(S.b.bonk.count, 0);
  assert.equal(S.b.bonk.up.heads, undefined);
  assert.equal(S.units.length, units0, 'hired units removed');
  // Burrows in use can't be undone
  m = E.purchaseMark(S);
  E.buildBurrow(S, 1);
  const db = E.purchaseDelta(m, S);
  while (E.hire(S, 'haul').ok);
  assert.equal(E.undoPurchase(S, db).ok, false);
  // Hearth and perks
  S.thaw = 1;
  S.heartcoals = 2;
  S.heartcoalsEarned = 2;
  m = E.purchaseMark(S);
  E.buyHearth(S, 'deep');
  const dh = E.purchaseDelta(m, S);
  assert.equal(E.undoPurchase(S, dh).ok, true);
  assert.equal(S.hearth.deep, undefined);
  assert.equal(S.heartcoals, 2);
  S.meta.starlight = 10;
  S.meta.starlightEarned = 10;
  m = E.purchaseMark(S);
  E.buyPerk(S, 'autopoke');
  const dp = E.purchaseDelta(m, S);
  assert.equal(E.undoPurchase(S, dp).ok, true);
  assert.equal(S.meta.perks.autopoke, undefined);
  assert.equal(S.meta.starlight, 10);
});
