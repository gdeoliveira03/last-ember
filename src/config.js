// All tunable constants live here. The sim, UI and balance bot all read from this file.

export const VERSION = 1;
export const SAVE_KEY = 'lastember.save.v1';
export const SIM_DT = 1 / 60;

// ---------------------------------------------------------------- world layout (internal pixels)
export const W = 640;
export const H = 360;
export const GROUND = 300;
export const EMBER_X = 84;
export const EMBER_Y = 286;
export const EMBER_R = 34;
export const HEAP_X0 = 122;
export const COL_W = 4;
export const NCOLS = 66;
export const HEAP_X1 = HEAP_X0 + COL_W * NCOLS; // 386
export const HEAP_MAX_H = 56;
export const HOARD_X = 500;
export const GRAVITY = 300;

// ---------------------------------------------------------------- economy
export const MAX_THAW = 10;
export const THAW_VALUE = 3; // cinder value multiplier per thaw
// Warmth needed for each Thaw (index = current thaw level). Fitted by tools/tune.js so the
// efficient-player bot (who Rekindles optimally) first reaches each Thaw at TARGET times.
export const THAW_TABLE = [3940, 113000, 1210000, 4580000, 16700000, 75900000, 456000000, 1510000000, 9210000000, 45700000000];
export const HEAP_BASE_CAP = 160; // pieces at thaw 0
export const HEAP_CAP_GROWTH = 2.6; // per thaw
export const BURN_RATE = 0.03; // fraction of heap pieces burned per second (before heat)
export const HUDDLE_PER_NUB = 0.01;
export const START_BURROWS = 1;
export const NUBS_PER_BURROW = 2;
export const BURROW_COST = { base: 10, growth: 1.25 };
export const MAX_BURROWS = 150;
export const SUNSPIRE_COST = 2.5e15;
export const START_CINDERS = 7;

export const OFFLINE_MIN_SEC = 30;
export const OFFLINE_MAX_SEC = 12 * 3600;
export const OFFLINE_EFFICIENCY = 0.5;

export const MAX_SPARKS = 600;
export const POKE_MIN_INTERVAL = 0.05; // max 20 pokes/s
export const POKE_DPS_SHARE = 0.03;

export const HEAT_DECAY = 0.04; // fraction per second
export const HEAT_YIELD = 0.5; // +50% sparks at 100 heat
export const CHILL_DECAY = 0.35; // stacks per second
export const CRACK_MIN_HEAT = 40;
export const CRACK_HEAT_COST = 6;
export const CRACK_MULT = 0.06; // crack dmg = sling dmg * heat * CRACK_MULT

export const SUNMOTE = { minGap: 150, maxGap: 270, life: 12 };
export const BUFFS = {
  frenzy: { name: 'Frenzy', dur: 20, desc: 'Sparks ×4' },
  rush: { name: 'Rush', dur: 30, desc: 'Collectors ×2.5 speed' },
  windfall: { name: 'Windfall', dur: 0, desc: 'Instant cinders' },
  blaze: { name: 'Blaze', dur: 0, desc: 'Heat maxed, +5% warmth' },
};

// ---------------------------------------------------------------- buildings & upgrades
// max: [base, perThaw]  → level cap = base + perThaw * (thaw - req). req = min thaw (default 0).
export const BUILDINGS = {
  hoard: {
    name: 'Hoard',
    x: HOARD_X,
    desc: 'Where cinders become currency. Burrows house your Nubs; the pit holds the heap.',
    unlock: {},
    buildCost: 0,
    upgrades: [
      { id: 'stick', name: 'Pointy Stick', base: 15, growth: 1.6, max: [8, 4], desc: 'Base poke damage +3 (before Huddle and other bonuses).' },
      { id: 'pit', name: 'Deeper Pit', base: 60, growth: 1.75, max: [12, 8], desc: 'Heap capacity +40% of base.' },
      { id: 'polish', name: 'Polish', base: 400, growth: 2.4, max: [3, 2], desc: 'Cinder value +15%.' },
    ],
  },
  bonk: {
    name: 'Bonk Den',
    unit: 'Bonker',
    units: 'Bonkers',
    x: 588,
    desc: 'Bonkers run at the Ember and headbutt it. Chill makes their bonks hit harder.',
    unlock: {},
    buildCost: 0,
    hire: { base: 10, growth: 1.3 },
    upgrades: [
      { id: 'heads', name: 'Harder Heads', base: 25, growth: 1.6, max: [8, 4], desc: 'Bonk damage +100% of base.' },
      { id: 'legs', name: 'Springy Legs', base: 80, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Move & hop speed +12%.' },
      { id: 'double', name: 'Double Bonk', base: 3000, growth: 2.4, max: [1, 1], req: 2, maxAbs: 8, desc: '+8% chance to bonk twice.' },
    ],
    kinship: [
      { n: 10, id: 'bonk10', desc: 'Cheer Squad: Haulers +20% speed' },
      { n: 25, id: 'bonk25', desc: 'Thick Crowd: Bonker damage +50%' },
    ],
  },
  haul: {
    name: 'Haul Lodge',
    unit: 'Hauler',
    units: 'Haulers',
    x: 534,
    desc: 'Haulers walk to the heap, scoop cinders and carry them to the Hoard.',
    unlock: {},
    buildCost: 0,
    hire: { base: 8, growth: 1.3 },
    upgrades: [
      { id: 'baskets', name: 'Bigger Baskets', base: 20, growth: 1.6, max: [8, 4], desc: 'Hauler carry capacity +100% of base.' },
      { id: 'feet', name: 'Quick Feet', base: 60, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Walk speed +12%.' },
      { id: 'foreman', name: "Foreman's Whistle", base: 250, growth: 1, max: [1, 0], desc: 'Collectors (Haulers, Kiters, Diggers) only work while the heap is above a fill % you choose.' },
      { id: 'sleds', name: 'Sleds', base: 5000, growth: 1, max: [1, 0], req: 2, desc: 'Return trips +60% faster.' },
    ],
    kinship: [
      { n: 10, id: 'haul10', desc: 'Well Fed: Bonkers +25% speed' },
      { n: 25, id: 'haul25', desc: 'Union Rules: Hauler capacity +50%' },
    ],
  },
  sling: {
    name: 'Sling Yard',
    unit: 'Slinger',
    units: 'Slingers',
    x: 434,
    desc: 'Slingers lob snowballs: damage + Chill. A snowball hitting a hot Ember (Heat ≥ 40) causes a Thermal Crack.',
    unlock: { lifetime: 40 },
    buildCost: 50,
    hire: { base: 40, growth: 1.32 },
    upgrades: [
      { id: 'packed', name: 'Packed Snow', base: 120, growth: 1.6, max: [8, 4], desc: 'Snowball damage +100% of base.' },
      { id: 'arm', name: 'Quick Arm', base: 300, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Throw 8% faster.' },
      { id: 'freeze', name: 'Deep Freeze', base: 2500, growth: 3, max: [1, 1], maxAbs: 4, desc: '+1 Chill per hit.' },
    ],
    kinship: [
      { n: 10, id: 'sling10', desc: 'Cold Snap: max Chill +5' },
      { n: 25, id: 'sling25', desc: 'Blizzard: Slingers throw two snowballs' },
    ],
  },
  bellows: {
    name: 'Bellows Works',
    unit: 'Puffer',
    units: 'Puffers',
    x: 22,
    desc: 'Puffers pump air into the Ember. Heat means more sparks per hit, faster burning (Warmth), and Thermal Cracks.',
    unlock: { thaw: 1 },
    buildCost: 1500,
    hire: { base: 1000, growth: 1.45 },
    upgrades: [
      { id: 'lungs', name: 'Big Lungs', base: 2500, growth: 1.8, max: [6, 3], desc: 'Heat per Puffer +25%.' },
      { id: 'insul', name: 'Insulation', base: 6000, growth: 2, max: [3, 1], maxAbs: 8, desc: 'Heat decays 10% slower.' },
      { id: 'sear', name: 'Searing Cracks', base: 15000, growth: 1.8, max: [6, 3], desc: 'Thermal Crack damage +50%.' },
    ],
    kinship: [
      { n: 10, id: 'bell10', desc: 'Hot Air: Kiters +30% speed' },
      { n: 25, id: 'bell25', desc: 'Forge Breath: Heat decays 40% slower' },
    ],
  },
  kite: {
    name: 'Kite Roost',
    unit: 'Kiter',
    units: 'Kiters',
    x: 618,
    desc: 'Kiters fly to the tallest part of the heap and scoop a big load — but the wind shakes some loose.',
    unlock: { thaw: 2 },
    buildCost: 2e4,
    hire: { base: 1.5e4, growth: 1.3 },
    upgrades: [
      { id: 'scoop', name: 'Big Scoops', base: 3e4, growth: 1.6, max: [8, 4], desc: 'Kiter carry capacity +100% of base.' },
      { id: 'frames', name: 'Sturdy Frames', base: 5e4, growth: 1.9, max: [2, 1], maxAbs: 6, desc: 'Spill −5%.' },
      { id: 'tail', name: 'Tailwind', base: 8e4, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Flight speed +12%.' },
    ],
    kinship: [
      { n: 10, id: 'kite10', desc: 'Updraft: spill −10%' },
      { n: 25, id: 'kite25', desc: 'Sky Lanes: heap capacity +25%' },
    ],
  },
  dig: {
    name: 'Digger Warren',
    unit: 'Digger',
    units: 'Diggers',
    x: 404,
    desc: 'Diggers tunnel under the heap and send cinders to the Hoard along a steady underground stream.',
    unlock: { thaw: 3 },
    buildCost: 3e5,
    hire: { base: 2.5e5, growth: 1.3 },
    upgrades: [
      { id: 'claws', name: 'Sharp Claws', base: 5e5, growth: 1.6, max: [8, 4], desc: 'Dig rate +100% of base.' },
      { id: 'hotrock', name: 'Hot Rocks', base: 1.5e6, growth: 2.4, max: [2, 1], maxAbs: 6, desc: 'Each Digger adds +0.3 Heat/s per level.' },
    ],
    kinship: [
      { n: 10, id: 'dig10', desc: 'Soft Ground: burn rate +20%' },
      { n: 25, id: 'dig25', desc: 'Deep Roots: dig rate +50%' },
    ],
  },
  boulder: {
    name: 'Boulder Hill',
    unit: 'Roller',
    units: 'Rollers',
    x: 462,
    desc: 'Rollers push a snowball across the heap. It grows as it rolls and slams the Ember for huge damage and Chill.',
    unlock: { thaw: 4 },
    buildCost: 4e6,
    hire: { base: 3e6, growth: 1.32 },
    upgrades: [
      { id: 'heavy', name: 'Heavier Snow', base: 8e6, growth: 1.6, max: [8, 4], desc: 'Boulder damage +100% of base.' },
      { id: 'downhill', name: 'Downhill', base: 1.5e7, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Push speed +15%.' },
    ],
    kinship: [
      { n: 10, id: 'boul10', desc: 'Snowballing: boulders +50% damage' },
    ],
  },
  wisp: {
    name: 'Wisp Circle',
    unit: 'Wisp',
    units: 'Wisps',
    x: 560,
    desc: 'Wisps snatch cinders out of the air and deliver them instantly, fresh (+50% value). Caught cinders never warm the ground.',
    unlock: { thaw: 6 },
    buildCost: 3e8,
    hire: { base: 2e8, growth: 1.32 },
    upgrades: [
      { id: 'bright', name: 'Bright Wisps', base: 5e8, growth: 1.6, max: [8, 4], desc: 'Catch size +50% of base.' },
      { id: 'fresh', name: 'Fresh Glow', base: 1e9, growth: 2.2, max: [3, 2], desc: 'Fresh bonus +20%.' },
    ],
    kinship: [
      { n: 10, id: 'wisp10', desc: 'Glow: Sunmote buffs last 50% longer' },
    ],
  },
};

export const BUILDING_ORDER = ['hoard', 'haul', 'bonk', 'sling', 'bellows', 'kite', 'dig', 'boulder', 'wisp'];
export const UNIT_TYPES = ['bonk', 'haul', 'sling', 'bellows', 'kite', 'dig', 'boulder', 'wisp'];

// Base unit parameters (before upgrades)
export const UNIT = {
  bonk: { dmg: 1, speed: 45, windup: 0.3 },
  haul: { cap: 6, speed: 50, scoop: 0.45, deposit: 0.25 },
  sling: { dmg: 3, interval: 3.0, flight: 0.6 },
  bellows: { heat: 1.0 },
  kite: { cap: 40, speed: 55, spill: 0.35, scoop: 0.6 },
  dig: { rate: 3, packetSpeed: 70 },
  boulder: { dmg: 2500, speed: 22, walk: 45 },
  wisp: { rate: 1.0, cap: 40, fresh: 1.5, range: 90 },
};

// ---------------------------------------------------------------- hearth (heartcoal) upgrades
export const HEARTH = [
  { id: 'molten', name: 'Molten Skulls', cost: 1, desc: 'Bonks deal ×2 damage while Heat ≥ 50.' },
  { id: 'deep', name: 'Deep Pockets', cost: 1, desc: 'Hauler capacity ×2.' },
  { id: 'bigheap', name: 'Bottomless Pit', cost: 1, desc: 'Heap capacity ×2.' },
  { id: 'emberheart', name: 'Ember Heart', cost: 2, desc: 'Warmth from burning ×1.5.' },
  { id: 'frostbite', name: 'Frostbite', cost: 1, desc: 'Max Chill ×2; Thermal Cracks +50% damage.' },
  { id: 'huddle', name: 'Big Huddle', cost: 2, desc: 'Huddle bonus doubled (+2% per Nub).' },
  { id: 'whisper', name: 'Wind Whisperer', cost: 1, desc: 'Kiters never spill and fly +50% faster.' },
  { id: 'tunnels', name: 'Tunnel Vision', cost: 1, desc: 'Digger rate ×2.' },
  { id: 'avalanche', name: 'Avalanche', cost: 2, desc: 'Boulder damage ×2.5.' },
  { id: 'golden', name: 'Golden Hour', cost: 1, desc: 'Sunmotes appear twice as often.' },
  { id: 'ashfall', name: 'Ashfall', cost: 2, desc: 'Overflowing cinders burn into Warmth instead of being lost.' },
  { id: 'secondwind', name: 'Second Wind', cost: 1, desc: 'Offline progress 100% (instead of 50%).' },
];

// ---------------------------------------------------------------- rekindle (prestige) & constellation (permanent)
export const REKINDLE_MIN_THAW = 3;
export const AUTO_SPEND_FRAC = 0.25; // automation only buys things costing ≤ 25% of current cinders
export const AUTO_POKE_RATE = 3;

/** Starlight granted for a run that reached `thaw`: 2 × Σ k² for k = 1..thaw. */
export function starlightFor(thaw) {
  let s = 0;
  for (let k = 1; k <= thaw; k++) s += k * k;
  return 2 * s;
}

// cost: [base, growth] in Starlight; req: { best: minimum best-ever thaw }
export const PERKS = [
  { id: 'autopoke', name: 'Poking Pal', cat: 'auto', cost: [3, 1], max: 1, desc: 'A helper Nub pokes the Ember 3×/s for you, forever.' },
  { id: 'keepbuild', name: 'Standing Stones', cat: 'start', cost: [4, 1], max: 1, desc: 'Buildings stay built when you Rekindle.' },
  { id: 'startnubs', name: 'Old Friends', cat: 'start', cost: [4, 1.8], max: 5, desc: 'Start each run with +5 Burrows.' },
  { id: 'autoburrow', name: 'Burrow Planner', cat: 'auto', cost: [6, 1], max: 1, desc: 'Digs a Burrow automatically whenever no Nub is idle.' },
  { id: 'dmg', name: 'Brighter Stars', cat: 'mult', cost: [5, 1.6], max: 12, desc: 'All damage +50%.' },
  { id: 'coll', name: 'Steadier Paws', cat: 'mult', cost: [5, 1.6], max: 12, desc: 'All collection +50%.' },
  { id: 'warm', name: 'Old Warmth', cat: 'mult', cost: [6, 1.6], max: 12, desc: 'Warmth +50%.' },
  { id: 'value', name: 'Starlit Cinders', cat: 'mult', cost: [8, 1.7], max: 10, desc: 'Cinder value ×2.' },
  { id: 'autosun', name: 'Sunmote Snare', cat: 'auto', cost: [12, 1], max: 1, desc: 'Sunmotes are caught for you automatically.' },
  { id: 'autohire', name: 'Hiring Horn', cat: 'auto', cost: [18, 1], max: 1, req: { best: 4 }, desc: 'Auto-hires units (toggle per building). Each hire may use up to 25% of your cinders.' },
  { id: 'heart', name: 'Warm Start', cat: 'start', cost: [15, 2], max: 3, req: { best: 4 }, desc: 'Start each run with +1 Heartcoal.' },
  { id: 'autohearth', name: 'Hearth Keeper', cat: 'auto', cost: [20, 1], max: 1, req: { best: 5 }, desc: 'Re-buys last run’s Hearth upgrades automatically as Heartcoals arrive.' },
  { id: 'autoup', name: 'Tinker Guild', cat: 'auto', cost: [35, 1], max: 1, req: { best: 5 }, desc: 'Auto-buys upgrades (toggle per building). Each may use up to 25% of your cinders.' },
  { id: 'headstart', name: 'Ember Memory', cat: 'start', cost: [40, 2.2], max: 3, req: { best: 5 }, desc: 'Start each run already at Thaw +1 (with its Heartcoal).' },
];

// ---------------------------------------------------------------- thaw milestones (displayed)
export const THAW_NAMES = [
  'Deep Frost', 'First Drip', 'Slush', 'Mud Season', 'Green Shoots', 'Meltwater',
  'Buds', 'Birdsong', 'Blossom', 'Warm Winds', 'Spring',
];

export function thawThreshold(k) {
  return THAW_TABLE[Math.max(0, Math.min(THAW_TABLE.length - 1, k))];
}
