// Stars tab: Rekindle, challenges and Constellation perks.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  PERKS, MAX_THAW, REKINDLE_MIN_THAW, CHALLENGES,
} from '../config.js';
import * as E from '../sim/economy.js';
import { thawNeed } from '../sim/world.js';
import { fmt, fmtTime } from './format.js';
import { h, setText } from './dom.js';

export class StarsMixin {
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
}
