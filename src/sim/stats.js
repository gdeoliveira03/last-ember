// Derived numbers. Pure function of persisted state (+ active buffs).
// Cached on S._stats and recomputed when S._dirty is set.
import {
  BUILDINGS, UNIT, THAW_VALUE, HEAP_BASE_CAP, HEAP_CAP_GROWTH, BURN_RATE, HUDDLE_PER_NUB,
  NUBS_PER_BURROW, HEAT_DECAY, BUFFS, UNIT_TYPES, POKE_DPS_SHARE, SPILL_WARMTH, ASHFALL_SPILL_WARMTH, MAX_THAW, HEARTH_COMBOS,
} from '../config.js';

export function lvl(S, b, u) {
  return S.b[b].up[u] || 0;
}

export function count(S, b) {
  return S.b[b].count;
}

const KIN = {};
for (const b of UNIT_TYPES) for (const m of BUILDINGS[b].kinship || []) KIN[m.id] = { b, n: m.n };

export function kin(S, id) {
  const k = KIN[id];
  return !!k && S.b[k.b].count >= k.n;
}

const NO_PERKS = Object.freeze({});
/** The Stars perks in effect: none during the Bare Hands challenge (the owned ones are kept). */
export function activePerks(S) {
  return S.challenge === 'bare' ? NO_PERKS : S.meta.perks;
}

export function perk(S, id) {
  return activePerks(S)[id] || 0;
}

export function hasBuff(S, id) {
  for (const bf of S.buffs) if (bf.id === id) return true;
  return false;
}

export function totalNubs(S) {
  return S.burrows * NUBS_PER_BURROW;
}

export function usedNubs(S) {
  let n = 0;
  for (const b of UNIT_TYPES) n += S.b[b].count;
  return n;
}

export function idleNubs(S) {
  return totalNubs(S) - usedNubs(S);
}

/** True when both Hearth items of a combo are owned. */
export function hasCombo(S, id) {
  const c = HEARTH_COMBOS.find((x) => x.id === id);
  return !!c && !!S.hearth[c.a] && !!S.hearth[c.b];
}

export function computeStats(S) {
  const H = (id) => !!S.hearth[id];
  const C = (id) => hasCombo(S, id);
  const L = (b, u) => lvl(S, b, u);
  const st = {};

  st.huddle = 1 + HUDDLE_PER_NUB * (H('huddle') ? 2 : 1) * totalNubs(S);
  st.valuePerPiece = Math.pow(THAW_VALUE, S.thaw) * (1 + 0.15 * L('hoard', 'polish')) * Math.pow(2, perk(S, 'value'));
  const fever = H('fever') ? 1.25 : 1;
  st.dmgMult = (1 + 0.5 * perk(S, 'dmg')) * fever * (hasBuff(S, 'rally') ? 3 : 1);
  st.collMult = (1 + 0.5 * perk(S, 'coll')) * fever;
  st.heapCap =
    HEAP_BASE_CAP * Math.pow(HEAP_CAP_GROWTH, S.thaw) * (1 + 0.4 * L('hoard', 'pit')) *
    (kin(S, 'kite25') ? 1.25 : 1) * (H('bigheap') ? 2 : 1);
  const ev = S.valley && S.valley.id;
  st.burnRate = BURN_RATE * (kin(S, 'dig10') ? 1.2 : 1) * (ev === 'warmfront' ? 2 : 1);
  st.warmthMult = (H('emberheart') ? 1.5 : 1) * (1 + 0.5 * perk(S, 'warm'));
  st.spillWarmth = (H('ashfall') ? ASHFALL_SPILL_WARMTH : SPILL_WARMTH) * (C('wildfire') ? 2 : 1);
  st.yieldMult = hasBuff(S, 'frenzy') ? 4 : 1;
  const rush = hasBuff(S, 'rush') ? 2.5 : 1;

  // Bonkers
  st.bonkDmg = (UNIT.bonk.dmg + L('bonk', 'heads')) * st.huddle * st.dmgMult * (kin(S, 'bonk25') ? 1.5 : 1);
  st.bonkSpeed = UNIT.bonk.speed * (1 + 0.12 * L('bonk', 'legs')) * (kin(S, 'haul10') ? 1.25 : 1);
  st.bonkDouble = 0.08 * L('bonk', 'double');
  st.molten = H('molten');

  // Haulers
  st.haulCap = UNIT.haul.cap * (1 + L('haul', 'baskets')) * st.huddle * st.collMult * (kin(S, 'haul25') ? 1.5 : 1) * (H('deep') ? 2 : 1) * (C('bighaul') ? 1.5 : 1);
  st.haulSpeed = UNIT.haul.speed * (1 + 0.12 * L('haul', 'feet')) * (kin(S, 'bonk10') ? 1.2 : 1) * rush;
  st.sledMult = L('haul', 'sleds') > 0 ? 1.6 : 1;
  st.hasForeman = L('haul', 'foreman') > 0;
  // Share of each delivery sent to the fire (Foreman's Whistle); none at Spring, when Warmth is done.
  st.stoke = st.hasForeman && S.thaw < MAX_THAW ? S.stoke : 0;

  // Slingers
  st.slingDmg = UNIT.sling.dmg * (1 + L('sling', 'packed')) * st.huddle * st.dmgMult * (ev === 'blizzard' ? 1.5 : 1);
  st.slingInterval = UNIT.sling.interval * Math.pow(0.92, L('sling', 'arm'));
  st.slingCount = kin(S, 'sling25') ? 2 : 1;
  st.chillPerHit = 1 + L('sling', 'freeze');
  st.maxChill = (10 + (kin(S, 'sling10') ? 5 : 0)) * (H('frostbite') ? 2 : 1);
  st.crackMult = (1 + 0.5 * L('bellows', 'sear')) * (H('frostbite') ? 1.5 : 1) * (C('steam') ? 2 : 1);

  // Puffers / heat
  st.heatPerPuffer = UNIT.bellows.heat * (1 + 0.25 * L('bellows', 'lungs'));
  st.heatDecay = HEAT_DECAY * Math.pow(0.9, L('bellows', 'insul')) * (kin(S, 'bell25') ? 0.6 : 1);
  st.heatFromDiggers = 0.3 * L('dig', 'hotrock') * count(S, 'dig');
  st.heatGain = st.heatPerPuffer * count(S, 'bellows') + st.heatFromDiggers;

  // Kiters
  st.kiteCap = UNIT.kite.cap * (1 + L('kite', 'scoop')) * st.huddle * st.collMult;
  st.kiteSpeed = UNIT.kite.speed * (1 + 0.12 * L('kite', 'tail')) * (kin(S, 'bell10') ? 1.3 : 1) *
    (H('whisper') ? 1.5 : 1) * (C('express') ? 1.25 : 1) * rush;
  st.kiteSpill = H('whisper') ? 0 : Math.max(0, UNIT.kite.spill - 0.05 * L('kite', 'frames') - (kin(S, 'kite10') ? 0.1 : 0));

  // Diggers
  st.digRate = UNIT.dig.rate * (1 + L('dig', 'claws')) * st.huddle * st.collMult * (kin(S, 'dig25') ? 1.5 : 1) * (H('tunnels') ? 2 : 1) * (1 + 0.5 * L('dig', 'twin')) * (C('express') ? 1.25 : 1) * rush;

  // Rollers
  st.boulderDmg = UNIT.boulder.dmg * (1 + L('boulder', 'heavy')) * st.huddle * st.dmgMult *
    (kin(S, 'boul10') ? 1.5 : 1) * (H('avalanche') ? 2.5 : 1) * (1 + 0.4 * L('boulder', 'packing'));
  st.boulderSpeed = UNIT.boulder.speed * (1 + 0.15 * L('boulder', 'downhill'));

  // Wisps
  st.wispRate = UNIT.wisp.rate * (1 + 0.25 * L('wisp', 'swarm'));
  st.wispCap = UNIT.wisp.cap * (1 + 0.5 * L('wisp', 'bright')) * st.huddle * st.collMult;
  st.wispFresh = UNIT.wisp.fresh + 0.2 * L('wisp', 'fresh');

  // Approximate unit DPS (used for poke scaling + display). Cycle times measured from the sim.
  const bonkCycle = 0.45 + 0.6 * (UNIT.bonk.speed / st.bonkSpeed); // measured in sim
  st.dpsBonk = count(S, 'bonk') * st.bonkDmg * (1 + st.bonkDouble) / bonkCycle;
  st.dpsSling = count(S, 'sling') * st.slingDmg * st.slingCount / st.slingInterval;
  st.dpsBoulder = count(S, 'boulder') * st.boulderDmg * 0.7 / ((262 / st.boulderSpeed) + 262 / UNIT.boulder.walk);
  st.dps = st.dpsBonk + st.dpsSling + st.dpsBoulder;
  st.pokeDmg = (3 + 3 * L('hoard', 'stick')) * st.huddle * st.dmgMult + POKE_DPS_SHARE * st.dps;

  st.buffDurMult = kin(S, 'wisp10') ? 1.5 : 1;
  st.sunmoteGapMult = (H('golden') ? 0.5 : 1) * (ev === 'aurora' ? 0.2 : 1);
  st.offlineEff = H('secondwind') ? 1 : 0.5;

  for (const k in st) {
    const v = st[k];
    if (typeof v === 'number' && !Number.isFinite(v)) st[k] = 0;
  }
  return st;
}

export function getStats(S) {
  if (S._dirty || !S._stats) {
    S._stats = computeStats(S);
    S._dirty = false;
  }
  return S._stats;
}

export function buffDuration(S, id) {
  const st = getStats(S);
  return BUFFS[id].dur * st.buffDurMult;
}
