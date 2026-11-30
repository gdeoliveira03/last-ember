// HUD over the valley (cinders, bars, chips, flow line), valley tooltips and the tab title.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  BUILDINGS, THAW_NAMES, MAX_THAW, CRACK_MIN_HEAT, CHALLENGES, VALLEY_EVENTS, BUFFS,
} from '../config.js';
import * as E from '../sim/economy.js';
import { idleNubs, totalNubs } from '../sim/stats.js';
import { heapFill, thawNeed } from '../sim/world.js';
import { fmt, fmtPct, fmtTime } from './format.js';
import { h, portrait, setText } from './dom.js';

export class HudMixin {
  // -------------------------------------------------------------- HUD
  buildHud() {
    const el = {};
    el.cinders = h('div', { class: 'hud-cinders' });
    el.cps = h('div', { class: 'hud-cps' });
    el.thawNow = h('span');
    el.thawNext = h('span', { class: 'hud-next' });
    el.thawName = h('div', { class: 'hud-label' }, el.thawNow, el.thawNext);
    el.warmFill = h('div', { class: 'bar-fill warm' });
    el.warmText = h('div', { class: 'bar-text' });
    el.heapFill = h('div', { class: 'bar-fill heap' });
    el.heapText = h('div', { class: 'bar-text' });
    el.flow = h('div', { class: 'hud-flow', title: 'Where landed cinders go (last ~10 s): carried to the Hoard become Cinders, burned ones become Warmth, spilled ones fell off a full heap.' });
    el.chips = h('div', { class: 'chips' });
    // Chips are buttons: hover shows the title, a tap/click shows it as a toast (touch has no hover).
    const chip = (cls, title) => {
      const b = h('button', { type: 'button', class: `chip ${cls}`, title, 'aria-label': title, onclick: () => this.chipPop(b, title) });
      return b;
    };
    el.heat = chip('heat', 'Heat: your pokes and Puffers heat the Ember. Hotter means more cinders per hit and a faster-burning heap.');
    el.chill = chip('chill', 'Chill: snowballs chill the Ember; each point makes Bonkers hit 8% harder.');
    el.nubs = chip('nubs', 'Nubs: idle / total. Every hire needs an idle Nub; each Burrow houses 2.');
    el.coals = chip('coal', 'Heartcoals: +1 per Thaw. Spend them in the Hearth tab.');
    el.star = chip('star', 'Starlight: earned by Rekindling. Spend it in the Stars tab.');
    el.buffs = h('div', { class: 'buffs' });
    el.rek = h('button', { class: 'btn small rekindle-quick', onclick: () => this.confirmRekindle() });
    el.chips.append(el.nubs, el.heat, el.chill, el.coals, el.star);
    this.hud.append(
      h('div', { class: 'hud-left' }, el.cinders, el.cps, el.chips),
      h('div', { class: 'hud-mid' },
        el.thawName,
        this.hudBar('Warmth: fills as cinders burn on the heap. When full, the ground Thaws.', el.warmFill, el.warmText),
        this.hudBar('Heap: a full heap burns fastest (most Warmth). Extra cinders spill off unless Gatherers carry them home first.', el.heapFill, el.heapText)),
      el.flow,
      el.right = h('div', { class: 'hud-right' }, el.buffs, el.rek),
    );
    this.hudEl = el;
  }

  updateHud() {
    const S = this.S;
    const st = this.st;
    const el = this.hudEl;
    setText(el.cinders, `${fmt(S.cinders)} cinders`);
    setText(el.cps, `+${fmt(S.rate.cps)}/s`);
    const th = S.thaw;
    const ch = S.challenge && CHALLENGES.find((c) => c.id === S.challenge);
    setText(el.thawNow, `Thaw ${th}/${MAX_THAW} · ${THAW_NAMES[th]}${ch ? ` · ${ch.name}` : ''}`);
    setText(el.thawNext, th >= MAX_THAW ? '' : ` → ${THAW_NAMES[th + 1]}`);
    if (th < MAX_THAW) {
      const need = thawNeed(S);
      const f = Math.min(1, S.warmth / need);
      el.warmFill.style.width = `${(f * 100).toFixed(2)}%`;
      const eta = S.rate.wps > 0 ? (need - S.warmth) / S.rate.wps : Infinity;
      setText(el.warmText, `Warmth ${fmtPct(f, 1)}${Number.isFinite(eta) && eta < 360000 ? ` · ~${fmtTime(eta)}` : ''}`);
    } else {
      el.warmFill.style.width = '100%';
      setText(el.warmText, S.ended ? 'Spring has come' : 'Spring! Build the Sunspire');
    }
    const fill = heapFill(S);
    el.heapFill.style.width = `${(fill * 100).toFixed(1)}%`;
    const overflowing = S.time - S.lastOverflow < 1;
    el.heapFill.classList.toggle('over', overflowing);
    let status = '';
    if (overflowing) status = ' · burning fastest';
    setText(el.heapText, overflowing ? `Heap full${status}` : `Heap ${fmtPct(fill)}${status}`);
    setText(el.flow, this.flowText());
    setText(el.nubs, `🐾 ${idleNubs(S)}/${totalNubs(S)}`);
    el.heat.hidden = !(S.b.bellows.built || S.heat > 0.5);
    setText(el.heat, `🔥 ${S.heat.toFixed(0)}`);
    el.chill.hidden = !(S.b.sling.count > 0);
    setText(el.chill, `❄ ${S.chill.toFixed(1)}`);
    el.coals.hidden = S.heartcoalsEarned === 0;
    setText(el.coals, `♦ ${S.heartcoals}`);
    el.star.hidden = S.meta.starlightEarned === 0;
    setText(el.star, `✦ ${fmt(S.meta.starlight)}`);
    const vEv = S.valley.id && VALLEY_EVENTS.find((x) => x.id === S.valley.id);
    const bt = [...(vEv ? [`${vEv.name} ${Math.ceil(S.valley.t)}s`] : []), ...S.buffs.map((b) => `${BUFFS[b.id].name} ${Math.ceil(b.t)}s`)].join('  ');
    setText(el.buffs, bt);
    const can = E.checkRekindle(S).ok;
    if (can && el.rek.hidden && this.hudShown) el.rek.classList.add('arrive');
    el.rek.hidden = !can;
    this.hudShown = true;
    if (can) setText(el.rek, `✦ Rekindle +${E.rekindleGain(S)}`);
    el.right.hidden = !can && !bt;
  }

  // Share of landed cinders [carried home, burned, spilled], smoothed over ~10 s from the sim's
  // piece accounting (read-only). null until there is data.
  flowShare() {
    const S = this.S;
    const now = performance.now() / 1000;
    const a = S.acc;
    const f = this.flow || (this.flow = { t: now, dep: a.deposited, burn: a.burned, lost: a.lost, share: null });
    if (a.deposited < f.dep || a.burned < f.burn || a.lost < f.lost) Object.assign(f, { t: now, dep: a.deposited, burn: a.burned, lost: a.lost, share: null }); // Rekindle / import
    if (now - f.t >= 2) {
      const d = [a.deposited - f.dep, a.burned - f.burn, a.lost - f.lost];
      const tot = d[0] + d[1] + d[2];
      if (tot > 0) {
        const x = d.map((v) => v / tot);
        f.share = f.share ? f.share.map((v, i) => v * 0.6 + x[i] * 0.4) : x;
      }
      Object.assign(f, { t: now, dep: a.deposited, burn: a.burned, lost: a.lost });
    }
    return f.share;
  }

  flowText() {
    const S = this.S;
    const share = this.flowShare();
    const warm = S.thaw < MAX_THAW ? `+${fmt(S.rate.wps)} Warmth/s` : '';
    if (!share) return warm;
    const [c, b, l] = share;
    const parts = [`carried ${fmtPct(c)}`, `burned ${fmtPct(b)}`];
    if (l >= 0.005) parts.push(`spilled ${fmtPct(l)}`);
    return [warm, parts.join(' · ')].filter(Boolean).join('  ·  ');
  }

  // Valley tooltip for a Nub ({ unit }) or a building ({ building }), placed next to the pointer.
  showTip(t, clientX, clientY) {
    const S = this.S;
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    if (t.ember) return this.showEmberTip(clientX, clientY);
    const b = t.unit || t.building;
    const def = BUILDINGS[b];
    const key = t.unit ? `u:${b}:${S.b[b].count}` : `b:${b}:${S.b[b]?.count ?? 0}`;
    if (el._key !== key) {
      el._key = key;
      const kids = [];
      if (t.unit) {
        kids.push(h('div', { class: 'tip-head' }, portrait(b, 'portrait big'), h('b', {}, def.unit), h('span', { class: 'muted' }, `×${S.b[b].count} · ${def.name}`)));
        kids.push(h('div', {}, def.desc));
      } else if (b === 'hoard') {
        kids.push(h('div', { class: 'tip-head' }, h('b', {}, 'Hoard')));
        kids.push(h('div', {}, def.desc));
        kids.push(h('div', { class: 'muted' }, 'Click to open Burrows and Hoard upgrades.'));
      } else {
        kids.push(h('div', { class: 'tip-head' }, portrait(b, 'portrait big'), h('b', {}, def.name), h('span', { class: 'muted' }, `${S.b[b].count} ${def.unit}${S.b[b].count === 1 ? '' : 's'}`)));
        kids.push(h('div', {}, def.desc));
        kids.push(h('div', { class: 'muted' }, 'Click to open it in the Village.'));
      }
      el.replaceChildren(...kids);
    }
    this.placeTip(el, clientX, clientY);
  }

  // The Ember's state in plain words. Only mechanics the player has met are mentioned.
  showEmberTip(clientX, clientY) {
    const S = this.S;
    const st = this.st;
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    const lines = [];
    {
      const heat = Math.round(S.heat);
      const word = heat >= CRACK_MIN_HEAT ? 'Hot: snowballs crack it for big damage' : heat >= 10 ? 'Warm' : 'Cold';
      lines.push(`🔥 Heat ${heat}/100 · ${word}. Poke fast to heat it: more cinders per hit and a faster-burning heap.`);
    }
    if (S.b.sling.count > 0) {
      const chill = S.chill;
      lines.push(`❄ Chill ${chill.toFixed(1)}/${st.maxChill} · Bonkers hit ${Math.round(chill * 8)}% harder.`);
    }
    const key = `e:${lines.join('|')}`;
    if (el._key !== key) {
      el._key = key;
      el.replaceChildren(
        h('div', { class: 'tip-head' }, h('b', {}, 'The last Ember')),
        h('div', {}, 'Click it (or hold Space) to knock cinders loose.'),
        ...lines.map((l) => h('div', { class: 'muted' }, l)));
    }
    this.placeTip(el, clientX, clientY);
  }

  placeTip(el, clientX, clientY) {
    el.hidden = false;
    // Next to the pointer, flipped to stay inside the playfield.
    const view = el.parentElement.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    let x = clientX - view.left + 14;
    let y = clientY - view.top + 16;
    if (x + w > view.width - 4) x = clientX - view.left - w - 14;
    if (y + hgt > view.height - 4) y = clientY - view.top - hgt - 12;
    el.style.left = `${Math.max(4, x)}px`;
    el.style.top = `${Math.max(4, y)}px`;
  }

  updateTitle() {
    const S = this.S;
    let t;
    if (this.pausedEl && !this.pausedEl.hidden) t = 'Paused · Last Ember';
    else if (S.ended) t = 'Spring · Last Ember';
    else if (S.thaw >= MAX_THAW) t = 'Spring · build the Sunspire · Last Ember';
    else t = `Thaw ${S.thaw} · ${Math.floor(Math.min(0.999, S.warmth / thawNeed(S)) * 100)}% · Last Ember`;
    if (document.title !== t) document.title = t;
  }

  // HUD bars explain themselves on click or tap too (title tooltips don't work on touch).
  hudBar(text, fill, label) {
    const bar = h('div', {
      class: 'bar', title: text, role: 'button', tabindex: '0', 'aria-label': text,
      onclick: () => this.chipPop(bar, text),
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.chipPop(bar, text);
        }
      },
    }, fill, label);
    return bar;
  }

  // A small explanation popover under a HUD chip (click again, click elsewhere or Escape closes it).
  chipPop(anchor, text) {
    let pop = this.popEl;
    if (!pop) {
      pop = this.popEl = h('div', { class: 'chip-pop', role: 'status' });
      document.body.append(pop);
      const close = (e) => {
        if (pop.hidden || (e.type === 'pointerdown' && (pop.contains(e.target) || e.target === pop._anchor))) return;
        if (e.type === 'keydown' && e.key !== 'Escape') return;
        pop.hidden = true;
      };
      document.addEventListener('pointerdown', close, true);
      document.addEventListener('keydown', close, true);
    }
    if (!pop.hidden && pop._anchor === anchor) {
      pop.hidden = true;
      return;
    }
    pop._anchor = anchor;
    pop.textContent = text;
    pop.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    clearTimeout(this.popT);
    this.popT = setTimeout(() => { pop.hidden = true; }, 6000);
  }

  hideTip() {
    const el = this.tipEl || (this.tipEl = document.getElementById('tip'));
    el.hidden = true;
  }
}
