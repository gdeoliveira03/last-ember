# Last Ember — Design Document

A small, finishable incremental game in the "physical idle" sub-genre popularised by
(the) Gnorp Apologue: every unit of currency is a physical object that is produced by
striking something and must be *carried* before it can be spent. Last Ember keeps that
genre DNA but has its own world, units, systems and goal.

## 1. Research summary (what makes the genre reference work)

| Pillar in the reference | Why it works | What Last Ember does with it |
|---|---|---|
| Strike a rock → shards fly out as simulated objects | Every number is visible; spectacle scales with progress | Strike **the Ember** → sparks arc out and pile up as a visible **Heap** |
| Shards must be collected before spending | Forces a producer/collector split — the core strategic tension | Same split, but uncollected cinders are **not wasted**: they *burn* and warm the ground (see Thaw) |
| Pile height → Compression tier-up (×4 value, Zybellium) | Rewards *not* collecting; gives a rhythm of 10 tiers | Burned cinders fill **Warmth** → **Thaw** (×3 value, +1 Heartcoal, new buildings, new colour) |
| Buildings host unit types, each with upgrades; count milestones cross-buff ("inspirations") | Breadth + synergy | 8 unit types, 3–4 upgrades each, **Kinship** milestones at 10/25 units |
| Global multiplier tied to unit count | Keeps housing relevant | **Huddle**: +1% all damage per Nub |
| Status effects (fire/ice) | Build variety | **Heat** (Puffers) × **Chill** (Slingers) → **Thermal Crack** bursts |
| Monochrome world that gains colour | Progress is visible at a glance | Frozen night → spring dawn across 10 palettes |
| Clear ending (finale building after tier 10) | A finish line; "doesn't outstay its welcome" | Build **the Sunspire** after Thaw 10 → sunrise ending + split times |

Documented player complaints about the reference and our response:

| Complaint | Response |
|---|---|
| Build choices can brick a run, no undo | Heartcoal upgrades can be **respecced for free at any time** |
| Mid-game wall, long waits | Balance bot asserts no purchase gap > 25 min and thaw gaps grow smoothly |
| Not truly idle, little offline reward | Offline progress at 50% (100% with a Hearth upgrade), capped at 12 h |
| Opaque mechanics | Every button shows exact current → next values; contextual hints; heap/warmth bars with ETAs |
| Unclear collector/producer balance | Live Heap % bar, overflow warning, and the **Foreman's Whistle** (haulers only work above a heap % you choose) |

## 2. Pillars
1. **Everything is physical.** Sparks fly, land, stack, burn and get carried. Income is literally what you can see walking into the Hoard.
2. **One clean trade-off.** Every cinder on the heap either gets *carried* (money) or *burns* (progress). You steer the split.
3. **Finishable.** ~7–9 hours for an efficient player over 3–4 Rekindles; 1–2 days for a casual one with offline progress.
4. **Readable.** No hidden formulas: tooltips show exact numbers.

## 3. World & fiction
The sun went out. Its last ember fell into a frozen valley. The **Nubs** — small round
creatures — bonk it, carry its cinders home, and let the rest smoulder into the frozen
earth. Ten thaws later it is spring, and the Nubs build a tower to throw the Ember back
into the sky.

## 4. Core loop
```
 strike Ember ─► sparks (in flight) ─► land on Heap ─┬─► carried to Hoard ─► CINDERS (spend)
     ▲                                               ├─► burn on heap ────► WARMTH ─► THAW
     │                                               └─► overflow (heap full) ─► lost
     └──────────── buy units & upgrades with Cinders ◄─────────────┘
```
* **Damage → pieces.** Each point of damage spawns 1 piece × yield (Heat, Frenzy).
* **Heap.** 66 columns shaped as a mound (column capacity follows a profile peaking a third of the way from the Ember). Landing cinders spill sideways and roll down the slope to free space; they are **lost** (shown as smoke) only when the whole heap is full.
* **Burning.** Every heap column loses `burnRate × (1 + heat/100)` of its pieces per second; burned pieces add Warmth.
* **Deposit.** Pieces reaching the Hoard become `pieces × valuePerPiece` Cinders. `valuePerPiece = 3^thaw × Polish`.

## 5. Thaw (prestige-like tiers, no reset)
* Warmth threshold for each Thaw comes from `THAW_TABLE`, fitted automatically by `tools/tune.js` so the efficient bot first reaches each Thaw at target times.
* On Thaw: heap sinks into the ground (cleared), Warmth → 0, cinder value ×3, heap capacity ×2.2, +1 Heartcoal, upgrade level caps rise, palette shifts, new buildings unlock.
* 10 Thaws total. Thaw 10 unlocks the Sunspire.

## 6. Units (each hired = 1 idle Nub + Cinders)
| Building | Unit | Unlock | Role / behaviour |
|---|---|---|---|
| Bonk Den | Bonker | start | Walks to the Ember, hops, headbutts, bounces back. Chill makes bonks stronger. |
| Haul Lodge | Hauler | start (1 free) | Walks to the nearest decent pile, scoops, walks back, deposits. |
| Sling Yard | Slinger | 40 lifetime cinders | Throws snowballs: damage + Chill. Hitting a hot Ember (Heat ≥ 40) causes a **Thermal Crack**. |
| Bellows Works | Puffer | Thaw 1 | Pumps Heat into the Ember (more sparks, faster burning, enables Cracks). |
| Kite Roost | Kiter | Thaw 2 | Flies to the *tallest* column, scoops a lot, but spills some on the way. |
| Digger Warren | Digger | Thaw 3 | Tunnels under the heap and conveys cinders underground continuously. |
| Boulder Hill | Roller | Thaw 4 | Rolls a growing snowball into the Ember — big hit, big Chill, screen shake. |
| Wisp Circle | Wisp | Thaw 6 | Catches sparks *mid-air* (+50% value) — but caught sparks never warm the ground. |

**Burrows** house 2 Nubs each (exponential cost). **Huddle**: +1% all damage per Nub.

**Kinship** (cross-unit milestones): e.g. 10 Bonkers → Haulers +20% speed; 25 Slingers → double throws. All listed in each building card.

## 7. Hearth (Heartcoals)
Unlocked at Thaw 1. 12 powerful upgrades costing 1–3 Heartcoals; you earn 1 per Thaw in the
current run (they reset on Rekindle; Hearth Keeper re-buys your picks). Free respec at any time.

## 7b. Rekindle & the Constellation (prestige layer, added on request)
The game unlocks in layers: Bonkers/Haulers → Slingers → Thaws & the Hearth → Puffers, Kiters,
Diggers, Rollers, Wisps → **Rekindle** (first available at Thaw 3) → the Sunspire.

* **Rekindle** resets the run (cinders, units, Burrows, upgrades, buildings, Thaws, heap, Hearth
  choices) and grants **Starlight = 2 × (1² + 2² + … + T²)** for the Thaw T reached — pushing deeper is
  rewarded quadratically.
* **Constellation** perks are permanent (kept through every Rekindle):
  * *Multipliers*: damage, collection, warmth (+50% per level) and cinder value (×2 per level).
  * *Head start*: extra Burrows, buildings stay built, starting Heartcoals, start at Thaw +1.
  * *Automation* — the old chores become hands-off, one layer at a time: **Poking Pal** (auto-poke),
    **Burrow Planner** (auto-housing), **Sunmote Snare**, **Hiring Horn** (auto-hire, per-building
    toggle), **Hearth Keeper** (re-buys last run's Hearth picks), **Tinker Guild** (auto-upgrade,
    per-building toggle). Automation only spends ≤ 25% of current cinders per purchase so the player
    stays in control of big decisions.
* Late Thaw thresholds are steep enough that the full game needs ~3–4 runs; each run the early Thaws
  fly by faster and more automatically.

## 8. Active play
* **Poke** the Ember (click / hold / Space). Damage scales with upgrades + 3% of unit DPS.
* **Sunmotes**: a golden mote appears every ~2.5–4.5 min for 12 s; clicking grants Frenzy (×4 sparks), Rush (×2.5 collector speed), Windfall (instant cinders) or Blaze (max Heat + warmth).

## 9. Presentation
* Internal resolution 640×360 pixel art, nearest-neighbour scaled. All art procedural (no assets).
* 11 palettes (Thaw 0–10): blue night + aurora → violet dusk → green thaw → warm spring dawn; snow becomes rain becomes petals; grass and flowers appear.
* Juice: squash-and-stretch hops, spark trails, glow, screen shake on Cracks/Boulders/Thaws, pixel-font damage numbers, hit flashes.
* Audio: WebAudio synthesised SFX (bonk, crack, boulder, deposit, purchase, thaw chord, sunmote) + ambient wind and gentle generative music. Starts only after first input.
* DOM side panel UI: Village / Hearth / Stats / Options tabs; HUD over canvas.

## 10. Technical design
* Zero runtime dependencies. Vanilla ES modules. `npm start` serves; `npm test` runs `node:test`.
* `src/sim/**` is pure and DOM-free: fixed timestep (1/60 s), seeded RNG in state, deterministic. Same code drives the game and the headless balance bot.
* Rendering and audio consume a transient `events` queue from the sim; they never mutate sim state.
* Save: versioned JSON in `localStorage`, autosave every 10 s + on hide/unload; export/import (base64); corrupted saves are backed up and do not crash.
* Offline: smoothed cinders/s and warmth/s rates are saved; on return (≥ 30 s away) the player gets `rate × min(elapsed, 12h) × efficiency`; at most one Thaw is granted offline.

## 11. Acceptance criteria
See `docs/ACCEPTANCE.md` — every criterion has a verification method and result.
