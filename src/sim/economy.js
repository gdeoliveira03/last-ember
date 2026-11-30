// Costs, requirements and purchase actions. Every action returns { ok, reason, code }.
// Failed actions never mutate state.
import {
  BUILDINGS, BURROW_COST, START_BURROWS, MAX_BURROWS, HEARTH, MAX_THAW, SUNSPIRE_COST,
  NUBS_PER_BURROW, PERKS, REKINDLE_MIN_THAW, starlightFor, UNIT_TYPES, STOKE_MAX, CHALLENGES, HAMLET_BURROWS,
} from '../config.js';
import { idleNubs, activePerks } from './stats.js';
import { spawnUnit, initTransient, removeUnit } from './world.js';
import { createState } from './state.js';

// Failure codes (the UI keys off these, never the wording of `reason`):
//   funds   only short of cinders / Heartcoals / Starlight
//   locked  waiting on a Thaw or unlock requirement
//   max     nothing left to buy (`rises: true` when the next Thaw raises the cap)
//   blocked anything else (no idle Nub, hillside full, already built, unknown id…)
export const FUNDS = 'funds';
export const LOCKED = 'locked';
export const MAX = 'max';
export const BLOCKED = 'blocked';
const fail = (reason, code = BLOCKED, extra) => ({ ok: false, reason, code, ...extra });
const OK = { ok: true };

export function upgradeDef(b, id) {
  return BUILDINGS[b].upgrades.find((u) => u.id === id);
}

export function upgradeMax(S, def) {
  const req = def.req || 0;
  if (S.thaw < req) return 0;
  const m = def.max[0] + def.max[1] * (S.thaw - req);
  return Math.max(0, Math.min(def.maxAbs ?? Infinity, m));
}

export function upgradeCost(def, level) {
  return Math.ceil(def.base * Math.pow(def.growth, level));
}

export function isUnlocked(S, b) {
  const u = BUILDINGS[b].unlock || {};
  if (u.thaw && S.thaw < u.thaw) return false;
  if (u.lifetime && S.stats.lifetime < u.lifetime) return false;
  return true;
}

export function unlockText(b) {
  const u = BUILDINGS[b].unlock || {};
  if (u.thaw) return `Unlocks at Thaw ${u.thaw}`;
  if (u.lifetime) return `Unlocks after earning ${u.lifetime} cinders`;
  return '';
}

export function hireCost(S, b, k = 0) {
  const h = BUILDINGS[b].hire;
  return Math.ceil(h.base * Math.pow(h.growth, S.b[b].count + k));
}

export function hireCostN(S, b, n) {
  let c = 0;
  for (let i = 0; i < n; i++) c += hireCost(S, b, i);
  return c;
}

export function maxHires(S, b) {
  const nubs = idleNubs(S);
  let c = 0;
  let n = 0;
  while (n < nubs) {
    const next = hireCost(S, b, n);
    if (c + next > S.cinders) break;
    c += next;
    n++;
  }
  return n;
}

export function burrowCost(S, k = 0) {
  return Math.ceil(BURROW_COST.base * Math.pow(BURROW_COST.growth, S.burrows - START_BURROWS + k));
}

export function burrowCostN(S, n) {
  let c = 0;
  for (let i = 0; i < n; i++) c += burrowCost(S, i);
  return c;
}

/** How many Burrows the hillside fits (fewer in the Hamlet challenge). */
export function burrowCap(S) {
  return S.challenge === 'hamlet' ? HAMLET_BURROWS : MAX_BURROWS;
}

export function maxBurrows(S) {
  let c = 0;
  let n = 0;
  while (S.burrows + n < burrowCap(S)) {
    const next = burrowCost(S, n);
    if (c + next > S.cinders) break;
    c += next;
    n++;
  }
  return n;
}

function spend(S, amount) {
  S.cinders -= amount;
  if (S.cinders < 0) S.cinders = 0; // float safety; checks guarantee amount <= cinders
  S.stats.spent += amount;
  S.stats.purchases++;
  S.stats.lastPurchaseAt = S.stats.playTime;
  S._dirty = true;
}

export function checkBuild(S, b) {
  const B = S.b[b];
  if (!BUILDINGS[b]) return fail('Unknown building');
  if (B.built) return fail('Already built');
  if (!isUnlocked(S, b)) return fail(unlockText(b), LOCKED);
  const cost = BUILDINGS[b].buildCost;
  if (S.cinders < cost) return fail('Not enough cinders', FUNDS);
  return OK;
}

export function build(S, b) {
  const r = checkBuild(S, b);
  if (!r.ok) return r;
  spend(S, BUILDINGS[b].buildCost);
  S.b[b].built = true;
  S.events.push({ type: 'build', b });
  return OK;
}

export function checkHire(S, b, n = 1) {
  const def = BUILDINGS[b];
  if (!def || !def.hire) return fail('Nothing to hire');
  if (!S.b[b].built) return fail('Not built');
  if (n < 1) return fail('Nothing to hire');
  if (idleNubs(S) < n) return fail(n === 1 ? 'Need an idle Nub — build a Burrow' : `Need ${n} idle Nubs`);
  if (S.cinders < hireCostN(S, b, n)) return fail('Not enough cinders', FUNDS);
  return OK;
}

export function hire(S, b, n = 1) {
  const r = checkHire(S, b, n);
  if (!r.ok) return r;
  spend(S, hireCostN(S, b, n));
  S.b[b].count += n;
  for (let i = 0; i < n; i++) spawnUnit(S, b);
  S.events.push({ type: 'hire', b, n });
  return OK;
}

export function checkUpgrade(S, b, id) {
  const def = upgradeDef(b, id);
  if (!def) return fail('Unknown upgrade');
  if (!S.b[b].built) return fail('Not built');
  const level = S.b[b].up[id] || 0;
  const max = upgradeMax(S, def);
  if (def.req && S.thaw < def.req) return fail(`Needs Thaw ${def.req}`, LOCKED);
  if (level >= max) {
    if ((def.maxAbs ?? Infinity) <= level || S.thaw >= MAX_THAW || def.max[1] === 0) return fail('Max level', MAX);
    return fail('Max level (next Thaw raises it)', MAX, { rises: true });
  }
  if (S.cinders < upgradeCost(def, level)) return fail('Not enough cinders', FUNDS);
  return OK;
}

/** Total cost of the next n levels (same per-level costs as buying them one by one). */
export function upgradeCostN(def, level, n) {
  let c = 0;
  for (let i = 0; i < n; i++) c += upgradeCost(def, level + i);
  return c;
}

/** Levels still available below the current cap. */
export function upgradeRemaining(S, b, id) {
  const def = upgradeDef(b, id);
  if (!def) return 0;
  return Math.max(0, upgradeMax(S, def) - (S.b[b].up[id] || 0));
}

/** How many levels can be bought right now (cap and cinders). */
export function maxUpgrades(S, b, id) {
  const def = upgradeDef(b, id);
  if (!def || !S.b[b].built) return 0;
  const lv = S.b[b].up[id] || 0;
  const room = upgradeRemaining(S, b, id);
  let c = 0;
  let n = 0;
  while (n < room) {
    const next = upgradeCost(def, lv + n);
    if (c + next > S.cinders) break;
    c += next;
    n++;
  }
  return n;
}

export function checkUpgradeN(S, b, id, n = 1) {
  const r = checkUpgrade(S, b, id);
  if (n <= 1 || (!r.ok && r.code !== FUNDS)) return r;
  if (n > upgradeRemaining(S, b, id)) return fail('Not that many levels left');
  const def = upgradeDef(b, id);
  if (S.cinders < upgradeCostN(def, S.b[b].up[id] || 0, n)) return fail('Not enough cinders', FUNDS);
  return OK;
}

/** Buy n levels at once. Same total as n single purchases; nothing changes on failure. */
export function buyUpgradeN(S, b, id, n = 1) {
  const r = checkUpgradeN(S, b, id, n);
  if (!r.ok) return r;
  const def = upgradeDef(b, id);
  const level = S.b[b].up[id] || 0;
  spend(S, upgradeCostN(def, level, n)); // one purchase, like hiring ×n
  S.b[b].up[id] = level + n;
  S.events.push({ type: 'upgrade', b, id, n });
  return OK;
}

export function buyUpgrade(S, b, id) {
  const r = checkUpgrade(S, b, id);
  if (!r.ok) return r;
  const def = upgradeDef(b, id);
  const level = S.b[b].up[id] || 0;
  spend(S, upgradeCost(def, level));
  S.b[b].up[id] = level + 1;
  S.events.push({ type: 'upgrade', b, id });
  return OK;
}

export function checkBurrow(S, n = 1) {
  if (n < 1) return fail('Nothing to build');
  if (S.burrows + n > burrowCap(S)) return fail('The hillside is full');
  if (S.cinders < burrowCostN(S, n)) return fail('Not enough cinders', FUNDS);
  return OK;
}

export function buildBurrow(S, n = 1) {
  const r = checkBurrow(S, n);
  if (!r.ok) return r;
  spend(S, burrowCostN(S, n));
  S.burrows += n;
  S.events.push({ type: 'burrow', n: n * NUBS_PER_BURROW });
  return OK;
}

export function hearthDef(id) {
  return HEARTH.find((h) => h.id === id);
}

export function checkHearth(S, id) {
  const def = hearthDef(id);
  if (!def) return fail('Unknown');
  if (S.thaw < 1) return fail('Unlocks at Thaw 1', LOCKED);
  if (S.hearth[id]) return fail('Owned', MAX);
  if (S.challenge === 'frozen') return fail('Frozen Hearth: no Hearth upgrades this winter');
  if (def.req && S.thaw < def.req) return fail(`Unlocks at Thaw ${def.req}`, LOCKED);
  if (S.heartcoals < def.cost) return fail('Not enough Heartcoals', FUNDS);
  return OK;
}

export function buyHearth(S, id) {
  const r = checkHearth(S, id);
  if (!r.ok) return r;
  S.heartcoals -= hearthDef(id).cost;
  S.hearth[id] = true;
  if (!S.meta.hearthMemory.includes(id)) S.meta.hearthMemory.push(id);
  S._dirty = true;
  S.events.push({ type: 'hearth', id });
  return OK;
}

export function respecHearth(S) {
  let refund = 0;
  for (const id of Object.keys(S.hearth)) {
    if (S.hearth[id]) refund += hearthDef(id)?.cost ?? 0;
  }
  if (refund === 0) return fail('Nothing to refund');
  S.hearth = {};
  S.heartcoals += refund;
  S.meta.hearthMemory = [];
  S._dirty = true;
  S.events.push({ type: 'respec' });
  return OK;
}

/** Foreman's Whistle: the share of every delivery sent to the fire as Warmth (0..STOKE_MAX). */
export function setStoke(S, frac) {
  if (!(S.b.haul.up.foreman > 0)) return fail("Requires Foreman's Whistle", LOCKED);
  if (!Number.isFinite(frac)) return fail('Invalid');
  S.stoke = Math.max(0, Math.min(STOKE_MAX, frac));
  S._dirty = true;
  return OK;
}

export function checkSunspire(S) {
  if (S.ended) return fail('Already built');
  if (S.thaw < MAX_THAW) return fail(`Requires Thaw ${MAX_THAW}`, LOCKED);
  if (S.cinders < SUNSPIRE_COST) return fail('Not enough cinders', FUNDS);
  return OK;
}

export function buildSunspire(S) {
  const r = checkSunspire(S);
  if (!r.ok) return r;
  spend(S, SUNSPIRE_COST);
  S.ended = { playTime: S.stats.playTime, simTime: S.time };
  if (!S.meta.finishedAt) S.meta.finishedAt = Math.max(1, S.stats.playTime); // 0 means "not finished"
  S.events.push({ type: 'finale' });
  return OK;
}

// ---------------------------------------------------------------- constellation (permanent perks)
export function perkDef(id) {
  return PERKS.find((p) => p.id === id);
}

export function perkCost(def, level) {
  return Math.ceil(def.cost[0] * Math.pow(def.cost[1], level));
}

export function perkVisible(S, def) {
  return !def.req || S.meta.bestThaw >= (def.req.best || 0);
}

export function checkPerk(S, id) {
  const def = perkDef(id);
  if (!def) return fail('Unknown');
  const lv = S.meta.perks[id] || 0;
  if (lv >= def.max) return fail('Max level', MAX);
  if (!perkVisible(S, def)) return fail(`Reach Thaw ${def.req.best} first`, LOCKED);
  if (S.meta.starlight < perkCost(def, lv)) return fail('Not enough Starlight', FUNDS);
  return OK;
}

export function buyPerk(S, id) {
  const r = checkPerk(S, id);
  if (!r.ok) return r;
  const def = perkDef(id);
  const lv = S.meta.perks[id] || 0;
  S.meta.starlight -= perkCost(def, lv);
  S.meta.perks[id] = lv + 1;
  S._dirty = true;
  S.events.push({ type: 'perk', id });
  return OK;
}

export function setAuto(S, key, b, on) {
  const a = S.meta.auto;
  if (key === 'hire' || key === 'up') {
    if (!BUILDINGS[b]) return fail('Unknown building');
    if (on) delete a[key][b];
    else a[key][b] = false;
  } else if (key in a) {
    a[key] = !!on;
  } else return fail('Unknown');
  return OK;
}

export function autoOn(S, key, b) {
  return b ? S.meta.auto[key][b] !== false : !!S.meta.auto[key];
}

// ---------------------------------------------------------------- rekindle (prestige)
export function rekindleGain(S) {
  return starlightFor(S.thaw);
}

export function checkRekindle(S) {
  // Allowed after the Sunspire too: the warm valley can always start a new winter.
  if (S.thaw < REKINDLE_MIN_THAW) return fail(`Reach Thaw ${REKINDLE_MIN_THAW} to Rekindle`, LOCKED);
  return OK;
}

/**
 * Resets the run (cinders, units, burrows, upgrades, buildings, thaw, heap, Hearth) and
 * grants Starlight. Meta-progression, global stats, settings and hints are kept.
 * Mutates S in place so UI references stay valid.
 */
export function rekindle(S) {
  const r = checkRekindle(S);
  if (!r.ok) return r;
  return newWinter(S, rekindleGain(S), null);
}

/** Challenges open once the game has been finished. */
export function checkChallenge(S, id) {
  if (!CHALLENGES.some((c) => c.id === id)) return fail('Unknown challenge');
  if (!S.meta.finishedAt) return fail('Build the Sunspire first', LOCKED);
  return OK;
}

/** Start a challenge winter: like a Rekindle (Starlight for the current Thaw if it is 3+). */
export function startChallenge(S, id) {
  const r = checkChallenge(S, id);
  if (!r.ok) return r;
  return newWinter(S, checkRekindle(S).ok ? rekindleGain(S) : 0, id);
}

function newWinter(S, gain, challenge) {
  const meta = S.meta;
  // Heartcoal Pouch: some unspent Heartcoals come along (not into Bare Hands, where perks sleep).
  const carry = challenge === 'bare' ? 0 : Math.min(S.heartcoals, 2 * (meta.perks.pouch || 0));
  meta.starlight += gain;
  meta.starlightEarned += gain;
  meta.runs += 1;
  meta.rekindles.push(S.stats.playTime);
  meta.history.push({ thaw: S.thaw, sec: Math.max(0, S.stats.playTime - S.runStart), gain });
  if (meta.history.length > 200) meta.history.shift();
  const keep = {
    meta, stats: S.stats, settings: S.settings, hints: S.hints, seed: S.seed, rng: S.rng,
    time: S.time, savedAt: S.savedAt, rate: { t: 0, win: 0, winW: 0, cps: 0, wps: 0, n: 0 },
  };
  const builtBefore = {};
  for (const b of Object.keys(S.b)) builtBefore[b] = S.b[b].built;

  const fresh = createState(S.seed);
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, fresh, keep);
  S.runStart = S.stats.playTime;
  S.challenge = challenge;
  applyRunStartPerks(S, builtBefore);
  S.burrows = Math.min(S.burrows, burrowCap(S));
  S.heartcoals += carry;
  S.heartcoalsEarned += carry;
  initTransient(S);
  S.events.push({ type: 'rekindle', gain, challenge });
  return { ok: true, gain };
}

function applyRunStartPerks(S, builtBefore) {
  const P = activePerks(S);
  S.burrows += 5 * (P.startnubs || 0);
  if (P.keepbuild) {
    for (const b of Object.keys(S.b)) if (builtBefore[b]) S.b[b].built = true;
  }
  const head = Math.min(P.headstart || 0, MAX_THAW - 1);
  S.thaw = head;
  S.heartcoals = head + (P.heart || 0);
  S.heartcoalsEarned = S.heartcoals;
  if (P.whistle) S.b.haul.up.foreman = 1;
  if (P.tools) {
    for (const b of Object.keys(BUILDINGS)) {
      const first = BUILDINGS[b].upgrades[0];
      if (first && first.id !== 'foreman') S.b[b].up[first.id] = Math.max(S.b[b].up[first.id] || 0, P.tools);
    }
  }
  if (head > 0) {
    // Buildings unlocked by the skipped thaws are free to build as usual.
  }
  S._dirty = true;
}

// ---------------------------------------------------------------- undo (player purchases)
// The UI marks the state just before a purchase, takes the difference just after, and can
// reverse exactly that difference within a few seconds. Anything automation did meanwhile is
// left alone, because only the recorded changes are reversed.

/** The parts of the state a purchase can change. */
export function purchaseMark(S) {
  const b = {};
  for (const k of Object.keys(S.b)) b[k] = { built: S.b[k].built, count: S.b[k].count, up: { ...S.b[k].up } };
  return {
    cinders: S.cinders, heartcoals: S.heartcoals, starlight: S.meta.starlight, burrows: S.burrows,
    nextId: S._nextId, b, hearth: { ...S.hearth }, perks: { ...S.meta.perks }, purchases: S.stats.purchases,
  };
}

/** What one purchase changed, relative to its mark. */
export function purchaseDelta(m, S) {
  const d = {
    cinders: Math.max(0, m.cinders - S.cinders), coals: Math.max(0, m.heartcoals - S.heartcoals),
    starlight: Math.max(0, m.starlight - S.meta.starlight), burrows: S.burrows - m.burrows,
    purchases: S.stats.purchases - m.purchases, b: {}, hearth: [], perks: {},
    units: S.units.filter((u) => u.id >= m.nextId).map((u) => u.id),
  };
  for (const k of Object.keys(S.b)) {
    const a = m.b[k];
    const z = S.b[k];
    const up = {};
    for (const id of Object.keys(z.up)) if ((z.up[id] || 0) !== (a.up[id] || 0)) up[id] = (z.up[id] || 0) - (a.up[id] || 0);
    if (z.count !== a.count || z.built !== a.built || Object.keys(up).length) d.b[k] = { built: z.built && !a.built, count: z.count - a.count, up };
  }
  for (const id of Object.keys(S.hearth)) if (S.hearth[id] && !m.hearth[id]) d.hearth.push(id);
  for (const id of Object.keys(S.meta.perks)) if ((S.meta.perks[id] || 0) !== (m.perks[id] || 0)) d.perks[id] = (S.meta.perks[id] || 0) - (m.perks[id] || 0);
  return d;
}

/** Combine two deltas (a burst of purchases undoes as one). */
export function mergeDelta(a, z) {
  const d = {
    cinders: a.cinders + z.cinders, coals: a.coals + z.coals, starlight: a.starlight + z.starlight,
    burrows: a.burrows + z.burrows, purchases: a.purchases + z.purchases, b: {}, hearth: [...a.hearth, ...z.hearth],
    perks: { ...a.perks }, units: [...a.units, ...z.units],
  };
  for (const k of new Set([...Object.keys(a.b), ...Object.keys(z.b)])) {
    const x = a.b[k] || { built: false, count: 0, up: {} };
    const y = z.b[k] || { built: false, count: 0, up: {} };
    const up = { ...x.up };
    for (const id of Object.keys(y.up)) up[id] = (up[id] || 0) + y.up[id];
    d.b[k] = { built: x.built || y.built, count: x.count + y.count, up };
  }
  for (const id of Object.keys(z.perks)) d.perks[id] = (d.perks[id] || 0) + z.perks[id];
  return d;
}

/** Can this delta still be reversed? (Burrows can't go if the Nubs living there are at work.) */
export function checkUndo(S, d) {
  const usedAfter = UNIT_TYPES.reduce((n, b) => n + S.b[b].count - (d.b[b]?.count || 0), 0);
  if ((S.burrows - d.burrows) * NUBS_PER_BURROW < usedAfter) return fail('Those Burrows are in use now');
  for (const [b, x] of Object.entries(d.b)) {
    if (S.b[b].count < x.count) return fail('Those Nubs are gone');
    for (const [id, n] of Object.entries(x.up)) if ((S.b[b].up[id] || 0) < n) return fail('Already changed');
  }
  return OK;
}

/** Reverse a recorded purchase: refunds and removes exactly what it added. */
export function undoPurchase(S, d) {
  const r = checkUndo(S, d);
  if (!r.ok) return r;
  S.cinders += d.cinders;
  S.stats.spent = Math.max(0, S.stats.spent - d.cinders);
  S.stats.purchases = Math.max(0, S.stats.purchases - d.purchases);
  S.heartcoals += d.coals;
  S.meta.starlight += d.starlight;
  S.burrows -= d.burrows;
  for (const id of d.units) {
    const u = S.units.find((x) => x.id === id);
    if (u) removeUnit(S, u);
  }
  for (const [b, x] of Object.entries(d.b)) {
    S.b[b].count -= x.count;
    for (const [id, n] of Object.entries(x.up)) {
      const lv = (S.b[b].up[id] || 0) - n;
      if (lv > 0) S.b[b].up[id] = lv;
      else delete S.b[b].up[id];
    }
    if (x.built && S.b[b].count === 0) S.b[b].built = false;
  }
  for (const id of d.hearth) {
    delete S.hearth[id];
    S.meta.hearthMemory = S.meta.hearthMemory.filter((h) => h !== id);
  }
  for (const [id, n] of Object.entries(d.perks)) {
    const lv = (S.meta.perks[id] || 0) - n;
    if (lv > 0) S.meta.perks[id] = lv;
    else delete S.meta.perks[id];
  }
  S._dirty = true;
  S.events.push({ type: 'undo' });
  return OK;
}

/** Hearth Keeper: re-buy remembered Hearth upgrades in order while Heartcoals allow. */
export function autoHearth(S) {
  if (!activePerks(S).autohearth || !S.meta.auto.hearth) return;
  for (const id of S.meta.hearthMemory) {
    if (!S.hearth[id] && checkHearth(S, id).ok) buyHearth(S, id);
  }
}

export { UNIT_TYPES };
