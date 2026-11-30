// Stats tab: recent events, numbers, income chart, cinder split, runs and achievements.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  THAW_NAMES,
} from '../config.js';
import { idleNubs, totalNubs } from '../sim/stats.js';
import { ACHIEVEMENTS } from '../sim/achievements.js';
import { fmt, fmtInt, fmtPct, fmtTime, fmtClock } from './format.js';
import { h, setText } from './dom.js';
import {
  spoilKey, spoils,
} from './content.js';

export class StatsMixin {
  // -------------------------------------------------------------- stats
  tab_stats() {
    const S = this.S;
    const wrap = h('div', { class: 'stats' });
    const log = h('ol', { class: 'evlog' });
    this.updaters.push(() => {
      const now = Date.now();
      const key = `${this.events.length}|${this.events[0]?.at}|${Math.floor(now / 30000)}`;
      if (log._k === key) return;
      log._k = key;
      log.replaceChildren(...(this.events.length ? this.events.map((e) => h('li', { class: e.kind || '' },
        h('span', { class: 'ev-when' }, now - e.at < 60000 ? 'just now' : `${fmtTime((now - e.at) / 1000)} ago`), h('span', {}, e.text)))
        : [h('li', { class: 'muted' }, 'Thaws, unlocks, Kinship bonuses and Sunmote gifts from this session show up here.')]));
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Recent events'), log));
    const dl = h('dl');
    const rows = [
      ['Time played', () => fmtClock(S.stats.playTime)],
      ['This run', () => fmtClock(S.stats.playTime - S.runStart)],
      ['Run', () => `#${S.meta.runs}`],
      ['Best Thaw', () => `${S.meta.bestThaw}`],
      ['Cinders earned (all time)', () => fmt(S.stats.lifetime)],
      ['Best income', () => `${fmt(S.stats.maxCps)}/s`],
      ['Damage dealt', () => fmt(S.stats.damage)],
      ['Your pokes', () => fmtInt(S.stats.pokes)],
      ['Sunmotes caught', () => fmtInt(S.stats.sunmotes)],
      ['Offline time credited', () => fmtTime(S.stats.offlineTime)],
      ['Nubs', () => `${totalNubs(S)} (${idleNubs(S)} idle)`],
      ['Damage per second (units)', () => fmt(this.st.dps)],
    ];
    for (const [k, f] of rows) {
      const dd = h('dd');
      this.updaters.push(() => setText(dd, f()));
      dl.append(h('dt', {}, k), dd);
    }
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Statistics'), dl));
    wrap.append(this.incomeCard(), this.splitCard(), this.runsCard(), this.achievementsCard());
    const splits = h('ol', { class: 'splits' });
    this.updaters.push(() => {
      const n = S.stats.thawTimes.length + (S.ended ? 1 : 0);
      if (splits._n === n) return;
      splits._n = n;
      splits.replaceChildren(...S.stats.thawTimes.map((t, i) => h('li', {}, `Thaw ${i + 1} · ${THAW_NAMES[i + 1]}: ${fmtClock(t)}`)),
        ...(S.ended ? [h('li', { class: 'gold' }, `Sunspire: ${fmtClock(S.ended.playTime)}`)] : []));
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Split times (first reach)'), splits));
    return wrap;
  }

  // Income over the last hour of this session, sampled every 10 s (log scale: incomes grow fast).
  sampleIncome() {
    const now = Date.now();
    const hist = this.incomeHist || (this.incomeHist = []);
    if (hist.length && now - hist[hist.length - 1].at < 10000) return;
    hist.push({ at: now, v: Math.max(0, this.S.rate.cps || 0) });
    while (hist.length && now - hist[0].at > 3600 * 1000) hist.shift();
  }

  incomeCard() {
    const cv = h('canvas', { class: 'income', width: '600', height: '150', role: 'img', 'aria-label': 'Income over the last hour' });
    const note = h('p', { class: 'muted' });
    this.updaters.push(() => {
      const hist = this.incomeHist || [];
      const last = hist[hist.length - 1];
      const key = `${hist.length}|${last ? last.at : 0}|${cv.clientWidth}`;
      if (cv._k === key) return;
      cv._k = key;
      const w = Math.max(200, Math.round(cv.clientWidth * (window.devicePixelRatio || 1)));
      const hh = Math.round(w / 4);
      if (cv.width !== w) {
        cv.width = w;
        cv.height = hh;
      }
      const g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      if (hist.length < 2) {
        setText(note, 'Collecting… the chart fills in over the next few minutes of play.');
        return;
      }
      const lv = hist.map((p) => Math.log10(Math.max(1, p.v)));
      let lo = Math.floor(Math.min(...lv));
      let hi = Math.ceil(Math.max(...lv));
      if (hi - lo < 1) hi = lo + 1;
      const t0 = hist[0].at;
      const span = Math.max(1, last.at - t0);
      const pad = 6 * (window.devicePixelRatio || 1);
      const X = (at) => pad + ((at - t0) / span) * (cv.width - pad * 2);
      const Y = (l) => cv.height - pad - ((l - lo) / (hi - lo)) * (cv.height - pad * 2);
      g.strokeStyle = 'rgba(163,156,181,0.18)';
      g.lineWidth = 1;
      for (let k = lo; k <= hi; k++) {
        g.beginPath();
        g.moveTo(pad, Y(k));
        g.lineTo(cv.width - pad, Y(k));
        g.stroke();
      }
      g.strokeStyle = '#ffcf6a';
      g.lineWidth = 2 * (window.devicePixelRatio || 1);
      g.beginPath();
      hist.forEach((p, i) => (i ? g.lineTo(X(p.at), Y(lv[i])) : g.moveTo(X(p.at), Y(lv[i]))));
      g.stroke();
      setText(note, `From ${fmt(hist[0].v)}/s to ${fmt(last.v)}/s over the last ${fmtTime(span / 1000)} (each line is ×10).`);
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Income, this session'), cv, note);
  }

  // Where this run's landed cinders went: carried home, burned for Warmth, spilled.
  splitCard() {
    const S = this.S;
    const segs = [['dep', 'Carried home'], ['burn', 'Burned (Warmth)'], ['lost', 'Spilled']];
    const bar = h('div', { class: 'split-bar', 'aria-hidden': 'true' }, ...segs.map(([k]) => h('span', { class: `seg ${k}` })));
    const legend = h('ul', { class: 'split-legend' }, ...segs.map(([k, label]) => h('li', { class: k }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'lab' }, label), h('span', { class: 'val' }))));
    this.updaters.push(() => {
      const v = [S.acc.deposited, S.acc.burned, S.acc.lost];
      const tot = v[0] + v[1] + v[2];
      segs.forEach(([k], i) => {
        const f = tot > 0 ? v[i] / tot : 0;
        bar.children[i].style.width = `${(f * 100).toFixed(2)}%`;
        setText(legend.children[i].querySelector('.val'), `${fmt(v[i])} · ${fmtPct(f)}`);
      });
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Where this run’s cinders went'), bar, legend);
  }

  // Achievements: earned ones with when; unearned ones only say what they are if that names
  // nothing the player hasn't met (challenge ones stay hidden until the game is finished).
  achievementsCard() {
    const S = this.S;
    const head = h('span', { class: 'count' });
    const grid = h('ul', { class: 'ach' });
    this.updaters.push(() => {
      const got = S.meta.achievements;
      const n = ACHIEVEMENTS.filter((a) => got[a.id] !== undefined).length;
      const key = `${n}|${S.meta.finishedAt > 0}|${spoilKey}`;
      setText(head, `${n} / ${ACHIEVEMENTS.length}`);
      if (grid._k === key) return;
      grid._k = key;
      grid.replaceChildren(...ACHIEVEMENTS.map((a) => {
        const when = got[a.id];
        const earned = when !== undefined;
        const hidden = !earned && ((a.challenge && !S.meta.finishedAt) || spoils(S, `${a.name} ${a.desc}`));
        return h('li', { class: earned ? 'got' : '' },
          h('span', { class: 'ach-ico', 'aria-hidden': 'true' }, earned ? '🏆' : '·'),
          h('span', { class: 'ach-txt' }, h('b', {}, hidden ? '???' : a.name), h('span', {}, hidden ? 'Keep playing to find out.' : a.desc)),
          h('span', { class: 'ach-when' }, earned ? fmtClock(when) : ''));
      }));
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, h('span', {}, 'Achievements'), head), grid);
  }

  // Every run so far: Thaw reached, how long it took, Starlight earned (older saves only kept times).
  runsCard() {
    const S = this.S;
    const list = h('ol', { class: 'runs' });
    this.updaters.push(() => {
      const R = S.meta.rekindles.length;
      const H = S.meta.history.length;
      const key = `${R}|${H}|${S.thaw}|${Math.floor((S.stats.playTime - S.runStart) / 30)}|${S.ended ? 1 : 0}`;
      if (list._k === key) return;
      list._k = key;
      const rows = [];
      for (let i = 0; i < R; i++) {
        const hi = i - (R - H);
        const r = hi >= 0 ? S.meta.history[hi] : null;
        const sec = r ? r.sec : S.meta.rekindles[i] - (i ? S.meta.rekindles[i - 1] : 0);
        rows.push(h('li', {}, h('span', { class: 'rn' }, `Run ${i + 1}`), h('span', {}, r ? `Thaw ${r.thaw}` : 'Thaw —'), h('span', {}, fmtClock(Math.max(0, sec))), h('span', { class: 'gain' }, r ? `+${fmt(r.gain)} ✦` : '')));
      }
      rows.push(h('li', { class: 'now' }, h('span', { class: 'rn' }, `Run ${S.meta.runs}`), h('span', {}, S.ended ? 'Sunspire ☀' : `Thaw ${S.thaw}`), h('span', {}, fmtClock(S.stats.playTime - S.runStart)), h('span', { class: 'gain' }, S.ended ? 'done' : 'now')));
      list.replaceChildren(...rows);
    });
    return h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Runs'), list);
  }
}
