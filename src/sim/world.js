// The physical simulation. Pure: no DOM, no wall clock, no Math.random.
import {
  BUILDINGS, UNIT, UNIT_TYPES, GROUND, EMBER_X, EMBER_Y, EMBER_R, HEAP_X0, HEAP_X1, COL_W, NCOLS,
  HEAP_MAX_H, HOARD_X, GRAVITY, MAX_SPARKS, MAX_THAW, CHILL_DECAY, HEAT_YIELD, CRACK_MIN_HEAT,
  CRACK_HEAT_COST, CRACK_MULT, SUNMOTE, BUFFS, OFFLINE_MIN_SEC, OFFLINE_MAX_SEC, POKE_HEAT, LONG_WINTER_MULT,
  VALLEY, VALLEY_EVENTS,
  thawThreshold,
} from '../config.js';
import { rand, randRange, randInt } from './rng.js';
import { getStats, buffDuration } from './stats.js';

const TAU = Math.PI * 2;
const MAX_EVENTS = 3000;
const POKES_PER_TICK = 2;

// The heap is a mound: each column's capacity (and max height) follows this profile,
// peaking a third of the way from the Ember. COL_SHARE sums to 1.
export const HEAP_PROFILE = new Float64Array(NCOLS);
export const COL_SHARE = new Float64Array(NCOLS);
{
  const c0 = NCOLS * 0.32;
  let sum = 0;
  for (let c = 0; c < NCOLS; c++) {
    const span = c < c0 ? c0 : NCOLS - c0;
    const d = (c + 0.5 - c0) / span;
    HEAP_PROFILE[c] = 0.3 + 0.7 * Math.max(0, 1 - d * d);
    sum += HEAP_PROFILE[c];
  }
  for (let c = 0; c < NCOLS; c++) COL_SHARE[c] = HEAP_PROFILE[c] / sum;
}

// ---------------------------------------------------------------- geometry helpers
export function colX(c) {
  return HEAP_X0 + c * COL_W + COL_W / 2;
}

export function colAt(x) {
  return Math.floor((x - HEAP_X0) / COL_W);
}

export function surfaceY(S, x) {
  const c = colAt(x);
  if (c < 0 || c >= NCOLS) return GROUND;
  return GROUND - S.heights[c];
}

export function heapFill(S) {
  const cap = getStats(S).heapCap;
  return cap > 0 ? Math.min(1, S.heapTotal / cap) : 0;
}

export function isOnEmber(x, y) {
  return Math.hypot(x - EMBER_X, y - EMBER_Y) <= EMBER_R + 6 && y <= GROUND + 4;
}

export function sparkPos(sp, out) {
  out.x = sp.x0 + sp.vx * sp.t;
  out.y = sp.y0 + sp.vy * sp.t + 0.5 * (sp.g ?? GRAVITY) * sp.t * sp.t;
  return out;
}

// ---------------------------------------------------------------- transient setup
export function initTransient(S) {
  S.units = [];
  S.sparks = [];
  S.balls = [];
  S.packets = [];
  S.events = [];
  S.reserved = new Float64Array(NCOLS);
  S.heights = new Float64Array(NCOLS);
  S.heapTotal = 0;
  S.lastPoke = -1;
  S.lastOverflow = -1e9;
  S._nextId = 1;
  S._dirty = true;
  S._stats = null;
  updateHeights(S, getStats(S));
  for (const b of UNIT_TYPES) {
    for (let i = 0; i < S.b[b].count; i++) spawnUnit(S, b, true);
  }
}

export function spawnUnit(S, b, scatter = false) {
  const bx = BUILDINGS[b].x;
  const u = {
    id: S._nextId++, type: b, x: bx, y: GROUND, vx: 0, vy: 0, s: 'walk', t: 0,
    carry: 0, res: 0, tc: -1, face: -1, ph: rand(S) * TAU, tx: bx, hit: false, anim: 0, walk: 0,
  };
  switch (b) {
    case 'bonk':
      u.tx = EMBER_X + EMBER_R + 10 + rand(S) * 16;
      if (scatter) u.x = u.tx + rand(S) * 40;
      break;
    case 'haul':
      u.s = 'idle';
      u.x = HOARD_X + randRange(S, -6, 30);
      u.t = rand(S) * 0.5;
      break;
    case 'sling':
      u.tx = 150 + rand(S) * 110;
      u.t = rand(S) * UNIT.sling.interval;
      if (scatter) u.x = u.tx;
      break;
    case 'bellows':
      u.tx = 6 + rand(S) * 36;
      if (scatter) u.x = u.tx;
      break;
    case 'kite':
      u.s = 'wait';
      u.y = GROUND - 40 - rand(S) * 20;
      u.t = rand(S) * 0.5;
      break;
    case 'dig':
      u.s = 'dig';
      u.tc = randInt(S, NCOLS);
      u.x = scatter ? colX(u.tc) : bx;
      u.y = GROUND + 9;
      u.buf = 0;
      u.t = rand(S);
      break;
    case 'boulder':
      u.tx = HEAP_X1 + 4 + rand(S) * 10;
      u.br = 0;
      if (scatter) u.x = u.tx;
      break;
    case 'wisp':
      u.s = 'orbit';
      u.r = 40 + rand(S) * 90;
      u.a = rand(S) * TAU;
      u.w = (0.35 + rand(S) * 0.4) * (rand(S) < 0.5 ? -1 : 1);
      u.cy = 200 + rand(S) * 40;
      u.t = rand(S);
      u.x = 250 + Math.cos(u.a) * u.r;
      u.y = u.cy + Math.sin(u.a) * u.r * 0.35;
      break;
  }
  u.px = u.x;
  u.py = u.y;
  S.units.push(u);
  return u;
}

// ---------------------------------------------------------------- core step
export function step(S, dt) {
  if (!(dt > 0)) return;
  const st = getStats(S);
  S.time += dt;
  S.stats.playTime += dt;

  updateBuffs(S, dt);
  const st2 = S._dirty ? getStats(S) : st;

  S.heat += st2.heatGain * dt;
  S.heat -= S.heat * st2.heatDecay * dt;
  S.heat = Math.max(0, Math.min(100, S.heat));
  S.chill = Math.max(0, Math.min(st2.maxChill, S.chill - CHILL_DECAY * dt));

  updateHeights(S, st2);
  for (let i = 0; i < S.units.length; i++) updateUnit(S, st2, S.units[i], dt);
  updateSparks(S, st2, dt);
  updateBalls(S, st2, dt);
  updatePackets(S, st2, dt);
  updateHeap(S, st2, dt);
  updateSunmote(S, st2, dt);
  updateValley(S, st2, dt);
  updateRates(S, dt);
  checkThaw(S);

  if (S.events.length > MAX_EVENTS) S.events.splice(0, S.events.length - MAX_EVENTS / 2);
}

function updateHeights(S, st) {
  let total = 0;
  for (let c = 0; c < NCOLS; c++) {
    const v = S.heap[c];
    total += v;
    const cap = st.heapCap * COL_SHARE[c];
    const maxH = HEAP_MAX_H * HEAP_PROFILE[c];
    S.heights[c] = cap > 0 ? Math.min(maxH, (v / cap) * maxH) : 0;
  }
  S.heapTotal = total;
}

function updateBuffs(S, dt) {
  for (let i = S.buffs.length - 1; i >= 0; i--) {
    S.buffs[i].t -= dt;
    if (S.buffs[i].t <= 0) {
      S.buffs.splice(i, 1);
      S._dirty = true;
    }
  }
}

// ---------------------------------------------------------------- damage & sparks
export function strike(S, st, dmg, x, y, src) {
  if (!(dmg > 0)) return;
  const pieces = dmg * (1 + (S.heat / 100) * HEAT_YIELD) * st.yieldMult;
  S.acc.spawned += pieces;
  S.stats.damage += dmg;
  spawnSparks(S, pieces, x, y);
  S.events.push({ type: 'hit', src, x, y, dmg });
}

function spawnSparks(S, pieces, x, y) {
  let n = Math.max(1, Math.min(6, Math.round(Math.sqrt(pieces))));
  const room = MAX_SPARKS - S.sparks.length;
  if (room <= 0) {
    // At the cap: fold the pieces into an existing spark (still conserved, still lands).
    S.sparks[randInt(S, S.sparks.length)].amt += pieces;
    return;
  }
  if (n > room) n = room;
  const amt = pieces / n;
  const span = HEAP_X1 - HEAP_X0 - 2;
  for (let i = 0; i < n; i++) {
    const tx = HEAP_X0 + 1 + span * Math.pow(rand(S), 1.5);
    const c = colAt(tx);
    const ty = GROUND - S.heights[c];
    const sx = x + randRange(S, -2, 2);
    const sy = y + randRange(S, -2, 2);
    const dur = 0.45 + (0.75 * (tx - sx)) / (HEAP_X1 - EMBER_X) + rand(S) * 0.25;
    S.sparks.push({
      x0: sx, y0: sy, vx: (tx - sx) / dur, vy: (ty - sy) / dur - 0.5 * GRAVITY * dur,
      t: 0, dur, tx, amt,
    });
  }
}

function spawnFall(S, x, y, amt) {
  if (!(amt > 0)) return;
  const vx = randRange(S, -12, 12);
  const g = GRAVITY * 0.6;
  const ty = surfaceY(S, x);
  const dur = Math.sqrt((2 * Math.max(1, ty - y)) / g);
  if (S.sparks.length >= MAX_SPARKS) {
    // fall straight onto the heap / ground immediately
    landPieces(S, getStats(S), colAt(x), amt);
    return;
  }
  S.sparks.push({ x0: x, y0: y, vx, vy: 0, g, t: 0, dur, tx: x + vx * dur, amt, fall: true });
}

function updateSparks(S, st, dt) {
  const arr = S.sparks;
  for (let i = arr.length - 1; i >= 0; i--) {
    const sp = arr[i];
    sp.t += dt;
    if (sp.t >= sp.dur) {
      landPieces(S, st, colAt(sp.tx), sp.amt);
      arr[i] = arr[arr.length - 1];
      arr.pop();
    }
  }
}

function landPieces(S, st, c, amt) {
  if (c < 0 || c >= NCOLS) {
    S.acc.lost += amt;
    return;
  }
  let rem = amt;
  for (let d = 0; d <= 4 && rem > 0; d++) {
    for (let side = 0; side < (d === 0 ? 1 : 2) && rem > 0; side++) {
      const cc = side === 0 ? c + d : c - d;
      if (cc < 0 || cc >= NCOLS) continue;
      const space = st.heapCap * COL_SHARE[cc] - S.heap[cc];
      if (space > 0) {
        const add = space < rem ? space : rem;
        S.heap[cc] += add;
        rem -= add;
      }
    }
  }
  // Still no room nearby: the cinders roll down the slope to the nearest free spot
  // (away from the Ember first). They are only lost when the whole heap is full.
  for (let cc = c + 5; cc < NCOLS && rem > 0; cc++) {
    const space = st.heapCap * COL_SHARE[cc] - S.heap[cc];
    if (space > 0) {
      const add = space < rem ? space : rem;
      S.heap[cc] += add;
      rem -= add;
    }
  }
  for (let cc = c - 5; cc >= 0 && rem > 0; cc--) {
    const space = st.heapCap * COL_SHARE[cc] - S.heap[cc];
    if (space > 0) {
      const add = space < rem ? space : rem;
      S.heap[cc] += add;
      rem -= add;
    }
  }
  if (rem > 0) {
    // Spilled: lost as cinders, but a little of it still warms the ground (more with Ashfall).
    S.acc.lost += rem;
    addWarmth(S, st, rem * st.spillWarmth);
    if (S.time - S.lastOverflow > 0.25) S.events.push({ type: 'smoke', x: colX(c) });
    S.lastOverflow = S.time;
  }
}

function burnInto(S, st, pieces) {
  S.acc.burned += pieces;
  addWarmth(S, st, pieces);
}

function addWarmth(S, st, pieces) {
  if (S.thaw < MAX_THAW && pieces > 0) {
    const w = pieces * st.warmthMult;
    S.warmth += w;
    S.rate.winW += w;
  }
}

function updateHeap(S, st, dt) {
  const heap = S.heap;
  const k = Math.min(1, 4 * dt);
  // Angle of repose, in fill-fraction terms so a full heap keeps its mound shape.
  for (let c = 0; c < NCOLS - 1; c++) {
    const capA = st.heapCap * COL_SHARE[c];
    const capB = st.heapCap * COL_SHARE[c + 1];
    if (capA <= 0 || capB <= 0) continue;
    const diff = heap[c] / capA - heap[c + 1] / capB;
    if (Math.abs(diff) > 0.12) {
      const ex = (Math.abs(diff) - 0.12) * 0.5 * k;
      if (diff > 0) {
        const m = Math.min(heap[c], ex * capA);
        heap[c] -= m;
        heap[c + 1] += m;
      } else {
        const m = Math.min(heap[c + 1], ex * capB);
        heap[c + 1] -= m;
        heap[c] += m;
      }
    }
  }
  const br = st.burnRate * (1 + S.heat / 100) * dt;
  let burned = 0;
  for (let c = 0; c < NCOLS; c++) {
    const b = heap[c] * br;
    heap[c] -= b;
    burned += b;
  }
  burnInto(S, st, burned);
}

function takeFrom(S, c, amount, radius) {
  let got = 0;
  for (let d = 0; d <= radius && got < amount; d++) {
    for (let side = 0; side < (d === 0 ? 1 : 2) && got < amount; side++) {
      const cc = side === 0 ? c - d : c + d;
      if (cc < 0 || cc >= NCOLS) continue;
      const v = S.heap[cc];
      if (v <= 0) continue;
      const t = Math.min(v, amount - got);
      S.heap[cc] = v - t;
      got += t;
    }
  }
  return got;
}

function reserve(S, u, c, amount) {
  u.tc = c;
  u.res = amount;
  S.reserved[c] += amount;
}

/** Take a unit out of the valley (Undo of a hire). Whatever it carried is booked as lost. */
export function removeUnit(S, u) {
  const i = S.units.indexOf(u);
  if (i < 0) return;
  release(S, u);
  S.acc.lost += (u.carry || 0) + (u.buf || 0);
  S.units.splice(i, 1);
}

function release(S, u) {
  if (u.tc >= 0 && u.res > 0) {
    S.reserved[u.tc] = Math.max(0, S.reserved[u.tc] - u.res);
  }
  u.res = 0;
}

function pickNearCol(S, cap, heapCap) {
  // Haulers scoop a 5-column window (±2), so judge windows, not single columns: take the
  // nearest (rightmost) window holding a worthwhile load, else the richest window.
  let best = -1;
  let bestV = 0.3;
  for (let c = NCOLS - 1; c >= 0; c--) {
    let sum = 0;
    let capSum = 0;
    for (let d = -2; d <= 2; d++) {
      const cc = c + d;
      if (cc < 0 || cc >= NCOLS) continue;
      sum += Math.max(0, S.heap[cc] - S.reserved[cc]);
      capSum += heapCap * COL_SHARE[cc];
    }
    const need = Math.min(cap * 0.5, capSum * 0.25);
    if (sum >= need && sum > 0.3) return { c, a: Math.min(cap, sum) };
    if (sum > bestV) {
      bestV = sum;
      best = c;
    }
  }
  return best >= 0 ? { c: best, a: Math.min(cap, bestV) } : null;
}

function pickTallCol(S, cap) {
  let best = -1;
  let bestV = 0.5;
  for (let c = 0; c < NCOLS; c++) {
    const avail = S.heap[c] - S.reserved[c];
    if (avail > bestV) {
      bestV = avail;
      best = c;
    }
  }
  return best >= 0 ? { c: best, a: Math.min(cap, bestV) } : null;
}

export function deposit(S, st, pieces, src, x, mult = 1) {
  if (!(pieces > 0)) return;
  // Foreman's Whistle: part of every delivery goes to the fire as Warmth instead of the bank.
  if (st.stoke > 0) {
    const fire = pieces * st.stoke;
    burnInto(S, st, fire);
    pieces -= fire;
  }
  const value = pieces * st.valuePerPiece * mult;
  S.cinders += value;
  S.stats.lifetime += value;
  S.acc.deposited += pieces;
  S.rate.win += value;
  S.events.push({ type: 'dep', src, amt: value, x });
}

// ---------------------------------------------------------------- units
// State handlers consume time and return any leftover, so a state change part-way through
// a tick does not waste the rest of it. This keeps results stable across timesteps.

/** Walks toward tx along the surface. Returns leftover seconds if it arrived, else -1. */
function walk(S, u, tx, speed, dt) {
  const d = tx - u.x;
  const sv = speed * dt;
  let left = -1;
  if (Math.abs(d) <= sv) {
    u.x = tx;
    u.walk += Math.abs(d);
    left = speed > 0 ? Math.max(0, dt - Math.abs(d) / speed) : 0;
  } else {
    u.x += Math.sign(d) * sv;
    u.face = Math.sign(d);
    u.walk += sv;
  }
  followSurface(S, u, dt);
  return left;
}

function followSurface(S, u, dt) {
  const sy = surfaceY(S, u.x);
  u.y += (sy - u.y) * Math.min(1, dt * 14);
}

/** Flies toward (tx, ty). Returns leftover seconds if it arrived, else -1. */
function flyTo(u, tx, ty, speed, dt) {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const d = Math.hypot(dx, dy);
  const sv = speed * dt;
  if (d <= sv) {
    u.x = tx;
    u.y = ty;
    return speed > 0 ? Math.max(0, dt - d / speed) : 0;
  }
  u.x += (dx / d) * sv;
  u.y += (dy / d) * sv;
  if (Math.abs(dx) > 0.5) u.face = Math.sign(dx);
  return -1;
}


function updateUnit(S, st, u, dt) {
  u.px = u.x;
  u.py = u.y;
  if (u.anim > 0) u.anim -= dt;
  let rem = dt;
  for (let i = 0; i < 6 && rem > 1e-9; i++) {
    switch (u.type) {
      case 'bonk': rem = bonker(S, st, u, rem); break;
      case 'haul': rem = hauler(S, st, u, rem); break;
      case 'kite': rem = kiter(S, st, u, rem); break;
      case 'boulder': rem = roller(S, st, u, rem); break;
      case 'sling': slinger(S, st, u, rem); rem = 0; break;
      case 'bellows': walk(S, u, u.tx, 30, rem); rem = 0; break;
      case 'dig': digger(S, st, u, rem); rem = 0; break;
      case 'wisp': wisp(S, st, u, rem); rem = 0; break;
      default: rem = 0;
    }
  }
}

function bonker(S, st, u, dt) {
  const spd = st.bonkSpeed;
  switch (u.s) {
    case 'walk': {
      const left = walk(S, u, u.tx, spd, dt);
      if (left < 0) return 0;
      u.s = 'wind';
      u.t = (UNIT.bonk.windup * UNIT.bonk.speed) / spd;
      u.face = -1;
      return left;
    }
    case 'wind': {
      followSurface(S, u, dt);
      if (u.t > dt) {
        u.t -= dt;
        return 0;
      }
      const left = dt - u.t;
      // Aim a ballistic arc at the nearest point of the Ember's upper-right face so a
      // hop always connects, however tall the heap under the Bonker is.
      let th = Math.atan2(u.y - EMBER_Y, u.x - EMBER_X);
      th = Math.max(-1.45, Math.min(-0.12, th)) + randRange(S, -0.08, 0.08);
      u.hx = EMBER_X + Math.cos(th) * (EMBER_R + 2);
      u.hy = EMBER_Y + Math.sin(th) * (EMBER_R + 2);
      u.dur = 0.3 * Math.sqrt(UNIT.bonk.speed / spd);
      u.ax = u.x;
      u.ay = u.y;
      u.vx = (u.hx - u.x) / u.dur;
      u.vy = (u.hy - u.y) / u.dur - 0.5 * GRAVITY * u.dur;
      u.s = 'leap';
      u.t = 0;
      return left;
    }
    case 'leap': {
      const stepT = Math.min(dt, u.dur - u.t);
      u.t += stepT;
      u.x = u.ax + u.vx * u.t;
      u.y = u.ay + u.vy * u.t + 0.5 * GRAVITY * u.t * u.t;
      if (u.t < u.dur - 1e-9) return 0;
      u.x = u.hx;
      u.y = u.hy;
      const dmg = st.bonkDmg * (1 + 0.08 * S.chill) * (st.molten && S.heat >= 50 ? 2 : 1);
      strike(S, st, dmg, u.x - 2, u.y, 'bonk');
      if (st.bonkDouble > 0 && rand(S) < st.bonkDouble) strike(S, st, dmg, u.x - 2, u.y - 3, 'bonk2');
      u.anim = 0.2;
      u.ax = u.x;
      u.ay = u.y;
      u.vx = 45 + rand(S) * 35;
      u.vy = -60 - rand(S) * 30;
      u.s = 'air';
      u.t = 0;
      return Math.max(0, dt - stepT);
    }
    case 'air': {
      u.t += dt;
      u.x = u.ax + u.vx * u.t;
      u.y = u.ay + u.vy * u.t + 0.5 * GRAVITY * u.t * u.t;
      const ex = u.x - EMBER_X;
      const ey = u.y - EMBER_Y;
      const dist = Math.hypot(ex, ey) || 1;
      if (dist < EMBER_R + 3) {
        u.x = EMBER_X + (ex / dist) * (EMBER_R + 3.5);
        u.y = EMBER_Y + (ey / dist) * (EMBER_R + 3.5);
      }
      const sy = surfaceY(S, u.x);
      const vyNow = u.vy + GRAVITY * u.t;
      if ((vyNow > 0 && u.y >= sy) || u.t > 3) {
        // exact landing time on this surface height, so leftover time carries on
        const disc = u.vy * u.vy + 2 * GRAVITY * (sy - u.ay);
        const tl = disc > 0 ? (-u.vy + Math.sqrt(disc)) / GRAVITY : u.t;
        const left = Math.max(0, Math.min(dt, u.t - tl));
        u.x = u.ax + u.vx * Math.min(u.t, tl);
        u.y = sy;
        u.s = 'walk';
        return left;
      }
      return 0;
    }
    default:
      u.s = 'walk';
      return 0;
  }
}

function hauler(S, st, u, dt) {
  switch (u.s) {
    case 'idle': {
      followSurface(S, u, dt);
      if (u.t > 0) {
        u.t -= dt;
        return 0;
      }
      const p = pickNearCol(S, st.haulCap, st.heapCap);
      if (!p) {
        u.t = 0.25 + rand(S) * 0.25;
        return 0;
      }
      reserve(S, u, p.c, p.a);
      u.s = 'go';
      u.tx = colX(p.c) + randRange(S, -1.5, 1.5);
      return dt;
    }
    case 'go': {
      const left = walk(S, u, u.tx, st.haulSpeed, dt);
      if (left < 0) return 0;
      u.s = 'scoop';
      u.t = UNIT.haul.scoop;
      return left;
    }
    case 'scoop': {
      followSurface(S, u, dt);
      if (u.t > dt) {
        u.t -= dt;
        return 0;
      }
      const left = dt - u.t;
      const c = u.tc;
      release(S, u);
      u.carry = takeFrom(S, c, st.haulCap, 2);
      u.s = 'back';
      u.tx = HOARD_X + randRange(S, -4, 4);
      return left;
    }
    case 'back': {
      const left = walk(S, u, u.tx, st.haulSpeed * st.sledMult, dt);
      if (left < 0) return 0;
      u.s = 'dep';
      u.t = UNIT.haul.deposit;
      return left;
    }
    case 'dep': {
      followSurface(S, u, dt);
      if (u.t > dt) {
        u.t -= dt;
        return 0;
      }
      const left = dt - u.t;
      deposit(S, st, u.carry, 'haul', u.x);
      u.carry = 0;
      u.s = 'idle';
      u.t = 0;
      return left;
    }
    default:
      u.s = 'idle';
      return 0;
  }
}

function slinger(S, st, u, dt) {
  if (u.s === 'walk') {
    if (walk(S, u, u.tx, 35, dt) >= 0) {
      u.s = 'throw';
      u.face = -1;
    }
    return;
  }
  followSurface(S, u, dt);
  u.t -= dt;
  for (let guard = 0; u.t <= 0 && guard < 4; guard++) {
    u.t += st.slingInterval * (0.85 + rand(S) * 0.3);
    u.anim = 0.25;
    for (let k = 0; k < st.slingCount; k++) {
      const th = randRange(S, -1.3, -0.25);
      const tx = EMBER_X + Math.cos(th) * EMBER_R;
      const ty = EMBER_Y + Math.sin(th) * EMBER_R;
      const x0 = u.x - 2;
      const y0 = u.y - 7;
      const dur = UNIT.sling.flight + Math.hypot(tx - x0, ty - y0) / 500 + k * 0.1;
      S.balls.push({
        kind: 'snow', x0, y0, vx: (tx - x0) / dur, vy: (ty - y0) / dur - 0.5 * GRAVITY * dur,
        t: 0, dur, dmg: st.slingDmg,
      });
    }
    S.events.push({ type: 'throw', x: u.x });
  }
  if (u.t <= 0) u.t = st.slingInterval;
}

function updateBalls(S, st, dt) {
  const arr = S.balls;
  for (let i = arr.length - 1; i >= 0; i--) {
    const b = arr[i];
    b.t += dt;
    if (b.t >= b.dur) {
      const x = b.x0 + b.vx * b.dur;
      const y = b.y0 + b.vy * b.dur + 0.5 * GRAVITY * b.dur * b.dur;
      strike(S, st, b.dmg, x, y, 'sling');
      S.chill = Math.min(st.maxChill, S.chill + st.chillPerHit);
      if (S.heat >= CRACK_MIN_HEAT) {
        const cd = b.dmg * S.heat * CRACK_MULT * st.crackMult;
        S.heat = Math.max(0, S.heat - CRACK_HEAT_COST);
        strike(S, st, cd, x, y, 'crack');
        S.events.push({ type: 'crack', x, y, dmg: cd });
        S.stats.cracks++;
      }
      arr[i] = arr[arr.length - 1];
      arr.pop();
    }
  }
}

function kiter(S, st, u, dt) {
  const bob = Math.sin(S.time * 3 + u.ph) * 4;
  switch (u.s) {
    case 'wait': {
      flyTo(u, BUILDINGS.kite.x - 10 + Math.sin(u.ph) * 12, GROUND - 50 + bob, st.kiteSpeed * 0.5, dt);
      if (u.t > 0) {
        u.t -= dt;
        return 0;
      }
      const p = pickTallCol(S, st.kiteCap);
      if (!p) {
        u.t = 0.4 + rand(S) * 0.3;
        return 0;
      }
      reserve(S, u, p.c, p.a);
      u.s = 'go';
      return 0;
    }
    case 'go': {
      const left = flyTo(u, colX(u.tc), GROUND - S.heights[u.tc] - 12, st.kiteSpeed, dt);
      if (left < 0) return 0;
      u.s = 'scoop';
      u.t = UNIT.kite.scoop;
      return left;
    }
    case 'scoop': {
      if (u.t > dt) {
        u.t -= dt;
        return 0;
      }
      const left = dt - u.t;
      const c = u.tc;
      release(S, u);
      u.carry = takeFrom(S, c, st.kiteCap, 3);
      u.spill = u.carry * st.kiteSpill;
      u.chunks = 4;
      u.sx = u.x;
      u.s = 'back';
      return left;
    }
    case 'back': {
      const left = flyTo(u, HOARD_X + 4, GROUND - 28 + bob, st.kiteSpeed, dt);
      const span = Math.max(1, HOARD_X + 4 - u.sx);
      const prog = (u.x - u.sx) / span;
      while (u.chunks > 0 && prog >= (5 - u.chunks) / 5) {
        const chunk = u.spill / u.chunks;
        u.spill -= chunk;
        u.chunks--;
        u.carry -= chunk;
        spawnFall(S, u.x, u.y + 3, chunk);
      }
      if (left < 0) return 0;
      deposit(S, st, u.carry, 'kite', u.x);
      u.carry = 0;
      u.s = 'wait';
      u.t = 0;
      return left;
    }
    default:
      u.s = 'wait';
      return 0;
  }
}

function digger(S, st, u, dt) {
  const tx = colX(u.tc);
  if (Math.abs(tx - u.x) > 0.5) {
    u.x += Math.sign(tx - u.x) * Math.min(Math.abs(tx - u.x), 30 * dt);
    u.face = Math.sign(tx - u.x) || u.face;
    u.digging = false;
  } else {
    const got = takeFrom(S, u.tc, st.digRate * dt, 3);
    u.buf += got;
    u.digging = got > 0;
  }
  u.t += dt;
  if (u.t >= 1.5) {
    u.t -= 1.5;
    if (u.buf > 0) {
      S.packets.push({ x: u.x, amt: u.buf });
      u.buf = 0;
    }
    // relocate if this spot is spent
    let local = 0;
    for (let d = -3; d <= 3; d++) {
      const cc = u.tc + d;
      if (cc >= 0 && cc < NCOLS) local += S.heap[cc];
    }
    if (local < st.digRate * 2 && S.heapTotal > st.digRate * 4) {
      const p = pickTallCol(S, 1);
      if (p) u.tc = Math.max(0, Math.min(NCOLS - 1, p.c + randInt(S, 7) - 3));
    }
  }
}

function updatePackets(S, st, dt) {
  const arr = S.packets;
  const v = UNIT.dig.packetSpeed;
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i];
    p.x += v * dt;
    if (p.x >= HOARD_X) {
      deposit(S, st, p.amt, 'dig', HOARD_X);
      arr[i] = arr[arr.length - 1];
      arr.pop();
    }
  }
}

function roller(S, st, u, dt) {
  switch (u.s) {
    case 'walk': {
      const left = walk(S, u, u.tx, UNIT.boulder.walk, dt);
      if (left < 0) return 0;
      u.s = 'push';
      u.br = 3;
      u.face = -1;
      return left;
    }
    case 'push': {
      u.x -= st.boulderSpeed * dt;
      u.walk += st.boulderSpeed * dt;
      u.br = Math.min(9, u.br + (st.boulderSpeed * dt) / 40);
      followSurface(S, u, dt);
      const bx = u.x - u.br - 3;
      const by = surfaceY(S, bx) - u.br;
      if (Math.hypot(bx - EMBER_X, by - EMBER_Y) <= EMBER_R + u.br) {
        const dmg = st.boulderDmg * (u.br / 9) * (1 + 0.1 * S.chill);
        strike(S, st, dmg, bx - u.br, by, 'boulder');
        S.chill = Math.min(st.maxChill, S.chill + 3);
        S.events.push({ type: 'boom', x: bx, y: by, dmg });
        u.br = 0;
        u.s = 'walk';
        u.tx = HEAP_X1 + 4 + rand(S) * 10;
      }
      return 0;
    }
    default:
      u.s = 'walk';
      return 0;
  }
}

function wisp(S, st, u, dt) {
  u.a += u.w * dt;
  u.x = 250 + Math.cos(u.a) * u.r;
  u.y = u.cy + Math.sin(u.a) * u.r * 0.35;
  u.t -= dt;
  if (u.t > 0) return;
  const arr = S.sparks;
  if (arr.length === 0) {
    u.t = 0.2;
    return;
  }
  let best = -1;
  let bestD = UNIT.wisp.range;
  const p = { x: 0, y: 0 };
  const tries = Math.min(8, arr.length);
  for (let k = 0; k < tries; k++) {
    const i = randInt(S, arr.length);
    const sp = arr[i];
    if (sp.dur - sp.t < 0.05) continue;
    sparkPos(sp, p);
    const d = Math.hypot(p.x - u.x, p.y - u.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) {
    u.t = 0.15;
    return;
  }
  const sp = arr[best];
  sparkPos(sp, p);
  const take = Math.min(sp.amt, st.wispCap);
  sp.amt -= take;
  if (sp.amt <= 1e-9) {
    arr[best] = arr[arr.length - 1];
    arr.pop();
  }
  deposit(S, st, take, 'wisp', u.x, st.wispFresh);
  S.events.push({ type: 'catch', x: p.x, y: p.y, ux: u.x, uy: u.y });
  u.t = Math.max(u.t + 1 / st.wispRate, 0.05);
  u.anim = 0.3;
}

// ---------------------------------------------------------------- player actions
/**
 * Player poke. Click-rate throttling is done by the input layer on the wall clock; the sim
 * only caps pokes per tick as a sanity limit (auto-clickers, input bursts).
 */
export function poke(S, px, py, stoke = true) {
  if (S.lastPoke === S.time) {
    if (S._pokesThisTick >= POKES_PER_TICK) return false;
    S._pokesThisTick++;
  } else {
    S.lastPoke = S.time;
    S._pokesThisTick = 1;
  }
  const st = getStats(S);
  const dx = px - EMBER_X;
  const dy = py - EMBER_Y;
  const L = Math.hypot(dx, dy) || 1;
  let cx = EMBER_X + (dx / L) * EMBER_R;
  let cy = EMBER_Y + (dy / L) * EMBER_R;
  if (cy > GROUND - 4) {
    cy = GROUND - 20;
    cx = EMBER_X + EMBER_R - 6;
  }
  strike(S, st, st.pokeDmg, cx, cy, 'poke');
  if (stoke) S.heat = Math.min(100, S.heat + POKE_HEAT);
  S.stats.pokes++;
  return true;
}

export function sunmotePos(S) {
  const a = S.sunmote.active;
  if (!a) return null;
  const t = a.t;
  return {
    x: EMBER_X + 30 + t * 24 + Math.sin(t * 1.3 + a.ph) * 18,
    y: 205 - 50 * Math.sin(Math.min(1, t / 3) * 1.57) + Math.sin(t * 2.1 + a.ph) * 8,
  };
}

function updateSunmote(S, st, dt) {
  const m = S.sunmote;
  if (m.active) {
    m.active.t += dt;
    if (m.active.t >= SUNMOTE.life) {
      m.active = null;
      m.timer = randRange(S, SUNMOTE.minGap, SUNMOTE.maxGap) * st.sunmoteGapMult;
    }
    return;
  }
  m.timer -= dt;
  if (m.timer <= 0) {
    m.active = { t: 0, ph: rand(S) * TAU };
    S.events.push({ type: 'sunmote' });
  }
}

// ---------------------------------------------------------------- valley events
function updateValley(S, st, dt) {
  const v = S.valley;
  if (v.id) {
    v.t -= dt;
    if (v.id === 'blizzard') S.chill = st.maxChill;
    if (v.id === 'meteor') {
      v.acc = (v.acc || 0) + dt;
      while (v.acc >= 0.4) {
        v.acc -= 0.4;
        // a shooting star: sparks arc from the sky onto the heap
        const x = HEAP_X0 + rand(S) * (HEAP_X1 - HEAP_X0);
        strike(S, st, Math.max(st.pokeDmg, st.dps * 0.12), x, 40 + rand(S) * 50, 'meteor');
      }
    }
    if (v.t <= 0) {
      S.events.push({ type: 'valleyEnd', id: v.id });
      v.id = null;
      v.t = 0;
      v.acc = 0;
      v.timer = randRange(S, VALLEY.minGap, VALLEY.maxGap);
      S._dirty = true;
    }
    return;
  }
  if (S.ended || S.thaw < 1) return;
  v.timer -= dt;
  if (v.timer > 0) return;
  // Only events whose mechanics the player has met.
  const pool = VALLEY_EVENTS.filter((e) => (e.id !== 'blizzard' || S.b.sling.count > 0) && (e.id !== 'aurora' || S.stats.sunmotes > 0 || S.meta.runs > 1));
  const e = pool[randInt(S, pool.length)];
  v.id = e.id;
  v.t = e.dur;
  v.acc = 0;
  S._dirty = true;
  if (e.id === 'aurora' && !S.sunmote.active) S.sunmote.timer = Math.min(S.sunmote.timer, 4);
  S.events.push({ type: 'valleyStart', id: e.id });
}

export const SUNMOTE_BUFFS = ['frenzy', 'rush', 'windfall', 'blaze', 'rally', 'harvest', 'gust'];

export function clickSunmote(S) {
  const m = S.sunmote;
  if (!m.active) return null;
  const id = SUNMOTE_BUFFS[randInt(S, SUNMOTE_BUFFS.length)];
  const st = getStats(S);
  let amount = 0;
  if (BUFFS[id].dur > 0) {
    const dur = buffDuration(S, id);
    const ex = S.buffs.find((b) => b.id === id);
    if (ex) ex.t = Math.max(ex.t, dur);
    else S.buffs.push({ id, t: dur });
    S._dirty = true;
  } else if (id === 'windfall') {
    amount = Math.max(25, (S.rate.cps || 0) * 90) * st.buffDurMult;
    S.cinders += amount;
    S.stats.lifetime += amount;
  } else if (id === 'blaze') {
    S.heat = 100;
    if (S.thaw < MAX_THAW) S.warmth += thawNeed(S) * 0.05;
  } else if (id === 'harvest') {
    // Everything on the heap is delivered at once (not counted against collectors' carrying).
    let pieces = 0;
    for (let c = 0; c < NCOLS; c++) {
      pieces += S.heap[c];
      S.heap[c] = 0;
    }
    S.heapTotal = 0;
    amount = pieces * st.valuePerPiece;
    deposit(S, st, pieces, 'sunmote', HOARD_X);
  } else if (id === 'gust') {
    if (S.thaw < MAX_THAW) S.warmth += thawNeed(S) * 0.1;
  }
  S.stats.sunmotes++;
  const pos = sunmotePos(S);
  m.active = null;
  m.timer = randRange(S, SUNMOTE.minGap, SUNMOTE.maxGap) * st.sunmoteGapMult;
  S.events.push({ type: 'buff', id, amount, x: pos.x, y: pos.y });
  return { id, amount };
}

// ---------------------------------------------------------------- rates, thaw, offline
function updateRates(S, dt) {
  const r = S.rate;
  r.t += dt;
  if (r.t >= 5) {
    const c = r.win / r.t;
    const w = r.winW / r.t;
    if (r.n === 0) {
      r.cps = c;
      r.wps = w;
    } else {
      r.cps = r.cps * 0.7 + c * 0.3;
      r.wps = r.wps * 0.7 + w * 0.3;
    }
    r.n++;
    r.t = 0;
    r.win = 0;
    r.winW = 0;
    if (r.cps > S.stats.maxCps) S.stats.maxCps = r.cps;
  }
}

/** Warmth needed for the next Thaw (×3 in the Long Winter challenge). */
export function thawNeed(S) {
  return thawThreshold(S.thaw) * (S.challenge === 'winter' ? LONG_WINTER_MULT : 1);
}

function checkThaw(S) {
  if (S.thaw < MAX_THAW && S.warmth >= thawNeed(S)) doThaw(S);
}

export function doThaw(S) {
  if (S.thaw >= MAX_THAW) return;
  let total = 0;
  for (let c = 0; c < NCOLS; c++) {
    total += S.heap[c];
    S.heap[c] = 0;
  }
  S.acc.sunk += total;
  S.thaw++;
  S.warmth = 0;
  S.heartcoals++;
  S.heartcoalsEarned++;
  if (S.thaw > S.meta.bestThaw) {
    S.meta.bestThaw = S.thaw;
    S.stats.thawTimes.push(S.stats.playTime); // first-ever reach of this thaw (split times)
  }
  S._dirty = true;
  S.events.push({ type: 'thaw', level: S.thaw, sunk: total });
  if (S.thaw === MAX_THAW && S.challenge && !S.meta.challenges[S.challenge]) {
    S.meta.challenges[S.challenge] = true;
    S.events.push({ type: 'challengeDone', id: S.challenge });
  }
}

export function applyOffline(S, elapsed) {
  if (!Number.isFinite(elapsed) || elapsed < OFFLINE_MIN_SEC) return null;
  const sec = Math.min(elapsed, OFFLINE_MAX_SEC);
  const st = getStats(S);
  const eff = st.offlineEff;
  const cps = Math.max(0, Number.isFinite(S.rate.cps) ? S.rate.cps : 0);
  const wps = Math.max(0, Number.isFinite(S.rate.wps) ? S.rate.wps : 0);
  const gain = cps * sec * eff;
  S.cinders += gain;
  S.stats.lifetime += gain;
  S.stats.offlineGained += gain;
  S.stats.offlineTime += sec;
  let warmGain = 0;
  let thawed = false;
  if (S.thaw < MAX_THAW && !S.ended) {
    const need = Math.max(0, thawNeed(S) - S.warmth);
    warmGain = Math.min(need, wps * sec * eff);
    S.warmth += warmGain;
    if (S.warmth >= thawNeed(S) - 1e-9) {
      S.warmth = thawNeed(S);
      doThaw(S);
      thawed = true;
    }
  }
  return { sec, elapsed, gain, warmGain, thawed, eff };
}

// ---------------------------------------------------------------- accounting helpers
export function inFlightPieces(S) {
  let s = 0;
  for (const sp of S.sparks) s += sp.amt;
  return s;
}

export function carriedPieces(S) {
  let s = 0;
  for (const u of S.units) s += (u.carry || 0) + (u.buf || 0);
  for (const p of S.packets) s += p.amt;
  return s;
}
