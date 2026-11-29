# Last Ember: design review (2026-11-29)

A full pass over mechanics, the gameplay loop, UI/UX, organization and flow. Findings come from
reading the sim, an instrumented bot playthrough (seed 1, 8h33m, 4 runs) and walking the UI at
8 min, Thaw 3 and run 3 on desktop and phone sizes.

Legend: **UI** = interface only, no balance change. **Balance** = changes numbers or rules and
needs your approval (and a re-tune with `tools/tune.js`).

## Already fixed during this review

- Spoilers: nothing names a mechanic before you meet it (intro, glossary, Next goal, teasers,
  Kinship, Hearth).
- Thaws get a celebration (season banner, light burst, rising motes); Rekindle and new tabs glow.
- The Ember shows Heat (glow, flames, white-hot at 40+) and Chill (icy tint, frost); hover explains.
- Audio: the "static wind" (ambient noise loop, per-snowball noise bursts, constant overflow
  rumble) replaced with quieter, tonal, rate-limited sounds; the wind fades with the seasons.
- Stats tab showed a stray "null" under split times.
- Intro no longer quotes a play time.

## Done after the review

- Village roster (2.1), overflow reframed as normal (1.1, UI part), Rekindle in plain numbers
  (1.5), Hearth items tagged by Nub, hire previews show "<1%", bigger floating numbers.

## Balance changes made (with approval)

- Spills give 10% Warmth (Ashfall 30%; it was 100%, far too strong once spills count) (1.1).
- Foreman's Whistle reworked into a stoke slider (share of deliveries burned for Warmth);
  "Rest all collectors" removed (1.1).
- Thaw gifts at 5, 7, 8, 9: third upgrades for Diggers, Rollers, Wisps; Spring Fever (1.2, 1.3).
- Player pokes add Heat (1.4). THAW_TABLE re-tuned with the bot using the stoke lever.

## 1. Core loop and economy

### 1.1 Overflow is the normal state, but the game presents it as failure (high)

Measured: the heap is ≥97% full **93% of the time**, from the **first minute**. Over the whole
game **92% of all cinders are lost** to overflow; ~6% burn into Warmth; ~2% are delivered.
In the first 5 minutes 25–77% of each minute's cinders are lost.

Why: Warmth is capped by heap size × burn rate × Heat, income by collectors. Production only
needs to exceed both, and multipliers push it far past that. So a full, spilling heap is the
optimal state, yet the HUD shows a red "FULL, overflowing!" bar and "lost 59%", which reads as
"you're doing it wrong".

Knock-on effects:
- **Foreman's Whistle and "Rest all collectors" do nothing useful.** They make collectors wait
  for a fuller heap, but the heap is always full. The bot never buys the Foreman.
- The intro's "collect or let it burn" trade-off isn't the real decision. The real one is
  **Warmth capacity (heap size, Heat) vs. collectors (income)**, with damage only needing to
  keep the heap topped up.
- Damage upgrades and the Brighter Stars perk feel weak late: most of what they add spills.

Options:
- **UI (recommended now):** reframe it. Heap bar neutral when full ("Full · burning at max
  speed"), flow line says "spilled" not "lost", and the guide/hint explain that a full heap is
  good and spills are spare cinders that more Gatherers turn into money.
- **Balance (recommended to discuss):** spilled cinders give a little Warmth (e.g. 25%; the
  Ashfall Hearth item raises it to 100%). Production would always matter, "lost" stops being a
  waste, and Ashfall becomes a clear pick. Needs a THAW_TABLE re-tune.
- **Balance:** rework the Foreman into something that matters with a full heap, e.g. "collectors
  take only from the top of the heap: +X% Warmth, −Y% income" as a slider, or remove it.

### 1.2 Empty Thaws (medium, balance/content)

Thaws 5, 7, 8 and 9 unlock no building. In the final run Thaw 8→9→10 takes 38 + 40 minutes of
only multipliers and higher upgrade caps. Ideas, in rising effort:
- A **Thaw gift** at each empty Thaw: a third upgrade for Diggers, Rollers and Wisps (they have
  only two), a Kinship tier at 50, or new Hearth items that appear at Thaw 7+.
- A one-off valley event per empty Thaw (e.g. "Aurora night: Sunmotes ×3 for two minutes").

### 1.3 Late buildings are thinner (low, content)

Diggers, Rollers and Wisps have 2 upgrades each (others 3–4); Rollers and Wisps one Kinship
bonus each. Pairs well with 1.2.

### 1.4 Clicking stops mattering early (medium, design)

Poke damage is (3 + 3 × Pointy Stick) × bonuses + 3% of unit damage. After ~10 minutes your
own pokes are a rounding error, and the first Rekindle buys the Poking Pal. Sunmotes are the
only active element left. Ideas (balance): pokes **stoke Heat** a little (an active way to reach
crack range), or a short **combo** that boosts spark yield while you keep clicking.

### 1.5 Rekindle decisions are hard to read (medium, UI)

- The Stars tab explains Starlight as "2×(1²+2²+…+T²)". Replace with plain numbers:
  "Rekindle now: +28 ✦ · at Thaw 4: +60 ✦ (about 15 min away)".
- Show what the Starlight would buy ("enough for Poking Pal + Burrow Planner").
- In later runs the Next goal could name a Rekindle target ("Rekindle at Thaw 6 for +182 ✦").

### 1.6 Automation arrives in one lump (low, observation)

The bot buys Poking Pal, Burrow Planner, Sunmote Snare and Hiring Horn all at the first Rekindle
(86 min). From then on hiring and Burrows are automatic and the Village is mostly upgrades and
toggles. The Village layout should suit both phases (see 2.1).

### Pacing (bot, for reference)

First buy ~20 s · Thaw 1 at 12 min · runs of 86 / 138 / 133 / 156 min · ~3.5 purchases per
minute · 99% of gaps between purchases under ~3 min. Healthy; the issue is *what* the purchases
mean, not how often they happen.

## 2. UI and organization

### 2.1 Village: organize by role, not by building (high, UI)

Problems with building chips today:
- Hiring is the most common early action, but each Nub type is on its own sub-tab, so hiring
  across types means switching back and forth.
- Burrows (which gate every hire) hide under the Hoard chip.
- 9–10 chips: names are cut off at common desktop widths ("Bonk…", "Sling…" at 1280 px), and the
  gold "something to buy" dot is on almost every chip, so it carries no signal.
- After automation, each building view is mostly MAX badges.

Proposal: a **roster**, grouped by what Nubs do in the loop, matching the valley (Strikers near
the Ember on the left, Gatherers toward the Hoard on the right):
- **Nub bar** (always on top): idle Nubs and the Dig Burrow button.
- **Strikers: knock cinders loose.** Bonkers, Slingers, Puffers, Rollers. Header readout: cinders
  knocked loose per second.
- **Gatherers: bring them home.** Haulers, Kiters, Diggers, Wisps. Header readout: % carried home
  vs. spilled, so "the heap is spilling → hire Gatherers" is visible right where you buy.
- **Hoard:** heap size, cinder value, your pokes.
- Each Nub type is **one compact row**: portrait, name, count, a small Kinship progress mark and
  an inline Hire button. Clicking the row expands it (one at a time) to show upgrades, Kinship
  and automation toggles. A collapsed row shows "2 upgrades ready" instead of a dot.
- With automation, rows show the auto toggles inline and fully maxed upgrades fold away.

### 2.2 Other UI findings

- **Wasted space (medium):** at 1440×900 the 16:9 valley leaves ~160 px empty bands above and
  below, while the HUD sits on top of the sky. Move the HUD into the top band (or extend the sky
  art to fill it).
- **Hoard info line (low):** one long sentence (Burrows, Nubs, idle, Huddle, value). Split into
  small stat chips.
- **Hire preview (low):** shows "(+0%)" for tiny gains; show "<1%".
- **Hearth (low):** mark which Nub each item helps (portrait) and sort usable items first.
- **Stats (low):** a simple bar for delivered / burned / spilled, and a per-run history of
  Rekindles.

## 3. Suggested order

1. **UI quick wins:** overflow reframing (1.1 UI), Rekindle numbers and preview (1.5), hire
   "<1%", Hearth relevance tags.
2. **Village roster** (2.1).
3. **HUD into the top band** (2.2).
4. **Balance, after your OK:** spills give some Warmth + Foreman rework (1.1), Thaw gifts and
   third upgrades (1.2, 1.3), pokes stoke Heat (1.4). One re-tune pass covers all of them.
