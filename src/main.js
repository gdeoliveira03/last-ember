// Browser entry point: game loop, input, saving, offline progress.
import { SIM_DT, SAVE_KEY, GROUND, BUILDINGS, HOARD_X, OFFLINE_MIN_SEC, POKE_MIN_INTERVAL, EMBER_X, EMBER_Y, EMBER_R } from './config.js';
import { createState, serialize, deserialize, decodeSave, encodeSave } from './sim/state.js';
import { tick } from './sim/game.js';
import { poke, isOnEmber, sunmotePos, clickSunmote, applyOffline } from './sim/world.js';
import { Renderer, unitAnchor } from './render/renderer.js';
import { UI } from './ui/ui.js';
import { Audio } from './audio/audio.js';
import { setNumberMode } from './ui/format.js';

const AUTOSAVE_SEC = 10;
let resetting = false;
let paused = false; // another tab has the game; this one neither simulates nor saves
let uiReady = null; // set once the UI is mounted, so save() can report to it
let loadProblem = null;

function readSave() {
  let raw = null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch {
    loadProblem = 'Saving is unavailable in this browser (storage blocked). Progress will not persist.';
    return null;
  }
  if (!raw) return null;
  try {
    return deserialize(JSON.parse(raw));
  } catch (err) {
    try {
      localStorage.setItem(`${SAVE_KEY}.corrupt.${Date.now()}`, raw);
    } catch { /* ignore */ }
    loadProblem = 'Your save could not be read, so a new game was started. The old data was backed up.';
    console.info('Save could not be loaded:', err && err.message);
    return null;
  }
}

const loaded = readSave();
const S = loaded || createState((Date.now() % 2147483647) | 0);
if (!S.stats.startedAt) S.stats.startedAt = Date.now();
// New games honour the OS "reduce motion" setting (existing saves keep their choice).
if (!loaded && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
  S.settings.shake = false;
  S.settings.flash = false;
}

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const stage = document.getElementById('stage');
renderer.onPalette = (p) => {
  // letterbox bars continue the sky above and the ground below
  stage.style.background = `linear-gradient(${p.sky0} 0%, ${p.sky1} 49.9%, ${p.dirt2} 50.1%, ${p.dirt2} 100%)`;
};
const audio = new Audio();
audio.hold('hidden', document.visibilityState === 'hidden');

function save() {
  if (resetting || paused) return false;
  S.savedAt = Date.now();
  let ok = true;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(serialize(S)));
  } catch (err) {
    ok = false;
    console.info('Save failed:', err && err.message);
  }
  if (uiReady) uiReady.noteSaved(ok);
  return ok;
}

function replaceState(next) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, next);
  renderer.palThaw = -1;
  applySettings();
}

const ui = new UI(S, {
  save,
  exportSave: () => encodeSave(S),
  peekSave: (text) => {
    try {
      const s = decodeSave(text);
      return { thaw: s.thaw, runs: s.meta.runs, playTime: s.stats.playTime };
    } catch {
      return null;
    }
  },
  importSave: (text) => {
    try {
      const next = decodeSave(text);
      replaceState(next);
      save();
      ui.sig = '';
      ui.update(true);
      return { ok: true };
    } catch (err) {
      console.info('Import failed:', err && err.message);
      return { ok: false, reason: "That doesn't look like a Last Ember save. Paste the full text from Export." };
    }
  },
  reset: () => {
    resetting = true;
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch { /* ignore */ }
    location.reload();
  },
  audio,
  renderer,
  onSettings: () => applySettings(),
});

function applySettings() {
  renderer.setOptions(S.settings);
  audio.setOptions(S.settings);
  setNumberMode(S.settings.numbers);
}

applySettings();
ui.mount();
uiReady = ui;
if (loadProblem) ui.toast(loadProblem, 'warn');

// ---------------------------------------------------------------- offline progress at load
if (loaded && S.savedAt > 0) {
  const elapsed = (Date.now() - S.savedAt) / 1000;
  const r = applyOffline(S, elapsed);
  if (r) {
    ui.showOffline(r); // opens first so the Thaw toasts it causes wait until it is closed
    flushEvents(true);
  }
}
// Opened from a transfer link: the save rides in the #fragment. Drop it from the address bar
// right away (so it isn't reloaded or left in history), then ask before replacing anything.
function takeTransferLink() {
  if (!location.hash.startsWith('#save=')) return;
  const text = decodeURIComponent(location.hash.slice(6));
  history.replaceState(null, '', location.pathname + location.search);
  ui.confirmTransfer(text, ui.o.peekSave(text));
}
takeTransferLink();
// A link opened over an already-open game only changes the #fragment (no reload).
window.addEventListener('hashchange', takeTransferLink);
ui.maybeIntro(); // the "How to play" intro, once (waits for the Welcome back dialog)

// ---------------------------------------------------------------- layout
// The valley is 16:9, so many desktop windows leave empty bands above and below it. When the
// top band can hold the HUD, the HUD moves there (off the sky) and the Next goal / hints move to
// the bottom band. Phones have their own stacked layout and are left alone.
const frameEl = document.getElementById('frame');
const hudEl = document.getElementById('hud');
const narrowMq = window.matchMedia('(max-width: 900px)');
let bandsQueued = false;
function fitBands() {
  bandsQueued = false;
  const band = (stage.clientHeight - frameEl.offsetHeight) / 2;
  frameEl.classList.toggle('bands', !narrowMq.matches && band >= hudEl.offsetHeight + 8);
}
function queueFit() {
  if (bandsQueued) return;
  bandsQueued = true;
  requestAnimationFrame(fitBands);
}
if (window.ResizeObserver) new ResizeObserver(queueFit).observe(stage);
if (window.ResizeObserver) new ResizeObserver(queueFit).observe(hudEl);
window.addEventListener('resize', queueFit);
fitBands();

// ---------------------------------------------------------------- loop
function flushEvents(uiOnly = false) {
  if (!S.events.length) return;
  if (!uiOnly) {
    renderer.handleEvents(S, S.events);
    audio.handleEvents(S.events);
  }
  ui.handleEvents(S.events);
  S.events.length = 0;
}

function simulate(sec) {
  // Fast-forward without rendering (used after short tab stalls).
  const steps = Math.floor(sec / SIM_DT);
  for (let i = 0; i < steps; i++) {
    tick(S, SIM_DT);
    if (S.events.length > 200) S.events = S.events.filter((e) => e.type !== 'hit' && e.type !== 'dep');
  }
  S.events = S.events.filter((e) => e.type !== 'hit' && e.type !== 'dep');
  flushEvents(true);
}

let last = performance.now();
let lastWall = Date.now();
let acc = 0;
let uiT = 0;
let saveT = 0;

const perf = { frames: 0, workMs: 0, maxMs: 0 };

function frame(now) {
  const wall = Date.now();
  if (paused) {
    last = now;
    lastWall = wall;
    requestAnimationFrame(frame);
    return;
  }
  const t0 = performance.now();
  let dt = (now - last) / 1000;
  last = now;
  if (!(dt >= 0)) dt = 0;
  // The frame clock (performance.now) can stand still while the computer sleeps (e.g. a closed
  // laptop on macOS), so long gaps are measured on the wall clock too and the larger one wins.
  const wallDt = (wall - lastWall) / 1000;
  lastWall = wall;
  if (wallDt > 1 && wallDt > dt) dt = wallDt;
  if (dt > 1) {
    // The tab was hidden or the machine slept.
    if (dt >= OFFLINE_MIN_SEC) {
      const r = applyOffline(S, dt);
      if (r && dt > 120) ui.showOffline(r);
      flushEvents(true);
    } else simulate(dt);
    dt = 0;
    acc = 0;
  }
  acc += dt;
  let steps = 0;
  while (acc >= SIM_DT && steps < 20) {
    tick(S, SIM_DT);
    flushEvents();
    acc -= SIM_DT;
    steps++;
  }
  if (steps >= 20) acc = 0;
  renderer.render(S, Math.min(1, acc / SIM_DT), dt);
  audio.update(S.thaw);
  uiT += dt;
  if (uiT >= 0.125) {
    uiT = 0;
    ui.update();
  }
  saveT += dt;
  if (saveT >= AUTOSAVE_SEC) {
    saveT = 0;
    save();
  }
  const work = performance.now() - t0;
  perf.frames++;
  perf.workMs += work;
  if (work > perf.maxMs) perf.maxMs = work;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();
  audio.hold('hidden', document.visibilityState === 'hidden'); // a background tab stays quiet
  ui.onVisibility(document.visibilityState === 'hidden');
});

// ---------------------------------------------------------------- one tab at a time
// Two open tabs would overwrite each other's saves. The newest tab takes over: the other one
// saves at once, pauses, sends its save along with the reply, and offers "Play here", which
// hands control back the same way. The save travels in the message because localStorage
// writes can reach another tab's process a moment late.
const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let channel = null;
try {
  channel = new BroadcastChannel('lastember');
} catch {
  channel = null;
}
function claimGame() {
  channel?.postMessage({ type: 'hello', id: TAB_ID });
}
function pauseHere() {
  save();
  paused = true;
  audio.hold('paused', true);
  ui.showPaused(() => {
    // Continue from the newest save (the other tab saved when it paused or closed), then claim
    // the game; if the other tab is still open it saves again and we reload once more.
    reloadFromSave();
    paused = false;
    audio.hold('paused', false);
    claimGame();
  });
}
function reloadFromSave(data) {
  let next = null;
  if (data) {
    try {
      next = deserialize(data);
    } catch {
      next = null;
    }
  }
  if (!next) next = readSave();
  if (next) {
    replaceState(next);
    ui.sig = '';
    ui.update(true);
  }
}
if (channel) {
  channel.onmessage = (e) => {
    const m = e.data || {};
    if (m.id === TAB_ID) return;
    if (m.type === 'hello' && !paused) {
      pauseHere();
      channel.postMessage({ type: 'saved', id: TAB_ID, to: m.id, data: serialize(S) });
    } else if (m.type === 'saved' && m.to === TAB_ID && !paused) {
      reloadFromSave(m.data);
    }
  };
  claimGame();
}
window.addEventListener('pagehide', save);
window.addEventListener('beforeunload', save);

// ---------------------------------------------------------------- input
function buildingAt(x, y) {
  if (y < GROUND - 36 || y > GROUND + 3) return null;
  if (Math.abs(x - HOARD_X) <= 13) return 'hoard';
  for (const id of Object.keys(BUILDINGS)) {
    if (id === 'hoard' || !S.b[id].built) continue;
    if (Math.abs(x - BUILDINGS[id].x) <= 12) return id;
  }
  return null;
}

// The Nub under the pointer (closest horizontally), or null. Boxes run from just above the
// head to the feet; Kiters include their kite, Diggers sit a little underground.
function unitAt(x, y) {
  let best = null;
  let bd = Infinity;
  for (const u of S.units) {
    const a = unitAnchor(u);
    const half = u.type === 'kite' ? 6 : 5;
    const bottom = u.type === 'dig' ? u.y + 6 : u.y + 3;
    if (y < a.y - 3 || y > bottom) continue;
    const d = Math.abs(x - u.x);
    if (d <= half && d < bd) {
      bd = d;
      best = u;
    }
  }
  return best;
}

// What the pointer is over, for the tooltip: a Nub wins over the building behind it.
function thingAt(x, y) {
  if (sunmoteAt(x, y)) return null;
  // The Ember explains itself only while you are not busy poking it.
  if (isOnEmber(x, y)) return performance.now() - lastPokeMs > 1500 ? { ember: true } : null;
  const u = unitAt(x, y);
  if (u) return { unit: u.type };
  const b = buildingAt(x, y);
  return b ? { building: b } : null;
}

let tipTimer = null;
function showThing(t, e, sec = 0) {
  clearTimeout(tipTimer);
  if (!t) {
    ui.hideTip();
    renderer.setHover(null);
    return;
  }
  ui.showTip(t, e.clientX, e.clientY);
  renderer.setHover(t.unit || t.building);
  if (sec) tipTimer = setTimeout(() => showThing(null), sec * 1000);
}

function sunmoteAt(x, y) {
  const p = sunmotePos(S);
  return p && Math.hypot(p.x - x, p.y - y) <= 12;
}

let holdTimer = null;
let holdPos = null;
let lastPokeMs = -1e9;
const POKE_MS = 1000 * POKE_MIN_INTERVAL;

function playerPoke(x, y) {
  const now = performance.now();
  if (now - lastPokeMs < POKE_MS) return;
  lastPokeMs = now;
  poke(S, x, y);
  flushEvents();
}

function stopHold() {
  if (holdTimer) clearInterval(holdTimer);
  holdTimer = null;
}

canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  const p = renderer.toWorld(e.clientX, e.clientY);
  if (sunmoteAt(p.x, p.y)) {
    clickSunmote(S);
    flushEvents();
    return;
  }
  if (isOnEmber(p.x, p.y)) {
    showThing(null); // no tooltip while poking
    playerPoke(p.x, p.y);
    holdPos = p;
    stopHold();
    holdTimer = setInterval(() => {
      if (holdPos) playerPoke(holdPos.x, holdPos.y);
    }, 125);
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch { /* the pointer was already released (or the event was synthetic) */ }
    return;
  }
  const b = buildingAt(p.x, p.y);
  // Touch has no hover: a tap on a Nub shows what it is for a moment.
  const u = e.pointerType !== 'mouse' && unitAt(p.x, p.y);
  if (u) showThing({ unit: u.type }, e, 2.5);
  else if (b) ui.focusBuilding(b);
});
canvas.addEventListener('pointermove', (e) => {
  const p = renderer.toWorld(e.clientX, e.clientY);
  if (holdTimer) holdPos = isOnEmber(p.x, p.y) ? p : null;
  canvas.style.cursor = isOnEmber(p.x, p.y) || sunmoteAt(p.x, p.y) || buildingAt(p.x, p.y) ? 'pointer' : 'default';
  if (e.pointerType === 'mouse' && !holdTimer) showThing(thingAt(p.x, p.y), e);
});
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') showThing(null);
});
window.addEventListener('pointerup', stopHold);
window.addEventListener('pointercancel', stopHold);
window.addEventListener('blur', stopHold);

window.addEventListener('keydown', (e) => {
  audio.unlock();
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (document.querySelector('.modal-back')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    const a = -0.3 - Math.random() * 1.1;
    playerPoke(EMBER_X + Math.cos(a) * EMBER_R, EMBER_Y + Math.sin(a) * EMBER_R);
  } else if (e.code === 'KeyH') {
    ui.showGuide();
  } else if (e.code === 'KeyZ' && (e.metaKey || e.ctrlKey)) {
    if (ui.undoLast()) e.preventDefault();
  } else if (e.code === 'KeyB') {
    ui.digBurrowKey();
  } else if (e.code === 'KeyS' && S.sunmote.active) {
    // Keyboard way to catch a Sunmote (otherwise mouse/touch only).
    clickSunmote(S);
    flushEvents();
  } else if (/^Digit[1-5]$/.test(e.code)) {
    const tabs = ui.visibleTabs();
    const i = Number(e.code.slice(5)) - 1;
    if (tabs[i]) ui.setTab(tabs[i][0]);
  }
});
document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// ---------------------------------------------------------------- debug / test hooks
window.lastEmber = {
  get state() {
    return S;
  },
  renderer,
  ui,
  audio,
  fastForward(sec) {
    simulate(sec);
    ui.update(true);
  },
  save,
  /** Runs n frames synchronously (sim tick + render + UI every 8th) and returns ms per frame. */
  benchmark(n = 120) {
    const t0 = performance.now();
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const f0 = performance.now();
      tick(S, SIM_DT);
      flushEvents();
      renderer.render(S, 1, SIM_DT);
      if (i % 8 === 0) ui.update();
      worst = Math.max(worst, performance.now() - f0);
    }
    return { avgMs: (performance.now() - t0) / n, worstMs: worst };
  },
  /** Average and worst per-frame work (sim + render + UI) since the last call. */
  frameStats() {
    const r = { frames: perf.frames, avgMs: perf.frames ? perf.workMs / perf.frames : 0, maxMs: perf.maxMs };
    perf.frames = 0;
    perf.workMs = 0;
    perf.maxMs = 0;
    return r;
  },
};

// ---------------------------------------------------------------- install / offline
// The service worker makes the game installable and playable offline (network first, so
// online players always get the latest version). Installed copies also ask the browser to keep
// their storage, so the save isn't cleared after a few weeks without visits.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
if (window.matchMedia?.('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});
