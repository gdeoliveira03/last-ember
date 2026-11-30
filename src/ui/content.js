// Game text and previews for the interface: upgrade effect previews, hire previews, roster
// sections, Thaw story lines, the spoiler guard, buy-row states and the hints.
import {
  BUILDINGS, REKINDLE_MIN_THAW, NUBS_PER_BURROW, UNIT_TYPES,
} from '../config.js';
import * as E from '../sim/economy.js';
import { computeStats, getStats, idleNubs, activePerks } from '../sim/stats.js';
import { heapFill } from '../sim/world.js';
import { fmt, fmtPct, fmtTime } from './format.js';

// What each upgrade changes, for "current → next" display.
// Upgrade previews: [stat, how to show a value, what it is]. Shown as "15 → 18 damage per poke".
export const x1 = (v) => `×${v.toFixed(1)}`;
export const EFFECT = {
  stick: ['pokeDmg', fmt, 'damage per poke'],
  pit: ['heapCap', fmt, 'heap size'],
  polish: ['valuePerPiece', (v) => `×${fmt(v)}`, 'cinder value'],
  heads: ['bonkDmg', fmt, 'damage per bonk'],
  legs: ['bonkSpeed', fmt, 'speed'],
  double: ['bonkDouble', fmtPct, 'double-bonk chance'],
  baskets: ['haulCap', fmt, 'carried per trip'],
  feet: ['haulSpeed', fmt, 'speed'],
  sleds: ['sledMult', x1, 'return speed'],
  packed: ['slingDmg', fmt, 'damage per snowball'],
  arm: ['slingInterval', (v) => `${v.toFixed(2)}s`, 'between throws'],
  freeze: ['chillPerHit', (v) => `${v}`, 'chill per snowball'],
  lungs: ['heatPerPuffer', (v) => v.toFixed(2), 'heat/s per Puffer'],
  insul: ['heatDecay', (v) => `${(v * 100).toFixed(1)}%`, 'heat lost per second'],
  sear: ['crackMult', x1, 'crack damage'],
  scoop: ['kiteCap', fmt, 'carried per trip'],
  frames: ['kiteSpill', fmtPct, 'dropped on the way'],
  tail: ['kiteSpeed', fmt, 'speed'],
  claws: ['digRate', fmt, 'dug per second'],
  hotrock: ['heatFromDiggers', (v) => `+${v.toFixed(1)}`, 'heat/s'],
  heavy: ['boulderDmg', fmt, 'damage per boulder'],
  downhill: ['boulderSpeed', fmt, 'speed'],
  bright: ['wispCap', fmt, 'per catch'],
  fresh: ['wispFresh', x1, 'value'],
  twin: ['digRate', fmt, 'dug per second'],
  packing: ['boulderDmg', fmt, 'damage per boulder'],
  swarm: ['wispRate', (v) => v.toFixed(2), 'catches/s per Wisp'],
};

export const UNIT_LINE = {
  bonk: (st) => `${fmt(st.bonkDmg)} dmg per bonk`,
  haul: (st) => `carries ${fmt(st.haulCap)} per trip`,
  sling: (st) => `${fmt(st.slingDmg)} dmg per snowball, every ${st.slingInterval.toFixed(1)}s`,
  bellows: (st) => `heats the Ember +${st.heatPerPuffer.toFixed(2)}/s`,
  kite: (st) => `carries ${fmt(st.kiteCap)}, drops ${fmtPct(st.kiteSpill)} on the way`,
  dig: (st) => `digs ${fmt(st.digRate)} cinders/s`,
  boulder: (st) => `${fmt(st.boulderDmg)} dmg per boulder`,
  wisp: (st) => `${fmt(st.wispCap)} per catch, ${st.wispRate.toFixed(1)} catches/s`,
};

// Which Nub each Hearth item helps (shown on the item; unlisted ones help everything).
export const HEARTH_FOR = { molten: 'bonk', deep: 'haul', frostbite: 'sling', whisper: 'kite', tunnels: 'dig', avalanche: 'boulder' };

// Village roster sections, in valley order. readout(ui) is the live line in the section header.
export const ROLES = [
  { id: 'strike', title: 'Strikers', blurb: 'knock cinders loose', members: ['bonk', 'sling', 'bellows', 'boulder'],
    readout: (ui) => `${fmt(ui.st.dps)} dmg/s` },
  { id: 'gather', title: 'Gatherers', blurb: 'bring them home', members: ['haul', 'kite', 'dig', 'wisp'],
    readout: (ui) => {
      const sh = ui.flowShare();
      return sh ? `carrying ${fmtPct(sh[0])} · spilling ${fmtPct(sh[2])}` : '';
    } },
];

export function effectPair(S, b, id, n = 1) {
  const e = EFFECT[id];
  if (!e) return null;
  const cur = getStats(S)[e[0]];
  const lv = S.b[b].up[id] || 0;
  S.b[b].up[id] = lv + n;
  const next = computeStats(S)[e[0]];
  if (lv) S.b[b].up[id] = lv;
  else delete S.b[b].up[id];
  return `${e[1](cur)} → ${e[1](next)} ${e[2]}`;
}

// What one more unit of each type adds, as a stat (not an income estimate).
export const DMG = { v: (S, st) => st.dps, f: (d) => `+${fmt(d)} dmg/s` };
export const HIRE_METRIC = {
  bonk: DMG,
  sling: DMG,
  boulder: DMG,
  haul: { v: (S, st) => st.haulCap * S.b.haul.count, f: (d) => `+${fmt(d)} carried per trip` },
  kite: { v: (S, st) => st.kiteCap * (1 - st.kiteSpill) * S.b.kite.count, f: (d) => `+${fmt(d)} delivered per trip` },
  dig: { v: (S, st) => st.digRate * S.b.dig.count, f: (d) => `+${fmt(d)}/s dug` },
  wisp: { v: (S, st) => st.wispCap * st.wispRate * S.b.wisp.count, f: (d) => `+${fmt(d)}/s caught` },
  bellows: { v: (S, st) => st.heatGain, f: (d) => `+${d.toFixed(2)} heat/s` },
};

// Evaluate fn(stats) as if `mutate` had happened, then undo it. Never touches the stats cache.
export function valueIf(S, mutate, undo, fn) {
  mutate();
  try {
    return fn(computeStats(S));
  } finally {
    undo();
  }
}

export function hireDelta(S, b, n) {
  const m = HIRE_METRIC[b];
  if (!m || n < 1) return '';
  const cur = m.v(S, getStats(S));
  const next = valueIf(S, () => { S.b[b].count += n; }, () => { S.b[b].count -= n; }, (st) => m.v(S, st));
  const d = next - cur;
  let out = m.f(d);
  if (cur > 0 && d > 0) out += d / cur < 0.01 ? ' (<1%)' : ` (+${fmtPct(d / cur)})`;
  const c = S.b[b].count;
  const kinship = (BUILDINGS[b].kinship || []).filter((k) => c < k.n && c + n >= k.n);
  if (kinship.length) out += ` · unlocks ${kinship.map((k) => k.desc.split(':')[0]).join(', ')}`;
  return out;
}

export function burrowDelta(S, n) {
  const cur = getStats(S).huddle;
  const next = valueIf(S, () => { S.burrows += n; }, () => { S.burrows -= n; }, (st) => st.huddle);
  return `Houses ${NUBS_PER_BURROW * n} Nubs · all Nubs work +${fmtPct(next - cur)} harder (Huddle)`;
}

export function effectNow(S, id) {
  const e = EFFECT[id];
  return e ? `${e[1](getStats(S)[e[0]])} ${e[2]}` : null;
}

// A line of story for each Thaw, shown in its banner.
export const THAW_STORY = [
  '',
  'Drip… drip… The oldest Nub hasn’t heard that sound in years.',
  'The snow turns soft and grey. The Nubs make terrible slush angels.',
  'Mud everywhere. The Nubs have never been happier.',
  'A tiny green shoot pokes through. Nobody is allowed to step on it.',
  'Streams wake up and chatter down the hills. The Haulers hum along.',
  'Buds swell on every branch. Something new glimmers in the woods.',
  'A bird lands on the Hoard, looks at the Nubs, and sings anyway.',
  'Petals drift onto the heap and sizzle. The Ember seems to like it.',
  'A warm wind rolls in from the south. Spring is close enough to smell.',
  'Spring! The Nubs dance in the meadow. Now, about that Ember…',
];

// ------------------------------------------------------------------ spoiler guard
// Nothing names a mechanic before the player has met it: future Nubs and buildings, Sunmotes,
// Heartcoals and the Hearth, Rekindle and Starlight. Text that mentions one is masked as "???".
export const SPOIL_EXTRA = { sling: ['snowball', 'snowballs', 'Chill', 'chilled'], kite: ['kite'], boulder: ['Boulder', 'Boulders'] };
export let spoilKey = null;
export let spoilRe = null;
export function hiddenWords(S) {
  const w = [];
  for (const b of UNIT_TYPES) {
    if (S.b[b].built || E.isUnlocked(S, b)) continue;
    const d = BUILDINGS[b];
    w.push(d.name, d.unit, `${d.unit}s`, ...(SPOIL_EXTRA[b] || []));
  }
  if (!metSunmote(S)) w.push('Sunmote', 'Sunmotes');
  if (!(S.heartcoalsEarned > 0 || S.meta.runs > 1)) w.push('Heartcoal', 'Heartcoals', 'Hearth');
  if (!metRekindle(S)) w.push('Rekindle', 'Rekindling', 'Starlight');
  return w;
}
export function metSunmote(S) {
  return S.stats.sunmotes > 0 || !!S.sunmote.active || !!S.hints.sunmote || S.meta.runs > 1;
}
export function metRekindle(S) {
  return S.meta.bestThaw >= REKINDLE_MIN_THAW || S.meta.starlightEarned > 0;
}
/** True if `text` names something the player hasn't unlocked yet. */
export function spoils(S, text) {
  const words = hiddenWords(S);
  const key = words.join('|');
  if (key !== spoilKey) {
    spoilKey = key;
    // Words are plain names (letters and spaces), so no regex escaping is needed.
    spoilRe = words.length ? new RegExp(`\\b(${words.join('|')})\\b`, 'i') : null;
  }
  return !!spoilRe && spoilRe.test(text);
}

// ------------------------------------------------------------------ buy-row states
// ready   can buy now                                  (gold)
// saving  only short of currency: progress + ETA        (muted, progress bar)
// maxed   nothing left to buy                           (MAX/OWNED badge, green)
// locked  waiting on a Thaw / unlock requirement        (muted, 🔒)
// blocked something the player can fix, e.g. no idle Nub (salmon)
export function buyState(r, isMax) {
  if (r.ok) return 'ready';
  if (isMax) return 'maxed';
  if (r.code === E.FUNDS) return 'saving';
  if (r.code === E.LOCKED) return 'locked';
  return 'blocked';
}

export function savingText(missing, w, fill) {
  // Heartcoals / Starlight arrive in steps: a % or ETA would be noise.
  if (w.unit) return `Need ${fmt(Math.max(0, missing))} more ${w.unit}${w.unit === '♦' ? ' · +1 per Thaw' : ''}`;
  const pct = fmtPct(Math.min(fill, 0.99));
  if (w.rate > 0) {
    const eta = missing / w.rate;
    if (eta < 100 * 3600) return `${pct} · ~${fmtTime(Math.max(1, eta))}`;
  }
  return `${pct} · need ${fmt(Math.max(0, missing))} more`;
}

// ------------------------------------------------------------------ hints
// This run: over 75% of landed cinders spilled and under 10% carried home, from Thaw 2 on.
export function spillHeavy(S) {
  const a = S.acc;
  const tot = a.deposited + a.burned + a.lost;
  return S.thaw >= 2 && tot > 1000 && a.lost / tot > 0.75 && a.deposited / tot < 0.1;
}

export const HINTS = [
  { id: 'poke', text: 'Click the glowing Ember (or hold Space) to knock cinders loose.', when: () => true, done: (S) => S.stats.pokes >= 5 || activePerks(S).autopoke },
  { id: 'haul', text: 'Your Hauler carries cinders from the heap to the Hoard. Only delivered cinders count.', when: (S) => S.stats.pokes >= 5, done: (S, t) => S.stats.lifetime >= 20 && t > 6 },
  { id: 'hire', text: 'Hire a Bonker (Village tab, under Strikers) to strike the Ember for you.', when: (S) => S.cinders >= 10, done: (S) => S.b.bonk.count > 0 },
  { id: 'whois', text: 'Not sure who is who? Hover over a Nub or a building in the valley (tap on phones). Hovering a building in the Village marks its Nubs.', when: (S) => new Set(S.units.map((u) => u.type)).size >= 2, done: (S, t) => t > 16 },
  { id: 'burrow', text: 'No idle Nubs left! Dig a Burrow at the top of the Village tab: each one houses 2 more Nubs.', when: (S) => idleNubs(S) === 0, done: (S) => S.burrows > 1 },
  { id: 'warmth', text: 'Cinders left on the heap slowly burn, warming the frozen ground. Fill the Warmth bar to Thaw.', when: (S) => heapFill(S) > 0.3, done: (S, t) => t > 14 },
  { id: 'overflow', text: 'The heap is full, so it burns at top speed (good for Warmth). Extra cinders spill off: hire Gatherers to turn them into money, or dig a Deeper Pit to burn more at once.', when: (S) => S.time - S.lastOverflow < 1 && S.time > 120, done: (S, t) => t > 12 },
  { id: 'spill', text: 'Most of your cinders are spilling and very few are carried home. More Gatherers and carry upgrades turn spills into money; extra damage now mostly adds Warmth (spills give a little each).', when: spillHeavy, done: (S, t) => t > 18 },
  { id: 'thaw1', text: 'Thaw! New cinders are worth ×3, and you earned a Heartcoal. Spend it in the Hearth tab.', when: (S) => S.thaw >= 1, done: (S, t) => Object.keys(S.hearth).length > 0 || t > 20 },
  { id: 'sunmote', text: 'A golden Sunmote! Click it (or press S) before it fades for a gift.', when: (S) => !!S.sunmote.active, done: (S, t) => S.stats.sunmotes > 0 || !S.sunmote.active },
  { id: 'rekindle', text: 'The stars are watching. Rekindle in the Stars tab: start over, keeping permanent Starlight upgrades and automation.', when: (S) => S.meta.bestThaw >= REKINDLE_MIN_THAW, done: (S, t) => S.meta.runs > 1 || t > 25 },
  { id: 'foreman', text: "Foreman’s Whistle: under Gatherers, slide how much of each delivery goes to the fire. More fire means faster Thaws but less money.", when: (S) => S.b.haul.up.foreman > 0, done: (S, t) => t > 18 },
];
