// Hearth tab: Heartcoal upgrades and combos.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  BUILDINGS, HEARTH, HEARTH_COMBOS,
} from '../config.js';
import * as E from '../sim/economy.js';
import { activePerks, hasCombo } from '../sim/stats.js';
import { h, setText } from './dom.js';
import {
  HEARTH_FOR, spoils,
} from './content.js';

export class HearthMixin {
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
}
