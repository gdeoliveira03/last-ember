# Last Ember — Acceptance Criteria

Each criterion is binary (pass/fail) and names how it is verified.
`T` = automated test (`npm test`), `B` = balance bot (`npm run balance`), `M` = manual/browser check.

## Functional
| ID | Criterion | Verify |
|---|---|---|
| F1 | Poking the Ember spawns sparks proportional to damage; sparks land on the heap; Cinders increase **only** when pieces are deposited at the Hoard. | T, M |
| F2 | Piece conservation: `spawned = deposited + burned + lost + sunk + onHeap + inFlight + carried` within 1e-6 relative error after 20 sim-minutes of bot play. | T |
| F3 | Purchases fail (no state change) when cinders, idle nubs, unlock or level-cap requirements are not met; succeed with exact cost deduction otherwise. Costs strictly increase with count/level. | T |
| F4 | Hiring consumes exactly one idle Nub per unit; Burrows add exactly 2 Nubs. | T |
| F5 | Warmth increases only via burning; Thaw triggers at the threshold; on Thaw heap is cleared, value ×3, Heartcoal +1, new unlocks appear; Thaw never exceeds 10. | T |
| F6 | The Sunspire requires Thaw 10 and its cost; building it plays the finale and shows the ending screen with times; the player can continue afterwards. | T, M |
| F7 | Save → load round-trips every persisted field exactly. Autosave ≤ 10 s and on tab hide/unload. A corrupted save does not crash, is backed up, and a new game starts. Export/Import/Reset work. | T, M |
| F8 | Offline progress: ≥ 30 s away grants `min(elapsed, 12h) × rate × efficiency` cinders, never negative/NaN, at most one Thaw; a summary is shown. Clock going backwards grants nothing. | T, M |
| F9 | Hearth upgrades: buy requires Heartcoals; respec refunds all Heartcoals exactly. | T |
| F10 | Sunmotes spawn on schedule, can be clicked within their lifetime, apply a buff, and buffs expire. | T, M |
| F11 | Foreman's Whistle: with stoke X (0–75%), X of every delivery becomes Warmth and the rest is banked; needs the upgrade; nothing is stoked at Spring. Spills give 10% Warmth (30% with Ashfall); player pokes add Heat, the Poking Pal's do not. | T |
| F12 | Rekindle (from Thaw 3): grants 2·Σk² Starlight for the Thaw reached; resets the run; keeps Starlight, perks, stats, settings, hints. | T, M |
| F13 | Constellation perks persist across Rekindles; automation perks (Poking Pal, Burrow Planner, Hiring Horn, Tinker Guild, Sunmote Snare, Hearth Keeper) act without player input and honour their toggles. | T, M |

## Balance (bot = greedy "efficient player" that Rekindles optimally; no manual Sunmotes; pokes only in the first 5 min of a run)
| ID | Criterion | Verify |
|---|---|---|
| B1 | Bot finishes (builds Sunspire) in **6–11 sim hours** for each of 3 seeds. | B |
| B2 | First purchase ≤ 20 s; ≥ 5 purchases in first 3 min; first Thaw between 8 and 20 min. | B |
| B3 | No gap > 25 min without a purchase or Thaw (no walls). | B |
| B4 | Every building gets ≥ 1 unit; every unit type contributes ≥ 3% of its category (damage or collection) at some point. | B |
| B5 | Determinism: same seed → identical result. dt robustness: mean time of the first two Thaws at dt 1/20 vs 1/60 (6 seeds) within ±10%. | T |
| B6 | Within-run Thaw intervals (each Thaw's first reach, measured from the previous Thaw in the same run) never shrink by more than 50% vs the previous one (smooth pacing). | B |
| B7 | The full game requires the prestige layer: the bot Rekindles at least twice (≥ 3 runs) and owns every automation perk by the end; a no-Rekindle playthrough is ≥ 1.5× slower (or does not finish in 16 h). | B |

## Performance
| ID | Criterion | Verify |
|---|---|---|
| P1 | Sim step averages < 2 ms in Node with a late-game state (≥ 250 nubs, sparks at cap). | T |
| P2 | In-flight sparks ≤ 900, render FX particles ≤ 1500 at all times. | T, code |
| P3 | Browser frame time averages < 12 ms on a late-game save at 1280×720. | M |

## UX / Quality
| ID | Criterion | Verify |
|---|---|---|
| U1 | No console errors or warnings during a browser session covering all tabs, purchases, thaw, save/load. | M |
| U2 | No NaN/Infinity/undefined ever shown; `computeStats` returns finite numbers throughout the bot run. | T, M |
| U3 | Every buy button shows cost, effect (current → next) and a disabled reason. | M |
| U4 | Layout has no overlap/overflow at 1280×720 and 1920×1080; panel scrolls independently. | M |
| U5 | Audio starts only after first user gesture; volume/mute persist across reloads. | M |
| U6 | Each Thaw visibly changes the palette (11 distinct palettes). | T, M |
| U7 | Contextual hints guide the first 5 steps and can be disabled. | M |
| U8 | Keyboard: Space pokes; tabs/buttons focusable. | M |

## Code
| ID | Criterion | Verify |
|---|---|---|
| C1 | Zero runtime dependencies; `npm start` serves the game; `npm test` passes. | T |
| C2 | `src/sim/**` uses no DOM APIs and no `Math.random`/`Date.now` (deterministic). | T (grep test) |

---

## Results (2026-11-28)

`npm test`: **26/26 pass**. `npm run balance`: **ALL BALANCE CHECKS PASS**.

| ID | Result | Evidence |
|---|---|---|
| F1 | PASS | `sim.test.js` F1 (pieces = damage; cinders change only by deposits); browser: clicks poke, hauler delivers. |
| F2 | PASS | Conservation error < 1e-6 after 20 bot-minutes. |
| F3 | PASS | Failed buys leave state byte-identical; exact deductions; increasing costs; level caps. |
| F4 | PASS | One Nub per hire, +2 per Burrow. |
| F5 | PASS | Thaw clears heap, ×3 value, +1 coal, unlocks Bellows; capped at 10. |
| F6 | PASS | Test + browser: finale animation, ending modal, "Keep playing". |
| F7 | PASS | Round-trip deep-equal (incl. RNG); 13 hostile saves; tamper checks; browser export/import/hard reset (typed RESET). |
| F8 | PASS | Test (cap, backwards clock, NaN, single thaw); browser: 2 h away → +3.6B at 50% with summary modal. |
| F9 | PASS | Buy/respec refund exact; browser purchase. |
| F10 | PASS | Spawn, click, buff, expiry. |
| F11 | PASS | `sim.test.js` F11 (stoke split, clamp, Spring), spill Warmth and poke Heat, Thaw gifts. |
| F12 | PASS | 2·Σk² Starlight; resets run; keeps meta/stats/settings/hints; browser confirm modal. |
| F13 | PASS | Automation tests incl. toggles; Hearth Keeper; browser Poking Pal. |
| B1 | PASS | 6h18m–6h37m (3 seeds, with valley events). |
| B2 | PASS | First buy 13–16 s; 5 buys in 3 min; first Thaw ≈ 12 min. |
| B3 | PASS | Max gap 7.3–9.1 min. |
| B4 | PASS | All 8 unit types hired; each ≥ 14% of its category at some point. |
| B5 | PASS | Identical results per seed; mean thaw 1/2 times at dt 1/20 vs 1/60 within 10%. |
| B6 | PASS | Within-run intervals e.g. 12, 18, 25, 30, 28, 33, 30, 33, 37, 41 min. |
| B7 | PASS | 4 runs; all automation perks owned; no-Rekindle playthrough does not finish in 16 h. |
| P1 | PASS | Late-game step (261 units) well under 2 ms in Node. |
| P2 | PASS | Sparks ≤ 600 asserted over a 3 h run; FX capped at 1500 in code. |
| P3 | PASS | Browser benchmark: 1.2 ms/frame with 261 units (0.7 ms early game); palette rebuild 6 ms. |
| U1 | PASS | No console messages across all tabs, purchases, rekindle, finale, save/load, import, reset. |
| U2 | PASS | Stats finite over a 3 h bot run; format tests; page text scan finds no NaN/undefined/Infinity. |
| U3 | PASS | Every button shows cost, effect (current → next) and a disabled reason. |
| U4 | PASS | Checked at 1280×720, 1920×1080 and 820×760 (stacked layout); panel scrolls independently. |
| U5 | PASS | No AudioContext before first gesture; "running" after; settings persist via save. |
| U6 | PASS | 11 distinct palettes (test) and verified visually: frozen night → spring dawn. |
| U7 | PASS | 10 contextual hints, dismissible, toggle in Options. |
| U8 | PASS | Space pokes (wall-clock throttled), S catches a Sunmote, 1–5 switch tabs, ←/→ inside the tab bar; all controls are focusable buttons (unaffordable rows use aria-disabled), dialogs trap and restore focus. |
| C1 | PASS | No dependencies in package.json. |
| C2 | PASS | Grep test: no DOM / Date.now / Math.random in `src/sim`. |

### Relaxed-player pacing (`npm run relaxed`)
Real days to finish when the player only visits on a schedule (offline at 50%, ≤12 h and one Thaw per absence), measured before valley events (which speed play up ~4%):

| Schedule | Real days | Hours played |
|---|---|---|
| Focused weekend (2 × 4 h) | 0.8 | 6.9 |
| Work-day glances (5 min hourly + 1 h evening) | 2.5 | 3.7 |
| Check-ins (4 × 20 min) | 3.5 | 4.3 |
| Evenings (1 × 2 h) | 3.8 | 6.0 |

### Notable issues found and fixed during review
* Offline time while the tab stayed open across a laptop sleep was measured with performance.now(), which stands still during sleep on macOS (13 h away showed as 24 min) → long gaps now use the wall clock too.
* Foreman could deadlock income (heap never reached threshold) → applies to all collectors and the HUD explains the waiting state.
* Bonkers missed the Ember when the heap was tall → aimed ballistic hop.
* Unit state changes wasted the rest of a tick (timestep-dependent results) → leftover-time carry.
* Overflow was reported at 18% fill → cinders roll down the slope; lost only when the heap is full.
* Clicks were dropped when frames were slow → click throttling moved to the wall clock.
* Reloaded saves didn't continue deterministically (RNG advanced while rebuilding units) → RNG restored.
* Hostile saves could exceed the Nub limit → counts trimmed.
* Rendering hitch of 326 ms on each Thaw and 12 ms frames → ImageData ground, cached sprites/text, pre-rendered grass.
* Prestige was optional in practice (bot finished in one run) → stronger perks, doubled Starlight, steeper late Thaws; now verified necessary (B7).
