// One game tick = automation (from Constellation perks) + the physical sim step.
// Both the browser loop and the headless bot call tick().
import { AUTO_SPEND_FRAC, AUTO_POKE_RATE, BUILDINGS, UNIT_TYPES, EMBER_X, EMBER_Y, EMBER_R } from '../config.js';
import { step, poke, clickSunmote } from './world.js';
import { idleNubs, activePerks } from './stats.js';
import { checkAchievements } from './achievements.js';
import { rand } from './rng.js';
import * as E from './economy.js';

export function tick(S, dt) {
  const P = activePerks(S);
  const A = S.meta.auto;
  if (P.autopoke && A.poke) {
    S._pokeT = (S._pokeT || 0) + dt;
    const iv = 1 / AUTO_POKE_RATE;
    if (S._pokeT >= iv) {
      S._pokeT -= iv;
      if (S._pokeT > iv) S._pokeT = 0;
      const th = -0.3 - rand(S) * 1.1;
      autoPoke(S, EMBER_X + Math.cos(th) * EMBER_R, EMBER_Y + Math.sin(th) * EMBER_R);
    }
  }
  step(S, dt);
  if (P.autosun && A.sun && S.sunmote.active && S.sunmote.active.t > 1.2) clickSunmote(S);
  S._autoT = (S._autoT || 0) + dt;
  if (S._autoT >= 1) {
    S._autoT = 0;
    checkAchievements(S);
    runAutomation(S);
  }
}

function autoPoke(S, x, y) {
  // The Poking Pal has its own fixed rate and does not use up the player's per-tick pokes.
  const last = S.lastPoke;
  const n = S._pokesThisTick;
  S.lastPoke = -1;
  poke(S, x, y, false); // the Pal's pokes don't stoke Heat
  S.stats.pokes--; // only count the player's own pokes
  S.lastPoke = last;
  S._pokesThisTick = n;
}

export function runAutomation(S) {
  const P = activePerks(S);
  const A = S.meta.auto;
  if (S.ended) return;
  E.autoHearth(S);
  if (P.autoburrow && A.burrow && idleNubs(S) < 1) {
    if (E.burrowCost(S) <= S.cinders * AUTO_SPEND_FRAC && E.checkBurrow(S).ok) E.buildBurrow(S);
  }
  if (P.autohire) {
    // Cheapest enabled building first, one hire per building per second.
    const order = UNIT_TYPES.filter((b) => S.b[b].built && E.autoOn(S, 'hire', b))
      .sort((a, b) => E.hireCost(S, a) - E.hireCost(S, b));
    for (const b of order) {
      if (idleNubs(S) < 1) break;
      if (E.hireCost(S, b) <= S.cinders * AUTO_SPEND_FRAC) E.hire(S, b);
    }
  }
  if (P.autoup) {
    for (const b of Object.keys(BUILDINGS)) {
      if (!S.b[b].built || !E.autoOn(S, 'up', b)) continue;
      let best = null;
      let bestCost = Infinity;
      for (const u of BUILDINGS[b].upgrades) {
        if (u.id === 'foreman') continue;
        if (!E.checkUpgrade(S, b, u.id).ok) continue;
        const c = E.upgradeCost(u, S.b[b].up[u.id] || 0);
        if (c < bestCost) {
          bestCost = c;
          best = u.id;
        }
      }
      if (best && bestCost <= S.cinders * AUTO_SPEND_FRAC) E.buyUpgrade(S, b, best);
    }
  }
}
