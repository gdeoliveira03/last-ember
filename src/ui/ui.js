// DOM user interface. Builds each tab once per "structure signature" and updates the
// dynamic bits (text, disabled state) at ~8 Hz.
// The UI class lives here (state, refresh cycle, tabs, buy buttons, events, hints); each tab and
// the HUD, dialogs and options live in their own module as a "mixin" class merged in below.
import {
  BUILDINGS, BUILDING_ORDER, HEARTH, THAW_NAMES, MAX_THAW, REKINDLE_MIN_THAW, CHALLENGES, VALLEY_EVENTS, BUFFS,
} from '../config.js';
import * as E from '../sim/economy.js';
import { getStats, kin } from '../sim/stats.js';
import { ACHIEVEMENTS } from '../sim/achievements.js';
import { fmt, fmtTime, setNumberMode } from './format.js';
import { h, flashOnce, holdToRepeat, setText } from './dom.js';
import {
  THAW_STORY, spoils, buyState, savingText, HINTS,
} from './content.js';
import { HudMixin } from './hud.js';
import { VillageMixin } from './village.js';
import { HearthMixin } from './hearth.js';
import { StarsMixin } from './stars.js';
import { StatsMixin } from './statsTab.js';
import { OptionsMixin } from './options.js';
import { DialogsMixin } from './dialogs.js';
import { UndoMixin } from './undo.js';

// ------------------------------------------------------------------ UI
export class UI {
  constructor(S, opts) {
    this.S = S;
    this.o = opts; // { save, exportSave, importSave, reset, audio, renderer, onSettings }
    this.tab = 'village';
    this.buyN = 1;
    this.vopen = null; // roster row expanded in the Village tab
    this.scrollMem = {};
    this.events = []; // recent events (Stats tab), newest first
    this.goalTarget = undefined;
    this.sig = '';
    this.updaters = [];
    this.hint = null;
    this.hintT = 0;
    this.lastThaw = S.thaw;
    this.lastSave = null; // { at: ms, ok }
    this.saveWarned = false;
  }

  get st() {
    return getStats(this.S);
  }

  mount() {
    this.hud = document.getElementById('hud');
    this.panel = document.getElementById('panel');
    this.toasts = document.getElementById('toasts');
    this.hintEl = document.getElementById('hint');
    this.goalEl = document.getElementById('goal');
    this.buildGoal();
    this.modalRoot = document.getElementById('modal-root');
    this.buildHud();
    this.tabsEl = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Panels', onkeydown: (e) => this.tabKey(e) });
    this.body = h('div', { class: 'tab-body', role: 'tabpanel', id: 'tab-body', tabindex: '0' });
    this.saveInd = h('div', { class: 'save-ind', 'aria-hidden': 'true' });
    const help = h('button', { class: 'help-btn', type: 'button', 'aria-label': 'How to play', title: 'How to play (H)', onclick: () => this.showGuide() }, '?');
    this.panel.append(h('div', { class: 'panel-head' }, this.tabsEl, help), this.body, this.saveInd);
    setNumberMode(this.S.settings.numbers);
    this.update(true);
  }

  // Called after every save (autosave, manual, on hide). Shows a brief "Saved" tick, and warns
  // once if the browser refuses to store the save.
  noteSaved(ok) {
    this.lastSave = { at: Date.now(), ok };
    if (!ok && !this.saveWarned) {
      this.saveWarned = true;
      this.toast("Couldn't save: browser storage is full or blocked. Use Options → Export to keep your progress.", 'warn');
    }
    if (ok) this.saveWarned = false;
    this.saveInd.textContent = ok ? '✓ Saved' : '⚠ Not saved';
    this.saveInd.classList.toggle('bad', !ok);
    this.saveInd.classList.remove('show');
    void this.saveInd.offsetWidth;
    this.saveInd.classList.add('show');
    clearTimeout(this.saveIndT);
    this.saveIndT = setTimeout(() => this.saveInd.classList.remove('show'), ok ? 1600 : 6000);
  }

  saveStatusText() {
    const s = this.lastSave;
    if (!s) return 'Not saved yet this session. Autosave runs every 10 seconds.';
    const ago = Math.max(0, (Date.now() - s.at) / 1000);
    const when = ago < 2 ? 'just now' : `${fmtTime(ago)} ago`;
    return s.ok ? `Last saved ${when}. Autosave runs every 10 seconds and when you leave.` : `Last save failed ${when}: browser storage is full or blocked. Export to keep your progress.`;
  }

  // -------------------------------------------------------------- tabs
  visibleTabs() {
    const S = this.S;
    const t = [['village', 'Village']];
    if (S.thaw >= 1 || S.heartcoalsEarned > 0) t.push(['hearth', 'Hearth']);
    if (S.meta.bestThaw >= REKINDLE_MIN_THAW || S.meta.starlightEarned > 0) t.push(['stars', 'Stars']);
    t.push(['stats', 'Stats'], ['options', 'Options']);
    return t;
  }

  signature() {
    const S = this.S;
    const parts = [this.tab, this.vopen, S.challenge, S.meta.finishedAt > 0 ? 1 : 0, S.thaw, S.ended ? 1 : 0, S.meta.bestThaw, Object.keys(S.meta.perks).join(','), this.buyN];
    for (const b of BUILDING_ORDER) parts.push(S.b[b].built ? 1 : 0, E.isUnlocked(S, b) ? 1 : 0);
    parts.push(S.b.haul.up.foreman ? 1 : 0, this.visibleTabs().length, S.settings.numbers);
    return parts.join('|');
  }

  // Roving-tabindex tab list: ←/→ move between tabs, Home/End jump to the ends.
  tabKey(e) {
    const tabs = this.visibleTabs().map(([id]) => id);
    const i = tabs.indexOf(this.tab);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabs.length - 1;
    if (j == null) return;
    e.preventDefault();
    this.setTab(tabs[j]);
    this.tabsEl.querySelector(`[data-tab="${tabs[j]}"]`)?.focus();
  }

  setTab(t) {
    this.scrollMem[this.tab] = this.body.scrollTop; // each tab keeps its scroll position
    this.tab = t;
    this.S.hints[`seen_${t}`] = true;
    this.sig = '';
    this.update(true);
    this.body.scrollTop = this.scrollMem[t] || 0;
  }

  rebuild() {
    const S = this.S;
    this.updaters = [];
    // tabs
    this.tabsEl.replaceChildren(
      ...this.visibleTabs().map(([id, label]) =>
        h('button', {
          class: `tab${this.tab === id ? ' active' : ''}${(id === 'hearth' || id === 'stars') && !S.hints[`seen_${id}`] && this.tab !== id ? ' fresh' : ''}`,
          role: 'tab', id: `tab-${id}`, 'aria-selected': this.tab === id ? 'true' : 'false', 'aria-controls': 'tab-body',
          tabindex: this.tab === id ? '0' : '-1', 'data-tab': id, onclick: () => this.setTab(id),
        }, label)),
    );
    if (!this.visibleTabs().some(([id]) => id === this.tab)) this.tab = 'village';
    const body = this[`tab_${this.tab}`]();
    this.body.setAttribute('aria-labelledby', `tab-${this.tab}`);
    this.body.replaceChildren(body);
  }

  update(force = false) {
    const S = this.S;
    if (S.settings.numbers) setNumberMode(S.settings.numbers);
    const sig = this.signature();
    if (force || sig !== this.sig) {
      this.sig = sig;
      this.rebuild();
    }
    this.updateHud();
    for (const u of this.updaters) u();
    this.updateHint();
    this.updateGoal();
    this.updateTitle();
    this.sampleIncome();
    if (!this.nudgeShown && ((this.nudgeT = (this.nudgeT || 0) + 1) % 40 === 0)) this.checkBackupNudge();
  }

  // What the player has of each currency, and how fast it grows (per second; 0 if it
  // only arrives in steps).
  wallet(currency) {
    const S = this.S;
    if (currency === 'heartcoals') return { have: S.heartcoals, rate: 0, unit: '♦' };
    if (currency === 'starlight') return { have: S.meta.starlight, rate: 0, unit: '✦' };
    return { have: S.cinders, rate: S.rate.cps, unit: '' };
  }

  /**
   * A buy row with live cost and one of five states (see BUY_STATE). The row always has
   * the same three lines, so its height never changes as affordability flips.
   *   price()  numeric cost in `currency`, for progress + time-to-afford (optional)
   *   maxed()  true when there is nothing left to buy here (optional)
   */

  buyButton({ label, cost, check, onBuy, extra, price, maxed, maxedLabel = 'MAX', currency = 'cinders' }) {
    const name = h('span', { class: 'b-name' });
    const costEl = h('span', { class: 'b-cost' });
    const badge = h('span', { class: 'b-badge', hidden: true });
    const why = h('span', { class: 'b-why' });
    const ex = h('span', { class: 'b-extra' });
    const prog = h('span', { class: 'b-prog', 'aria-hidden': 'true' });
    // aria-disabled (not disabled) keeps the row focusable so keyboard and screen-reader users
    // can reach it and hear why it can't be bought; the economy rejects the purchase anyway.
    const btn = h('button', { class: 'buy', type: 'button', onclick: () => {
      const r = this.recordPurchase(name.textContent, onBuy);
      flashOnce(btn, r && !r.ok ? 'nope' : 'bought');
      if (r && !r.ok) this.o.audio.error();
      this.update();
    } }, h('span', { class: 'b-top' }, name, costEl, badge), ex, why, prog);
    holdToRepeat(btn, () => {
      if (!check().ok) return false;
      const r = this.recordPurchase(name.textContent, onBuy);
      if (!r || !r.ok) return false;
      flashOnce(btn, 'bought');
      this.update();
      return true;
    });
    let state = '';
    // Rows that are already maxed when the tab is built drop their status line (they stay maxed
    // until a Thaw, which rebuilds the tab). Rows that become maxed later keep their height, so
    // nothing moves under the cursor while you are clicking.
    let compact = !!maxed && maxed();
    if (compact) btn.classList.add('compact');
    this.updaters.push(() => {
      setText(name, typeof label === 'function' ? label() : label);
      const r = check();
      const isMax = !r.ok && !!maxed && maxed();
      if (compact && !isMax) {
        compact = false; // e.g. Hearth respec
        btn.classList.remove('compact');
      }
      const next = buyState(r, isMax);
      if (next !== state) {
        if (state) btn.classList.remove(state);
        btn.classList.add(next);
        state = next;
      }
      btn.setAttribute('aria-disabled', r.ok ? 'false' : 'true');
      costEl.hidden = isMax;
      badge.hidden = !isMax;
      if (isMax) {
        setText(badge, maxedLabel);
        badge.title = r.rises ? 'Cap rises at the next Thaw' : '';
      }
      else {
        const c = cost();
        setText(costEl, c == null ? '' : c);
      }
      let status = '';
      let fill = 0;
      if (next === 'saving' && price) {
        const w = this.wallet(currency);
        const p = price();
        fill = p > 0 ? Math.min(1, w.have / p) : 0;
        status = savingText(p - w.have, w, fill);
      } else if (next === 'maxed') {
        status = r.rises ? 'Cap rises at the next Thaw' : '';
      } else if (next === 'locked') {
        status = `🔒 ${r.reason}`;
      } else if (next === 'blocked') {
        status = r.reason;
      }
      setText(why, status);
      why.className = `b-why${next === 'blocked' ? ' blocked' : ''}`;
      const wpct = `${(fill * 100).toFixed(1)}%`;
      if (prog._w !== wpct) {
        prog._w = wpct;
        prog.style.width = wpct;
      }
      setText(ex, extra ? extra() : '');
    });
    return btn;
  }

  toggle(label, get, set, title) {
    const input = h('input', { type: 'checkbox' });
    input.addEventListener('change', () => {
      set(input.checked);
      this.update();
    });
    this.updaters.push(() => {
      if (input.checked !== !!get()) input.checked = !!get();
    });
    return h('label', { class: 'toggle', title }, input, h('span', {}, label));
  }

  // -------------------------------------------------------------- village (roster)
  // The Village is a roster grouped by what Nubs do, in valley order: Strikers knock cinders
  // loose near the Ember, Gatherers carry them toward the Hoard. Each Nub type is one row with
  // its hire button; clicking a row opens its upgrades, Kinship and automation (one at a time).

  handleEvents(events) {
    const S = this.S;
    // Several achievements at once (e.g. the first load of an older save): one summary toast.
    const achs = events.filter((e) => e.type === 'achievement');
    if (achs.length > 2) this.toast(`🏆 ${achs.length} achievements earned. See them in the Stats tab.`, 'gold');
    for (const ev of events) {
      switch (ev.type) {
        case 'thaw': {
          const unl = BUILDING_ORDER.filter((b) => BUILDINGS[b].unlock?.thaw === ev.level).map((b) => BUILDINGS[b].name);
          for (const b of BUILDING_ORDER) {
            if (!S.b[b].built) continue;
            for (const u of BUILDINGS[b].upgrades) if (u.req === ev.level) unl.push(`${u.name} (${BUILDINGS[b].unit}s)`);
          }
          for (const hd of HEARTH) if (hd.req === ev.level) unl.push(`${hd.name} (Hearth)`);
          this.toast({ level: ev.level, name: THAW_NAMES[ev.level], story: THAW_STORY[ev.level] || '', sub: ['Cinders worth ×3', '+1 Heartcoal', ...(unl.length ? [`New: ${unl.join(', ')}`] : [])].join(' · ') }, 'thaw');
          if (ev.level === REKINDLE_MIN_THAW && S.meta.runs === 1) this.toast('The stars stir… Rekindling is now possible (Stars tab).', 'star');
          if (ev.level === MAX_THAW) this.toast('Spring! The Sunspire can be built.', 'big');
          break;
        }
        case 'hire':
          if (S.b[ev.b].count - ev.n === 0) {
            this.o.renderer?.pulse(ev.b, 5);
            if (!S.hints[`met_${ev.b}`]) {
              S.hints[`met_${ev.b}`] = true;
              this.toast(`Your first ${BUILDINGS[ev.b].unit} is out in the valley: look for the arrow.`);
            }
          }
          for (const m of BUILDINGS[ev.b].kinship || []) {
            if (S.b[ev.b].count >= m.n && S.b[ev.b].count - ev.n < m.n) this.toast(`Kinship! ${spoils(S, m.desc) ? `${m.desc.split(':')[0]}: a bonus for a Nub you haven’t met yet` : m.desc}`, 'kin');
          }
          break;
        case 'buff':
          this.toast(ev.id === 'windfall' ? `Sunmote: Windfall, +${fmt(ev.amount)} cinders!`
            : ev.id === 'harvest' ? `Sunmote: Harvest! The whole heap was carried home (${fmt(ev.amount)} cinders).`
              : `Sunmote: ${BUFFS[ev.id].name}! ${BUFFS[ev.id].desc}`, 'gold');
          break;
        case 'rekindle': {
          this.undoRec = null;
          this.renderUndo();
          const ch = ev.challenge && CHALLENGES.find((c) => c.id === ev.challenge);
          this.toast(ch ? `${ch.name} begins: ${ch.desc} Reach Thaw ${MAX_THAW} to finish it.${ev.gain ? ` (+${ev.gain} ✦)` : ''}`
            : `Rekindled: +${ev.gain} Starlight. A new winter begins.`, 'star');
          break;
        }
        case 'valleyStart': {
          const ve = VALLEY_EVENTS.find((x) => x.id === ev.id);
          if (ve) this.toast({ kicker: 'Valley event', name: ve.name, sub: ve.desc, small: true }, 'valley');
          break;
        }
        case 'achievement': {
          const a = achs.length <= 2 && ACHIEVEMENTS.find((x) => x.id === ev.id);
          if (a) this.toast(`🏆 Achievement: ${a.name}. ${a.desc}`, 'gold');
          break;
        }
        case 'challengeDone': {
          const ch = CHALLENGES.find((c) => c.id === ev.id);
          if (ch) this.toast(`Challenge complete: ${ch.name}! Rekindle any time to return to a normal winter.`, 'big');
          break;
        }
        case 'finale':
          setTimeout(() => this.showEnding(), 9000);
          break;
        default:
          break;
      }
    }
  }

  updateHint() {
    const S = this.S;
    if (!S.settings.hints) {
      this.hintEl.hidden = true;
      this.hint = null;
      return;
    }
    const now = performance.now() / 1000;
    if (this.hint) {
      const t = now - this.hintT;
      if (this.hint.done(S, t) || S.hints[this.hint.id]) {
        S.hints[this.hint.id] = true;
        this.hint = null;
      }
    }
    if (!this.hint) {
      const next = HINTS.find((x) => !S.hints[x.id] && x.when(S));
      if (next) {
        this.hint = next;
        this.hintT = now;
        this.hintEl.replaceChildren(h('span', {}, next.text), h('button', { class: 'x', 'aria-label': 'Dismiss hint', onclick: () => { S.hints[next.id] = true; this.updateHint(); } }, '×'));
      }
    }
    this.hintEl.hidden = !this.hint;
  }
}

// Merge the feature modules into UI. A name defined twice is a bug, so it throws.
for (const M of [HudMixin, VillageMixin, HearthMixin, StarsMixin, StatsMixin, OptionsMixin, DialogsMixin, UndoMixin]) {
  for (const key of Object.getOwnPropertyNames(M.prototype)) {
    if (key === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(UI.prototype, key)) throw new Error(`UI method defined twice: ${key}`);
    Object.defineProperty(UI.prototype, key, Object.getOwnPropertyDescriptor(M.prototype, key));
  }
}
