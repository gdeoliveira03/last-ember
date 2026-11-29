// F7: save/load round-trip, corruption handling, tamper resistance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, serialize, deserialize, encodeSave, decodeSave } from '../src/sim/state.js';
import { runBot } from '../tools/bot.js';
import * as E from '../src/sim/economy.js';

test('F7: serialize → deserialize round-trips every persisted field', () => {
  const r = runBot({ seed: 21, stopAtSec: 900, rekindle: false });
  const S = r.S;
  S.meta.perks.dmg = 2;
  S.meta.starlightEarned = 50;
  S.meta.starlight = 50 - 5 - 8;
  S.meta.auto.hire.bonk = false;
  S.hints.poke = true;
  S.settings.volume = 0.33;
  S.foreman = 0.45;
  const a = serialize(S);
  const T = deserialize(JSON.parse(JSON.stringify(a)));
  const b = serialize(T);
  // in-transit pieces are booked as lost on save; after reload there are none in transit
  assert.ok(Math.abs(a.acc.lost - b.acc.lost) < 1e-6 * Math.max(1, a.acc.lost));
  delete a.acc.lost;
  delete b.acc.lost;
  assert.deepEqual(b, a);
  assert.equal(T.units.length, Object.values(T.b).reduce((n, x) => n + x.count, 0), 'units rebuilt from counts');
});

test('F7: encodeSave/decodeSave (export/import) round-trip', () => {
  const S = createState(22);
  S.cinders = 12345.678;
  S.settings.numbers = 'sci';
  const T = decodeSave(encodeSave(S));
  assert.equal(T.cinders, 12345.678);
  assert.equal(T.settings.numbers, 'sci');
  assert.throws(() => decodeSave('not base64 !!!'));
  assert.throws(() => decodeSave(btoa('{"broken"')));
});

test('F7: corrupt or hostile data never crashes and falls back to valid defaults', () => {
  assert.throws(() => deserialize(null));
  assert.throws(() => deserialize('x'));
  assert.throws(() => deserialize({ v: 999 }), /newer/);
  const junk = [
    {}, { cinders: 'lots' }, { cinders: -5, thaw: 99, burrows: -3 }, { b: 'nope' }, { b: { bonk: { count: 1e9, up: { heads: -4, bogus: 3 } } } },
    { heap: [1, 2, 3] }, { heap: new Array(66).fill('x') }, { stats: { thawTimes: 'no' } }, { meta: 7 }, { settings: { volume: 9, music: 'yes' } },
    { sunmote: { active: 5 } }, { buffs: [{ id: 'evil', t: 1e9 }, null] }, { hearth: { deep: 'true', molten: true } },
  ];
  for (const j of junk) {
    const S = deserialize(j);
    assert.ok(Number.isFinite(S.cinders) && S.cinders >= 0);
    assert.ok(S.thaw >= 0 && S.thaw <= 10);
    assert.ok(S.burrows >= 1);
    assert.equal(S.heap.length, 66);
    assert.ok(S.heap.every((x) => Number.isFinite(x) && x >= 0));
    assert.ok(S.settings.volume >= 0 && S.settings.volume <= 1);
    assert.ok(S.buffs.every((x) => ['frenzy', 'rush'].includes(x.id)));
    // units never exceed nubs
    const used = Object.values(S.b).reduce((n, x) => n + x.count, 0);
    assert.ok(used <= S.burrows * 2);
  }
});

test('F7: tampered heartcoals / perks are rejected', () => {
  const S = deserialize({ heartcoalsEarned: 2, heartcoals: 2, hearth: { deep: true, emberheart: true } });
  assert.deepEqual(S.hearth, {});
  assert.equal(S.heartcoals, 2);
  const T = deserialize({ meta: { starlightEarned: 10, starlight: 10, perks: { dmg: 3 } } });
  assert.deepEqual(T.meta.perks, {});
  assert.equal(T.meta.starlight, 10);
  const U = deserialize({ meta: { starlightEarned: 30, starlight: 22, perks: { keepbuild: 1, startnubs: 1 } } });
  assert.equal(U.meta.perks.keepbuild, 1);
  assert.equal(U.meta.starlight, 22);
  assert.equal(E.perkCost(E.perkDef('keepbuild'), 0) + E.perkCost(E.perkDef('startnubs'), 0), 8);
});
