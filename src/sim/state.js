// Game state creation and (de)serialisation. Only plain data is persisted; entities
// (units, sparks, …) are transient and rebuilt from unit counts on load.
import { BUILDINGS, BUILDING_ORDER, NCOLS, START_BURROWS, VERSION, HEARTH, MAX_THAW, MAX_BURROWS, NUBS_PER_BURROW, START_CINDERS, PERKS, STOKE_MAX, CHALLENGES, VALLEY, VALLEY_EVENTS } from '../config.js';
import { initTransient, inFlightPieces, carriedPieces } from './world.js';
import { ACHIEVEMENTS } from './achievements.js';

export function defaultSettings() {
  return {
    volume: 0.6,
    music: true,
    sfx: true,
    musicVol: 1,
    sfxVol: 1,
    particles: 'high',
    numbers: 'short',
    hints: true,
    shake: true,
    flash: true, // full-screen flashes (Thaw, Rekindle)
    notify: false, // notify when a Thaw should be ready while away
    lastBackup: 0, // when the save was last exported (ms)
    backupSnooze: 0, // "Later" on the backup reminder (ms)
  };
}

export function defaultMeta() {
  return {
    starlight: 0,
    starlightEarned: 0,
    perks: {},
    runs: 1,
    bestThaw: 0,
    rekindles: [], // playTime of each rekindle
    history: [], // finished runs: { thaw, sec, gain } (saves from before this field have fewer entries)
    finishedAt: 0, // play time when the Sunspire was first built (0 = not yet)
    challenges: {}, // challenge id -> true once completed
    achievements: {}, // achievement id -> play time when earned
    hearthMemory: [], // Hearth ids owned at the last rekindle (for Hearth Keeper)
    auto: { poke: true, burrow: true, sun: true, hearth: true, hire: {}, up: {} },
  };
}

export function createState(seed = 12345) {
  const b = {};
  for (const id of BUILDING_ORDER) {
    const def = BUILDINGS[id];
    b[id] = { built: def.buildCost === 0 && !(def.unlock && (def.unlock.thaw || def.unlock.lifetime)), count: 0, up: {} };
  }
  b.haul.count = 1; // start with one hauler
  const S = {
    v: VERSION,
    seed: seed | 0,
    rng: seed | 0,
    time: 0,
    cinders: START_CINDERS,
    heartcoals: 0,
    heartcoalsEarned: 0,
    thaw: 0,
    warmth: 0,
    heat: 0,
    chill: 0,
    burrows: START_BURROWS,
    b,
    hearth: {},
    heap: new Array(NCOLS).fill(0),
    stoke: 0, // Foreman's Whistle: share of deliveries sent to the fire
    sunmote: { timer: 75, active: null },
    buffs: [],
    ended: null,
    acc: { spawned: 0, deposited: 0, burned: 0, lost: 0, sunk: 0 },
    stats: {
      playTime: 0, offlineTime: 0, offlineGained: 0, pokes: 0, lifetime: 0, spent: 0, damage: 0,
      sunmotes: 0, thawTimes: [], maxCps: 0, purchases: 0, lastPurchaseAt: 0, startedAt: 0, cracks: 0,
    },
    rate: { t: 0, win: 0, winW: 0, cps: 0, wps: 0, n: 0 },
    settings: defaultSettings(),
    hints: {},
    savedAt: 0,
    runStart: 0,
    meta: defaultMeta(),
    challenge: null, // challenge id for this winter, or null
    valley: { timer: VALLEY.firstGap, id: null, t: 0 }, // valley event: time to the next one, or the one running
  };
  initTransient(S);
  return S;
}

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clampInt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.floor(num(v, d))));

export function serialize(S) {
  // Pieces that are mid-air or being carried are not persisted; book them as lost so
  // piece accounting stays exact across a save/load.
  const transit = inFlightPieces(S) + carriedPieces(S);
  const b = {};
  for (const id of BUILDING_ORDER) b[id] = { built: S.b[id].built, count: S.b[id].count, up: { ...S.b[id].up } };
  return {
    v: VERSION,
    seed: S.seed,
    rng: S.rng,
    time: S.time,
    cinders: S.cinders,
    heartcoals: S.heartcoals,
    heartcoalsEarned: S.heartcoalsEarned,
    thaw: S.thaw,
    warmth: S.warmth,
    heat: S.heat,
    chill: S.chill,
    burrows: S.burrows,
    b,
    hearth: { ...S.hearth },
    heap: Array.from(S.heap),
    stoke: S.stoke,
    sunmote: { timer: S.sunmote.timer, active: S.sunmote.active ? { ...S.sunmote.active } : null },
    buffs: S.buffs.map((x) => ({ ...x })),
    ended: S.ended ? { ...S.ended } : null,
    acc: { ...S.acc, lost: S.acc.lost + transit },
    stats: { ...S.stats, thawTimes: [...S.stats.thawTimes] },
    challenge: S.challenge,
    valley: { timer: S.valley.timer, id: S.valley.id, t: S.valley.t },
    rate: { ...S.rate },
    settings: { ...S.settings },
    hints: { ...S.hints },
    savedAt: S.savedAt,
    runStart: S.runStart,
    meta: {
      ...S.meta,
      perks: { ...S.meta.perks },
      rekindles: [...S.meta.rekindles],
      history: S.meta.history.map((r) => ({ ...r })),
      challenges: { ...S.meta.challenges },
      achievements: { ...S.meta.achievements },
      hearthMemory: [...S.meta.hearthMemory],
      auto: { ...S.meta.auto, hire: { ...S.meta.auto.hire }, up: { ...S.meta.auto.up } },
    },
  };
}

/**
 * Builds a valid state from untrusted saved data. Unknown/invalid fields fall back to
 * defaults. Throws only if `data` is not an object at all.
 */
export function deserialize(data) {
  if (!data || typeof data !== 'object') throw new Error('Save data is not an object');
  if (num(data.v, 0) > VERSION) throw new Error('Save is from a newer version');
  const S = createState(num(data.seed, 12345));
  S.rng = num(data.rng, S.seed) | 0;
  S.time = Math.max(0, num(data.time));
  S.cinders = Math.max(0, num(data.cinders));
  S.heartcoalsEarned = clampInt(data.heartcoalsEarned, 0, 100, 0);
  S.thaw = clampInt(data.thaw, 0, MAX_THAW, 0);
  S.warmth = Math.max(0, num(data.warmth));
  S.heat = Math.max(0, Math.min(100, num(data.heat)));
  S.chill = Math.max(0, num(data.chill));
  S.burrows = clampInt(data.burrows, 1, MAX_BURROWS, 1);
  if (data.b && typeof data.b === 'object') {
    for (const id of BUILDING_ORDER) {
      const src = data.b[id];
      if (!src || typeof src !== 'object') continue;
      S.b[id].built = !!src.built || S.b[id].built;
      S.b[id].count = BUILDINGS[id].hire ? clampInt(src.count, 0, 10000, 0) : 0;
      S.b[id].up = {};
      if (src.up && typeof src.up === 'object') {
        for (const u of BUILDINGS[id].upgrades) {
          const l = clampInt(src.up[u.id], 0, 1000, 0);
          if (l > 0) S.b[id].up[u.id] = l;
        }
      }
    }
  }
  S.hearth = {};
  let spentCoals = 0;
  if (data.hearth && typeof data.hearth === 'object') {
    for (const h of HEARTH) {
      if (data.hearth[h.id] === true) {
        S.hearth[h.id] = true;
        spentCoals += h.cost;
      }
    }
  }
  S.heartcoals = clampInt(data.heartcoals, 0, 100, 0);
  // Integrity: never more coals (spent + unspent) than earned.
  if (spentCoals + S.heartcoals > S.heartcoalsEarned) {
    S.hearth = {};
    S.heartcoals = S.heartcoalsEarned;
  }
  if (Array.isArray(data.heap) && data.heap.length === NCOLS) {
    for (let c = 0; c < NCOLS; c++) S.heap[c] = Math.max(0, num(data.heap[c]));
  }
  // (Older saves had a Foreman heap threshold and a Rest toggle; both are gone and ignored.)
  S.stoke = Math.max(0, Math.min(STOKE_MAX, num(data.stoke)));
  if (data.sunmote && typeof data.sunmote === 'object') {
    S.sunmote.timer = Math.max(0, num(data.sunmote.timer, 75));
    const a = data.sunmote.active;
    S.sunmote.active = a && typeof a === 'object' ? { t: Math.max(0, num(a.t)), ph: num(a.ph) } : null;
  }
  S.buffs = Array.isArray(data.buffs)
    ? data.buffs.filter((x) => x && typeof x.id === 'string' && ['frenzy', 'rush', 'rally'].includes(x.id)).map((x) => ({ id: x.id, t: Math.max(0, num(x.t)) }))
    : [];
  S.ended = data.ended && typeof data.ended === 'object'
    ? { playTime: num(data.ended.playTime), simTime: num(data.ended.simTime) } : null;
  if (data.acc && typeof data.acc === 'object') {
    for (const k of Object.keys(S.acc)) S.acc[k] = Math.max(0, num(data.acc[k]));
  }
  if (data.stats && typeof data.stats === 'object') {
    for (const k of Object.keys(S.stats)) {
      if (k === 'thawTimes') {
        S.stats.thawTimes = Array.isArray(data.stats.thawTimes) ? data.stats.thawTimes.map((x) => num(x)).slice(0, MAX_THAW) : [];
      } else {
        S.stats[k] = num(data.stats[k], S.stats[k]);
      }
    }
  }
  if (data.rate && typeof data.rate === 'object') {
    for (const k of Object.keys(S.rate)) S.rate[k] = Math.max(0, num(data.rate[k]));
  }
  if (data.settings && typeof data.settings === 'object') {
    const d = defaultSettings();
    for (const k of Object.keys(d)) {
      if (typeof data.settings[k] === typeof d[k]) S.settings[k] = data.settings[k];
    }
    S.settings.volume = Math.max(0, Math.min(1, num(S.settings.volume, d.volume)));
    S.settings.musicVol = Math.max(0, Math.min(1, num(S.settings.musicVol, d.musicVol)));
    S.settings.sfxVol = Math.max(0, Math.min(1, num(S.settings.sfxVol, d.sfxVol)));
  }
  if (data.hints && typeof data.hints === 'object') {
    for (const k of Object.keys(data.hints)) if (data.hints[k] === true) S.hints[k] = true;
  }
  S.savedAt = num(data.savedAt, 0);
  S.runStart = Math.max(0, num(data.runStart, 0));
  S.meta = readMeta(data.meta);
  S.challenge = CHALLENGES.some((c) => c.id === data.challenge) ? data.challenge : null;
  if (data.valley && typeof data.valley === 'object') {
    const ok = VALLEY_EVENTS.some((e) => e.id === data.valley.id);
    S.valley = { timer: Math.max(0, num(data.valley.timer, VALLEY.firstGap)), id: ok ? data.valley.id : null, t: ok ? Math.max(0, num(data.valley.t)) : 0 };
  }
  // Saves from before finishedAt existed: a built Sunspire means the game was finished.
  if (!S.meta.finishedAt && S.ended) S.meta.finishedAt = S.ended.playTime || 1;
  // Units must never exceed nubs; a unit count implies its building exists.
  const maxNubs = MAX_BURROWS * NUBS_PER_BURROW;
  let used = 0;
  for (const id of BUILDING_ORDER) used += S.b[id].count;
  while (used > maxNubs) {
    // impossible save: trim the largest unit count until it fits the hillside
    let big = BUILDING_ORDER[0];
    for (const id of BUILDING_ORDER) if (S.b[id].count > S.b[big].count) big = id;
    const cut = Math.min(S.b[big].count, used - maxNubs);
    S.b[big].count -= cut;
    used -= cut;
  }
  for (const id of BUILDING_ORDER) if (S.b[id].count > 0) S.b[id].built = true;
  if (used > S.burrows * NUBS_PER_BURROW) S.burrows = Math.min(MAX_BURROWS, Math.ceil(used / NUBS_PER_BURROW));
  // Rebuilding units consumes random numbers; restore the saved generator afterwards so a
  // reloaded game continues exactly where it left off.
  const rng = S.rng;
  initTransient(S);
  S.rng = rng;
  return S;
}

function readMeta(m) {
  const meta = defaultMeta();
  if (!m || typeof m !== 'object') return meta;
  meta.starlightEarned = Math.max(0, Math.floor(num(m.starlightEarned)));
  meta.runs = clampInt(m.runs, 1, 1e6, 1);
  meta.bestThaw = clampInt(m.bestThaw, 0, MAX_THAW, 0);
  meta.rekindles = Array.isArray(m.rekindles) ? m.rekindles.map((x) => num(x)).slice(0, 1000) : [];
  meta.finishedAt = Math.max(0, num(m.finishedAt));
  if (m.challenges && typeof m.challenges === 'object') for (const c of CHALLENGES) if (m.challenges[c.id] === true) meta.challenges[c.id] = true;
  if (m.achievements && typeof m.achievements === 'object') {
    for (const a of ACHIEVEMENTS) if (typeof m.achievements[a.id] === 'number' && Number.isFinite(m.achievements[a.id])) meta.achievements[a.id] = Math.max(0, m.achievements[a.id]);
  }
  meta.history = Array.isArray(m.history)
    ? m.history.filter((r) => r && typeof r === 'object').slice(-200).map((r) => ({ thaw: clampInt(r.thaw, 0, MAX_THAW, 0), sec: Math.max(0, num(r.sec)), gain: Math.max(0, Math.floor(num(r.gain))) }))
    : [];
  let spent = 0;
  if (m.perks && typeof m.perks === 'object') {
    for (const p of PERKS) {
      const l = clampInt(m.perks[p.id], 0, p.max, 0);
      if (l > 0) {
        meta.perks[p.id] = l;
        for (let i = 0; i < l; i++) spent += Math.ceil(p.cost[0] * Math.pow(p.cost[1], i));
      }
    }
  }
  meta.starlight = Math.max(0, Math.floor(num(m.starlight)));
  if (spent + meta.starlight > meta.starlightEarned) {
    // Tampered/corrupt: refund everything rather than trusting the perk list.
    meta.perks = {};
    meta.starlight = meta.starlightEarned;
  }
  meta.hearthMemory = Array.isArray(m.hearthMemory) ? m.hearthMemory.filter((id) => HEARTH.some((h) => h.id === id)) : [];
  if (m.auto && typeof m.auto === 'object') {
    for (const k of ['poke', 'burrow', 'sun', 'hearth']) if (typeof m.auto[k] === 'boolean') meta.auto[k] = m.auto[k];
    for (const k of ['hire', 'up']) {
      if (m.auto[k] && typeof m.auto[k] === 'object') {
        for (const b of BUILDING_ORDER) if (m.auto[k][b] === false) meta.auto[k][b] = false;
      }
    }
  }
  return meta;
}

export function encodeSave(S) {
  const json = JSON.stringify(serialize(S));
  // base64 of UTF-8
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function decodeSave(str) {
  const bin = atob(String(str).trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return deserialize(JSON.parse(new TextDecoder().decode(bytes)));
}
