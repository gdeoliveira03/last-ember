// Options tab, saving and backups (export, import, reset, backup reminder) and the Thaw notification.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import {
  THAW_NAMES, MAX_THAW,
} from '../config.js';
import { getStats } from '../sim/stats.js';
import { thawNeed } from '../sim/world.js';
import { fmtClock } from './format.js';
import { h, setText } from './dom.js';
import {
  metSunmote,
} from './content.js';

export class OptionsMixin {
  // -------------------------------------------------------------- options
  tab_options() {
    const S = this.S;
    const st = S.settings;
    const apply = () => {
      this.o.onSettings();
      this.update();
    };
    const vol = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(st.volume * 100)), 'aria-label': 'Volume' });
    vol.addEventListener('input', () => {
      st.volume = Number(vol.value) / 100;
      apply();
    });
    const slider = (label, key) => {
      const r = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(st[key] * 100)), 'aria-label': label });
      r.addEventListener('input', () => {
        st[key] = Number(r.value) / 100;
        apply();
      });
      return h('label', { class: 'opt' }, h('span', {}, label), r);
    };
    const sel = (label, key, opts) => {
      const s = h('select', { 'aria-label': label }, ...opts.map(([v, l]) => h('option', { value: v, selected: st[key] === v ? true : null }, l)));
      s.addEventListener('change', () => {
        st[key] = s.value;
        apply();
      });
      return h('label', { class: 'opt' }, h('span', {}, label), s);
    };
    const wrap = h('div', { class: 'options' });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Audio & display'),
      h('label', { class: 'opt' }, h('span', {}, 'Master volume'), vol),
      slider('Music volume', 'musicVol'),
      slider('Effects volume', 'sfxVol'),
      this.toggle('Sound effects', () => st.sfx, (v) => { st.sfx = v; apply(); }),
      this.toggle('Music', () => st.music, (v) => { st.music = v; apply(); }),
      this.toggle('Screen shake', () => st.shake, (v) => { st.shake = v; apply(); }),
      this.toggle('Screen flashes (Thaw, Rekindle)', () => st.flash, (v) => { st.flash = v; apply(); }),
      'Notification' in window ? this.toggle('Notify me when a Thaw is ready while I’m away', () => st.notify, (v) => {
        if (!v) {
          st.notify = false;
          return;
        }
        Notification.requestPermission().then((p) => {
          st.notify = p === 'granted';
          if (!st.notify) this.toast('Notifications are blocked for this site in your browser settings.', 'warn');
          this.update();
        });
      }) : null,
      this.toggle('Hints', () => st.hints, (v) => { st.hints = v; apply(); }),
      sel('Particles', 'particles', [['high', 'High'], ['low', 'Low']]),
      sel('Numbers', 'numbers', [['short', '1.23M'], ['sci', '1.23e6']])));
    const saveStatus = h('p', { class: 'muted save-status' });
    this.updaters.push(() => {
      setText(saveStatus, this.saveStatusText());
      saveStatus.classList.toggle('bad', !!this.lastSave && !this.lastSave.ok);
    });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Save'),
      saveStatus,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { if (this.o.save()) this.toast('Saved'); } }, 'Save now'),
        h('button', { class: 'btn', onclick: () => this.showExport() }, 'Export'),
        h('button', { class: 'btn', onclick: () => this.showImport() }, 'Import'),
        h('button', { class: 'btn', onclick: () => this.copyTransferLink() }, 'Copy transfer link'),
        h('button', { class: 'btn danger', onclick: () => this.confirmReset() }, 'Hard reset')),
      h('p', { class: 'muted' }, 'A transfer link carries your save to another device: open it there to continue. The save lives in the part of the link after #, which browsers never send to a server.')));
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'About'),
      h('p', { class: 'muted' }, 'Last Ember: a small, finishable incremental game. Strike the Ember, carry its cinders, let the rest warm the frozen ground, and bring back the sun.'),
      h('p', { class: 'muted' }, `Keys: Space = poke · B = dig a Burrow${metSunmote(S) ? ' · S = catch a Sunmote' : ''} · H = how to play · 1–5 = tabs (←/→ inside the tab bar).`),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.showGuide() }, 'How to play'),
        h('a', { class: 'btn', href: this.bugReportUrl(), target: '_blank', rel: 'noopener' }, 'Report a bug'))));
    return wrap;
  }

  // Save the game to a local .txt file (nothing leaves the browser) and remember when.
  // A link that carries the save in its #fragment (never sent to the server). Copied if the
  // clipboard allows it, otherwise shown to copy by hand.
  copyTransferLink() {
    const url = `${location.origin}${location.pathname}#save=${encodeURIComponent(this.o.exportSave())}`;
    const show = () => {
      const ta = h('textarea', { readonly: true, rows: '4', 'aria-label': 'Transfer link' });
      ta.value = url;
      this.modal('Transfer link', h('div', {}, h('p', { class: 'muted' }, 'Copy this link and open it on your other device.'), ta), [{ label: 'Close', primary: true }]);
      setTimeout(() => ta.select(), 50);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => this.toast('Transfer link copied. Open it on your other device to continue there.'), show);
    } else show();
    this.S.settings.lastBackup = Date.now();
  }

  // Opening a transfer link: confirm before replacing this browser's game.
  confirmTransfer(text, peek) {
    const S = this.S;
    const here = `Thaw ${S.thaw}, run ${S.meta.runs}, ${fmtClock(S.stats.playTime)} played`;
    const there = peek ? `Thaw ${peek.thaw}, run ${peek.runs}, ${fmtClock(peek.playTime)} played` : 'unknown';
    this.modal('Load the save from this link?', h('div', {},
      h('p', {}, `The link's save: ${there}.`),
      h('p', { class: 'muted' }, `It replaces the game in this browser (${here}).`)), [
      { label: 'Keep this game' },
      { label: 'Load it', primary: true, onClick: () => {
        const r = this.o.importSave(text);
        this.toast(r.ok ? 'Save loaded from the link.' : r.reason, r.ok ? '' : 'warn');
      } },
    ]);
  }

  // A prefilled GitHub issue (no save data, just what helps reproduce it).
  bugReportUrl() {
    const S = this.S;
    const body = `**What happened?**\n\n\n**What did you expect?**\n\n\n---\nThaw ${S.thaw}, run ${S.meta.runs}${S.challenge ? `, challenge ${S.challenge}` : ''}, save v1\nBrowser: ${navigator.userAgent}`;
    return `https://github.com/gdeoliveira03/last-ember/issues/new?title=${encodeURIComponent('Bug: ')}&body=${encodeURIComponent(body)}`;
  }

  downloadSave(text = this.o.exportSave()) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `last-ember-save-${stamp}.txt` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.S.settings.lastBackup = Date.now();
    this.o.save();
  }

  // Browsers can clear a site's data (Safari after weeks without a visit), so every few days of
  // play a small card offers a one-click backup. "Later" waits another few days.
  checkBackupNudge() {
    const S = this.S;
    if (this.nudgeShown || this.heldToasts || this.pausedEl?.hidden === false) return;
    if (S.stats.playTime < 30 * 60) return;
    const DAYS = 3 * 24 * 3600 * 1000;
    if (Date.now() - Math.max(S.settings.lastBackup, S.settings.backupSnooze) < DAYS) return;
    if (this.modalRoot.querySelector('.modal-back')) return;
    this.nudgeShown = true;
    const card = h('div', { class: 'toast nudge', role: 'status' },
      h('div', {}, 'Back up your save? Browsers can clear site data, and a file keeps your progress safe.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small primary', type: 'button', onclick: () => {
          this.downloadSave();
          card.remove();
          this.toast('Backup downloaded');
        } }, 'Download backup'),
        h('button', { class: 'btn small', type: 'button', onclick: () => {
          S.settings.backupSnooze = Date.now();
          card.remove();
        } }, 'Later')));
    this.toasts.append(card);
  }

  // While the tab is hidden the valley doesn't run; offline catch-up happens on return and can
  // finish at most one Thaw. So when the player leaves, estimate when that Thaw would be ready
  // (at offline speed) and, if they opted in, notify them then.
  onVisibility(hidden) {
    const S = this.S;
    clearTimeout(this.notifyT);
    if (!hidden || !S.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (S.thaw >= MAX_THAW || S.ended || !(S.rate.wps > 0)) return;
    const eta = (thawNeed(S) - S.warmth) / (S.rate.wps * getStats(S).offlineEff);
    if (!(eta > 0) || eta > 12 * 3600) return;
    const next = S.thaw + 1;
    this.notifyT = setTimeout(() => {
      try {
        new Notification('Last Ember', { body: `Thaw ${next} (${THAW_NAMES[next]}) should be ready. Come back to see it.`, icon: 'icons/icon-192.png', tag: 'last-ember-thaw' });
      } catch { /* some browsers only allow notifications from a service worker */ }
    }, Math.max(30, eta) * 1000);
  }

  showExport() {
    const ta = h('textarea', { readonly: true, rows: '6', 'aria-label': 'Exported save' });
    ta.value = this.o.exportSave();
    this.modal('Export save', h('div', {}, h('p', { class: 'muted' }, 'Copy this text somewhere safe, or download it as a file.'), ta), [
      { label: 'Download .txt', keepOpen: true, onClick: () => this.downloadSave(ta.value) },
      { label: 'Copy', primary: true, keepOpen: true, onClick: () => {
        ta.select();
        navigator.clipboard?.writeText(ta.value).then(() => this.toast('Copied'), () => document.execCommand('copy'));
        this.S.settings.lastBackup = Date.now();
      } },
      { label: 'Close' },
    ]);
    setTimeout(() => ta.select(), 50);
  }

  showImport() {
    const ta = h('textarea', { rows: '6', 'aria-label': 'Save to import', placeholder: 'Paste an exported save here, or choose a file below' });
    const err = h('p', { class: 'error' });
    const file = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': 'Import save from a file', class: 'file-in' });
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      if (f.size > 2e6) {
        setText(err, 'That file is too large to be a Last Ember save.');
        return;
      }
      f.text().then((t) => {
        ta.value = t.trim();
        setText(err, '');
      }, () => setText(err, "Couldn't read that file."));
    });
    this.modal('Import save', h('div', {}, ta, h('label', { class: 'opt' }, h('span', {}, 'From file'), file), h('p', { class: 'muted' }, 'Importing replaces your current game.'), err), [
      { label: 'Cancel' },
      { label: 'Import', primary: true, keepOpen: true, onClick: (close) => {
        const r = this.o.importSave(ta.value);
        if (r.ok) {
          close();
          this.toast('Save imported');
        } else setText(err, r.reason);
      } },
    ]);
  }

  confirmReset() {
    const inp = h('input', { type: 'text', 'aria-label': 'Type RESET to confirm', placeholder: 'type RESET' });
    const err = h('p', { class: 'error' });
    this.modal('Hard reset', h('div', {}, h('p', {}, 'This deletes everything, including Starlight and perks. It cannot be undone.'), inp, err), [
      { label: 'Cancel' },
      { label: 'Delete everything', danger: true, keepOpen: true, onClick: (close) => {
        if (inp.value.trim().toUpperCase() !== 'RESET') {
          setText(err, 'Type RESET to confirm.');
          return;
        }
        close();
        this.o.reset();
      } },
    ]);
  }
}
