# Last Ember

A small, finishable incremental game in the "physical idle" genre. Strike the last Ember of
the sun, let its cinders pile up, carry some home as currency and let the rest smoulder into
the frozen ground. Ten Thaws later it is spring, and the Nubs build a tower to throw the Ember
back into the sky.

* **Length:** about 7–9 hours of efficient play (3–4 Rekindles); 1–2 days at a relaxed pace with
  offline progress.
* **Zero dependencies.** Vanilla JavaScript modules, Canvas 2D, WebAudio. No build step.

## Play

**In your browser:** <https://gdeoliveira03.github.io/last-ember/> · it can be installed as an app (your browser's install button, or Share → Add to Home Screen on iPhone) and plays offline.

**Locally:**

```bash
npm start
```

Then open <http://localhost:5173>. (Any static file server works; ES modules need http://, not file://.)

**Controls:** click or hold on the Ember (or hold <kbd>Space</kbd>) to poke it · hover (or tap) a Nub or building to see what it is · click a building to
jump to its card · <kbd>B</kbd> digs a Burrow · <kbd>H</kbd> or the ? button opens How to play · <kbd>1</kbd>–<kbd>5</kbd> switch tabs. The game saves every 10 seconds and when
you leave; Options has Export/Import and a hard reset.

## How it plays

| Layer | Unlocks | What it adds |
|---|---|---|
| Ember, Heap, Hoard | start | Damage knocks sparks loose; they land on a mound-shaped heap; Haulers carry them home. |
| Warmth & Thaw | start | Cinders left on the heap burn and warm the ground. Each Thaw: cinders ×3, +1 Heartcoal, new colour, new buildings. |
| Units | Thaws 0–6 | Bonkers, Haulers, Slingers (Chill), Puffers (Heat → Thermal Cracks), Kiters, Diggers, Rollers, Wisps. Kinship milestones cross-buff unit types. |
| Hearth | Thaw 1 | 12 Heartcoal upgrades; free respec. |
| Rekindle & Constellation | Thaw 3 | Prestige: reset the run for Starlight (more for higher Thaws). Permanent multipliers, head starts and **automation** of earlier chores (auto-poke, auto-burrow, auto-hire, auto-upgrade, auto-sunmote, auto-hearth). |
| Sunspire | Thaw 10 | The finale. |

## Develop

```bash
npm test                  # unit, save, balance-determinism, performance and code-rule tests
npm run balance           # bot plays the whole game on 3 seeds and checks pacing criteria
node tools/tune.js 10     # refit THAW_TABLE to the target pacing (parallel, ~minutes)
```

* `src/sim/` is the pure, deterministic simulation (seeded RNG, fixed 1/60 s step, no DOM).
  The same code runs in the browser and in the headless balance bot.
* `src/render/`, `src/ui/` and `src/audio/` only read sim state and its event queue.
* `docs/DESIGN.md` explains the design; `docs/ACCEPTANCE.md` lists every acceptance criterion and
  how it is verified.

## License

[MIT](LICENSE) © 2026 Gabriel De Oliveira
