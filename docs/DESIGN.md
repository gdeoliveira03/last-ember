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
| Unclear collector/producer balance | Live Heap % bar, carried / burned / spilled split, and the **Foreman's Whistle** (a slider that sends part of every delivery to the fire as Warmth) |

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
     │                                               └─► spill (heap full) ─► lost, 10% as Warmth
     └──────────── buy units & upgrades with Cinders ◄─────────────┘
```
* **Damage → pieces.** Each point of damage spawns 1 piece × yield (Heat, Frenzy).
* **Heap.** 66 columns shaped as a mound (column capacity follows a profile peaking a third of the way from the Ember). Landing cinders spill sideways and roll down the slope to free space; they **spill** (shown as smoke) only when the whole heap is full. Spilled cinders are lost as money but give 10% of their Warmth (30% with the Ashfall Hearth item), so production always counts toward the next Thaw.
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
* **Poke** the Ember (click / hold / Space). Damage scales with upgrades + 3% of unit DPS. Each of your own pokes also adds 0.5 Heat (the Poking Pal's don't), so fast clicking heats the Ember: more cinders per hit and a faster-burning heap.
* **Foreman's Whistle** (a Haul Lodge upgrade): a slider, 0–75%, for the share of every delivery sent to the fire as Warmth instead of the bank. It is the direct money-vs-Thaw lever; at Spring everything is banked.
* **Thaw gifts**: Thaws that open no building open something else: Twin Tunnels for Diggers (Thaw 5), Packed Boulders for Rollers (7), Swarm Song for Wisps (8) and the Spring Fever Hearth item (9).
* **Sunmotes**: a golden mote appears every ~2.5–4.5 min for 12 s; clicking grants Frenzy (×4 sparks), Rush (×2.5 collector speed), Windfall (instant cinders) or Blaze (max Heat + warmth).

## 9. Presentation
* Internal resolution 640×360 pixel art, nearest-neighbour scaled. All art procedural (no assets).
* 11 palettes (Thaw 0–10): blue night + aurora → violet dusk → green thaw → warm spring dawn; snow becomes rain becomes petals; grass and flowers appear.
* Juice: squash-and-stretch hops, spark trails, glow, screen shake on Cracks/Boulders/Thaws, pixel-font damage numbers, hit flashes.
* Audio: WebAudio synthesised SFX (bonk, crack, boulder, deposit, purchase, thaw chord, sunmote) + ambient wind and gentle generative music. Starts only after first input.
* DOM side panel UI: Village / Hearth / Stars / Stats / Options tabs; HUD over the canvas on desktop, a strip above it on phones.
* UI code: `src/ui/ui.js` is the core (state, refresh cycle, tabs, buy buttons, events, hints); `dom.js` (DOM helpers), `content.js` (game text, previews, spoiler guard, buy-row states, hints) and one "mixin" module per area (`hud`, `village`, `hearth`, `stars`, `statsTab`, `options`, `dialogs`, `undo`) whose methods are merged into the UI class; a name defined twice throws at load. `tests/ui.test.js` checks the merge and every `this.method()` call without a browser.

### 9b. UI conventions (`styles.css` tokens, `src/ui/ui.js`)
* **Buy rows** always have the same three lines (name + cost · effect · status), so a row never changes height when it becomes affordable. Each row is in exactly one state:
  * *ready* (gold border and cost): buy it now.
  * *saving* (muted + thin progress bar): only short of currency; shows `% · ~time` from the smoothed income rate (or `Need N more ♦/✦` for step currencies).
  * *locked* (🔒 + requirement): waiting on a Thaw or unlock.
  * *blocked* (salmon): something the player can fix, e.g. no idle Nub. Salmon is used for nothing else.
  * *maxed* (green MAX / OWNED / FULL badge): nothing left; rows already maxed when the tab is built drop the status line.
* Colour meaning: gold = buy now, green = done/owned, salmon = action needed, muted = wait. Tokens (`--st-*`, `--fs-*`, `--sp-*`, `--r-*`) live in `:root`.
* **Numbers** (`src/ui/format.js`): three significant digits with zeros kept above 1000 (`1.00K`, `12.3K`), always rounded down so a shown amount is never more than you have; optional scientific mode.
* **Effects**: upgrades show `current → next` (for all levels in the buy mode); hires show what they add as a stat (`+dmg/s`, `+carried per trip`, …) and any Kinship they reach; Burrows show the Huddle gain. Previews never estimate income.
* **HUD**: cinders + income, Thaw progress with ETA, heap fill, Warmth/s and the carried / burned / lost split of landed cinders; chips explain themselves on hover or tap.
* **Next goal**: a pill at the bottom of the playfield (a bar under it on phones) naming the nearest milestone with its progress. It shares the slot with tutorial hints (a hint wins while showing) and, when the goal is a building, clicking it opens that building in the Village.
* **Village**: a roster grouped by what Nubs do, in valley order. A Nub bar on top (idle Nubs, Dig Burrow), then **Strikers** (knock cinders loose; header shows damage/s), **Gatherers** (bring them home; header shows % carried vs. spilled) and **Hoard upgrades**. Each Nub type is one row: portrait, name, count, next Kinship step, "N ready" upgrades, and an inline Hire/Build button that fills while saving up and explains itself in its tooltip. Clicking a row opens its upgrades, Kinship and automation toggles (one at a time). Clicking a building in the valley or the Next goal opens its row. One "???" line teases the next unlock.
* **Who is who**: hovering a Nub or building in the valley (tapping a Nub on touch) shows a tooltip with its portrait, name and job, and marks every Nub of that type with a small gold arrow. Hovering or focusing a Village chip marks that building's Nubs too; tapping a chip marks them for a few seconds. Each building card shows its Nub's portrait. The first Nub of each type gets an arrow and a one-time toast.
* **How to play**: a 4-page intro (the world, the cinder loop, Warmth and Thaws, the goal) shows once on a new game, or once on an older save, after any Welcome back dialog. The ? button beside the tabs, H, and Options reopen it with a fifth page: a plain-words glossary.
* **No spoilers**: nothing names a mechanic before the player meets it. A single guard (`spoils()` in ui.js) masks text that mentions a locked Nub or building, Sunmotes (before the first one), Heartcoals and the Hearth (before Thaw 1), or Rekindle and Starlight (before Thaw 3): Kinship bonuses, Hearth items and the glossary show "???" or are left out; the Next goal and locked teasers say "something new".
* **Thaw celebration**: a banner with the season name over the valley (about 3.5 s, announced to screen readers), light rings from the Ember, rising motes and a glow on the Warmth bar. Newly unlocked tabs glow until opened; the Rekindle button pulses when it first appears.
* **Ember state**: Heat shows as a warmer, wider glow and flames on top that turn white-hot at Heat 40+ (hot enough for snowballs to crack it); Chill as an icy tint, frost cap and twinkles; both at once give off steam. Hovering the Ember (when not poking) explains its state in words.
* **Overflow is normal**: a full heap burns fastest, so the HUD shows "Heap full · burning fastest" in warm colours, and the flow line, Stats and glossary say "spilled" rather than "lost".
* **Rekindle in plain numbers**: the Stars tab says what Rekindling gives now, what waiting one Thaw gives and roughly how long that takes, and which perks the Starlight would buy.
* **Hearth**: each item says which Nub it helps; items for Nubs you have sort first.
* **One tab at a time**: a second open tab takes over; the first saves, sends its save in the handoff message (localStorage can reach another tab's process late), pauses and shows "Play here". A paused tab neither simulates nor saves, and resuming reloads the newest save first.
* **Quiet in the background**: audio is suspended while the tab is hidden or paused. Options has master, music and effects volume.
* **Hold to buy**: holding any buy button keeps buying (after 0.4 s, about 9 per second) and stops when it can't buy; the release doesn't buy an extra one.
* **Automation hub**: once any automation perk is owned, the Village shows every automation switch in one card with All on / All off (per-Nub switches stay in each row). **Buy all affordable upgrades** sits in each open row (cheapest first) unless that row is automated.
* **Remembered places**: each tab keeps its scroll position. The browser tab title shows progress ("Thaw 4 · 63% · Last Ember"). The Stats tab lists recent events (Thaws, unlocks, Kinship, Sunmote gifts) from this session. The Warmth and Heap bars open their explanation on click or tap, like the chips.
* **HUD in the band**: when the window leaves an empty band above the 16:9 valley that fits the HUD (desktop, e.g. 1280×720 and up at 16:10 or taller), the HUD moves into it and the Next goal / hints into the band below, keeping the valley clear. Wide, short windows keep the overlay; phones keep their stacked layout.
* **Stats**: a bar of where this run's landed cinders went (carried home / burned / spilled) and a list of runs (Thaw reached, time, Starlight earned; saved in `meta.history`, older saves show times only).
* **Installable and offline**: `manifest.webmanifest` + `sw.js` (network first, cache as fallback, so online players always get the latest version). Icons are generated pixel art (`node tools/make-icons.js` → `icons/`). Installed copies ask the browser to keep their storage.
* **Backups**: every 3 days (after 30 min of play) a card offers a one-click save download; "Later" waits 3 more days. Exporting or downloading resets the timer.
* **Comfort**: "Screen flashes" can be turned off (off by default when the OS asks for reduced motion); B digs Burrows in the current buy mode; buyable things carry a solid left bar and fixable blockers a dashed border, so states don't depend on colour alone.
* **After the ending**: the epilogue sums up the game (time, cinders, Starlight, pokes, Sunmotes, achievements, every run) and points at what is left. A new winter can be started any time after the Sunspire (Rekindle is no longer blocked by the ending).
* **Achievements** (`src/sim/achievements.js`): 25 milestones, checked once a second in `game.tick`, stored in `meta.achievements` with the play time they were earned. Stats lists them; unearned ones are "???" if their text would name something not yet met, and challenge ones stay hidden until the first finish. Several at once give a single toast.
* **Challenges** (after the first finish, Stars tab): a new winter with one rule changed, finished by reaching Thaw 10: Long Winter (Thaws need 3× Warmth), Frozen Hearth (no Hearth upgrades), Hamlet (25 Burrows) and Bare Hands (Stars perks and automation sleep; `activePerks(S)` is the single switch). Starting one works like a Rekindle; a normal Rekindle ends it. Completion is saved in `meta.challenges` and earns an achievement.
* **Perks that change play**: Foreman's Line (every run starts with the Foreman's Whistle), Heirloom Tools (free levels of each building's first upgrade at run start), Heartcoal Pouch (up to 2 unspent Heartcoals per level carry over).
* **Hearth combos** (`HEARTH_COMBOS`): owning both items of a pair adds a bonus: Steam Burst (Molten Skulls + Frostbite: cracks ×2), Big Haul (Deep Pockets + Bottomless Pit: Haulers +50%), Wildfire (Ember Heart + Ashfall: spill Warmth ×2), Express Lanes (Wind Whisperer + Tunnel Vision: Kiters/Diggers +25%). The Hearth tab lists known pairs; items name their partner.
* **Sunmote gifts**: besides Frenzy, Rush, Windfall and Blaze: Rally (every hit ×3 for 20 s), Harvest (the whole heap is carried home at once), Warm Gust (+10% of this Thaw's Warmth).
* **Income chart** (Stats): income over the last hour of the session, sampled every 10 s, log scale.
* **Thaw notification** (Options, off by default): the valley doesn't run while the tab is hidden, so on leaving it estimates when offline catch-up would finish the next Thaw and sends a browser notification then.
* **The valley grows with you** (renderer, all derived from the current state, so a Rekindle resets it): huts appear on the far hills at 10 / 25 / 50 / 100 / 150 Burrows (faded toward the fog; windows glow at night, chimneys smoke); a path lantern for every 8 upgrade levels (up to 12); buildings change at upgrade milestones (Hoard crates with Deeper Pit and glints with Polish, Bonk Den banners, Haul Lodge baskets and a sled, Sling Yard snowball pyramid, Bellows chimney and smoke, Kite Roost practice kites, Digger lanterns and a second tunnel, Boulder Hill great snowball, Wisp stones lighting up); a Hearth campfire beside the Hoard that grows with the Hearth items owned; Kinship looks on Nubs (a matching scarf at the first milestone, a tiny crown at the second; cached sprite variants).
* **Valley events** (`VALLEY_EVENTS`, sim): from Thaw 1, one every 6–12 minutes of play: Blizzard (60 s: Ember fully chilled, snowballs +50%; needs Slingers), Aurora Night (90 s: Sunmotes 5× as often; needs a first Sunmote), Meteor Shower (40 s: shooting stars rain sparks onto the heap), Warm Front (60 s: the heap burns twice as fast). Deterministic (seeded), saved, a banner on start, a countdown in the HUD, and a matching look (aurora, driven snow, meteors, warm tint).
* **Story**: each Thaw's banner carries a line about the Nubs and the thawing valley.
* **Undo**: for 5 s after a purchase an Undo bar (or Ctrl/Cmd+Z) takes it back; a quick burst of the same purchase (a hold-to-buy run) undoes as one. The economy records exactly what the purchase changed (`purchaseMark` / `purchaseDelta` / `undoPurchase`), so automation in the meantime is untouched; Burrows whose Nubs are now at work can't be undone. Not for the Sunspire; cleared by a Rekindle.
* **Transfer link** (Options → Save): a link carrying the save in its #fragment (never sent to a server). Opening it (fresh load or over a running game) removes it from the address bar and asks before replacing the game, showing both saves' progress.
* **Report a bug** (Options → About): a prefilled GitHub issue with the Thaw, run and browser (no save data).
* **Floating numbers** (damage, deliveries) use the 3×5 pixel font at 2× so they read at a glance.
* **Plain language**: descriptions say what changes for the player in everyday words ("Haulers carry more per trip"); the live preview carries the exact numbers with a plain label ("27 → 34 carried per trip"). Game terms (Heat, Chill, Huddle, Kinship…) are explained in the glossary.
* **Buy modes** ×1 / ×10 / ×100 / Max apply to hires, Burrows and upgrades (bulk upgrades cost exactly the sum of single levels).
* **Accessibility**: 44 px targets on touch/narrow screens; buy rows use `aria-disabled` so they stay focusable and announce why they can't be bought; tabs support ←/→/Home/End; dialogs trap focus and restore it; `prefers-reduced-motion` disables UI animation and new games start without screen shake. Keys: Space poke, S catch a Sunmote, 1–5 tabs.
* **Saving feedback**: a brief "Saved" tick after each save, "Last saved …" in Options, a warning if storage refuses the save; Export can download a `.txt`, Import can read one.

## 10. Technical design
* Zero runtime dependencies. Vanilla ES modules. `npm start` serves; `npm test` runs `node:test`.
* `src/sim/**` is pure and DOM-free: fixed timestep (1/60 s), seeded RNG in state, deterministic. Same code drives the game and the headless balance bot.
* Rendering and audio consume a transient `events` queue from the sim; they never mutate sim state.
* Save: versioned JSON in `localStorage`, autosave every 10 s + on hide/unload; export/import (base64, as text or a `.txt` file); corrupted saves are backed up and do not crash; failed writes are reported to the player.
* Offline: smoothed cinders/s and warmth/s rates are saved; on return (≥ 30 s away) the player gets `rate × min(elapsed, 12h) × efficiency`; at most one Thaw is granted offline.

## 11. Acceptance criteria
See `docs/ACCEPTANCE.md` — every criterion has a verification method and result.
