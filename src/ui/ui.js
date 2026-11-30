// DOM user interface. Builds each tab once per "structure signature" and updates the
// dynamic bits (text, disabled state) at ~8 Hz.
import {
  BUILDINGS, BUILDING_ORDER, HEARTH, PERKS, THAW_NAMES, MAX_THAW, SUNSPIRE_COST, REKINDLE_MIN_THAW, CRACK_MIN_HEAT, STOKE_MAX, CHALLENGES, HEARTH_COMBOS, VALLEY_EVENTS,
  BUFFS, NUBS_PER_BURROW, UNIT_TYPES,
} from '../config.js';
import * as E from '../sim/economy.js';
import { computeStats, getStats, idleNubs, totalNubs, kin, activePerks, hasCombo } from '../sim/stats.js';
import { ACHIEVEMENTS } from '../sim/achievements.js';
import { heapFill, thawNeed } from '../sim/world.js';
import { fmt, fmtInt, fmtPct, fmtTime, fmtClock, setNumberMode } from './format.js';
import { unitIcon } from '../render/sprites.js';

// ------------------------------------------------------------------ tiny DOM helper
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// Restartable one-shot CSS animation (purchase flash / refusal shake).
function flashOnce(el, cls) {
  el.classList.remove('bought', 'nope');
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(el._flashT);
  el._flashT = setTimeout(() => el.classList.remove(cls), 450);
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A pixel portrait of a Nub type (copied from the cached sprite, scaled up crisply by CSS).
function portrait(type, cls = 'portrait') {
  const src = unitIcon(type);
  const c = h('canvas', { class: cls, width: src.width, height: src.height, 'aria-hidden': 'true' });
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

// Press and hold a buy button to keep buying (after a short delay), like holding the Ember.
// `step` buys once and returns false to stop (refused, maxed, or the row was rebuilt).
function holdToRepeat(btn, step) {
  let timer = null;
  let repeated = false;
  const stop = () => {
    clearTimeout(timer);
    clearInterval(timer);
    timer = null;
  };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    repeated = false;
    stop();
    timer = setTimeout(() => {
      timer = setInterval(() => {
        if (!btn.isConnected || !step()) return stop();
        repeated = true;
      }, 110);
    }, 420);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  // The click that ends a hold must not buy one more.
  btn.addEventListener('click', (e) => {
    if (!repeated) return;
    repeated = false;
    e.stopImmediatePropagation();
  }, true);
}

function setText(el, txt) {
  if (el._t !== txt) {
    el._t = txt;
    el.textContent = txt;
  }
}

// What each upgrade changes, for "current → next" display.
// Upgrade previews: [stat, how to show a value, what it is]. Shown as "15 → 18 damage per poke".
const x1 = (v) => `×${v.toFixed(1)}`;
const EFFECT = {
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

const UNIT_LINE = {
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
const HEARTH_FOR = { molten: 'bonk', deep: 'haul', frostbite: 'sling', whisper: 'kite', tunnels: 'dig', avalanche: 'boulder' };

// Village roster sections, in valley order. readout(ui) is the live line in the section header.
const ROLES = [
  { id: 'strike', title: 'Strikers', blurb: 'knock cinders loose', members: ['bonk', 'sling', 'bellows', 'boulder'],
    readout: (ui) => `${fmt(ui.st.dps)} dmg/s` },
  { id: 'gather', title: 'Gatherers', blurb: 'bring them home', members: ['haul', 'kite', 'dig', 'wisp'],
    readout: (ui) => {
      const sh = ui.flowShare();
      return sh ? `carrying ${fmtPct(sh[0])} · spilling ${fmtPct(sh[2])}` : '';
    } },
];

function effectPair(S, b, id, n = 1) {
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
const DMG = { v: (S, st) => st.dps, f: (d) => `+${fmt(d)} dmg/s` };
const HIRE_METRIC = {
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
function valueIf(S, mutate, undo, fn) {
  mutate();
  try {
    return fn(computeStats(S));
  } finally {
    undo();
  }
}

function hireDelta(S, b, n) {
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

function burrowDelta(S, n) {
  const cur = getStats(S).huddle;
  const next = valueIf(S, () => { S.burrows += n; }, () => { S.burrows -= n; }, (st) => st.huddle);
  return `Houses ${NUBS_PER_BURROW * n} Nubs · all Nubs work +${fmtPct(next - cur)} harder (Huddle)`;
}

function effectNow(S, id) {
  const e = EFFECT[id];
  return e ? `${e[1](getStats(S)[e[0]])} ${e[2]}` : null;
}

// A line of story for each Thaw, shown in its banner.
const THAW_STORY = [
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
const SPOIL_EXTRA = { sling: ['snowball', 'snowballs', 'Chill', 'chilled'], kite: ['kite'], boulder: ['Boulder', 'Boulders'] };
let spoilKey = null;
let spoilRe = null;
function hiddenWords(S) {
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
function metSunmote(S) {
  return S.stats.sunmotes > 0 || !!S.sunmote.active || !!S.hints.sunmote || S.meta.runs > 1;
}
function metRekindle(S) {
  return S.meta.bestThaw >= REKINDLE_MIN_THAW || S.meta.starlightEarned > 0;
}
/** True if `text` names something the player hasn't unlocked yet. */
function spoils(S, text) {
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
function buyState(r, isMax) {
  if (r.ok) return 'ready';
  if (isMax) return 'maxed';
  if (r.code === E.FUNDS) return 'saving';
  if (r.code === E.LOCKED) return 'locked';
  return 'blocked';
}

function savingText(missing, w, fill) {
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
const HINTS = [
  { id: 'poke', text: 'Click the glowing Ember (or hold Space) to knock cinders loose.', when: () => true, done: (S) => S.stats.pokes >= 5 || activePerks(S).autopoke },
  { id: 'haul', text: 'Your Hauler carries cinders from the heap to the Hoard. Only delivered cinders count.', when: (S) => S.stats.pokes >= 5, done: (S, t) => S.stats.lifetime >= 20 && t > 6 },
  { id: 'hire', text: 'Hire a Bonker (Village tab, under Strikers) to strike the Ember for you.', when: (S) => S.cinders >= 10, done: (S) => S.b.bonk.count > 0 },
  { id: 'whois', text: 'Not sure who is who? Hover over a Nub or a building in the valley (tap on phones). Hovering a building in the Village marks its Nubs.', when: (S) => new Set(S.units.map((u) => u.type)).size >= 2, done: (S, t) => t > 16 },
  { id: 'burrow', text: 'No idle Nubs left! Dig a Burrow at the top of the Village tab: each one houses 2 more Nubs.', when: (S) => idleNubs(S) === 0, done: (S) => S.burrows > 1 },
  { id: 'warmth', text: 'Cinders left on the heap slowly burn, warming the frozen ground. Fill the Warmth bar to Thaw.', when: (S) => heapFill(S) > 0.3, done: (S, t) => t > 14 },
  { id: 'overflow', text: 'The heap is full, so it burns at top speed (good for Warmth). Extra cinders spill off: hire Gatherers to turn them into money, or dig a Deeper Pit to burn more at once.', when: (S) => S.time - S.lastOverflow < 1 && S.time > 120, done: (S, t) => t > 12 },
  { id: 'thaw1', text: 'Thaw! New cinders are worth ×3, and you earned a Heartcoal. Spend it in the Hearth tab.', when: (S) => S.thaw >= 1, done: (S, t) => Object.keys(S.hearth).length > 0 || t > 20 },
  { id: 'sunmote', text: 'A golden Sunmote! Click it (or press S) before it fades for a gift.', when: (S) => !!S.sunmote.active, done: (S, t) => S.stats.sunmotes > 0 || !S.sunmote.active },
  { id: 'rekindle', text: 'The stars are watching. Rekindle in the Stars tab: start over, keeping permanent Starlight upgrades and automation.', when: (S) => S.meta.bestThaw >= REKINDLE_MIN_THAW, done: (S, t) => S.meta.runs > 1 || t > 25 },
  { id: 'foreman', text: "Foreman’s Whistle: under Gatherers, slide how much of each delivery goes to the fire. More fire means faster Thaws but less money.", when: (S) => S.b.haul.up.foreman > 0, done: (S, t) => t > 18 },
];

let modalSeq = 0;

// ------------------------------------------------------------------ UI
export class UI {
  constructor(S, opts) {
    this.S = S;
    this.o = opts; // { save, exportSave, importSave, reset, audio, renderer, onSettings }
    this.tab = 'village';
    this.buyN = 1;
    this.vopen = null; // roster row expanded in the Village tab
    this.scrollMem = {};
    this.events = []; // recent events (Stats tab), newest first
    this.goalTarget = undefined;
    this.sig = '';
    this.updaters = [];
    this.hint = null;
    this.hintT = 0;
    this.lastThaw = S.thaw;
    this.lastSave = null; // { at: ms, ok }
    this.saveWarned = false;
  }

  get st() {
    return getStats(this.S);
  }

  mount() {
    this.hud = document.getElementById('hud');
    this.panel = document.getElementById('panel');
    this.toasts = document.getElementById('toasts');
    this.hintEl = document.getElementById('hint');
    this.goalEl = document.getElementById('goal');
    this.buildGoal();
    this.modalRoot = document.getElementById('modal-root');
    this.buildHud();
    this.tabsEl = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Panels', onkeydown: (e) => this.tabKey(e) });
    this.body = h('div', { class: 'tab-body', role: 'tabpanel', id: 'tab-body', tabindex: '0' });
    this.saveInd = h('div', { class: 'save-ind', 'aria-hidden': 'true' });
    const help = h('button', { class: 'help-btn', type: 'button', 'aria-label': 'How to play', title: 'How to play (H)', onclick: () => this.showGuide() }, '?');
    this.panel.append(h('div', { class: 'panel-head' }, this.tabsEl, help), this.body, this.saveInd);
    setNumberMode(this.S.settings.numbers);
    this.update(true);
  }

  // Called after every save (autosave, manual, on hide). Shows a brief "Saved" tick, and warns
  // once if the browser refuses to store the save.
  noteSaved(ok) {
    this.lastSave = { at: Date.now(), ok };
    if (!ok && !this.saveWarned) {
      this.saveWarned = true;
      this.toast("Couldn't save: browser storage is full or blocked. Use Options → Export to keep your progress.", 'warn');
    }
    if (ok) this.saveWarned = false;
    this.saveInd.textContent = ok ? '✓ Saved' : '⚠ Not saved';
    this.saveInd.classList.toggle('bad', !ok);
    this.saveInd.classList.remove('show');
    void this.saveInd.offsetWidth;
    this.saveInd.classList.add('show');
    clearTimeout(this.saveIndT);
    this.saveIndT = setTimeout(() => this.saveInd.classList.remove('show'), ok ? 1600 : 6000);
  }

  saveStatusText() {
    const s = this.lastSave;
    if (!s) return 'Not saved yet this session. Autosave runs every 10 seconds.';
    const ago = Math.max(0, (Date.now() - s.at) / 1000);
    const when = ago < 2 ? 'just now' : `${fmtTime(ago)} ago`;
    return s.ok ? `Last saved ${when}. Autosave runs every 10 seconds and when you leave.` : `Last save failed ${when}: browser storage is full or blocked. Export to keep your progress.`;
  }

  // -------------------------------------------------------------- HUD
  buildHud() {
    const el = {};
    el.cinders = h('div', { class: 'hud-cinders' });
    el.cps = h('div', { class: 'hud-cps' });
    el.thawNow = h('span');
    el.thawNext = h('span', { class: 'hud-next' });
    el.thawName = h('div', { class: 'hud-label' }, el.thawNow, el.thawNext);
    el.warmFill = h('div', { class: 'bar-fill warm' });
    el.warmText = h('div', { class: 'bar-text' });
    el.heapFill = h('div', { class: 'bar-fill heap' });
    el.heapText = h('div', { class: 'bar-text' });
    el.flow = h('div', { class: 'hud-flow', title: 'Where landed cinders go (last ~10 s): carried to the Hoard become Cinders, burned ones become Warmth, spilled ones fell off a full heap.' });
    el.chips = h('div', { class: 'chips' });
    // Chips are buttons: hover shows the title, a tap/click shows it as a toast (touch has no hover).
    const chip = (cls, title) => {
      const b = h('button', { type: 'button', class: `chip ${cls}`, title, 'aria-label': title, onclick: () => this.chipPop(b, title) });
      return b;
    };
    el.heat = chip('heat', 'Heat: your pokes and Puffers heat the Ember. Hotter means more cinders per hit and a faster-burning heap.');
    el.chill = chip('chill', 'Chill: snowballs chill the Ember; each point makes Bonkers hit 8% harder.');
    el.nubs = chip('nubs', 'Nubs: idle / total. Every hire needs an idle Nub; each Burrow houses 2.');
    el.coals = chip('coal', 'Heartcoals: +1 per Thaw. Spend them in the Hearth tab.');
    el.star = chip('star', 'Starlight: earned by Rekindling. Spend it in the Stars tab.');
    el.buffs = h('div', { class: 'buffs' });
    el.rek = h('button', { class: 'btn small rekindle-quick', onclick: () => this.confirmRekindle() });
    el.chips.append(el.nubs, el.heat, el.chill, el.coals, el.star);
    this.hud.append(
      h('div', { class: 'hud-left' }, el.cinders, el.cps, el.chips),
      h('div', { class: 'hud-mid' },
        el.thawName,
        this.hudBar('Warmth: fills as cinders burn on the heap. When full, the ground Thaws.', el.warmFill, el.warmText),
        this.hudBar('Heap: a full heap burns fastest (most Warmth). Extra cinders spill off unless Gatherers carry them home first.', el.heapFill, el.heapText)),
      el.flow,
      el.right = h('div', { class: 'hud-right' }, el.buffs, el.rek),
    );
    this.hudEl = el;
  }

  updateHud() {
    const S = this.S;
    const st = this.st;
    const el = this.hudEl;
    setText(el.cinders, `${fmt(S.cinders)} cinders`);
    setText(el.cps, `+${fmt(S.rate.cps)}/s`);
    const th = S.thaw;
    const ch = S.challenge && CHALLENGES.find((c) => c.id === S.challenge);
    setText(el.thawNow, `Thaw ${th}/${MAX_THAW} · ${THAW_NAMES[th]}${ch ? ` · ${ch.name}` : ''}`);
    setText(el.thawNext, th >= MAX_THAW ? '' : ` → ${THAW_NAMES[th + 1]}`);
    if (th < MAX_THAW) {
      const need = thawNeed(S);
      const f = Math.min(1, S.warmth / need);
      el.warmFill.style.width = `${(f * 100).toFixed(2)}%`;
      const eta = S.rate.wps > 0 ? (need - S.warmth) / S.rate.wps : Infinity;
      setText(el.warmText, `Warmth ${fmtPct(f, 1)}${Number.isFinite(eta) && eta < 360000 ? ` · ~${fmtTime(eta)}` : ''}`);
    } else {
      el.warmFill.style.width = '100%';
      setText(el.warmText, S.ended ? 'Spring has come' : 'Spring! Build the Sunspire');
    }
    const fill = heapFill(S);
    el.heapFill.style.width = `${(fill * 100).toFixed(1)}%`;
    const overflowing = S.time - S.lastOverflow < 1;
    el.heapFill.classList.toggle('over', overflowing);
    let status = '';
    if (overflowing) status = ' · burning fastest';
    setText(el.heapText, overflowing ? `Heap full${status}` : `Heap ${fmtPct(fill)}${status}`);
    setText(el.flow, this.flowText());
    setText(el.nubs, `🐾 ${idleNubs(S)}/${totalNubs(S)}`);
    el.heat.hidden = !(S.b.bellows.built || S.heat > 0.5);
    setText(el.heat, `🔥 ${S.heat.toFixed(0)}`);
    el.chill.hidden = !(S.b.sling.count > 0);
    setText(el.chill, `❄ ${S.chill.toFixed(1)}`);
    el.coals.hidden = S.heartcoalsEarned === 0;
    setText(el.coals, `♦ ${S.heartcoals}`);
    el.star.hidden = S.meta.starlightEarned === 0;
    setText(el.star, `✦ ${fmt(S.meta.starlight)}`);
    const vEv = S.valley.id && VALLEY_EVENTS.find((x) => x.id === S.valley.id);
    const bt = [...(vEv ? [`${vEv.name} ${Math.ceil(S.valley.t)}s`] : []), ...S.buffs.map((b) => `${BUFFS[b.id].name} ${Math.ceil(b.t)}s`)].join('  ');
    setText(el.buffs, bt);
    const can = E.checkRekindle(S).ok;
    if (can && el.rek.hidden && this.hudShown) el.rek.classList.add('arrive');
    el.rek.hidden = !can;
    this.hudShown = true;
    if (can) setText(el.rek, `✦ Rekindle +${E.rekindleGain(S)}`);
    el.right.hidden = !can && !bt;
  }

  // Share of landed cinders [carried home, burned, spilled], smoothed over ~10 s from the sim's
  // piece accounting (read-only). null until there is data.
  flowShare() {
    const S = this.S;
    const now = performance.now() / 1000;
    const a = S.acc;
    const f = this.flow || (this.flow = { t: now, dep: a.deposited, burn: a.burned, lost: a.lost, share: null });
    if (a.deposited < f.dep || a.burned < f.burn || a.lost < f.lost) Object.assign(f, { t: now, dep: a.deposited, burn: a.burned, lost: a.lost, share: null }); // Rekindle / import
    if (now - f.t >= 2) {
      const d = [a.deposited - f.dep, a.burned - f.burn, a.lost - f.lost];
      const tot = d[0] + d[1] + d[2];
      if (tot > 0) {
        const x = d.map((v) => v / tot);
        f.share = f.share ? f.share.map((v, i) => v * 0.6 + x[i] * 0.4) : x;
      }
      Object.assign(f, { t: now, dep: a.deposited, burn: a.burned, lost: a.lost });
    }
    return f.share;
  }

  flowText() {
    const S = this.S;
    const share = this.flowShare();
    const warm = S.thaw < MAX_THAW ? `+${fmt(S.rate.wps)} Warmth/s` : '';
    if (!share) return warm;
    const [c, b, l] = share;
    const parts = [`carried ${fmtPct(c)}`, `burned ${fmtPct(b)}`];
    if (l >= 0.005) parts.push(`spilled ${fmtPct(l)}`);
    return [warm, parts.join(' · ')].filter(Boolean).join('  ·  ');
  }

  // -------------------------------------------------------------- tabs
  visibleTabs() {
    const S = this.S;
    const t = [['village', 'Village']];
    if (S.thaw >= 1 || S.heartcoalsEarned > 0) t.push(['hearth', 'Hearth']);
    if (S.meta.bestThaw >= REKINDLE_MIN_THAW || S.meta.starlightEarned > 0) t.push(['stars', 'Stars']);
    t.push(['stats', 'Stats'], ['options', 'Options']);
    return t;
  }

  signature() {
    const S = this.S;
    const parts = [this.tab, this.vopen, S.challenge, S.meta.finishedAt > 0 ? 1 : 0, S.thaw, S.ended ? 1 : 0, S.meta.bestThaw, Object.keys(S.meta.perks).join(','), this.buyN];
    for (const b of BUILDING_ORDER) parts.push(S.b[b].built ? 1 : 0, E.isUnlocked(S, b) ? 1 : 0);
    parts.push(S.b.haul.up.foreman ? 1 : 0, this.visibleTabs().length, S.settings.numbers);
    return parts.join('|');
  }

  // Roving-tabindex tab list: ←/→ move between tabs, Home/End jump to the ends.
  tabKey(e) {
    const tabs = this.visibleTabs().map(([id]) => id);
    const i = tabs.indexOf(this.tab);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabs.length - 1;
    if (j == null) return;
    e.preventDefault();
    this.setTab(tabs[j]);
    this.tabsEl.querySelector(`[data-tab="${tabs[j]}"]`)?.focus();
  }

  setTab(t) {
    this.scrollMem[this.tab] = this.body.scrollTop; // each tab keeps its scroll position
    this.tab = t;
    this.S.hints[`seen_${t}`] = true;
    this.sig = '';
    this.update(true);
    this.body.scrollTop = this.scrollMem[t] || 0;
  }

  rebuild() {
    const S = this.S;
    this.updaters = [];
    // tabs
    this.tabsEl.replaceChildren(
      ...this.visibleTabs().map(([id, label]) =>
        h('button', {
          class: `tab${this.tab === id ? ' active' : ''}${(id === 'hearth' || id === 'stars') && !S.hints[`seen_${id}`] && this.tab !== id ? ' fresh' : ''}`,
          role: 'tab', id: `tab-${id}`, 'aria-selected': this.tab === id ? 'true' : 'false', 'aria-controls': 'tab-body',
          tabindex: this.tab === id ? '0' : '-1', 'data-tab': id, onclick: () => this.setTab(id),
        }, label)),
    );
    if (!this.visibleTabs().some(([id]) => id === this.tab)) this.tab = 'village';
    const body = this[`tab_${this.tab}`]();
    this.body.setAttribute('aria-labelledby', `tab-${this.tab}`);
    this.body.replaceChildren(body);
  }

  update(force = false) {
    const S = this.S;
    if (S.settings.numbers) setNumberMode(S.settings.numbers);
    const sig = this.signature();
    if (force || sig !== this.sig) {
      this.sig = sig;
      this.rebuild();
    }
    this.updateHud();
    for (const u of this.updaters) u();
    this.updateHint();
    this.updateGoal();
    this.updateTitle();
    this.sampleIncome();
    if (!this.nudgeShown && ((this.nudgeT = (this.nudgeT || 0) + 1) % 40 === 0)) this.checkBackupNudge();
  }

  // What the player has of each currency, and how fast it grows (per second; 0 if it
  // only arrives in steps).
  wallet(currency) {
    const S = this.S;
    if (currency === 'heartcoals') return { have: S.heartcoals, rate: 0, unit: '♦' };
    if (currency === 'starlight') return { have: S.meta.starlight, rate: 0, unit: '✦' };
    return { have: S.cinders, rate: S.rate.cps, unit: '' };
  }

  /**
   * A buy row with live cost and one of five states (see BUY_STATE). The row always has
   * the same three lines, so its height never changes as affordability flips.
   *   price()  numeric cost in `currency`, for progress + time-to-afford (optional)
   *   maxed()  true when there is nothing left to buy here (optional)
   */
  buyButton({ label, cost, check, onBuy, extra, price, maxed, maxedLabel = 'MAX', currency = 'cinders' }) {
    const name = h('span', { class: 'b-name' });
    const costEl = h('span', { class: 'b-cost' });
    const badge = h('span', { class: 'b-badge', hidden: true });
    const why = h('span', { class: 'b-why' });
    const ex = h('span', { class: 'b-extra' });
    const prog = h('span', { class: 'b-prog', 'aria-hidden': 'true' });
    // aria-disabled (not disabled) keeps the row focusable so keyboard and screen-reader users
    // can reach it and hear why it can't be bought; the economy rejects the purchase anyway.
    const btn = h('button', { class: 'buy', type: 'button', onclick: () => {
      const r = onBuy();
      flashOnce(btn, r && !r.ok ? 'nope' : 'bought');
      if (r && !r.ok) this.o.audio.error();
      this.update();
    } }, h('span', { class: 'b-top' }, name, costEl, badge), ex, why, prog);
    holdToRepeat(btn, () => {
      if (!check().ok) return false;
      const r = onBuy();
      if (!r || !r.ok) return false;
      flashOnce(btn, 'bought');
      this.update();
      return true;
    });
    let state = '';
    // Rows that are already maxed when the tab is built drop their status line (they stay maxed
    // until a Thaw, which rebuilds the tab). Rows that become maxed later keep their height, so
    // nothing moves under the cursor while you are clicking.
    let compact = !!maxed && maxed();
    if (compact) btn.classList.add('compact');
    this.updaters.push(() => {
      setText(name, typeof label === 'function' ? label() : label);
      const r = check();
      const isMax = !r.ok && !!maxed && maxed();
      if (compact && !isMax) {
        compact = false; // e.g. Hearth respec
        btn.classList.remove('compact');
      }
      const next = buyState(r, isMax);
      if (next !== state) {
        if (state) btn.classList.remove(state);
        btn.classList.add(next);
        state = next;
      }
      btn.setAttribute('aria-disabled', r.ok ? 'false' : 'true');
      costEl.hidden = isMax;
      badge.hidden = !isMax;
      if (isMax) {
        setText(badge, maxedLabel);
        badge.title = r.rises ? 'Cap rises at the next Thaw' : '';
      }
      else {
        const c = cost();
        setText(costEl, c == null ? '' : c);
      }
      let status = '';
      let fill = 0;
      if (next === 'saving' && price) {
        const w = this.wallet(currency);
        const p = price();
        fill = p > 0 ? Math.min(1, w.have / p) : 0;
        status = savingText(p - w.have, w, fill);
      } else if (next === 'maxed') {
        status = r.rises ? 'Cap rises at the next Thaw' : '';
      } else if (next === 'locked') {
        status = `🔒 ${r.reason}`;
      } else if (next === 'blocked') {
        status = r.reason;
      }
      setText(why, status);
      why.className = `b-why${next === 'blocked' ? ' blocked' : ''}`;
      const wpct = `${(fill * 100).toFixed(1)}%`;
      if (prog._w !== wpct) {
        prog._w = wpct;
        prog.style.width = wpct;
      }
      setText(ex, extra ? extra() : '');
    });
    return btn;
  }

  toggle(label, get, set, title) {
    const input = h('input', { type: 'checkbox' });
    input.addEventListener('change', () => {
      set(input.checked);
      this.update();
    });
    this.updaters.push(() => {
      if (input.checked !== !!get()) input.checked = !!get();
    });
    return h('label', { class: 'toggle', title }, input, h('span', {}, label));
  }

  // -------------------------------------------------------------- village (roster)
  // The Village is a roster grouped by what Nubs do, in valley order: Strikers knock cinders
  // loose near the Ember, Gatherers carry them toward the Hoard. Each Nub type is one row with
  // its hire button; clicking a row opens its upgrades, Kinship and automation (one at a time).

  // Buildings the roster shows: every built or unlocked one, plus one teaser for the next
  // locked building.
  villageList() {
    const S = this.S;
    const list = [];
    let teaser = false;
    for (const b of BUILDING_ORDER) {
      if (b === 'hoard' || S.b[b].built) list.push({ b, kind: 'built' });
      else if (E.isUnlocked(S, b)) list.push({ b, kind: 'new' });
      else if (!teaser) {
        teaser = true;
        list.push({ b, kind: 'locked' });
      }
    }
    return list;
  }

  // Upgrades in this building the player could buy right now (0 when automation buys them).
  upgradesReady(b) {
    const S = this.S;
    if (activePerks(S).autoup && E.autoOn(S, 'up', b)) return 0;
    return BUILDINGS[b].upgrades.filter((u) => E.checkUpgrade(S, b, u.id).ok).length;
  }

  toggleRow(b) {
    const opening = this.vopen !== b;
    this.vopen = opening ? b : null;
    const top = this.body.scrollTop;
    this.update(true);
    this.body.scrollTop = top;
    this.body.querySelector(`[data-row="${b}"] .rr-head`)?.focus();
    if (opening && b !== 'hoard') this.o.renderer?.pulse(b, 2.5);
  }

  // Open a building's row (from the valley, the Next goal or a hint) and bring it into view.
  selectBuilding(b) {
    this.vopen = b;
    this.update(true);
    this.body.querySelector(`[data-row="${b}"]`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }

  // A compact buy button for roster rows: same five states as buy rows, a fill that shows
  // progress while saving up, and the reason in its tooltip when it can't be bought.
  actButton({ label, check, onBuy, price, name }) {
    const S = this.S;
    const btn = h('button', { class: 'act', type: 'button', onclick: () => {
      const r = onBuy();
      flashOnce(btn, r && !r.ok ? 'nope' : 'bought');
      if (r && !r.ok) this.o.audio.error();
      this.update();
    } });
    holdToRepeat(btn, () => {
      if (!check().ok) return false;
      const r = onBuy();
      if (!r || !r.ok) return false;
      flashOnce(btn, 'bought');
      this.update();
      return true;
    });
    let state = '';
    this.updaters.push(() => {
      const r = check();
      const next = buyState(r, false);
      if (next !== state) {
        if (state) btn.classList.remove(state);
        btn.classList.add(next);
        state = next;
      }
      const text = label();
      setText(btn, text);
      btn.setAttribute('aria-disabled', r.ok ? 'false' : 'true');
      const why = r.ok ? '' : r.reason;
      if (btn._why !== why || btn._text !== text) {
        btn._why = why;
        btn._text = text;
        btn.title = why;
        btn.setAttribute('aria-label', `${name}: ${text}${why ? `. ${why}` : ''}`);
      }
      const p = next === 'saving' && price ? `${Math.min(100, (S.cinders / Math.max(1e-9, price())) * 100).toFixed(1)}%` : '0%';
      if (btn._p !== p) {
        btn._p = p;
        btn.style.setProperty('--p', p);
      }
    });
    return btn;
  }

  tab_village() {
    const S = this.S;
    const wrap = h('div', { class: 'village' });
    const modes = [1, 10, 100, 'max'];
    wrap.append(h('div', { class: 'buy-mode' }, h('span', {}, 'Buy'),
      ...modes.map((m) => h('button', { class: `chipbtn${this.buyN === m ? ' active' : ''}`, onclick: () => { this.buyN = m; this.update(); } }, m === 'max' ? 'Max' : `×${m}`))));
    if (S.thaw >= MAX_THAW || S.ended) wrap.append(this.sunspireCard());
    const hub = this.autoHub();
    if (hub) wrap.append(hub);
    wrap.append(this.nubBar());

    const list = this.villageList();
    const kindOf = Object.fromEntries(list.map((x) => [x.b, x.kind]));
    if (this.vopen && !kindOf[this.vopen]) this.vopen = null;
    for (const role of ROLES) {
      const members = role.members.filter((b) => kindOf[b] === 'built' || kindOf[b] === 'new');
      if (!members.length) continue;
      const read = h('span', { class: 'rsec-read' });
      this.updaters.push(() => setText(read, role.readout(this)));
      wrap.append(
        h('div', { class: 'rsec-head' }, h('span', { class: 'rsec-title' }, role.title, h('span', { class: 'rsec-blurb' }, role.blurb)), read),
        h('div', { class: 'rgroup' }, ...members.map((b) => this.rosterRow(b, kindOf[b]))));
      if (role.id === 'gather' && S.b.haul.up.foreman) wrap.append(this.stokeControl());
    }
    const hread = h('span', { class: 'rsec-read' });
    this.updaters.push(() => setText(hread, `heap ${fmt(this.st.heapCap)} · value ×${fmt(this.st.valuePerPiece)}`));
    wrap.append(
      h('div', { class: 'rsec-head' }, h('span', { class: 'rsec-title' }, 'Hoard', h('span', { class: 'rsec-blurb' }, 'heap, value, your pokes')), hread),
      h('div', { class: 'rgroup' }, this.rosterRow('hoard', 'built')));
    const soon = list.find((x) => x.kind === 'locked');
    if (soon) wrap.append(h('div', { class: 'rr-soon', id: `card-${soon.b}`, 'data-row': soon.b }, h('b', {}, '???'), ` · ${E.unlockText(soon.b)}. Keep going to find out what it is.`));
    return wrap;
  }

  // Every automation switch in one place (per-Nub switches stay in each row for fine control).
  autoHub() {
    const S = this.S;
    const P = activePerks(S);
    const ALL_UP = Object.keys(BUILDINGS);
    const items = [];
    if (P.autopoke) items.push(['Poking Pal', () => E.autoOn(S, 'poke'), (v) => E.setAuto(S, 'poke', null, v)]);
    if (P.autosun) items.push(['Sunmote Snare', () => E.autoOn(S, 'sun'), (v) => E.setAuto(S, 'sun', null, v)]);
    if (P.autoburrow) items.push(['Dig Burrows', () => E.autoOn(S, 'burrow'), (v) => E.setAuto(S, 'burrow', null, v)]);
    if (P.autohearth) items.push(['Hearth Keeper', () => E.autoOn(S, 'hearth'), (v) => E.setAuto(S, 'hearth', null, v)]);
    if (P.autohire) items.push(['Hire (all Nubs)', () => UNIT_TYPES.every((b) => E.autoOn(S, 'hire', b)), (v) => UNIT_TYPES.forEach((b) => E.setAuto(S, 'hire', b, v))]);
    if (P.autoup) items.push(['Upgrades (all)', () => ALL_UP.every((b) => E.autoOn(S, 'up', b)), (v) => ALL_UP.forEach((b) => E.setAuto(S, 'up', b, v))]);
    if (!items.length) return null;
    const all = (v) => {
      for (const it of items) it[2](v);
      this.update(true);
    };
    return h('div', { class: 'card autohub' },
      h('div', { class: 'card-title' }, h('span', {}, 'Automation'),
        h('span', { class: 'row' },
          h('button', { class: 'btn small', type: 'button', onclick: () => all(true) }, 'All on'),
          h('button', { class: 'btn small', type: 'button', onclick: () => all(false) }, 'All off'))),
      h('div', { class: 'autogrid' }, ...items.map(([label, get, set]) => this.toggle(label, get, (v) => {
        set(v);
        this.update(true);
      }))));
  }

  // Idle Nubs gate every hire, so they and the Dig Burrow button sit at the top.
  nubBar() {
    const S = this.S;
    const bar = h('div', { class: 'nubbar' });
    const info = h('span', { class: 'nb-info' });
    const sub = h('span', { class: 'nb-sub' });
    // ×10/×100 stop at the hillside's limit rather than refusing outright.
    const n = () => (this.buyN === 'max' ? Math.max(1, E.maxBurrows(S)) : Math.max(1, Math.min(this.buyN, E.burrowCap(S) - S.burrows)));
    const dig = this.actButton({
      name: 'Burrows',
      label: () => (S.burrows >= E.burrowCap(S) ? 'Hillside full' : `Dig Burrow${n() > 1 ? ` ×${n()}` : ''} · ${fmt(E.burrowCostN(S, n()))}`),
      check: () => (S.burrows >= E.burrowCap(S) ? { ok: false, code: E.MAX, reason: 'The hillside is full' } : E.checkBurrow(S, n())),
      onBuy: () => E.buildBurrow(S, n()),
      price: () => E.burrowCostN(S, n()),
    });
    this.updaters.push(() => {
      const idle = idleNubs(S);
      setText(info, `${idle} idle Nub${idle === 1 ? '' : 's'} of ${totalNubs(S)}`);
      setText(sub, `${S.burrows} Burrow${S.burrows === 1 ? '' : 's'}, 2 Nubs each · Huddle: all Nubs work +${fmtPct(this.st.huddle - 1)} harder`);
      bar.classList.toggle('empty', idle === 0);
    });
    bar.append(h('div', { class: 'nb-text' }, info, sub), dig);
    return bar;
  }

  // Foreman's Whistle: how much of every delivery goes to the fire (Warmth) instead of the bank.
  stokeControl() {
    const S = this.S;
    const lab = h('span', { class: 'stoke-lab' });
    const range = h('input', { type: 'range', min: '0', max: String(Math.round(STOKE_MAX * 100)), step: '5', 'aria-label': 'Share of deliveries sent to the fire' });
    range.addEventListener('input', () => {
      E.setStoke(S, Number(range.value) / 100);
      this.update();
    });
    this.updaters.push(() => {
      if (document.activeElement !== range) range.value = String(Math.round(S.stoke * 100));
      const pct = fmtPct(S.stoke);
      setText(lab, S.thaw >= MAX_THAW ? 'Foreman: it is spring, so everything goes to the bank.'
        : S.stoke > 0 ? `Foreman: ${pct} of every delivery goes to the fire as Warmth, ${fmtPct(1 - S.stoke)} to the bank.`
          : 'Foreman: everything goes to the bank. Slide to send some to the fire for faster Thaws.');
    });
    return h('div', { class: 'stoke' }, h('span', { class: 'stoke-ico', 'aria-hidden': 'true' }, '🔥'), h('div', { class: 'stoke-main' }, lab, range));
  }

  rosterRow(b, kind) {
    const S = this.S;
    const def = BUILDINGS[b];
    const open = this.vopen === b;
    const isHoard = b === 'hoard';
    const count = h('span', { class: 'rr-count' });
    const meta = h('span', { class: 'rr-meta' });
    const head = h('button', {
      class: 'rr-head', type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': `rb-${b}`,
      onclick: () => this.toggleRow(b),
      onmouseenter: () => this.o.renderer?.setHover(b),
      onmouseleave: () => this.o.renderer?.setHover(null),
      onfocus: () => this.o.renderer?.setHover(b),
      onblur: () => this.o.renderer?.setHover(null),
    }, isHoard ? null : portrait(b), h('span', { class: 'rr-name' }, isHoard ? 'Hoard upgrades' : kind === 'new' ? def.name : `${def.unit}s`), count, meta,
    h('span', { class: 'rr-chev', 'aria-hidden': 'true' }, open ? '▾' : '▸'));
    this.updaters.push(() => {
      setText(count, isHoard || kind === 'new' ? '' : `×${S.b[b].count}`);
      const bits = [];
      if (kind === 'new') bits.push('NEW');
      else {
        const nextKin = (def.kinship || []).find((m) => S.b[b].count < m.n);
        if (def.kinship) bits.push(nextKin ? `kin ${S.b[b].count}/${nextKin.n}` : 'kin ✓');
        if (activePerks(S).autohire && def.hire && E.autoOn(S, 'hire', b)) bits.push('auto');
        const ready = this.upgradesReady(b);
        if (ready) bits.push(`${ready} ready`);
      }
      const t = bits.join(' · ');
      if (meta._t !== t) {
        meta._t = t;
        meta.replaceChildren(...bits.flatMap((x, i) => [i ? ' · ' : '', /ready|NEW/.test(x) ? h('span', { class: 'ready' }, x) : x]));
      }
    });
    let act = null;
    if (kind === 'new') {
      act = this.actButton({ name: def.name, label: () => `Build · ${fmt(def.buildCost)}`, check: () => E.checkBuild(S, b), onBuy: () => E.build(S, b), price: () => def.buildCost });
    } else if (def.hire) {
      const n = () => (this.buyN === 'max' ? Math.max(1, E.maxHires(S, b)) : this.buyN);
      act = this.actButton({
        name: `Hire ${def.unit}`,
        label: () => `Hire${n() > 1 ? ` ×${n()}` : ''} · ${fmt(E.hireCostN(S, b, n()))}`,
        check: () => E.checkHire(S, b, n()),
        onBuy: () => E.hire(S, b, n()),
        price: () => E.hireCostN(S, b, n()),
      });
    }
    const row = h('div', { class: `rrow ${kind}${open ? ' open' : ''}`, id: `card-${b}`, 'data-row': b }, h('div', { class: 'rr-line' }, head, act));
    if (open) row.append(isHoard ? this.hoardBody() : this.rosterBody(b, kind));
    return row;
  }

  // "Buy all upgrades": cheapest affordable level first, repeated until nothing is affordable.
  buyAllButton(b) {
    const S = this.S;
    const ups = BUILDINGS[b].upgrades;
    const affordable = () => ups.filter((u) => E.checkUpgrade(S, b, u.id).ok);
    return this.actButton({
      name: `${BUILDINGS[b].name} upgrades`,
      label: () => `Buy all affordable upgrades (${affordable().length})`,
      check: () => (affordable().length ? { ok: true } : { ok: false, code: E.FUNDS, reason: 'Nothing affordable right now' }),
      onBuy: () => {
        let n = 0;
        for (let guard = 0; guard < 500; guard++) {
          const list = affordable();
          if (!list.length) break;
          const cheapest = list.reduce((x, y) => (E.upgradeCost(x, S.b[b].up[x.id] || 0) <= E.upgradeCost(y, S.b[b].up[y.id] || 0) ? x : y));
          if (!E.buyUpgrade(S, b, cheapest.id).ok) break;
          n++;
        }
        return n ? { ok: true } : { ok: false, reason: 'Nothing affordable right now' };
      },
    });
  }

  rosterBody(b, kind) {
    const S = this.S;
    const def = BUILDINGS[b];
    const body = h('div', { class: 'rr-body', id: `rb-${b}` }, h('p', { class: 'muted' }, def.desc));
    if (kind === 'new') return body;
    const line = h('p', { class: 'unit-line' });
    const next = h('p', { class: 'unit-line' });
    const n = () => (this.buyN === 'max' ? Math.max(1, E.maxHires(S, b)) : this.buyN);
    this.updaters.push(() => {
      setText(line, `Each ${def.unit}: ${UNIT_LINE[b](this.st)}`);
      setText(next, `Next hire: ${hireDelta(S, b, n())}`);
    });
    body.append(line, next);
    if (!(activePerks(S).autoup && E.autoOn(S, 'up', b))) body.append(h('div', { class: 'buyall' }, this.buyAllButton(b)));
    for (const u of def.upgrades) body.append(this.upgradeRow(b, u));
    if (def.kinship) {
      const kl = h('ul', { class: 'kinship' });
      for (const m of def.kinship) {
        const li = h('li');
        this.updaters.push(() => {
          const ok = kin(S, m.id);
          li.classList.toggle('ok', ok);
          const desc = spoils(S, m.desc) ? '???: a bonus for a Nub you haven’t met yet' : m.desc;
          setText(li, `${ok ? '✓' : `${Math.min(S.b[b].count, m.n)}/${m.n}`}  ${desc}`);
        });
        kl.append(li);
      }
      body.append(h('div', { class: 'kin-title' }, 'Kinship · bonuses for having many'), kl);
    }
    const autos = h('div', { class: 'controls' });
    if (activePerks(S).autohire) autos.append(this.toggle('Auto-hire', () => E.autoOn(S, 'hire', b), (v) => E.setAuto(S, 'hire', b, v)));
    if (activePerks(S).autoup) autos.append(this.toggle('Auto-upgrade', () => E.autoOn(S, 'up', b), (v) => E.setAuto(S, 'up', b, v)));
    if (autos.childNodes.length) body.append(autos);
    return body;
  }

  hoardBody() {
    const S = this.S;
    const body = h('div', { class: 'rr-body', id: 'rb-hoard' }, h('p', { class: 'muted' }, BUILDINGS.hoard.desc));
    if (!(activePerks(S).autoup && E.autoOn(S, 'up', 'hoard'))) body.append(h('div', { class: 'buyall' }, this.buyAllButton('hoard')));
    for (const u of BUILDINGS.hoard.upgrades) body.append(this.upgradeRow('hoard', u));
    const ctl = h('div', { class: 'controls' });
    if (activePerks(S).autoup) ctl.append(this.toggle('Auto-upgrade Hoard', () => E.autoOn(S, 'up', 'hoard'), (v) => E.setAuto(S, 'up', 'hoard', v)));
    body.append(ctl);
    return body;
  }

  // The nearest milestone: an unlocked building to build, the next unlock, Rekindle, or the
  // Sunspire. Returns { text, sub, f }: text only changes with the goal (no wrapping jitter),
  // sub is the live progress figure, f is progress 0..1.
  nextGoal() {
    const S = this.S;
    if (S.ended) return null;
    const warm = S.thaw < MAX_THAW ? Math.min(1, S.warmth / thawNeed(S)) : 1;
    for (const b of BUILDING_ORDER) {
      const def = BUILDINGS[b];
      if (b === 'hoard' || S.b[b].built || !E.isUnlocked(S, b)) continue;
      return { b, text: `Build the ${def.name}`, sub: `${fmt(S.cinders)} / ${fmt(def.buildCost)}`, f: Math.min(1, S.cinders / Math.max(1, def.buildCost)) };
    }
    for (const b of BUILDING_ORDER) {
      const u = BUILDINGS[b].unlock || {};
      if (u.lifetime && !E.isUnlocked(S, b)) {
        return { b, text: `Something new unlocks at ${fmt(u.lifetime)} cinders earned`, sub: `${fmt(S.stats.lifetime)} / ${fmt(u.lifetime)}`, f: Math.min(1, S.stats.lifetime / u.lifetime) };
      }
    }
    const goals = [];
    for (const b of BUILDING_ORDER) {
      const t = BUILDINGS[b].unlock?.thaw;
      if (t && t > S.thaw) goals.push([t, 'something new']);
    }
    if (S.meta.bestThaw < REKINDLE_MIN_THAW && S.thaw < REKINDLE_MIN_THAW) goals.push([REKINDLE_MIN_THAW, 'something new']);
    for (const b of BUILDING_ORDER) for (const u of BUILDINGS[b].upgrades) if (u.req > S.thaw) goals.push([u.req, 'something new']);
    for (const hd of HEARTH) if (hd.req > S.thaw) goals.push([hd.req, 'something new']);
    goals.push([MAX_THAW, 'the Sunspire']);
    goals.sort((a, b) => a[0] - b[0]);
    const [t] = goals[0] || [];
    if (t && t > S.thaw) {
      const what = [...new Set(goals.filter((g) => g[0] === t).map((g) => g[1]))].join(' and ');
      const away = t - S.thaw;
      return { text: `Thaw ${t} unlocks ${what}${away > 1 ? ` (${away} Thaws to go)` : ''}`, sub: `Warmth ${fmtPct(warm)}`, f: warm };
    }
    return { b: 'sunspire', text: 'Build the Sunspire', sub: `${fmt(S.cinders)} / ${fmt(SUNSPIRE_COST)}`, f: Math.min(1, S.cinders / SUNSPIRE_COST) };
  }

  // The Next goal pill on the playfield. It shares the bottom slot with tutorial hints: a hint
  // wins while one is showing; otherwise the goal is always there as a call to action.
  buildGoal() {
    const el = this.goalEl;
    this.goalText = h('span', { class: 'goal-text' });
    this.goalSub = h('span', { class: 'goal-sub' });
    this.goalFill = h('span', { class: 'goal-fill' });
    el.replaceChildren(h('span', { class: 'goal-label' }, 'Next'), this.goalText, this.goalSub, h('span', { class: 'goal-bar', 'aria-hidden': 'true' }, this.goalFill));
    el.addEventListener('click', () => {
      const b = this.goalTarget;
      if (b === 'sunspire') this.focusBuilding('sunspire');
      else if (b) this.focusBuilding(b);
    });
  }

  updateGoal() {
    const g = this.nextGoal();
    const show = !!g && !this.hint;
    this.goalEl.hidden = !show;
    if (!show) return;
    setText(this.goalText, g.text);
    setText(this.goalSub, g.sub);
    const w = `${(g.f * 100).toFixed(1)}%`;
    if (this.goalFill._w !== w) {
      this.goalFill._w = w;
      this.goalFill.style.width = w;
    }
    const target = g.b || null;
    if (this.goalTarget !== target) {
      this.goalTarget = target;
      this.goalEl.classList.toggle('go', !!target);
      this.goalEl.setAttribute('aria-disabled', target ? 'false' : 'true');
      this.goalEl.tabIndex = target ? 0 : -1;
      this.goalEl.title = target ? 'Show it in the Village' : '';
    }
  }

  upgradeRow(b, u) {
    const S = this.S;
    // Levels to buy in the current mode: ×10/×100 stop at the level cap, Max buys what you can afford.
    const n = () => {
      const left = E.upgradeRemaining(S, b, u.id);
      if (this.buyN === 'max') return Math.max(1, E.maxUpgrades(S, b, u.id));
      return Math.max(1, Math.min(this.buyN, left));
    };
    return this.buyButton({
      label: () => {
        const lv = S.b[b].up[u.id] || 0;
        const max = E.upgradeMax(S, u);
        const k = lv < max ? n() : 1;
        return `${u.name}  ${lv}/${max > 0 ? max : '—'}${k > 1 ? `  ×${k}` : ''}`;
      },
      cost: () => {
        const lv = S.b[b].up[u.id] || 0;
        return lv >= E.upgradeMax(S, u) ? '' : fmt(E.upgradeCostN(u, lv, n()));
      },
      price: () => E.upgradeCostN(u, S.b[b].up[u.id] || 0, n()),
      maxed: () => {
        const max = E.upgradeMax(S, u);
        return max > 0 && (S.b[b].up[u.id] || 0) >= max;
      },
      check: () => E.checkUpgradeN(S, b, u.id, n()),
      onBuy: () => E.buyUpgradeN(S, b, u.id, n()),
      extra: () => {
        if (!S.b[b].built) return u.desc;
        const lv = S.b[b].up[u.id] || 0;
        if (E.upgradeMax(S, u) > lv) {
          const pair = effectPair(S, b, u.id, n());
          return pair ? `${u.desc}  ${pair}` : u.desc;
        }
        const now = lv > 0 ? effectNow(S, u.id) : null;
        return now ? `${u.desc}  Now ${now}` : u.desc;
      },
    });
  }

  sunspireCard() {
    const S = this.S;
    if (S.ended) {
      return h('div', { class: 'card sunspire', id: 'card-sunspire' }, h('div', { class: 'card-title' }, '☀ The Sunspire'), h('p', {}, 'The sun is back in the sky. You can keep playing as long as you like.'),
        h('button', { class: 'btn', onclick: () => this.showEnding() }, 'View ending again'));
    }
    if (S.thaw < MAX_THAW) {
      return h('div', { class: 'card locked' }, h('div', { class: 'card-title' }, '☀ The Sunspire'), h('p', { class: 'muted' }, `A tower to throw the Ember back into the sky. Requires Thaw ${MAX_THAW}.`));
    }
    return h('div', { class: 'card sunspire', id: 'card-sunspire' }, h('div', { class: 'card-title' }, '☀ The Sunspire'),
      h('p', {}, 'Spring has come. Build the Sunspire and return the Ember to the sky.'),
      this.buyButton({
        label: 'Build the Sunspire',
        cost: () => fmt(SUNSPIRE_COST),
        price: () => SUNSPIRE_COST,
        check: () => E.checkSunspire(S),
        onBuy: () => E.buildSunspire(S),
      }));
  }

  // -------------------------------------------------------------- hearth
  tab_hearth() {
    const S = this.S;
    const wrap = h('div', { class: 'hearth' });
    const top = h('p', { class: 'muted' });
    this.updaters.push(() => setText(top, `Heartcoals: ${S.heartcoals} unspent (${S.heartcoalsEarned} earned this run, +1 per Thaw). Respec is free at any time.`));
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, '♦ The Hearth'), top,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { E.respecHearth(S); this.update(); } }, 'Respec (refund all)'),
        activePerks(S).autohearth ? this.toggle('Hearth Keeper (auto re-buy)', () => E.autoOn(S, 'hearth'), (v) => E.setAuto(S, 'hearth', null, v)) : null)));
    const grid = h('div', { class: 'grid' });
    // Items that help a Nub you have come first, then ones for Nubs you haven't hired yet, then
    // ones you haven't discovered. Each says which Nub it is for.
    const rank = (def) => {
      if (spoils(S, def.desc) || (def.req && S.thaw < def.req)) return 2;
      const b = HEARTH_FOR[def.id];
      return b && !S.b[b].count ? 1 : 0;
    };
    const order = HEARTH.map((def, i) => ({ def, i, r: S.hearth[def.id] ? 0 : rank(def) })).sort((a, b) => a.r - b.r || a.i - b.i);
    for (const { def } of order) {
      const forB = HEARTH_FOR[def.id];
      const tag = () => {
        if (!forB) return '';
        const who = `${BUILDINGS[forB].unit}s`;
        return S.b[forB].count ? `For ${who}. ` : `For ${who} (you have none yet). `;
      };
      const hidden = () => !S.hearth[def.id] && (spoils(S, def.desc) || (def.req && S.thaw < def.req));
      grid.append(this.buyButton({
        label: () => (hidden() ? '???' : def.name),
        cost: () => (hidden() ? '' : `${def.cost} ♦`),
        currency: 'heartcoals',
        price: () => def.cost,
        maxed: () => !!S.hearth[def.id],
        maxedLabel: 'OWNED',
        check: () => (hidden() ? { ok: false, code: E.LOCKED, reason: 'Revealed later' } : E.checkHearth(S, def.id)),
        onBuy: () => (hidden() ? { ok: false, code: E.LOCKED, reason: 'Revealed later' } : E.buyHearth(S, def.id)),
        extra: () => (hidden() ? 'Something you haven’t discovered yet.' : `${tag()}${def.desc}${this.comboHint(def.id)}`),
      }));
    }
    wrap.append(grid);
    wrap.append(this.combosCard());
    return wrap;
  }

  // A Hearth item is "known" once its text names nothing the player hasn't met (and its Thaw has come).
  hearthKnown(id) {
    const S = this.S;
    const def = HEARTH.find((x) => x.id === id);
    return !!def && (!!S.hearth[id] || (!spoils(S, def.desc) && !(def.req && S.thaw < def.req)));
  }

  comboHint(id) {
    const c = HEARTH_COMBOS.find((x) => x.a === id || x.b === id);
    if (!c) return '';
    const other = c.a === id ? c.b : c.a;
    if (!this.hearthKnown(other)) return '';
    return ` Combo with ${HEARTH.find((x) => x.id === other).name}: ${c.name}.`;
  }

  // Pairs of Hearth items that add a bonus together (only pairs whose items are both known).
  combosCard() {
    const S = this.S;
    const list = h('ul', { class: 'combos' });
    this.updaters.push(() => {
      const known = HEARTH_COMBOS.filter((c) => this.hearthKnown(c.a) && this.hearthKnown(c.b));
      const key = known.map((c) => `${c.id}:${hasCombo(S, c.id) ? 1 : 0}:${(S.hearth[c.a] ? 1 : 0) + (S.hearth[c.b] ? 1 : 0)}`).join('|');
      if (list._k === key) return;
      list._k = key;
      const nameOf = (id) => HEARTH.find((x) => x.id === id).name;
      list.replaceChildren(...(known.length ? known.map((c) => {
        const on = hasCombo(S, c.id);
        const have = (S.hearth[c.a] ? 1 : 0) + (S.hearth[c.b] ? 1 : 0);
        return h('li', { class: on ? 'on' : '' },
          h('b', {}, `${on ? '✓ ' : ''}${c.name}`),
          h('span', {}, `${nameOf(c.a)} + ${nameOf(c.b)}: ${c.desc}`),
          h('span', { class: 'muted' }, on ? 'Active' : `${have} of 2 owned`));
      }) : [h('li', { class: 'muted' }, 'Some Hearth items work even better in pairs. They will show up here as you discover them.')]));
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Combos'), list);
  }

  // -------------------------------------------------------------- stars (prestige)
  // Challenge winters, open after the first finish: one changed rule, finish by reaching Thaw 10.
  challengesCard() {
    const S = this.S;
    const cur = S.challenge && CHALLENGES.find((c) => c.id === S.challenge);
    const card = h('div', { class: 'card challenges' }, h('div', { class: 'card-title' }, '❄ Challenges'),
      h('p', { class: 'muted' }, cur
        ? `This winter: ${cur.name}. ${cur.desc} Reach Thaw ${MAX_THAW} to finish it, or Rekindle to return to a normal winter.`
        : `Start a new winter with one rule changed. Reach Thaw ${MAX_THAW} to finish it. Starting one works like a Rekindle.`));
    for (const c of CHALLENGES) {
      const done = !!S.meta.challenges[c.id];
      const here = S.challenge === c.id;
      card.append(h('div', { class: `ch-row${done ? ' done' : ''}` },
        h('div', { class: 'ch-txt' }, h('b', {}, `${done ? '✓ ' : ''}${c.name}`), h('span', { class: 'muted' }, c.desc)),
        here ? h('span', { class: 'ch-now' }, 'Now')
          : h('button', { class: 'btn small', type: 'button', onclick: () => this.confirmChallenge(c) }, done ? 'Again' : 'Start')));
    }
    return card;
  }

  confirmChallenge(c) {
    const S = this.S;
    const gain = E.checkRekindle(S).ok ? E.rekindleGain(S) : 0;
    this.modal(`Start ${c.name}?`, h('div', {},
      h('p', {}, c.desc),
      h('p', { class: 'muted' }, `This ends your current winter like a Rekindle${gain ? ` (+${gain} ✦ for Thaw ${S.thaw})` : ''}. You keep Starlight, perks, achievements and stats.`)), [
      { label: 'Cancel' },
      { label: `Start ${c.name}`, primary: true, onClick: () => {
        E.startChallenge(S, c.id);
        this.sig = '';
        this.update(true);
      } },
    ]);
  }

  // Plain numbers for the Rekindle decision: what you get now, what waiting one Thaw gives and
  // roughly how long that takes, and what the Starlight would buy.
  rekindleText() {
    const S = this.S;
    const have = `You have ${fmt(S.meta.starlight)} ✦.`;
    if (S.thaw < REKINDLE_MIN_THAW) return `${have} Reach Thaw ${REKINDLE_MIN_THAW} to Rekindle for +${E.rekindleGain({ thaw: REKINDLE_MIN_THAW })} ✦.`;
    const gain = E.rekindleGain(S);
    let wait = '';
    if (S.thaw < MAX_THAW) {
      const eta = S.rate.wps > 0 ? (thawNeed(S) - S.warmth) / S.rate.wps : Infinity;
      const when = Number.isFinite(eta) && eta < 360000 ? `, about ${fmtTime(Math.max(1, eta))} away` : '';
      wait = ` Waiting for Thaw ${S.thaw + 1}: +${E.rekindleGain({ thaw: S.thaw + 1 })} ✦${when}.`;
    }
    // Cheapest next levels first, as far as the Starlight goes.
    let budget = S.meta.starlight + gain;
    const buys = [];
    const opts = PERKS.filter((d) => E.perkVisible(S, d) && (S.meta.perks[d.id] || 0) < d.max)
      .map((d) => ({ name: d.name, cost: E.perkCost(d, S.meta.perks[d.id] || 0) }))
      .sort((a, b) => a.cost - b.cost);
    for (const o of opts) {
      if (o.cost > budget) break;
      budget -= o.cost;
      buys.push(o.name);
    }
    const shop = buys.length ? ` That would buy ${buys.slice(0, 3).join(', ')}${buys.length > 3 ? ` and ${buys.length - 3} more` : ''}.` : '';
    return `${have} Rekindle now: +${gain} ✦.${wait}${shop}`;
  }

  tab_stars() {
    const S = this.S;
    const wrap = h('div', { class: 'stars' });
    const info = h('p');
    const btn = h('button', { class: 'btn primary', onclick: () => this.confirmRekindle() });
    this.updaters.push(() => {
      const ok = E.checkRekindle(S);
      btn.disabled = !ok.ok;
      setText(btn, ok.ok ? `Rekindle now: +${E.rekindleGain(S)} ✦` : ok.reason);
      setText(info, this.rekindleText());
    });
    if (S.meta.finishedAt > 0) wrap.append(this.challengesCard());
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, '✦ Rekindle'),
      h('p', { class: 'muted' }, 'Start a new winter. You lose cinders, units, Burrows, upgrades, buildings, Thaws and Hearth choices. You keep Starlight, Constellation perks, stats and settings.'),
      info, btn));
    const groups = [['auto', 'Automation: old chores, done for you'], ['start', 'Head start'], ['mult', 'Constellations (multipliers)']];
    for (const [cat, title] of groups) {
      const grid = h('div', { class: 'grid' });
      for (const def of PERKS.filter((p) => p.cat === cat)) {
        if (!E.perkVisible(S, def)) {
          grid.append(h('div', { class: 'buy locked-perk' }, h('span', { class: 'b-top' }, h('span', { class: 'b-name' }, '???')), h('span', { class: 'b-why' }, `Reach Thaw ${def.req.best} to reveal`)));
          continue;
        }
        grid.append(this.buyButton({
          label: () => `${def.name}${def.max > 1 ? `  ${S.meta.perks[def.id] || 0}/${def.max}` : ''}`,
          cost: () => `${E.perkCost(def, S.meta.perks[def.id] || 0)} ✦`,
          currency: 'starlight',
          price: () => E.perkCost(def, S.meta.perks[def.id] || 0),
          maxed: () => (S.meta.perks[def.id] || 0) >= def.max,
          maxedLabel: def.max > 1 ? 'MAX' : 'OWNED',
          check: () => E.checkPerk(S, def.id),
          onBuy: () => E.buyPerk(S, def.id),
          extra: () => def.desc,
        }));
      }
      wrap.append(h('div', { class: 'card-title section' }, title), grid);
    }
    return wrap;
  }

  confirmRekindle() {
    const S = this.S;
    if (!E.checkRekindle(S).ok) return;
    const gain = E.rekindleGain(S);
    this.modal('Rekindle?', h('div', {},
      h('p', {}, `You will gain ${gain} Starlight.`),
      h('p', { class: 'muted' }, 'Resets: cinders, units, Burrows, upgrades, buildings, Thaws, heap, Hearth choices.'),
      h('p', { class: 'muted' }, 'Keeps: Starlight, Constellation perks, automation, stats, settings.')), [
      { label: 'Cancel' },
      { label: `Rekindle (+${gain} ✦)`, primary: true, onClick: () => {
        E.rekindle(S);
        this.tab = 'stars';
        this.sig = '';
        this.o.save();
        this.update(true);
      } },
    ]);
  }

  // -------------------------------------------------------------- stats
  tab_stats() {
    const S = this.S;
    const wrap = h('div', { class: 'stats' });
    const log = h('ol', { class: 'evlog' });
    this.updaters.push(() => {
      const now = Date.now();
      const key = `${this.events.length}|${this.events[0]?.at}|${Math.floor(now / 30000)}`;
      if (log._k === key) return;
      log._k = key;
      log.replaceChildren(...(this.events.length ? this.events.map((e) => h('li', { class: e.kind || '' },
        h('span', { class: 'ev-when' }, now - e.at < 60000 ? 'just now' : `${fmtTime((now - e.at) / 1000)} ago`), h('span', {}, e.text)))
        : [h('li', { class: 'muted' }, 'Thaws, unlocks, Kinship bonuses and Sunmote gifts from this session show up here.')]));
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Recent events'), log));
    const dl = h('dl');
    const rows = [
      ['Time played', () => fmtClock(S.stats.playTime)],
      ['This run', () => fmtClock(S.stats.playTime - S.runStart)],
      ['Run', () => `#${S.meta.runs}`],
      ['Best Thaw', () => `${S.meta.bestThaw}`],
      ['Cinders earned (all time)', () => fmt(S.stats.lifetime)],
      ['Best income', () => `${fmt(S.stats.maxCps)}/s`],
      ['Damage dealt', () => fmt(S.stats.damage)],
      ['Your pokes', () => fmtInt(S.stats.pokes)],
      ['Sunmotes caught', () => fmtInt(S.stats.sunmotes)],
      ['Offline time credited', () => fmtTime(S.stats.offlineTime)],
      ['Nubs', () => `${totalNubs(S)} (${idleNubs(S)} idle)`],
      ['Damage per second (units)', () => fmt(this.st.dps)],
    ];
    for (const [k, f] of rows) {
      const dd = h('dd');
      this.updaters.push(() => setText(dd, f()));
      dl.append(h('dt', {}, k), dd);
    }
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Statistics'), dl));
    wrap.append(this.incomeCard(), this.splitCard(), this.runsCard(), this.achievementsCard());
    const splits = h('ol', { class: 'splits' });
    this.updaters.push(() => {
      const n = S.stats.thawTimes.length + (S.ended ? 1 : 0);
      if (splits._n === n) return;
      splits._n = n;
      splits.replaceChildren(...S.stats.thawTimes.map((t, i) => h('li', {}, `Thaw ${i + 1} · ${THAW_NAMES[i + 1]}: ${fmtClock(t)}`)),
        ...(S.ended ? [h('li', { class: 'gold' }, `Sunspire: ${fmtClock(S.ended.playTime)}`)] : []));
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Split times (first reach)'), splits));
    return wrap;
  }

  // Income over the last hour of this session, sampled every 10 s (log scale: incomes grow fast).
  sampleIncome() {
    const now = Date.now();
    const hist = this.incomeHist || (this.incomeHist = []);
    if (hist.length && now - hist[hist.length - 1].at < 10000) return;
    hist.push({ at: now, v: Math.max(0, this.S.rate.cps || 0) });
    while (hist.length && now - hist[0].at > 3600 * 1000) hist.shift();
  }

  incomeCard() {
    const cv = h('canvas', { class: 'income', width: '600', height: '150', role: 'img', 'aria-label': 'Income over the last hour' });
    const note = h('p', { class: 'muted' });
    this.updaters.push(() => {
      const hist = this.incomeHist || [];
      const last = hist[hist.length - 1];
      const key = `${hist.length}|${last ? last.at : 0}|${cv.clientWidth}`;
      if (cv._k === key) return;
      cv._k = key;
      const w = Math.max(200, Math.round(cv.clientWidth * (window.devicePixelRatio || 1)));
      const hh = Math.round(w / 4);
      if (cv.width !== w) {
        cv.width = w;
        cv.height = hh;
      }
      const g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      if (hist.length < 2) {
        setText(note, 'Collecting… the chart fills in over the next few minutes of play.');
        return;
      }
      const lv = hist.map((p) => Math.log10(Math.max(1, p.v)));
      let lo = Math.floor(Math.min(...lv));
      let hi = Math.ceil(Math.max(...lv));
      if (hi - lo < 1) hi = lo + 1;
      const t0 = hist[0].at;
      const span = Math.max(1, last.at - t0);
      const pad = 6 * (window.devicePixelRatio || 1);
      const X = (at) => pad + ((at - t0) / span) * (cv.width - pad * 2);
      const Y = (l) => cv.height - pad - ((l - lo) / (hi - lo)) * (cv.height - pad * 2);
      g.strokeStyle = 'rgba(163,156,181,0.18)';
      g.lineWidth = 1;
      for (let k = lo; k <= hi; k++) {
        g.beginPath();
        g.moveTo(pad, Y(k));
        g.lineTo(cv.width - pad, Y(k));
        g.stroke();
      }
      g.strokeStyle = '#ffcf6a';
      g.lineWidth = 2 * (window.devicePixelRatio || 1);
      g.beginPath();
      hist.forEach((p, i) => (i ? g.lineTo(X(p.at), Y(lv[i])) : g.moveTo(X(p.at), Y(lv[i]))));
      g.stroke();
      setText(note, `From ${fmt(hist[0].v)}/s to ${fmt(last.v)}/s over the last ${fmtTime(span / 1000)} (each line is ×10).`);
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Income, this session'), cv, note);
  }

  // Where this run's landed cinders went: carried home, burned for Warmth, spilled.
  splitCard() {
    const S = this.S;
    const segs = [['dep', 'Carried home'], ['burn', 'Burned (Warmth)'], ['lost', 'Spilled']];
    const bar = h('div', { class: 'split-bar', 'aria-hidden': 'true' }, ...segs.map(([k]) => h('span', { class: `seg ${k}` })));
    const legend = h('ul', { class: 'split-legend' }, ...segs.map(([k, label]) => h('li', { class: k }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'lab' }, label), h('span', { class: 'val' }))));
    this.updaters.push(() => {
      const v = [S.acc.deposited, S.acc.burned, S.acc.lost];
      const tot = v[0] + v[1] + v[2];
      segs.forEach(([k], i) => {
        const f = tot > 0 ? v[i] / tot : 0;
        bar.children[i].style.width = `${(f * 100).toFixed(2)}%`;
        setText(legend.children[i].querySelector('.val'), `${fmt(v[i])} · ${fmtPct(f)}`);
      });
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Where this run’s cinders went'), bar, legend);
  }

  // Achievements: earned ones with when; unearned ones only say what they are if that names
  // nothing the player hasn't met (challenge ones stay hidden until the game is finished).
  achievementsCard() {
    const S = this.S;
    const head = h('span', { class: 'count' });
    const grid = h('ul', { class: 'ach' });
    this.updaters.push(() => {
      const got = S.meta.achievements;
      const n = ACHIEVEMENTS.filter((a) => got[a.id] !== undefined).length;
      const key = `${n}|${S.meta.finishedAt > 0}|${spoilKey}`;
      setText(head, `${n} / ${ACHIEVEMENTS.length}`);
      if (grid._k === key) return;
      grid._k = key;
      grid.replaceChildren(...ACHIEVEMENTS.map((a) => {
        const when = got[a.id];
        const earned = when !== undefined;
        const hidden = !earned && ((a.challenge && !S.meta.finishedAt) || spoils(S, `${a.name} ${a.desc}`));
        return h('li', { class: earned ? 'got' : '' },
          h('span', { class: 'ach-ico', 'aria-hidden': 'true' }, earned ? '🏆' : '·'),
          h('span', { class: 'ach-txt' }, h('b', {}, hidden ? '???' : a.name), h('span', {}, hidden ? 'Keep playing to find out.' : a.desc)),
          h('span', { class: 'ach-when' }, earned ? fmtClock(when) : ''));
      }));
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, h('span', {}, 'Achievements'), head), grid);
  }

  // Every run so far: Thaw reached, how long it took, Starlight earned (older saves only kept times).
  runsCard() {
    const S = this.S;
    const list = h('ol', { class: 'runs' });
    this.updaters.push(() => {
      const R = S.meta.rekindles.length;
      const H = S.meta.history.length;
      const key = `${R}|${H}|${S.thaw}|${Math.floor((S.stats.playTime - S.runStart) / 30)}|${S.ended ? 1 : 0}`;
      if (list._k === key) return;
      list._k = key;
      const rows = [];
      for (let i = 0; i < R; i++) {
        const hi = i - (R - H);
        const r = hi >= 0 ? S.meta.history[hi] : null;
        const sec = r ? r.sec : S.meta.rekindles[i] - (i ? S.meta.rekindles[i - 1] : 0);
        rows.push(h('li', {}, h('span', { class: 'rn' }, `Run ${i + 1}`), h('span', {}, r ? `Thaw ${r.thaw}` : 'Thaw —'), h('span', {}, fmtClock(Math.max(0, sec))), h('span', { class: 'gain' }, r ? `+${fmt(r.gain)} ✦` : '')));
      }
      rows.push(h('li', { class: 'now' }, h('span', { class: 'rn' }, `Run ${S.meta.runs}`), h('span', {}, S.ended ? 'Sunspire ☀' : `Thaw ${S.thaw}`), h('span', {}, fmtClock(S.stats.playTime - S.runStart)), h('span', { class: 'gain' }, S.ended ? 'done' : 'now')));
      list.replaceChildren(...rows);
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Runs'), list);
  }

  // -------------------------------------------------------------- options
  tab_options() {
    const S = this.S;
    const st = S.settings;
    const apply = () => {
      this.o.onSettings();
      this.update();
    };
    const vol = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(st.volume * 100)), 'aria-label': 'Volume' });
    vol.addEventListener('input', () => {
      st.volume = Number(vol.value) / 100;
      apply();
    });
    const slider = (label, key) => {
      const r = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(st[key] * 100)), 'aria-label': label });
      r.addEventListener('input', () => {
        st[key] = Number(r.value) / 100;
        apply();
      });
      return h('label', { class: 'opt' }, h('span', {}, label), r);
    };
    const sel = (label, key, opts) => {
      const s = h('select', { 'aria-label': label }, ...opts.map(([v, l]) => h('option', { value: v, selected: st[key] === v ? true : null }, l)));
      s.addEventListener('change', () => {
        st[key] = s.value;
        apply();
      });
      return h('label', { class: 'opt' }, h('span', {}, label), s);
    };
    const wrap = h('div', { class: 'options' });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Audio & display'),
      h('label', { class: 'opt' }, h('span', {}, 'Master volume'), vol),
      slider('Music volume', 'musicVol'),
      slider('Effects volume', 'sfxVol'),
      this.toggle('Sound effects', () => st.sfx, (v) => { st.sfx = v; apply(); }),
      this.toggle('Music', () => st.music, (v) => { st.music = v; apply(); }),
      this.toggle('Screen shake', () => st.shake, (v) => { st.shake = v; apply(); }),
      this.toggle('Screen flashes (Thaw, Rekindle)', () => st.flash, (v) => { st.flash = v; apply(); }),
      'Notification' in window ? this.toggle('Notify me when a Thaw is ready while I’m away', () => st.notify, (v) => {
        if (!v) {
          st.notify = false;
          return;
        }
        Notification.requestPermission().then((p) => {
          st.notify = p === 'granted';
          if (!st.notify) this.toast('Notifications are blocked for this site in your browser settings.', 'warn');
          this.update();
        });
      }) : null,
      this.toggle('Hints', () => st.hints, (v) => { st.hints = v; apply(); }),
      sel('Particles', 'particles', [['high', 'High'], ['low', 'Low']]),
      sel('Numbers', 'numbers', [['short', '1.23M'], ['sci', '1.23e6']])));
    const saveStatus = h('p', { class: 'muted save-status' });
    this.updaters.push(() => {
      setText(saveStatus, this.saveStatusText());
      saveStatus.classList.toggle('bad', !!this.lastSave && !this.lastSave.ok);
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Save'),
      saveStatus,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { if (this.o.save()) this.toast('Saved'); } }, 'Save now'),
        h('button', { class: 'btn', onclick: () => this.showExport() }, 'Export'),
        h('button', { class: 'btn', onclick: () => this.showImport() }, 'Import'),
        h('button', { class: 'btn danger', onclick: () => this.confirmReset() }, 'Hard reset'))));
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'About'),
      h('p', { class: 'muted' }, 'Last Ember: a small, finishable incremental game. Strike the Ember, carry its cinders, let the rest warm the frozen ground, and bring back the sun.'),
      h('p', { class: 'muted' }, `Keys: Space = poke · B = dig a Burrow${metSunmote(S) ? ' · S = catch a Sunmote' : ''} · H = how to play · 1–5 = tabs (←/→ inside the tab bar).`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => this.showGuide() }, 'How to play'))));
    return wrap;
  }

  // Save the game to a local .txt file (nothing leaves the browser) and remember when.
  downloadSave(text = this.o.exportSave()) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `last-ember-save-${stamp}.txt` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.S.settings.lastBackup = Date.now();
    this.o.save();
  }

  // Browsers can clear a site's data (Safari after weeks without a visit), so every few days of
  // play a small card offers a one-click backup. "Later" waits another few days.
  checkBackupNudge() {
    const S = this.S;
    if (this.nudgeShown || this.heldToasts || this.pausedEl?.hidden === false) return;
    if (S.stats.playTime < 30 * 60) return;
    const DAYS = 3 * 24 * 3600 * 1000;
    if (Date.now() - Math.max(S.settings.lastBackup, S.settings.backupSnooze) < DAYS) return;
    if (this.modalRoot.querySelector('.modal-back')) return;
    this.nudgeShown = true;
    const card = h('div', { class: 'toast nudge', role: 'status' },
      h('div', {}, 'Back up your save? Browsers can clear site data, and a file keeps your progress safe.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small primary', type: 'button', onclick: () => {
          this.downloadSave();
          card.remove();
          this.toast('Backup downloaded');
        } }, 'Download backup'),
        h('button', { class: 'btn small', type: 'button', onclick: () => {
          S.settings.backupSnooze = Date.now();
          card.remove();
        } }, 'Later')));
    this.toasts.append(card);
  }

  // While the tab is hidden the valley doesn't run; offline catch-up happens on return and can
  // finish at most one Thaw. So when the player leaves, estimate when that Thaw would be ready
  // (at offline speed) and, if they opted in, notify them then.
  onVisibility(hidden) {
    const S = this.S;
    clearTimeout(this.notifyT);
    if (!hidden || !S.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (S.thaw >= MAX_THAW || S.ended || !(S.rate.wps > 0)) return;
    const eta = (thawNeed(S) - S.warmth) / (S.rate.wps * getStats(S).offlineEff);
    if (!(eta > 0) || eta > 12 * 3600) return;
    const next = S.thaw + 1;
    this.notifyT = setTimeout(() => {
      try {
        new Notification('Last Ember', { body: `Thaw ${next} (${THAW_NAMES[next]}) should be ready. Come back to see it.`, icon: 'icons/icon-192.png', tag: 'last-ember-thaw' });
      } catch { /* some browsers only allow notifications from a service worker */ }
    }, Math.max(30, eta) * 1000);
  }

  // B key: dig Burrows in the current buy mode.
  digBurrowKey() {
    const S = this.S;
    const n = this.buyN === 'max' ? Math.max(1, E.maxBurrows(S)) : Math.max(1, Math.min(this.buyN, E.burrowCap(S) - S.burrows));
    const r = E.buildBurrow(S, n);
    if (!r.ok) {
      this.o.audio.error();
      this.toast(r.reason);
    }
    this.update();
  }

  showExport() {
    const ta = h('textarea', { readonly: true, rows: '6', 'aria-label': 'Exported save' });
    ta.value = this.o.exportSave();
    this.modal('Export save', h('div', {}, h('p', { class: 'muted' }, 'Copy this text somewhere safe, or download it as a file.'), ta), [
      { label: 'Download .txt', keepOpen: true, onClick: () => this.downloadSave(ta.value) },
      { label: 'Copy', primary: true, keepOpen: true, onClick: () => {
        ta.select();
        navigator.clipboard?.writeText(ta.value).then(() => this.toast('Copied'), () => document.execCommand('copy'));
        this.S.settings.lastBackup = Date.now();
      } },
      { label: 'Close' },
    ]);
    setTimeout(() => ta.select(), 50);
  }

  showImport() {
    const ta = h('textarea', { rows: '6', 'aria-label': 'Save to import', placeholder: 'Paste an exported save here, or choose a file below' });
    const err = h('p', { class: 'error' });
    const file = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': 'Import save from a file', class: 'file-in' });
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      if (f.size > 2e6) {
        setText(err, 'That file is too large to be a Last Ember save.');
        return;
      }
      f.text().then((t) => {
        ta.value = t.trim();
        setText(err, '');
      }, () => setText(err, "Couldn't read that file."));
    });
    this.modal('Import save', h('div', {}, ta, h('label', { class: 'opt' }, h('span', {}, 'From file'), file), h('p', { class: 'muted' }, 'Importing replaces your current game.'), err), [
      { label: 'Cancel' },
      { label: 'Import', primary: true, keepOpen: true, onClick: (close) => {
        const r = this.o.importSave(ta.value);
        if (r.ok) {
          close();
          this.toast('Save imported');
        } else setText(err, r.reason);
      } },
    ]);
  }

  confirmReset() {
    const inp = h('input', { type: 'text', 'aria-label': 'Type RESET to confirm', placeholder: 'type RESET' });
    const err = h('p', { class: 'error' });
    this.modal('Hard reset', h('div', {}, h('p', {}, 'This deletes everything, including Starlight and perks. It cannot be undone.'), inp, err), [
      { label: 'Cancel' },
      { label: 'Delete everything', danger: true, keepOpen: true, onClick: (close) => {
        if (inp.value.trim().toUpperCase() !== 'RESET') {
          setText(err, 'Type RESET to confirm.');
          return;
        }
        close();
        this.o.reset();
      } },
    ]);
  }

  // -------------------------------------------------------------- modals, toasts, hints
  modal(title, body, buttons, { onClose } = {}) {
    const back = h('div', { class: 'modal-back' });
    const opener = document.activeElement;
    const close = () => {
      if (!back.isConnected) return;
      back.remove();
      if (onClose) onClose();
      // Return focus to whatever opened the dialog (if it still exists).
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
    const titleId = `modal-title-${++modalSeq}`;
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('h2', { id: titleId }, title), body,
      h('div', { class: 'modal-buttons' }, ...buttons.map((b) => h('button', {
        class: `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`,
        onclick: () => {
          if (b.onClick) b.onClick(close);
          if (!b.keepOpen) close();
        },
      }, b.label))));
    back.append(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) close();
    });
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      // Keep Tab / Shift+Tab inside the dialog.
      const f = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    this.modalRoot.append(back);
    const first = box.querySelector('input, textarea, .btn.primary, .btn');
    if (first) setTimeout(() => first.focus(), 30);
    return close;
  }

  logEvent(text, kind) {
    this.events.unshift({ at: Date.now(), text, kind });
    if (this.events.length > 30) this.events.length = 30;
  }

  toast(msg, kind = '') {
    if (kind === 'thaw') this.logEvent(`Thaw ${msg.level}: ${msg.name} · ${msg.sub}`, 'thaw');
    else if (kind === 'valley') this.logEvent(`${msg.name}: ${msg.sub}`, 'gold');
    else if (msg !== 'Saved') this.logEvent(msg, kind);
    if (this.heldToasts) {
      this.heldToasts.push([msg, kind]);
      return;
    }
    if (kind === 'thaw' || kind === 'valley') {
      this.showThawBanner(msg);
      return;
    }
    const t = h('div', { class: `toast ${kind}` }, msg);
    this.toasts.append(t);
    while (this.toasts.childNodes.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3800);
  }

  // A short celebration across the valley when a Thaw lands (also announced to screen readers).
  showThawBanner({ level, name, sub, story = '', kicker = null, small = false }) {
    const el = this.bannerEl || (this.bannerEl = document.getElementById('thaw-banner'));
    el.classList.toggle('small', small);
    el.replaceChildren(...[
      h('div', { class: 'tb-kicker' }, kicker || `Thaw ${level} of ${MAX_THAW}`),
      h('div', { class: 'tb-name' }, name),
      story ? h('div', { class: 'tb-story' }, story) : null,
      h('div', { class: 'tb-sub' }, sub),
    ].filter(Boolean)); // (replaceChildren would print a null as text)
    el.hidden = false;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    const bar = !small && this.hudEl?.warmFill?.parentElement;
    if (bar) {
      bar.classList.remove('thawed');
      void bar.offsetWidth;
      bar.classList.add('thawed');
    }
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => {
      el.classList.remove('on');
      this.bannerT = setTimeout(() => { el.hidden = true; }, 800);
    }, 3400);
  }

  // ---------------------------------------------------------------- guide
  // The intro (first visit) and the reopenable "How to play": the world, the cinder loop,
  // Warmth and Thaws, the goal, then a plain-words glossary.
  guidePages() {
    const flow = (...steps) => h('div', { class: 'g-flow', 'aria-hidden': 'true' },
      ...steps.flatMap((st, i) => (i ? [h('span', { class: 'g-arrow' }, '→'), h('span', { class: 'g-step' }, st)] : [h('span', { class: 'g-step' }, st)])));
    const nubs = (...types) => h('div', { class: 'g-nubs', 'aria-hidden': 'true' }, ...types.map((t) => portrait(t, 'portrait big')));
    const p = (t) => h('p', {}, t);
    const term = (name, text) => h('div', { class: 'g-term' }, h('dt', {}, name), h('dd', {}, text));
    return [
      { title: 'The last Ember', body: [
        nubs('haul', 'bonk'),
        p('The sun has gone out. All that is left is one glowing Ember, half-buried in a frozen valley.'),
        p('You look after the Nubs: small round folk who would very much like it to be spring again.'),
      ] },
      { title: 'Cinders are your money', body: [
        flow('Poke the Ember', 'Heap', 'Haulers', 'Hoard'),
        p('Click the Ember (or hold Space) and cinders fly out onto a heap. Clicking fast also heats it up, so each hit knocks more loose. Haulers carry the cinders to the Hoard on the right, and only delivered cinders can be spent.'),
        p('Spend them in the Village: hire more Nubs, dig Burrows to house them, and buy upgrades. Bonkers hit the Ember for you.'),
      ] },
      { title: 'Leftovers keep you warm', body: [
        flow('Heap burns', 'Warmth', 'Thaw'),
        p('Cinders left on the heap slowly burn. That warms the ground: fill the Warmth bar at the top and the valley Thaws.'),
        p('A full heap burns fastest, so keeping it topped up moves you toward spring. Whatever spills over is spare: more Gatherers turn it into money. Each Thaw makes new cinders worth 3× more and opens up something new.'),
      ] },
      { title: 'Bring back the sun', body: [
        flow(`${MAX_THAW} Thaws`, 'Spring', '☀ Sunspire'),
        p(`After ${MAX_THAW} Thaws it is spring. Build the Sunspire and throw the Ember back into the sky to finish the game.`),
        p('Lost? The Next goal at the bottom of the valley always says what to aim for. Hover over any Nub to see what it does, and press ? or H to read this again.'),
      ] },
      { title: 'Words you will see', glossary: true, body: [
        h('dl', { class: 'g-terms' }, ...[
          ['Cinders', 'Your money. They only count once delivered to the Hoard.'],
          ['Heap', 'Where cinders land. A full heap burns fastest; extra cinders spill off unless Gatherers carry them home.'],
          ['Warmth', 'The top bar. Fills as the heap burns. Full Warmth = a Thaw.'],
          ['Thaw', 'A step toward spring: cinders worth 3× more, and something new opens up.'],
          ['Nubs, Burrows', 'Your workers. Each Burrow houses 2. Hiring gives an idle Nub a job.'],
          ['Huddle', 'Every Nub you house makes all Nubs work 1% harder.'],
          ['Kinship', 'Bonuses for having 10 or 25 of the same Nub.'],
          ['Chill ❄', 'Snowballs chill the Ember, and Bonkers hit a chilled Ember harder.'],
          ['Heat 🔥', 'Your pokes heat the Ember (Puffers too, later): more cinders per hit and a faster-burning heap.'],
          ['Crack', 'A snowball hitting a very hot Ember (Heat 40+): a big burst of damage.'],
          ['Sunmote', 'A golden spark that drifts by now and then. Click it (or press S) for a gift.'],
          ['Heartcoal', 'Earned each Thaw. Spend them in the Hearth on big boosts for the current run.'],
          ['Rekindle, Starlight', 'Start over for Starlight, spent in Stars on upgrades that last forever.'],
        ].filter(([name, text]) => !spoils(this.S, `${name} ${text}`)).map(([name, text]) => term(name, text))),
      ] },
    ];
  }

  showGuide({ intro = false } = {}) {
    if (this.modalRoot.querySelector('.guide')) return;
    const pages = this.guidePages().filter((pg) => !(intro && pg.glossary));
    let i = 0;
    const page = h('div', { class: 'g-page' });
    const dots = h('div', { class: 'g-dots', 'aria-hidden': 'true' }, ...pages.map(() => h('span')));
    const back = h('button', { class: 'btn', type: 'button' }, 'Back');
    const next = h('button', { class: 'btn primary', type: 'button' }, 'Next');
    const skip = h('button', { class: 'btn ghost', type: 'button' }, intro ? 'Skip' : 'Close');
    const title = h('span');
    let close = null;
    const show = () => {
      const pg = pages[i];
      setText(title, pg.title);
      page.replaceChildren(...pg.body);
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
      back.hidden = i === 0;
      next.textContent = i === pages.length - 1 ? (intro ? 'Let’s go' : 'Done') : 'Next';
      skip.hidden = i === pages.length - 1;
    };
    back.addEventListener('click', () => { if (i > 0) { i--; show(); next.focus(); } });
    next.addEventListener('click', () => {
      if (i < pages.length - 1) {
        i++;
        show();
      } else close();
    });
    skip.addEventListener('click', () => close());
    const body = h('div', { class: 'guide' }, page, h('div', { class: 'g-nav' }, skip, dots, h('span', { class: 'g-gap' }), back, next));
    body.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && i < pages.length - 1) { i++; show(); }
      else if (e.key === 'ArrowLeft' && i > 0) { i--; show(); }
    });
    show();
    close = this.modal(title, body, [], { onClose: () => { this.S.hints.intro = true; } });
    setTimeout(() => next.focus(), 40); // start on Next, not Skip
  }

  // First visit (or a save from before the guide existed): show the intro once no other dialog is up.
  maybeIntro() {
    if (this.S.hints.intro) return;
    if (this.modalRoot.querySelector('.modal-back')) {
      setTimeout(() => this.maybeIntro(), 400);
      return;
    }
    this.showGuide({ intro: true });
  }

  showOffline(r) {
    if (!r) return;
    const items = [h('p', {}, `You were away for ${fmtTime(r.elapsed)}${r.elapsed > r.sec ? ` (credited ${fmtTime(r.sec)}, the maximum)` : ''}.`)];
    items.push(h('p', {}, `Your Nubs kept working at ${Math.round(r.eff * 100)}% efficiency: +${fmt(r.gain)} cinders.`));
    if (r.eff < 1 && !this.S.hearth.secondwind) items.push(h('p', { class: 'muted' }, 'The Second Wind Hearth upgrade raises this to 100%.'));
    if (r.warmGain > 0) items.push(h('p', {}, `The ground warmed by ${fmt(r.warmGain)}.`));
    if (r.thawed) items.push(h('p', { class: 'big' }, `It thawed! Thaw ${this.S.thaw}: ${THAW_NAMES[this.S.thaw]}. Cinders are worth ×3 and you earned a Heartcoal.`));
    // Toasts raised by the offline catch-up (Thaw, unlocks…) wait until the dialog closes,
    // instead of appearing behind it.
    if (!this.heldToasts) this.heldToasts = [];
    this.modal('Welcome back', h('div', { class: 'ending' }, ...items), [{ label: 'Continue', primary: true }], {
      onClose: () => {
        const q = this.heldToasts || [];
        this.heldToasts = null;
        q.forEach(([m, k], i) => setTimeout(() => this.toast(m, k), 250 + i * 350));
      },
    });
  }

  // The epilogue: the story beat, the numbers, the run timeline, and what is left to do.
  showEnding() {
    const S = this.S;
    const first = S.meta.finishedAt || S.ended?.playTime || S.stats.playTime;
    const got = ACHIEVEMENTS.filter((a) => S.meta.achievements[a.id] !== undefined).length;
    const stat = (k, v) => h('div', { class: 'ep-stat' }, h('span', {}, k), h('b', {}, v));
    const runs = [];
    S.meta.history.forEach((r, i) => runs.push(h('li', {}, `Run ${i + 1 + Math.max(0, S.meta.rekindles.length - S.meta.history.length)}: Thaw ${r.thaw} in ${fmtClock(r.sec)}, +${fmt(r.gain)} ✦`)));
    runs.push(h('li', { class: 'gold' }, `Run ${S.meta.runs}: Sunspire in ${fmtClock((S.ended?.playTime ?? S.stats.playTime) - S.runStart)}`));
    const left = [];
    if (got < ACHIEVEMENTS.length) left.push(`${ACHIEVEMENTS.length - got} achievements to find (Stats tab)`);
    const chLeft = CHALLENGES.filter((c) => !S.meta.challenges[c.id]).length;
    if (chLeft) left.push(`${chLeft} challenge winters to try (Stars tab)`);
    this.modal('☀ The sun rises', h('div', { class: 'ending' },
      h('p', {}, 'The Nubs threw the last Ember back into the sky, and the valley is warm again. A new little ember has already tumbled into the meadow…'),
      h('p', { class: 'big' }, `Finished in ${fmtClock(first)} of play over ${Math.max(1, S.meta.rekindles.length + 1)} run${S.meta.rekindles.length ? 's' : ''}.`),
      h('div', { class: 'ep-stats' },
        stat('Cinders earned', fmt(S.stats.lifetime)),
        stat('Starlight earned', `${fmt(S.meta.starlightEarned)} ✦`),
        stat('Your pokes', fmtInt(S.stats.pokes)),
        stat('Sunmotes caught', fmtInt(S.stats.sunmotes)),
        stat('Achievements', `${got} / ${ACHIEVEMENTS.length}`),
        stat('Offline time', fmtTime(S.stats.offlineTime))),
      h('p', { class: 'ep-h' }, 'Your winters'),
      h('ol', { class: 'splits' }, ...runs),
      left.length ? h('p', {}, `Still to do: ${left.join(' · ')}. You can also keep playing here or start a new winter any time.`)
        : h('p', {}, 'You found everything. Thank you for playing!')),
    [{ label: 'Keep playing' }, { label: 'See challenges', primary: true, onClick: () => this.setTab('stars') }]);
  }

  handleEvents(events) {
    const S = this.S;
    // Several achievements at once (e.g. the first load of an older save): one summary toast.
    const achs = events.filter((e) => e.type === 'achievement');
    if (achs.length > 2) this.toast(`🏆 ${achs.length} achievements earned. See them in the Stats tab.`, 'gold');
    for (const ev of events) {
      switch (ev.type) {
        case 'thaw': {
          const unl = BUILDING_ORDER.filter((b) => BUILDINGS[b].unlock?.thaw === ev.level).map((b) => BUILDINGS[b].name);
          for (const b of BUILDING_ORDER) {
            if (!S.b[b].built) continue;
            for (const u of BUILDINGS[b].upgrades) if (u.req === ev.level) unl.push(`${u.name} (${BUILDINGS[b].unit}s)`);
          }
          for (const hd of HEARTH) if (hd.req === ev.level) unl.push(`${hd.name} (Hearth)`);
          this.toast({ level: ev.level, name: THAW_NAMES[ev.level], story: THAW_STORY[ev.level] || '', sub: ['Cinders worth ×3', '+1 Heartcoal', ...(unl.length ? [`New: ${unl.join(', ')}`] : [])].join(' · ') }, 'thaw');
          if (ev.level === REKINDLE_MIN_THAW && S.meta.runs === 1) this.toast('The stars stir… Rekindling is now possible (Stars tab).', 'star');
          if (ev.level === MAX_THAW) this.toast('Spring! The Sunspire can be built.', 'big');
          break;
        }
        case 'hire':
          if (S.b[ev.b].count - ev.n === 0) {
            this.o.renderer?.pulse(ev.b, 5);
            if (!S.hints[`met_${ev.b}`]) {
              S.hints[`met_${ev.b}`] = true;
              this.toast(`Your first ${BUILDINGS[ev.b].unit} is out in the valley: look for the arrow.`);
            }
          }
          for (const m of BUILDINGS[ev.b].kinship || []) {
            if (S.b[ev.b].count >= m.n && S.b[ev.b].count - ev.n < m.n) this.toast(`Kinship! ${spoils(S, m.desc) ? `${m.desc.split(':')[0]}: a bonus for a Nub you haven’t met yet` : m.desc}`, 'kin');
          }
          break;
        case 'buff':
          this.toast(ev.id === 'windfall' ? `Sunmote: Windfall, +${fmt(ev.amount)} cinders!`
            : ev.id === 'harvest' ? `Sunmote: Harvest! The whole heap was carried home (${fmt(ev.amount)} cinders).`
              : `Sunmote: ${BUFFS[ev.id].name}! ${BUFFS[ev.id].desc}`, 'gold');
          break;
        case 'rekindle': {
          const ch = ev.challenge && CHALLENGES.find((c) => c.id === ev.challenge);
          this.toast(ch ? `${ch.name} begins: ${ch.desc} Reach Thaw ${MAX_THAW} to finish it.${ev.gain ? ` (+${ev.gain} ✦)` : ''}`
            : `Rekindled: +${ev.gain} Starlight. A new winter begins.`, 'star');
          break;
        }
        case 'valleyStart': {
          const ve = VALLEY_EVENTS.find((x) => x.id === ev.id);
          if (ve) this.toast({ kicker: 'Valley event', name: ve.name, sub: ve.desc, small: true }, 'valley');
          break;
        }
        case 'achievement': {
          const a = achs.length <= 2 && ACHIEVEMENTS.find((x) => x.id === ev.id);
          if (a) this.toast(`🏆 Achievement: ${a.name}. ${a.desc}`, 'gold');
          break;
        }
        case 'challengeDone': {
          const ch = CHALLENGES.find((c) => c.id === ev.id);
          if (ch) this.toast(`Challenge complete: ${ch.name}! Rekindle any time to return to a normal winter.`, 'big');
          break;
        }
        case 'finale':
          setTimeout(() => this.showEnding(), 9000);
          break;
        default:
          break;
      }
    }
  }

  updateHint() {
    const S = this.S;
    if (!S.settings.hints) {
      this.hintEl.hidden = true;
      this.hint = null;
      return;
    }
    const now = performance.now() / 1000;
    if (this.hint) {
      const t = now - this.hintT;
      if (this.hint.done(S, t) || S.hints[this.hint.id]) {
        S.hints[this.hint.id] = true;
        this.hint = null;
      }
    }
    if (!this.hint) {
      const next = HINTS.find((x) => !S.hints[x.id] && x.when(S));
      if (next) {
        this.hint = next;
        this.hintT = now;
        this.hintEl.replaceChildren(h('span', {}, next.text), h('button', { class: 'x', 'aria-label': 'Dismiss hint', onclick: () => { S.hints[next.id] = true; this.updateHint(); } }, '×'));
      }
    }
    this.hintEl.hidden = !this.hint;
  }

  // Valley tooltip for a Nub ({ unit }) or a building ({ building }), placed next to the pointer.
  showTip(t, clientX, clientY) {
    const S = this.S;
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    if (t.ember) return this.showEmberTip(clientX, clientY);
    const b = t.unit || t.building;
    const def = BUILDINGS[b];
    const key = t.unit ? `u:${b}:${S.b[b].count}` : `b:${b}:${S.b[b]?.count ?? 0}`;
    if (el._key !== key) {
      el._key = key;
      const kids = [];
      if (t.unit) {
        kids.push(h('div', { class: 'tip-head' }, portrait(b, 'portrait big'), h('b', {}, def.unit), h('span', { class: 'muted' }, `×${S.b[b].count} · ${def.name}`)));
        kids.push(h('div', {}, def.desc));
      } else if (b === 'hoard') {
        kids.push(h('div', { class: 'tip-head' }, h('b', {}, 'Hoard')));
        kids.push(h('div', {}, def.desc));
        kids.push(h('div', { class: 'muted' }, 'Click to open Burrows and Hoard upgrades.'));
      } else {
        kids.push(h('div', { class: 'tip-head' }, portrait(b, 'portrait big'), h('b', {}, def.name), h('span', { class: 'muted' }, `${S.b[b].count} ${def.unit}${S.b[b].count === 1 ? '' : 's'}`)));
        kids.push(h('div', {}, def.desc));
        kids.push(h('div', { class: 'muted' }, 'Click to open it in the Village.'));
      }
      el.replaceChildren(...kids);
    }
    this.placeTip(el, clientX, clientY);
  }

  // The Ember's state in plain words. Only mechanics the player has met are mentioned.
  showEmberTip(clientX, clientY) {
    const S = this.S;
    const st = this.st;
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    const lines = [];
    {
      const heat = Math.round(S.heat);
      const word = heat >= CRACK_MIN_HEAT ? 'Hot: snowballs crack it for big damage' : heat >= 10 ? 'Warm' : 'Cold';
      lines.push(`🔥 Heat ${heat}/100 · ${word}. Poke fast to heat it: more cinders per hit and a faster-burning heap.`);
    }
    if (S.b.sling.count > 0) {
      const chill = S.chill;
      lines.push(`❄ Chill ${chill.toFixed(1)}/${st.maxChill} · Bonkers hit ${Math.round(chill * 8)}% harder.`);
    }
    const key = `e:${lines.join('|')}`;
    if (el._key !== key) {
      el._key = key;
      el.replaceChildren(
        h('div', { class: 'tip-head' }, h('b', {}, 'The last Ember')),
        h('div', {}, 'Click it (or hold Space) to knock cinders loose.'),
        ...lines.map((l) => h('div', { class: 'muted' }, l)));
    }
    this.placeTip(el, clientX, clientY);
  }

  placeTip(el, clientX, clientY) {
    el.hidden = false;
    // Next to the pointer, flipped to stay inside the playfield.
    const view = el.parentElement.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    let x = clientX - view.left + 14;
    let y = clientY - view.top + 16;
    if (x + w > view.width - 4) x = clientX - view.left - w - 14;
    if (y + hgt > view.height - 4) y = clientY - view.top - hgt - 12;
    el.style.left = `${Math.max(4, x)}px`;
    el.style.top = `${Math.max(4, y)}px`;
  }

  updateTitle() {
    const S = this.S;
    let t;
    if (this.pausedEl && !this.pausedEl.hidden) t = 'Paused · Last Ember';
    else if (S.ended) t = 'Spring · Last Ember';
    else if (S.thaw >= MAX_THAW) t = 'Spring · build the Sunspire · Last Ember';
    else t = `Thaw ${S.thaw} · ${Math.floor(Math.min(0.999, S.warmth / thawNeed(S)) * 100)}% · Last Ember`;
    if (document.title !== t) document.title = t;
  }

  // Another tab took the game: a full-screen notice with "Play here" (not dismissable otherwise).
  showPaused(onResume) {
    if (!this.pausedEl) {
      this.pausedEl = h('div', { class: 'paused', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'paused-title' });
      document.body.append(this.pausedEl);
    }
    const el = this.pausedEl;
    const btn = h('button', { class: 'btn primary', type: 'button', onclick: () => {
      el.hidden = true;
      onResume();
    } }, 'Play here');
    el.replaceChildren(h('div', { class: 'paused-box' },
      h('h2', { id: 'paused-title' }, 'Paused'),
      h('p', {}, 'Last Ember is open in another tab. To keep your save safe, only one tab plays at a time. This tab saved and paused.'),
      btn));
    el.hidden = false;
    this.updateTitle();
    setTimeout(() => btn.focus(), 30);
  }

  // HUD bars explain themselves on click or tap too (title tooltips don't work on touch).
  hudBar(text, fill, label) {
    const bar = h('div', {
      class: 'bar', title: text, role: 'button', tabindex: '0', 'aria-label': text,
      onclick: () => this.chipPop(bar, text),
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.chipPop(bar, text);
        }
      },
    }, fill, label);
    return bar;
  }

  // A small explanation popover under a HUD chip (click again, click elsewhere or Escape closes it).
  chipPop(anchor, text) {
    let pop = this.popEl;
    if (!pop) {
      pop = this.popEl = h('div', { class: 'chip-pop', role: 'status' });
      document.body.append(pop);
      const close = (e) => {
        if (pop.hidden || (e.type === 'pointerdown' && (pop.contains(e.target) || e.target === pop._anchor))) return;
        if (e.type === 'keydown' && e.key !== 'Escape') return;
        pop.hidden = true;
      };
      document.addEventListener('pointerdown', close, true);
      document.addEventListener('keydown', close, true);
    }
    if (!pop.hidden && pop._anchor === anchor) {
      pop.hidden = true;
      return;
    }
    pop._anchor = anchor;
    pop.textContent = text;
    pop.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    clearTimeout(this.popT);
    this.popT = setTimeout(() => { pop.hidden = true; }, 6000);
  }

  hideTip() {
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    el.hidden = true;
  }

  focusBuilding(b) {
    if (this.tab !== 'village') this.setTab('village');
    if (b !== 'sunspire' && this.villageList().some((x) => x.b === b && x.kind !== 'locked')) this.selectBuilding(b);
    const el = document.getElementById(`card-${b}`);
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    }
  }
}

export { UNIT_TYPES };
