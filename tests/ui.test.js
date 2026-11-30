// UI structure checks that run without a browser: the feature modules merge into UI cleanly,
// every `this.method(...)` call in the UI code exists, and the shared UI logic (spoiler guard,
// buy-row states) behaves. Rendering itself is checked in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { UI } from '../src/ui/ui.js';
import { spoils, buyState } from '../src/ui/content.js';
import { createState } from '../src/sim/state.js';
import * as E from '../src/sim/economy.js';

const dir = new URL('../src/ui/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));

test('UI: every feature module is merged into the UI class', () => {
  const proto = Object.getOwnPropertyNames(UI.prototype);
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    const cls = src.match(/export class (\w+Mixin) \{/);
    if (!cls) continue;
    for (const m of src.matchAll(/^ {2}([A-Za-z_]\w*)\(.*\) \{$/gm)) assert.ok(proto.includes(m[1]), `${f}: ${m[1]} missing from UI`);
  }
  for (const name of ['mount', 'update', 'tab_village', 'tab_hearth', 'tab_stars', 'tab_stats', 'tab_options', 'modal', 'toast', 'showGuide', 'buildHud']) {
    assert.equal(typeof UI.prototype[name], 'function', name);
  }
});

test('UI: every this.method(...) call in the UI code exists on UI', () => {
  const missing = [];
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/this\.([A-Za-z_]\w*)\(/g)) {
      if (typeof UI.prototype[m[1]] !== 'function') missing.push(`${f}: this.${m[1]}()`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('UI: the spoiler guard hides what has not been met, and lifts it once met', () => {
  const S = createState(1);
  assert.equal(spoils(S, 'Kiters carry more per trip.'), true, 'locked Nub');
  assert.equal(spoils(S, 'Sunmotes show up twice as often.'), true, 'no Sunmote yet');
  assert.equal(spoils(S, 'Rekindle for Starlight.'), true, 'Rekindle not reached');
  assert.equal(spoils(S, 'Haulers carry more per trip.'), false, 'starting Nub');
  S.thaw = 2;
  S.stats.sunmotes = 1;
  S.meta.bestThaw = 3;
  assert.equal(spoils(S, 'Kiters carry more per trip.'), false);
  assert.equal(spoils(S, 'Sunmotes show up twice as often.'), false);
  assert.equal(spoils(S, 'Rekindle for Starlight.'), false);
});

test('UI: buy-row states follow the economy reason codes', () => {
  const S = createState(2);
  S.cinders = 0;
  assert.equal(buyState(E.checkHire(S, 'bonk'), false), 'saving');
  assert.equal(buyState(E.checkUpgrade(S, 'bonk', 'double'), false), 'locked');
  S.cinders = 1e9;
  assert.equal(buyState(E.checkHire(S, 'bonk'), false), 'ready');
  while (E.hire(S, 'bonk').ok);
  assert.equal(buyState(E.checkHire(S, 'bonk'), false), 'blocked');
  assert.equal(buyState({ ok: false, code: E.MAX }, true), 'maxed');
});

test('UI: the spill tip shows only when spills swamp collection (from Thaw 2)', async () => {
  const { HINTS, spillHeavy } = await import('../src/ui/content.js');
  const hint = HINTS.find((x) => x.id === 'spill');
  assert.equal(hint.when, spillHeavy);
  const S = createState(3);
  Object.assign(S.acc, { deposited: 30, burned: 110, lost: 860 });
  assert.equal(spillHeavy(S), false, 'not before Thaw 2');
  S.thaw = 2;
  Object.assign(S.acc, { deposited: 300, burned: 1100, lost: 8600 });
  assert.equal(spillHeavy(S), true, '86% spilled, 3% carried');
  Object.assign(S.acc, { deposited: 2000, burned: 1000, lost: 7000 });
  assert.equal(spillHeavy(S), false, '20% carried is fine');
});
