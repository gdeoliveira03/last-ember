// Dialogs, toasts and banners: the modal builder, the How to play guide, Welcome back, the epilogue and the paused screen.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  THAW_NAMES, MAX_THAW, CHALLENGES,
} from '../config.js';
import { ACHIEVEMENTS } from '../sim/achievements.js';
import { fmt, fmtInt, fmtTime, fmtClock } from './format.js';
import { h, portrait, setText } from './dom.js';
import {
  spoils,
} from './content.js';

let modalSeq = 0;

export class DialogsMixin {
  // -------------------------------------------------------------- modals, toasts, hints
  modal(title, body, buttons, { onClose } = {}) {
    const back = h('div', { class: 'modal-back' });
    const opener = document.activeElement;
    const close = () => {
      if (!back.isConnected) return;
      back.remove();
      if (onClose) onClose();
      // Return focus to whatever opened the dialog (if it still exists).
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
    const titleId = `modal-title-${++modalSeq}`;
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('h2', { id: titleId }, title), body,
      h('div', { class: 'modal-buttons' }, ...buttons.map((b) => h('button', {
        class: `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`,
        onclick: () => {
          if (b.onClick) b.onClick(close);
          if (!b.keepOpen) close();
        },
      }, b.label))));
    back.append(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) close();
    });
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      // Keep Tab / Shift+Tab inside the dialog.
      const f = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    this.modalRoot.append(back);
    const first = box.querySelector('input, textarea, .btn.primary, .btn');
    if (first) setTimeout(() => first.focus(), 30);
    return close;
  }

  logEvent(text, kind) {
    this.events.unshift({ at: Date.now(), text, kind });
    if (this.events.length > 30) this.events.length = 30;
  }

  toast(msg, kind = '') {
    if (kind === 'thaw') this.logEvent(`Thaw ${msg.level}: ${msg.name} · ${msg.sub}`, 'thaw');
    else if (kind === 'valley') this.logEvent(`${msg.name}: ${msg.sub}`, 'gold');
    else if (msg !== 'Saved') this.logEvent(msg, kind);
    if (this.heldToasts) {
      this.heldToasts.push([msg, kind]);
      return;
    }
    if (kind === 'thaw' || kind === 'valley') {
      this.showThawBanner(msg);
      return;
    }
    const t = h('div', { class: `toast ${kind}` }, msg);
    this.toasts.append(t);
    while (this.toasts.childNodes.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3800);
  }

  // A short celebration across the valley when a Thaw lands (also announced to screen readers).
  showThawBanner({ level, name, sub, story = '', kicker = null, small = false }) {
    const el = this.bannerEl || (this.bannerEl = document.getElementById('thaw-banner'));
    el.classList.toggle('small', small);
    el.replaceChildren(...[
      h('div', { class: 'tb-kicker' }, kicker || `Thaw ${level} of ${MAX_THAW}`),
      h('div', { class: 'tb-name' }, name),
      story ? h('div', { class: 'tb-story' }, story) : null,
      h('div', { class: 'tb-sub' }, sub),
    ].filter(Boolean)); // (replaceChildren would print a null as text)
    el.hidden = false;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    const bar = !small && this.hudEl?.warmFill?.parentElement;
    if (bar) {
      bar.classList.remove('thawed');
      void bar.offsetWidth;
      bar.classList.add('thawed');
    }
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => {
      el.classList.remove('on');
      this.bannerT = setTimeout(() => { el.hidden = true; }, 800);
    }, 3400);
  }

  // ---------------------------------------------------------------- guide
  // The intro (first visit) and the reopenable "How to play": the world, the cinder loop,
  // Warmth and Thaws, the goal, then a plain-words glossary.
  guidePages() {
    const flow = (...steps) => h('div', { class: 'g-flow', 'aria-hidden': 'true' },
      ...steps.flatMap((st, i) => (i ? [h('span', { class: 'g-arrow' }, '→'), h('span', { class: 'g-step' }, st)] : [h('span', { class: 'g-step' }, st)])));
    const nubs = (...types) => h('div', { class: 'g-nubs', 'aria-hidden': 'true' }, ...types.map((t) => portrait(t, 'portrait big')));
    const p = (t) => h('p', {}, t);
    const term = (name, text) => h('div', { class: 'g-term' }, h('dt', {}, name), h('dd', {}, text));
    return [
      { title: 'The last Ember', body: [
        nubs('haul', 'bonk'),
        p('The sun has gone out. All that is left is one glowing Ember, half-buried in a frozen valley.'),
        p('You look after the Nubs: small round folk who would very much like it to be spring again.'),
      ] },
      { title: 'Cinders are your money', body: [
        flow('Poke the Ember', 'Heap', 'Haulers', 'Hoard'),
        p('Click the Ember (or hold Space) and cinders fly out onto a heap. Clicking fast also heats it up, so each hit knocks more loose. Haulers carry the cinders to the Hoard on the right, and only delivered cinders can be spent.'),
        p('Spend them in the Village: hire more Nubs, dig Burrows to house them, and buy upgrades. Bonkers hit the Ember for you.'),
      ] },
      { title: 'Leftovers keep you warm', body: [
        flow('Heap burns', 'Warmth', 'Thaw'),
        p('Cinders left on the heap slowly burn. That warms the ground: fill the Warmth bar at the top and the valley Thaws.'),
        p('A full heap burns fastest, so keeping it topped up moves you toward spring. Whatever spills over is spare: more Gatherers turn it into money. Each Thaw makes new cinders worth 3× more and opens up something new.'),
      ] },
      { title: 'Bring back the sun', body: [
        flow(`${MAX_THAW} Thaws`, 'Spring', '☀ Sunspire'),
        p(`After ${MAX_THAW} Thaws it is spring. Build the Sunspire and throw the Ember back into the sky to finish the game.`),
        p('Lost? The Next goal at the bottom of the valley always says what to aim for. Hover over any Nub to see what it does, and press ? or H to read this again.'),
      ] },
      { title: 'Words you will see', glossary: true, body: [
        h('dl', { class: 'g-terms' }, ...[
          ['Cinders', 'Your money. They only count once delivered to the Hoard.'],
          ['Heap', 'Where cinders land. A full heap burns fastest; extra cinders spill off unless Gatherers carry them home.'],
          ['Warmth', 'The top bar. Fills as the heap burns. Full Warmth = a Thaw.'],
          ['Thaw', 'A step toward spring: cinders worth 3× more, and something new opens up.'],
          ['Nubs, Burrows', 'Your workers. Each Burrow houses 2. Hiring gives an idle Nub a job.'],
          ['Huddle', 'Every Nub you house makes all Nubs work 1% harder.'],
          ['Kinship', 'Bonuses for having 10 or 25 of the same Nub.'],
          ['Chill ❄', 'Snowballs chill the Ember, and Bonkers hit a chilled Ember harder.'],
          ['Heat 🔥', 'Your pokes heat the Ember (Puffers too, later): more cinders per hit and a faster-burning heap.'],
          ['Crack', 'A snowball hitting a very hot Ember (Heat 40+): a big burst of damage.'],
          ['Sunmote', 'A golden spark that drifts by now and then. Click it (or press S) for a gift.'],
          ['Heartcoal', 'Earned each Thaw. Spend them in the Hearth on big boosts for the current run.'],
          ['Rekindle, Starlight', 'Start over for Starlight, spent in Stars on upgrades that last forever.'],
        ].filter(([name, text]) => !spoils(this.S, `${name} ${text}`)).map(([name, text]) => term(name, text))),
      ] },
    ];
  }

  showGuide({ intro = false } = {}) {
    if (this.modalRoot.querySelector('.guide')) return;
    const pages = this.guidePages().filter((pg) => !(intro && pg.glossary));
    let i = 0;
    const page = h('div', { class: 'g-page' });
    const dots = h('div', { class: 'g-dots', 'aria-hidden': 'true' }, ...pages.map(() => h('span')));
    const back = h('button', { class: 'btn', type: 'button' }, 'Back');
    const next = h('button', { class: 'btn primary', type: 'button' }, 'Next');
    const skip = h('button', { class: 'btn ghost', type: 'button' }, intro ? 'Skip' : 'Close');
    const title = h('span');
    let close = null;
    const show = () => {
      const pg = pages[i];
      setText(title, pg.title);
      page.replaceChildren(...pg.body);
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
      back.hidden = i === 0;
      next.textContent = i === pages.length - 1 ? (intro ? 'Let’s go' : 'Done') : 'Next';
      skip.hidden = i === pages.length - 1;
    };
    back.addEventListener('click', () => { if (i > 0) { i--; show(); next.focus(); } });
    next.addEventListener('click', () => {
      if (i < pages.length - 1) {
        i++;
        show();
      } else close();
    });
    skip.addEventListener('click', () => close());
    const body = h('div', { class: 'guide' }, page, h('div', { class: 'g-nav' }, skip, dots, h('span', { class: 'g-gap' }), back, next));
    body.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && i < pages.length - 1) { i++; show(); }
      else if (e.key === 'ArrowLeft' && i > 0) { i--; show(); }
    });
    show();
    close = this.modal(title, body, [], { onClose: () => { this.S.hints.intro = true; } });
    setTimeout(() => next.focus(), 40); // start on Next, not Skip
  }

  // First visit (or a save from before the guide existed): show the intro once no other dialog is up.
  maybeIntro() {
    if (this.S.hints.intro) return;
    if (this.modalRoot.querySelector('.modal-back')) {
      setTimeout(() => this.maybeIntro(), 400);
      return;
    }
    this.showGuide({ intro: true });
  }

  showOffline(r) {
    if (!r) return;
    const items = [h('p', {}, `You were away for ${fmtTime(r.elapsed)}${r.elapsed > r.sec ? ` (credited ${fmtTime(r.sec)}, the maximum)` : ''}.`)];
    items.push(h('p', {}, `Your Nubs kept working at ${Math.round(r.eff * 100)}% efficiency: +${fmt(r.gain)} cinders.`));
    if (r.eff < 1 && !this.S.hearth.secondwind) items.push(h('p', { class: 'muted' }, 'The Second Wind Hearth upgrade raises this to 100%.'));
    if (r.warmGain > 0) items.push(h('p', {}, `The ground warmed by ${fmt(r.warmGain)}.`));
    if (r.thawed) items.push(h('p', { class: 'big' }, `It thawed! Thaw ${this.S.thaw}: ${THAW_NAMES[this.S.thaw]}. Cinders are worth ×3 and you earned a Heartcoal.`));
    // Toasts raised by the offline catch-up (Thaw, unlocks…) wait until the dialog closes,
    // instead of appearing behind it.
    if (!this.heldToasts) this.heldToasts = [];
    this.modal('Welcome back', h('div', { class: 'ending' }, ...items), [{ label: 'Continue', primary: true }], {
      onClose: () => {
        const q = this.heldToasts || [];
        this.heldToasts = null;
        q.forEach(([m, k], i) => setTimeout(() => this.toast(m, k), 250 + i * 350));
      },
    });
  }

  // The epilogue: the story beat, the numbers, the run timeline, and what is left to do.
  showEnding() {
    const S = this.S;
    const first = S.meta.finishedAt || S.ended?.playTime || S.stats.playTime;
    const got = ACHIEVEMENTS.filter((a) => S.meta.achievements[a.id] !== undefined).length;
    const stat = (k, v) => h('div', { class: 'ep-stat' }, h('span', {}, k), h('b', {}, v));
    const runs = [];
    S.meta.history.forEach((r, i) => runs.push(h('li', {}, `Run ${i + 1 + Math.max(0, S.meta.rekindles.length - S.meta.history.length)}: Thaw ${r.thaw} in ${fmtClock(r.sec)}, +${fmt(r.gain)} ✦`)));
    runs.push(h('li', { class: 'gold' }, `Run ${S.meta.runs}: Sunspire in ${fmtClock((S.ended?.playTime ?? S.stats.playTime) - S.runStart)}`));
    const left = [];
    if (got < ACHIEVEMENTS.length) left.push(`${ACHIEVEMENTS.length - got} achievements to find (Stats tab)`);
    const chLeft = CHALLENGES.filter((c) => !S.meta.challenges[c.id]).length;
    if (chLeft) left.push(`${chLeft} challenge winters to try (Stars tab)`);
    this.modal('☀ The sun rises', h('div', { class: 'ending' },
      h('p', {}, 'The Nubs threw the last Ember back into the sky, and the valley is warm again. A new little ember has already tumbled into the meadow…'),
      h('p', { class: 'big' }, `Finished in ${fmtClock(first)} of play over ${Math.max(1, S.meta.rekindles.length + 1)} run${S.meta.rekindles.length ? 's' : ''}.`),
      h('div', { class: 'ep-stats' },
        stat('Cinders earned', fmt(S.stats.lifetime)),
        stat('Starlight earned', `${fmt(S.meta.starlightEarned)} ✦`),
        stat('Your pokes', fmtInt(S.stats.pokes)),
        stat('Sunmotes caught', fmtInt(S.stats.sunmotes)),
        stat('Achievements', `${got} / ${ACHIEVEMENTS.length}`),
        stat('Offline time', fmtTime(S.stats.offlineTime))),
      h('p', { class: 'ep-h' }, 'Your winters'),
      h('ol', { class: 'splits' }, ...runs),
      left.length ? h('p', {}, `Still to do: ${left.join(' · ')}. You can also keep playing here or start a new winter any time.`)
        : h('p', {}, 'You found everything. Thank you for playing!')),
    [{ label: 'Keep playing' }, { label: 'See challenges', primary: true, onClick: () => this.setTab('stars') }]);
  }

  // Another tab took the game: a full-screen notice with "Play here" (not dismissable otherwise).
  showPaused(onResume) {
    if (!this.pausedEl) {
      this.pausedEl = h('div', { class: 'paused', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'paused-title' });
      document.body.append(this.pausedEl);
    }
    const el = this.pausedEl;
    const btn = h('button', { class: 'btn primary', type: 'button', onclick: () => {
      el.hidden = true;
      onResume();
    } }, 'Play here');
    el.replaceChildren(h('div', { class: 'paused-box' },
      h('h2', { id: 'paused-title' }, 'Paused'),
      h('p', {}, 'Last Ember is open in another tab. To keep your save safe, only one tab plays at a time. This tab saved and paused.'),
      btn));
    el.hidden = false;
    this.updateTitle();
    setTimeout(() => btn.focus(), 30);
  }
}
