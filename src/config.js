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
export const THAW_TABLE = [6640, 325000, 5330000, 20700000, 75100000, 264000000, 4690000000, 9340000000, 67900000000, 189000000000];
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
export const POKE_HEAT = 0.5; // Heat added by each of the player's own pokes (not the Poking Pal)

// Spilled cinders (off a full heap) still give a little Warmth; Ashfall raises the share.
export const SPILL_WARMTH = 0.1;
export const ASHFALL_SPILL_WARMTH = 0.3;
// Foreman's Whistle: the share of each delivery sent to the fire (Warmth) instead of the bank.
export const STOKE_MAX = 0.75;

export const HEAT_DECAY = 0.04; // fraction per second
export const HEAT_YIELD = 0.5; // +50% sparks at 100 heat
export const CHILL_DECAY = 0.35; // stacks per second
export const CRACK_MIN_HEAT = 40;
export const CRACK_HEAT_COST = 6;
export const CRACK_MULT = 0.06; // crack dmg = sling dmg * heat * CRACK_MULT

export const SUNMOTE = { minGap: 150, maxGap: 270, life: 12 };
// Valley events: from Thaw 1, one every 6–12 minutes of play, each lasting about a minute.
export const VALLEY = { minGap: 360, maxGap: 720, firstGap: 300 };
export const VALLEY_EVENTS = [
  { id: 'blizzard', name: 'Blizzard', dur: 60, desc: 'Snow sweeps the valley: the Ember stays fully chilled and snowballs hit 50% harder.' },
  { id: 'aurora', name: 'Aurora Night', dur: 90, desc: 'Lights dance across the sky: Sunmotes drift by far more often.' },
  { id: 'meteor', name: 'Meteor Shower', dur: 40, desc: 'Shooting stars rain sparks onto the heap.' },
  { id: 'warmfront', name: 'Warm Front', dur: 60, desc: 'A warm breeze rolls in: the heap burns twice as fast.' },
];
export const BUFFS = {
  frenzy: { name: 'Frenzy', dur: 20, desc: 'Each hit knocks loose 4× the cinders' },
  rush: { name: 'Rush', dur: 30, desc: 'Collectors work 2.5× faster' },
  windfall: { name: 'Windfall', dur: 0, desc: 'A pile of free cinders' },
  blaze: { name: 'Blaze', dur: 0, desc: 'The Ember is fully heated, plus a burst of Warmth' },
  rally: { name: 'Rally', dur: 20, desc: 'Every hit is three times as hard' },
  harvest: { name: 'Harvest', dur: 0, desc: 'Everything on the heap is carried home at once' },
  gust: { name: 'Warm Gust', dur: 0, desc: 'A gust of Warmth: a tenth of this Thaw' },
};

// ---------------------------------------------------------------- buildings & upgrades
// max: [base, perThaw]  → level cap = base + perThaw * (thaw - req). req = min thaw (default 0).
export const BUILDINGS = {
  hoard: {
    name: 'Hoard',
    x: HOARD_X,
    desc: 'Your Nubs deliver cinders here, and delivered cinders are what you spend. Dig Burrows here to house more Nubs.',
    unlock: {},
    buildCost: 0,
    upgrades: [
      { id: 'stick', name: 'Pointy Stick', base: 15, growth: 1.6, max: [8, 4], desc: 'Your own pokes hit harder.' },
      { id: 'pit', name: 'Deeper Pit', base: 60, growth: 1.75, max: [12, 8], desc: 'A bigger heap: it holds and burns more at once (more Warmth).' },
      { id: 'polish', name: 'Polish', base: 400, growth: 2.4, max: [3, 2], desc: 'Every delivered cinder is worth 15% more.' },
    ],
  },
  bonk: {
    name: 'Bonk Den',
    unit: 'Bonker',
    units: 'Bonkers',
    x: 588,
    desc: 'Bonkers run at the Ember and headbutt it, knocking cinders loose.',
    unlock: {},
    buildCost: 0,
    hire: { base: 10, growth: 1.3 },
    upgrades: [
      { id: 'heads', name: 'Harder Heads', base: 25, growth: 1.6, max: [8, 4], desc: 'Bonkers hit harder.' },
      { id: 'legs', name: 'Springy Legs', base: 80, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Bonkers run and hop 12% faster.' },
      { id: 'double', name: 'Double Bonk', base: 3000, growth: 2.4, max: [1, 1], req: 2, maxAbs: 8, desc: 'Each bonk gets an 8% chance to hit twice.' },
    ],
    kinship: [
      { n: 10, id: 'bonk10', desc: 'Cheer Squad: Haulers walk 20% faster' },
      { n: 25, id: 'bonk25', desc: 'Thick Crowd: Bonkers hit 50% harder' },
    ],
  },
  haul: {
    name: 'Haul Lodge',
    unit: 'Hauler',
    units: 'Haulers',
    x: 534,
    desc: 'Haulers walk to the heap, scoop up cinders and carry them to the Hoard.',
    unlock: {},
    buildCost: 0,
    hire: { base: 8, growth: 1.3 },
    upgrades: [
      { id: 'baskets', name: 'Bigger Baskets', base: 20, growth: 1.6, max: [8, 4], desc: 'Haulers carry more per trip.' },
      { id: 'feet', name: 'Quick Feet', base: 60, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Haulers walk 12% faster.' },
      { id: 'foreman', name: "Foreman's Whistle", base: 250, growth: 1, max: [1, 0], desc: 'Lets you send part of every delivery to the fire instead of the bank. Those cinders become Warmth: trade money for faster Thaws whenever you like.' },
      { id: 'sleds', name: 'Sleds', base: 5000, growth: 1, max: [1, 0], req: 2, desc: 'Haulers get back to the heap 60% faster.' },
    ],
    kinship: [
      { n: 10, id: 'haul10', desc: 'Well Fed: Bonkers move 25% faster' },
      { n: 25, id: 'haul25', desc: 'Union Rules: Haulers carry 50% more' },
    ],
  },
  sling: {
    name: 'Sling Yard',
    unit: 'Slinger',
    units: 'Slingers',
    x: 434,
    desc: 'Slingers throw snowballs that hit and chill the Ember (Bonkers hit a chilled Ember harder). A snowball on a very hot Ember cracks it for big damage.',
    unlock: { lifetime: 40 },
    buildCost: 50,
    hire: { base: 40, growth: 1.32 },
    upgrades: [
      { id: 'packed', name: 'Packed Snow', base: 120, growth: 1.6, max: [8, 4], desc: 'Snowballs hit harder.' },
      { id: 'arm', name: 'Quick Arm', base: 300, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Slingers throw 8% faster.' },
      { id: 'freeze', name: 'Deep Freeze', base: 2500, growth: 3, max: [1, 1], maxAbs: 4, desc: 'Each snowball chills the Ember more.' },
    ],
    kinship: [
      { n: 10, id: 'sling10', desc: 'Cold Snap: the Ember can get even colder (+5 max Chill)' },
      { n: 25, id: 'sling25', desc: 'Blizzard: Slingers throw two snowballs' },
    ],
  },
  bellows: {
    name: 'Bellows Works',
    unit: 'Puffer',
    units: 'Puffers',
    x: 22,
    desc: 'Puffers blow air into the Ember to heat it. A hot Ember throws more cinders per hit and makes the heap burn faster (more Warmth). Very hot plus a snowball means a crack.',
    unlock: { thaw: 1 },
    buildCost: 1500,
    hire: { base: 1000, growth: 1.45 },
    upgrades: [
      { id: 'lungs', name: 'Big Lungs', base: 2500, growth: 1.8, max: [6, 3], desc: 'Each Puffer heats the Ember 25% more.' },
      { id: 'insul', name: 'Insulation', base: 6000, growth: 2, max: [3, 1], maxAbs: 8, desc: 'The Ember cools down 10% slower.' },
      { id: 'sear', name: 'Searing Cracks', base: 15000, growth: 1.8, max: [6, 3], desc: 'Cracks do 50% more damage.' },
    ],
    kinship: [
      { n: 10, id: 'bell10', desc: 'Hot Air: Kiters fly 30% faster' },
      { n: 25, id: 'bell25', desc: 'Forge Breath: the Ember cools 40% slower' },
    ],
  },
  kite: {
    name: 'Kite Roost',
    unit: 'Kiter',
    units: 'Kiters',
    x: 618,
    desc: 'Kiters fly to the tallest part of the heap and grab a big load, but the wind knocks some loose on the way back.',
    unlock: { thaw: 2 },
    buildCost: 2e4,
    hire: { base: 1.5e4, growth: 1.3 },
    upgrades: [
      { id: 'scoop', name: 'Big Scoops', base: 3e4, growth: 1.6, max: [8, 4], desc: 'Kiters carry more per trip.' },
      { id: 'frames', name: 'Sturdy Frames', base: 5e4, growth: 1.9, max: [2, 1], maxAbs: 6, desc: 'Kiters drop 5% less on the way back.' },
      { id: 'tail', name: 'Tailwind', base: 8e4, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Kiters fly 12% faster.' },
    ],
    kinship: [
      { n: 10, id: 'kite10', desc: 'Updraft: Kiters drop 10% less' },
      { n: 25, id: 'kite25', desc: 'Sky Lanes: the heap holds 25% more (more Warmth)' },
    ],
  },
  dig: {
    name: 'Digger Warren',
    unit: 'Digger',
    units: 'Diggers',
    x: 404,
    desc: 'Diggers tunnel under the heap and send a steady stream of cinders to the Hoard.',
    unlock: { thaw: 3 },
    buildCost: 3e5,
    hire: { base: 2.5e5, growth: 1.3 },
    upgrades: [
      { id: 'claws', name: 'Sharp Claws', base: 5e5, growth: 1.6, max: [8, 4], desc: 'Diggers dig faster.' },
      { id: 'twin', name: 'Twin Tunnels', base: 2e9, growth: 3, max: [1, 1], req: 5, maxAbs: 3, desc: 'Diggers dig 50% faster.' },
      { id: 'hotrock', name: 'Hot Rocks', base: 1.5e6, growth: 2.4, max: [2, 1], maxAbs: 6, desc: 'Each Digger also warms the Ember a little.' },
    ],
    kinship: [
      { n: 10, id: 'dig10', desc: 'Soft Ground: the heap burns 20% faster (more Warmth)' },
      { n: 25, id: 'dig25', desc: 'Deep Roots: Diggers dig 50% faster' },
    ],
  },
  boulder: {
    name: 'Boulder Hill',
    unit: 'Roller',
    units: 'Rollers',
    x: 462,
    desc: 'Rollers push a snowball across the heap. It grows as it rolls, then slams into the Ember for huge damage and a big chill.',
    unlock: { thaw: 4 },
    buildCost: 4e6,
    hire: { base: 3e6, growth: 1.32 },
    upgrades: [
      { id: 'heavy', name: 'Heavier Snow', base: 8e6, growth: 1.6, max: [8, 4], desc: 'Boulders hit harder.' },
      { id: 'downhill', name: 'Downhill', base: 1.5e7, growth: 2.2, max: [3, 1], maxAbs: 10, desc: 'Rollers push 15% faster.' },
      { id: 'packing', name: 'Packed Boulders', base: 1e11, growth: 3, max: [1, 1], req: 7, maxAbs: 3, desc: 'Boulders hit 40% harder.' },
    ],
    kinship: [
      { n: 10, id: 'boul10', desc: 'Snowballing: boulders hit 50% harder' },
    ],
  },
  wisp: {
    name: 'Wisp Circle',
    unit: 'Wisp',
    units: 'Wisps',
    x: 560,
    desc: 'Wisps catch cinders in mid-air and deliver them instantly, worth 50% more. Caught cinders never land, so they add no Warmth.',
    unlock: { thaw: 6 },
    buildCost: 3e8,
    hire: { base: 2e8, growth: 1.32 },
    upgrades: [
      { id: 'bright', name: 'Bright Wisps', base: 5e8, growth: 1.6, max: [8, 4], desc: 'Wisps catch more at a time.' },
      { id: 'fresh', name: 'Fresh Glow', base: 1e9, growth: 2.2, max: [3, 2], desc: 'Caught cinders are worth 20% more.' },
      { id: 'swarm', name: 'Swarm Song', base: 1e12, growth: 3, max: [1, 1], req: 8, maxAbs: 3, desc: 'Wisps catch 25% more often.' },
    ],
    kinship: [
      { n: 10, id: 'wisp10', desc: 'Glow: Sunmote gifts last 50% longer' },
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
  { id: 'molten', name: 'Molten Skulls', cost: 1, desc: 'Bonkers hit twice as hard while the Ember is hot (Heat 50+).' },
  { id: 'deep', name: 'Deep Pockets', cost: 1, desc: 'Haulers carry twice as much.' },
  { id: 'bigheap', name: 'Bottomless Pit', cost: 1, desc: 'The heap holds twice as much, so a full heap burns twice the Warmth.' },
  { id: 'emberheart', name: 'Ember Heart', cost: 2, desc: 'The burning heap makes 50% more Warmth.' },
  { id: 'frostbite', name: 'Frostbite', cost: 1, desc: 'The Ember can be chilled twice as much, and cracks hit 50% harder.' },
  { id: 'huddle', name: 'Big Huddle', cost: 2, desc: 'Huddle doubled: every Nub you house makes all Nubs work 2% harder.' },
  { id: 'whisper', name: 'Wind Whisperer', cost: 1, desc: 'Kiters never drop cinders and fly 50% faster.' },
  { id: 'tunnels', name: 'Tunnel Vision', cost: 1, desc: 'Diggers dig twice as fast.' },
  { id: 'avalanche', name: 'Avalanche', cost: 2, desc: 'Boulders hit 2.5× harder.' },
  { id: 'golden', name: 'Golden Hour', cost: 1, desc: 'Sunmotes show up twice as often.' },
  { id: 'ashfall', name: 'Ashfall', cost: 2, desc: 'Cinders that spill off a full heap give three times the Warmth.' },
  { id: 'secondwind', name: 'Second Wind', cost: 1, desc: 'While you’re away, the valley keeps going at full speed instead of half.' },
  { id: 'fever', name: 'Spring Fever', cost: 1, req: 9, desc: 'Every Nub works 25% harder.' },
];

// Hearth combos: owning both items of a pair adds a bonus.
export const HEARTH_COMBOS = [
  { id: 'steam', a: 'molten', b: 'frostbite', name: 'Steam Burst', desc: 'Cracks hit twice as hard.' },
  { id: 'bighaul', a: 'deep', b: 'bigheap', name: 'Big Haul', desc: 'Haulers carry 50% more.' },
  { id: 'wildfire', a: 'emberheart', b: 'ashfall', name: 'Wildfire', desc: 'Spilled cinders give twice the Warmth.' },
  { id: 'express', a: 'whisper', b: 'tunnels', name: 'Express Lanes', desc: 'Kiters fly and Diggers dig 25% faster.' },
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
  { id: 'autopoke', name: 'Poking Pal', cat: 'auto', cost: [3, 1], max: 1, desc: 'A helper Nub pokes the Ember 3 times a second for you, forever.' },
  { id: 'keepbuild', name: 'Standing Stones', cat: 'start', cost: [4, 1], max: 1, desc: 'Your buildings stay built when you Rekindle.' },
  { id: 'startnubs', name: 'Old Friends', cat: 'start', cost: [4, 1.8], max: 5, desc: 'Each run starts with 5 extra Burrows.' },
  { id: 'autoburrow', name: 'Burrow Planner', cat: 'auto', cost: [6, 1], max: 1, desc: 'Digs a Burrow for you whenever every Nub is busy.' },
  { id: 'dmg', name: 'Brighter Stars', cat: 'mult', cost: [5, 1.6], max: 12, desc: 'Everything hits 50% harder.' },
  { id: 'coll', name: 'Steadier Paws', cat: 'mult', cost: [5, 1.6], max: 12, desc: 'Every collector gathers 50% more.' },
  { id: 'warm', name: 'Old Warmth', cat: 'mult', cost: [6, 1.6], max: 12, desc: 'The burning heap makes 50% more Warmth.' },
  { id: 'value', name: 'Starlit Cinders', cat: 'mult', cost: [8, 1.7], max: 10, desc: 'Every cinder is worth double.' },
  { id: 'autosun', name: 'Sunmote Snare', cat: 'auto', cost: [12, 1], max: 1, desc: 'Sunmotes are caught for you.' },
  { id: 'autohire', name: 'Hiring Horn', cat: 'auto', cost: [18, 1], max: 1, req: { best: 4 }, desc: 'Hires Nubs for you (switch it on or off per building). It never spends more than a quarter of your cinders at once.' },
  { id: 'heart', name: 'Warm Start', cat: 'start', cost: [15, 2], max: 3, req: { best: 4 }, desc: 'Each run starts with 1 extra Heartcoal.' },
  { id: 'autohearth', name: 'Hearth Keeper', cat: 'auto', cost: [20, 1], max: 1, req: { best: 5 }, desc: 'Buys back last run’s Hearth upgrades for you as Heartcoals come in.' },
  { id: 'autoup', name: 'Tinker Guild', cat: 'auto', cost: [35, 1], max: 1, req: { best: 5 }, desc: 'Buys upgrades for you (switch it on or off per building). It never spends more than a quarter of your cinders at once.' },
  { id: 'whistle', name: 'Foreman’s Line', cat: 'start', cost: [8, 1], max: 1, req: { best: 3 }, desc: 'Every run starts with the Foreman’s Whistle.' },
  { id: 'tools', name: 'Heirloom Tools', cat: 'start', cost: [12, 2], max: 3, req: { best: 4 }, desc: 'Every run starts with a free level of each building’s first upgrade (one more per level).' },
  { id: 'pouch', name: 'Heartcoal Pouch', cat: 'start', cost: [25, 2], max: 2, req: { best: 5 }, desc: 'Up to 2 unspent Heartcoals carry over to the next run (2 more per level).' },
  { id: 'headstart', name: 'Ember Memory', cat: 'start', cost: [40, 2.2], max: 3, req: { best: 5 }, desc: 'Each run starts one Thaw ahead, with that Thaw’s Heartcoal.' },
];

// ---------------------------------------------------------------- challenges (after the first finish)
// Each is a special new winter with one rule changed; reaching Thaw 10 completes it.
export const CHALLENGES = [
  { id: 'winter', name: 'Long Winter', desc: 'Every Thaw needs 3× the Warmth.' },
  { id: 'frozen', name: 'Frozen Hearth', desc: 'No Hearth upgrades this winter.' },
  { id: 'hamlet', name: 'Hamlet', desc: 'The hillside only fits 25 Burrows.' },
  { id: 'bare', name: 'Bare Hands', desc: 'Your Stars perks, automation included, sleep this winter.' },
];
export const LONG_WINTER_MULT = 3;
export const HAMLET_BURROWS = 25;

// ---------------------------------------------------------------- thaw milestones (displayed)
export const THAW_NAMES = [
  'Deep Frost', 'First Drip', 'Slush', 'Mud Season', 'Green Shoots', 'Meltwater',
  'Buds', 'Birdsong', 'Blossom', 'Warm Winds', 'Spring',
];

export function thawThreshold(k) {
  return THAW_TABLE[Math.max(0, Math.min(THAW_TABLE.length - 1, k))];
}
