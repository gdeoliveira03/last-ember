// Village tab: the roster (Nub bar, Strikers, Gatherers, Hoard), automation hub, stoke slider and the Next goal.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  BUILDINGS, BUILDING_ORDER, HEARTH, MAX_THAW, SUNSPIRE_COST, REKINDLE_MIN_THAW, STOKE_MAX, UNIT_TYPES,
} from '../config.js';
import * as E from '../sim/economy.js';
import { idleNubs, totalNubs, kin, activePerks } from '../sim/stats.js';
import { thawNeed } from '../sim/world.js';
import { fmt, fmtPct } from './format.js';
import { h, flashOnce, reducedMotion, portrait, holdToRepeat, setText } from './dom.js';
import {
  UNIT_LINE, ROLES, effectPair, hireDelta, effectNow, spoils, buyState,
} from './content.js';

export class VillageMixin {
  // Buildings the roster shows: every built or unlocked one, plus one teaser for the next
  // locked building.
  villageList() {
    const S = this.S;
    const list = [];
    let teaser = false;
    for (const b of BUILDING_ORDER) {
      if (b === 'hoard' || S.b[b].built) list.push({ b, kind: 'built' });
      else if (E.isUnlocked(S, b)) list.push({ b, kind: 'new' });
      else if (!teaser) {
        teaser = true;
        list.push({ b, kind: 'locked' });
      }
    }
    return list;
  }

  // Upgrades in this building the player could buy right now (0 when automation buys them).
  upgradesReady(b) {
    const S = this.S;
    if (activePerks(S).autoup && E.autoOn(S, 'up', b)) return 0;
    return BUILDINGS[b].upgrades.filter((u) => E.checkUpgrade(S, b, u.id).ok).length;
  }

  toggleRow(b) {
    const opening = this.vopen !== b;
    this.vopen = opening ? b : null;
    const top = this.body.scrollTop;
    this.update(true);
    this.body.scrollTop = top;
    this.body.querySelector(`[data-row="${b}"] .rr-head`)?.focus();
    if (opening && b !== 'hoard') this.o.renderer?.pulse(b, 2.5);
  }

  // Open a building's row (from the valley, the Next goal or a hint) and bring it into view.
  selectBuilding(b) {
    this.vopen = b;
    this.update(true);
    this.body.querySelector(`[data-row="${b}"]`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }

  // A compact buy button for roster rows: same five states as buy rows, a fill that shows
  // progress while saving up, and the reason in its tooltip when it can't be bought.
  actButton({ label, check, onBuy, price, name }) {
    const S = this.S;
    const btn = h('button', { class: 'act', type: 'button', onclick: () => {
      const r = this.recordPurchase(name, onBuy);
      flashOnce(btn, r && !r.ok ? 'nope' : 'bought');
      if (r && !r.ok) this.o.audio.error();
      this.update();
    } });
    holdToRepeat(btn, () => {
      if (!check().ok) return false;
      const r = this.recordPurchase(name, onBuy);
      if (!r || !r.ok) return false;
      flashOnce(btn, 'bought');
      this.update();
      return true;
    });
    let state = '';
    this.updaters.push(() => {
      const r = check();
      const next = buyState(r, false);
      if (next !== state) {
        if (state) btn.classList.remove(state);
        btn.classList.add(next);
        state = next;
      }
      const text = label();
      setText(btn, text);
      btn.setAttribute('aria-disabled', r.ok ? 'false' : 'true');
      const why = r.ok ? '' : r.reason;
      if (btn._why !== why || btn._text !== text) {
        btn._why = why;
        btn._text = text;
        btn.title = why;
        btn.setAttribute('aria-label', `${name}: ${text}${why ? `. ${why}` : ''}`);
      }
      const p = next === 'saving' && price ? `${Math.min(100, (S.cinders / Math.max(1e-9, price())) * 100).toFixed(1)}%` : '0%';
      if (btn._p !== p) {
        btn._p = p;
        btn.style.setProperty('--p', p);
      }
    });
    return btn;
  }

  tab_village() {
    const S = this.S;
    const wrap = h('div', { class: 'village' });
    const modes = [1, 10, 100, 'max'];
    wrap.append(h('div', { class: 'buy-mode' }, h('span', {}, 'Buy'),
      ...modes.map((m) => h('button', { class: `chipbtn${this.buyN === m ? ' active' : ''}`, onclick: () => { this.buyN = m; this.update(); } }, m === 'max' ? 'Max' : `×${m}`))));
    if (S.thaw >= MAX_THAW || S.ended) wrap.append(this.sunspireCard());
    const hub = this.autoHub();
    if (hub) wrap.append(hub);
    wrap.append(this.nubBar());

    const list = this.villageList();
    const kindOf = Object.fromEntries(list.map((x) => [x.b, x.kind]));
    if (this.vopen && !kindOf[this.vopen]) this.vopen = null;
    for (const role of ROLES) {
      const members = role.members.filter((b) => kindOf[b] === 'built' || kindOf[b] === 'new');
      if (!members.length) continue;
      const read = h('span', { class: 'rsec-read' });
      this.updaters.push(() => setText(read, role.readout(this)));
      wrap.append(
        h('div', { class: 'rsec-head' }, h('span', { class: 'rsec-title' }, role.title, h('span', { class: 'rsec-blurb' }, role.blurb)), read),
        h('div', { class: 'rgroup' }, ...members.map((b) => this.rosterRow(b, kindOf[b]))));
      if (role.id === 'gather' && S.b.haul.up.foreman) wrap.append(this.stokeControl());
    }
    const hread = h('span', { class: 'rsec-read' });
    this.updaters.push(() => setText(hread, `heap ${fmt(this.st.heapCap)} · value ×${fmt(this.st.valuePerPiece)}`));
    wrap.append(
      h('div', { class: 'rsec-head' }, h('span', { class: 'rsec-title' }, 'Hoard', h('span', { class: 'rsec-blurb' }, 'heap, value, your pokes')), hread),
      h('div', { class: 'rgroup' }, this.rosterRow('hoard', 'built')));
    const soon = list.find((x) => x.kind === 'locked');
    if (soon) wrap.append(h('div', { class: 'rr-soon', id: `card-${soon.b}`, 'data-row': soon.b }, h('b', {}, '???'), ` · ${E.unlockText(soon.b)}. Keep going to find out what it is.`));
    return wrap;
  }

  // Every automation switch in one place (per-Nub switches stay in each row for fine control).
  autoHub() {
    const S = this.S;
    const P = activePerks(S);
    const ALL_UP = Object.keys(BUILDINGS);
    const items = [];
    if (P.autopoke) items.push(['Poking Pal', () => E.autoOn(S, 'poke'), (v) => E.setAuto(S, 'poke', null, v)]);
    if (P.autosun) items.push(['Sunmote Snare', () => E.autoOn(S, 'sun'), (v) => E.setAuto(S, 'sun', null, v)]);
    if (P.autoburrow) items.push(['Dig Burrows', () => E.autoOn(S, 'burrow'), (v) => E.setAuto(S, 'burrow', null, v)]);
    if (P.autohearth) items.push(['Hearth Keeper', () => E.autoOn(S, 'hearth'), (v) => E.setAuto(S, 'hearth', null, v)]);
    if (P.autohire) items.push(['Hire (all Nubs)', () => UNIT_TYPES.every((b) => E.autoOn(S, 'hire', b)), (v) => UNIT_TYPES.forEach((b) => E.setAuto(S, 'hire', b, v))]);
    if (P.autoup) items.push(['Upgrades (all)', () => ALL_UP.every((b) => E.autoOn(S, 'up', b)), (v) => ALL_UP.forEach((b) => E.setAuto(S, 'up', b, v))]);
    if (!items.length) return null;
    const all = (v) => {
      for (const it of items) it[2](v);
      this.update(true);
    };
    return h('div', { class: 'card autohub' },
      h('div', { class: 'card-title' }, h('span', {}, 'Automation'),
        h('span', { class: 'row' },
          h('button', { class: 'btn small', type: 'button', onclick: () => all(true) }, 'All on'),
          h('button', { class: 'btn small', type: 'button', onclick: () => all(false) }, 'All off'))),
      h('div', { class: 'autogrid' }, ...items.map(([label, get, set]) => this.toggle(label, get, (v) => {
        set(v);
        this.update(true);
      }))));
  }

  // Idle Nubs gate every hire, so they and the Dig Burrow button sit at the top.
  nubBar() {
    const S = this.S;
    const bar = h('div', { class: 'nubbar' });
    const info = h('span', { class: 'nb-info' });
    const sub = h('span', { class: 'nb-sub' });
    // ×10/×100 stop at the hillside's limit rather than refusing outright.
    const n = () => (this.buyN === 'max' ? Math.max(1, E.maxBurrows(S)) : Math.max(1, Math.min(this.buyN, E.burrowCap(S) - S.burrows)));
    const dig = this.actButton({
      name: 'Burrows',
      label: () => (S.burrows >= E.burrowCap(S) ? 'Hillside full' : `Dig Burrow${n() > 1 ? ` ×${n()}` : ''} · ${fmt(E.burrowCostN(S, n()))}`),
      check: () => (S.burrows >= E.burrowCap(S) ? { ok: false, code: E.MAX, reason: 'The hillside is full' } : E.checkBurrow(S, n())),
      onBuy: () => E.buildBurrow(S, n()),
      price: () => E.burrowCostN(S, n()),
    });
    this.updaters.push(() => {
      const idle = idleNubs(S);
      setText(info, `${idle} idle Nub${idle === 1 ? '' : 's'} of ${totalNubs(S)}`);
      setText(sub, `${S.burrows} Burrow${S.burrows === 1 ? '' : 's'}, 2 Nubs each · Huddle: all Nubs work +${fmtPct(this.st.huddle - 1)} harder`);
      bar.classList.toggle('empty', idle === 0);
    });
    bar.append(h('div', { class: 'nb-text' }, info, sub), dig);
    return bar;
  }

  // Foreman's Whistle: how much of every delivery goes to the fire (Warmth) instead of the bank.
  stokeControl() {
    const S = this.S;
    const lab = h('span', { class: 'stoke-lab' });
    const range = h('input', { type: 'range', min: '0', max: String(Math.round(STOKE_MAX * 100)), step: '5', 'aria-label': 'Share of deliveries sent to the fire' });
    range.addEventListener('input', () => {
      E.setStoke(S, Number(range.value) / 100);
      this.update();
    });
    this.updaters.push(() => {
      if (document.activeElement !== range) range.value = String(Math.round(S.stoke * 100));
      const pct = fmtPct(S.stoke);
      setText(lab, S.thaw >= MAX_THAW ? 'Foreman: it is spring, so everything goes to the bank.'
        : S.stoke > 0 ? `Foreman: ${pct} of every delivery goes to the fire as Warmth, ${fmtPct(1 - S.stoke)} to the bank.`
          : 'Foreman: everything goes to the bank. Slide to send some to the fire for faster Thaws.');
    });
    return h('div', { class: 'stoke' }, h('span', { class: 'stoke-ico', 'aria-hidden': 'true' }, '🔥'), h('div', { class: 'stoke-main' }, lab, range));
  }

  rosterRow(b, kind) {
    const S = this.S;
    const def = BUILDINGS[b];
    const open = this.vopen === b;
    const isHoard = b === 'hoard';
    const count = h('span', { class: 'rr-count' });
    const meta = h('span', { class: 'rr-meta' });
    const head = h('button', {
      class: 'rr-head', type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': `rb-${b}`,
      onclick: () => this.toggleRow(b),
      onmouseenter: () => this.o.renderer?.setHover(b),
      onmouseleave: () => this.o.renderer?.setHover(null),
      onfocus: () => this.o.renderer?.setHover(b),
      onblur: () => this.o.renderer?.setHover(null),
    }, isHoard ? null : portrait(b), h('span', { class: 'rr-name' }, isHoard ? 'Hoard upgrades' : kind === 'new' ? def.name : `${def.unit}s`), count, meta,
    h('span', { class: 'rr-chev', 'aria-hidden': 'true' }, open ? '▾' : '▸'));
    this.updaters.push(() => {
      setText(count, isHoard || kind === 'new' ? '' : `×${S.b[b].count}`);
      const bits = [];
      if (kind === 'new') bits.push('NEW');
      else {
        const nextKin = (def.kinship || []).find((m) => S.b[b].count < m.n);
        if (def.kinship) bits.push(nextKin ? `kin ${S.b[b].count}/${nextKin.n}` : 'kin ✓');
        if (activePerks(S).autohire && def.hire && E.autoOn(S, 'hire', b)) bits.push('auto');
        const ready = this.upgradesReady(b);
        if (ready) bits.push(`${ready} ready`);
      }
      const t = bits.join(' · ');
      if (meta._t !== t) {
        meta._t = t;
        meta.replaceChildren(...bits.flatMap((x, i) => [i ? ' · ' : '', /ready|NEW/.test(x) ? h('span', { class: 'ready' }, x) : x]));
      }
    });
    let act = null;
    if (kind === 'new') {
      act = this.actButton({ name: def.name, label: () => `Build · ${fmt(def.buildCost)}`, check: () => E.checkBuild(S, b), onBuy: () => E.build(S, b), price: () => def.buildCost });
    } else if (def.hire) {
      const n = () => (this.buyN === 'max' ? Math.max(1, E.maxHires(S, b)) : this.buyN);
      act = this.actButton({
        name: `Hire ${def.unit}`,
        label: () => `Hire${n() > 1 ? ` ×${n()}` : ''} · ${fmt(E.hireCostN(S, b, n()))}`,
        check: () => E.checkHire(S, b, n()),
        onBuy: () => E.hire(S, b, n()),
        price: () => E.hireCostN(S, b, n()),
      });
    }
    const row = h('div', { class: `rrow ${kind}${open ? ' open' : ''}`, id: `card-${b}`, 'data-row': b }, h('div', { class: 'rr-line' }, head, act));
    if (open) row.append(isHoard ? this.hoardBody() : this.rosterBody(b, kind));
    return row;
  }

  // "Buy all upgrades": cheapest affordable level first, repeated until nothing is affordable.
  buyAllButton(b) {
    const S = this.S;
    const ups = BUILDINGS[b].upgrades;
    const affordable = () => ups.filter((u) => E.checkUpgrade(S, b, u.id).ok);
    return this.actButton({
      name: `${BUILDINGS[b].name} upgrades`,
      label: () => `Buy all affordable upgrades (${affordable().length})`,
      check: () => (affordable().length ? { ok: true } : { ok: false, code: E.FUNDS, reason: 'Nothing affordable right now' }),
      onBuy: () => {
        let n = 0;
        for (let guard = 0; guard < 500; guard++) {
          const list = affordable();
          if (!list.length) break;
          const cheapest = list.reduce((x, y) => (E.upgradeCost(x, S.b[b].up[x.id] || 0) <= E.upgradeCost(y, S.b[b].up[y.id] || 0) ? x : y));
          if (!E.buyUpgrade(S, b, cheapest.id).ok) break;
          n++;
        }
        return n ? { ok: true } : { ok: false, reason: 'Nothing affordable right now' };
      },
    });
  }

  rosterBody(b, kind) {
    const S = this.S;
    const def = BUILDINGS[b];
    const body = h('div', { class: 'rr-body', id: `rb-${b}` }, h('p', { class: 'muted' }, def.desc));
    if (kind === 'new') return body;
    const line = h('p', { class: 'unit-line' });
    const next = h('p', { class: 'unit-line' });
    const n = () => (this.buyN === 'max' ? Math.max(1, E.maxHires(S, b)) : this.buyN);
    this.updaters.push(() => {
      setText(line, `Each ${def.unit}: ${UNIT_LINE[b](this.st)}`);
      setText(next, `Next hire: ${hireDelta(S, b, n())}`);
    });
    body.append(line, next);
    if (!(activePerks(S).autoup && E.autoOn(S, 'up', b))) body.append(h('div', { class: 'buyall' }, this.buyAllButton(b)));
    for (const u of def.upgrades) body.append(this.upgradeRow(b, u));
    if (def.kinship) {
      const kl = h('ul', { class: 'kinship' });
      for (const m of def.kinship) {
        const li = h('li');
        this.updaters.push(() => {
          const ok = kin(S, m.id);
          li.classList.toggle('ok', ok);
          const desc = spoils(S, m.desc) ? '???: a bonus for a Nub you haven’t met yet' : m.desc;
          setText(li, `${ok ? '✓' : `${Math.min(S.b[b].count, m.n)}/${m.n}`}  ${desc}`);
        });
        kl.append(li);
      }
      body.append(h('div', { class: 'kin-title' }, 'Kinship · bonuses for having many'), kl);
    }
    const autos = h('div', { class: 'controls' });
    if (activePerks(S).autohire) autos.append(this.toggle('Auto-hire', () => E.autoOn(S, 'hire', b), (v) => E.setAuto(S, 'hire', b, v)));
    if (activePerks(S).autoup) autos.append(this.toggle('Auto-upgrade', () => E.autoOn(S, 'up', b), (v) => E.setAuto(S, 'up', b, v)));
    if (autos.childNodes.length) body.append(autos);
    return body;
  }

  hoardBody() {
    const S = this.S;
    const body = h('div', { class: 'rr-body', id: 'rb-hoard' }, h('p', { class: 'muted' }, BUILDINGS.hoard.desc));
    if (!(activePerks(S).autoup && E.autoOn(S, 'up', 'hoard'))) body.append(h('div', { class: 'buyall' }, this.buyAllButton('hoard')));
    for (const u of BUILDINGS.hoard.upgrades) body.append(this.upgradeRow('hoard', u));
    const ctl = h('div', { class: 'controls' });
    if (activePerks(S).autoup) ctl.append(this.toggle('Auto-upgrade Hoard', () => E.autoOn(S, 'up', 'hoard'), (v) => E.setAuto(S, 'up', 'hoard', v)));
    body.append(ctl);
    return body;
  }

  // The nearest milestone: an unlocked building to build, the next unlock, Rekindle, or the
  // Sunspire. Returns { text, sub, f }: text only changes with the goal (no wrapping jitter),
  // sub is the live progress figure, f is progress 0..1.
  nextGoal() {
    const S = this.S;
    if (S.ended) return null;
    const warm = S.thaw < MAX_THAW ? Math.min(1, S.warmth / thawNeed(S)) : 1;
    for (const b of BUILDING_ORDER) {
      const def = BUILDINGS[b];
      if (b === 'hoard' || S.b[b].built || !E.isUnlocked(S, b)) continue;
      return { b, text: `Build the ${def.name}`, sub: `${fmt(S.cinders)} / ${fmt(def.buildCost)}`, f: Math.min(1, S.cinders / Math.max(1, def.buildCost)) };
    }
    for (const b of BUILDING_ORDER) {
      const u = BUILDINGS[b].unlock || {};
      if (u.lifetime && !E.isUnlocked(S, b)) {
        return { b, text: `Something new unlocks at ${fmt(u.lifetime)} cinders earned`, sub: `${fmt(S.stats.lifetime)} / ${fmt(u.lifetime)}`, f: Math.min(1, S.stats.lifetime / u.lifetime) };
      }
    }
    const goals = [];
    for (const b of BUILDING_ORDER) {
      const t = BUILDINGS[b].unlock?.thaw;
      if (t && t > S.thaw) goals.push([t, 'something new']);
    }
    if (S.meta.bestThaw < REKINDLE_MIN_THAW && S.thaw < REKINDLE_MIN_THAW) goals.push([REKINDLE_MIN_THAW, 'something new']);
    for (const b of BUILDING_ORDER) for (const u of BUILDINGS[b].upgrades) if (u.req > S.thaw) goals.push([u.req, 'something new']);
    for (const hd of HEARTH) if (hd.req > S.thaw) goals.push([hd.req, 'something new']);
    goals.push([MAX_THAW, 'the Sunspire']);
    goals.sort((a, b) => a[0] - b[0]);
    const [t] = goals[0] || [];
    if (t && t > S.thaw) {
      const what = [...new Set(goals.filter((g) => g[0] === t).map((g) => g[1]))].join(' and ');
      const away = t - S.thaw;
      return { text: `Thaw ${t} unlocks ${what}${away > 1 ? ` (${away} Thaws to go)` : ''}`, sub: `Warmth ${fmtPct(warm)}`, f: warm };
    }
    return { b: 'sunspire', text: 'Build the Sunspire', sub: `${fmt(S.cinders)} / ${fmt(SUNSPIRE_COST)}`, f: Math.min(1, S.cinders / SUNSPIRE_COST) };
  }

  // The Next goal pill on the playfield. It shares the bottom slot with tutorial hints: a hint
  // wins while one is showing; otherwise the goal is always there as a call to action.
  buildGoal() {
    const el = this.goalEl;
    this.goalText = h('span', { class: 'goal-text' });
    this.goalSub = h('span', { class: 'goal-sub' });
    this.goalFill = h('span', { class: 'goal-fill' });
    el.replaceChildren(h('span', { class: 'goal-label' }, 'Next'), this.goalText, this.goalSub, h('span', { class: 'goal-bar', 'aria-hidden': 'true' }, this.goalFill));
    el.addEventListener('click', () => {
      const b = this.goalTarget;
      if (b === 'sunspire') this.focusBuilding('sunspire');
      else if (b) this.focusBuilding(b);
    });
  }

  updateGoal() {
    const g = this.nextGoal();
    const show = !!g && !this.hint;
    this.goalEl.hidden = !show;
    if (!show) return;
    setText(this.goalText, g.text);
    setText(this.goalSub, g.sub);
    const w = `${(g.f * 100).toFixed(1)}%`;
    if (this.goalFill._w !== w) {
      this.goalFill._w = w;
      this.goalFill.style.width = w;
    }
    const target = g.b || null;
    if (this.goalTarget !== target) {
      this.goalTarget = target;
      this.goalEl.classList.toggle('go', !!target);
      this.goalEl.setAttribute('aria-disabled', target ? 'false' : 'true');
      this.goalEl.tabIndex = target ? 0 : -1;
      this.goalEl.title = target ? 'Show it in the Village' : '';
    }
  }

  upgradeRow(b, u) {
    const S = this.S;
    // Levels to buy in the current mode: ×10/×100 stop at the level cap, Max buys what you can afford.
    const n = () => {
      const left = E.upgradeRemaining(S, b, u.id);
      if (this.buyN === 'max') return Math.max(1, E.maxUpgrades(S, b, u.id));
      return Math.max(1, Math.min(this.buyN, left));
    };
    return this.buyButton({
      label: () => {
        const lv = S.b[b].up[u.id] || 0;
        const max = E.upgradeMax(S, u);
        const k = lv < max ? n() : 1;
        return `${u.name}  ${lv}/${max > 0 ? max : '—'}${k > 1 ? `  ×${k}` : ''}`;
      },
      cost: () => {
        const lv = S.b[b].up[u.id] || 0;
        return lv >= E.upgradeMax(S, u) ? '' : fmt(E.upgradeCostN(u, lv, n()));
      },
      price: () => E.upgradeCostN(u, S.b[b].up[u.id] || 0, n()),
      maxed: () => {
        const max = E.upgradeMax(S, u);
        return max > 0 && (S.b[b].up[u.id] || 0) >= max;
      },
      check: () => E.checkUpgradeN(S, b, u.id, n()),
      onBuy: () => E.buyUpgradeN(S, b, u.id, n()),
      extra: () => {
        if (!S.b[b].built) return u.desc;
        const lv = S.b[b].up[u.id] || 0;
        if (E.upgradeMax(S, u) > lv) {
          const pair = effectPair(S, b, u.id, n());
          return pair ? `${u.desc}  ${pair}` : u.desc;
        }
        const now = lv > 0 ? effectNow(S, u.id) : null;
        return now ? `${u.desc}  Now ${now}` : u.desc;
      },
    });
  }

  sunspireCard() {
    const S = this.S;
    if (S.ended) {
      return h('div', { class: 'card sunspire', id: 'card-sunspire' }, h('div', { class: 'card-title' }, '☀ The Sunspire'), h('p', {}, 'The sun is back in the sky. You can keep playing as long as you like.'),
        h('button', { class: 'btn', onclick: () => this.showEnding() }, 'View ending again'));
    }
    if (S.thaw < MAX_THAW) {
      return h('div', { class: 'card locked' }, h('div', { class: 'card-title' }, '☀ The Sunspire'), h('p', { class: 'muted' }, `A tower to throw the Ember back into the sky. Requires Thaw ${MAX_THAW}.`));
    }
    return h('div', { class: 'card sunspire', id: 'card-sunspire' }, h('div', { class: 'card-title' }, '☀ The Sunspire'),
      h('p', {}, 'Spring has come. Build the Sunspire and return the Ember to the sky.'),
      this.buyButton({
        label: 'Build the Sunspire',
        cost: () => fmt(SUNSPIRE_COST),
        price: () => SUNSPIRE_COST,
        check: () => E.checkSunspire(S),
        onBuy: () => E.buildSunspire(S),
      }));
  }

  // B key: dig Burrows in the current buy mode.
  digBurrowKey() {
    const S = this.S;
    const n = this.buyN === 'max' ? Math.max(1, E.maxBurrows(S)) : Math.max(1, Math.min(this.buyN, E.burrowCap(S) - S.burrows));
    const r = this.recordPurchase('Dig Burrow', () => E.buildBurrow(S, n));
    if (!r.ok) {
      this.o.audio.error();
      this.toast(r.reason);
    }
    this.update();
  }

  focusBuilding(b) {
    if (this.tab !== 'village') this.setTab('village');
    if (b !== 'sunspire' && this.villageList().some((x) => x.b === b && x.kind !== 'locked')) this.selectBuilding(b);
    const el = document.getElementById(`card-${b}`);
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    }
  }
}
