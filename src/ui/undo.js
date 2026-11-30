// Undo the last purchase: for 5 seconds after buying, a bar offers to take it back (Ctrl/Cmd+Z
// too). Purchases made in quick succession (a hold-to-buy run) undo together. The economy
// records exactly what each purchase changed, so automation in the meantime is left alone.
// Methods are merged into the UI class (see ui.js), so `this` is the UI.
import * as E from '../sim/economy.js';
import { h, setText } from './dom.js';

const UNDO_SEC = 5;
const MERGE_SEC = 1.5;

export class UndoMixin {
  // Wrap a purchase: returns the economy's result, and records it for Undo when it succeeds.
  recordPurchase(label, buy) {
    const S = this.S;
    const mark = E.purchaseMark(S);
    const r = buy();
    if (!r || !r.ok || S.ended) return r;
    const d = E.purchaseDelta(mark, S);
    const now = performance.now();
    const u = this.undoRec;
    if (u && now - u.last < MERGE_SEC * 1000 && u.runStart === S.runStart && u.label === label) {
      u.delta = E.mergeDelta(u.delta, d);
      u.count++;
      u.last = now;
    } else {
      this.undoRec = { delta: d, label, count: 1, last: now, runStart: S.runStart };
    }
    this.renderUndo();
    return r;
  }

  undoLast() {
    const S = this.S;
    const u = this.undoRec;
    if (!u || performance.now() - u.last > UNDO_SEC * 1000 || u.runStart !== S.runStart) return false;
    const r = E.undoPurchase(S, u.delta);
    this.undoRec = null;
    this.renderUndo();
    this.toast(r.ok ? `Undone: ${u.label}${u.count > 1 ? ` ×${u.count}` : ''}` : `Can't undo: ${r.reason}`, r.ok ? '' : 'warn');
    if (!r.ok) this.o.audio.error();
    this.sig = '';
    this.update(true);
    return r.ok;
  }

  renderUndo() {
    let bar = this.undoEl;
    if (!bar) {
      this.undoText = h('span', { class: 'undo-text' });
      this.undoBtn = h('button', { class: 'btn small', type: 'button', onclick: () => this.undoLast() }, 'Undo');
      bar = this.undoEl = h('div', { class: 'undo-bar', role: 'status', hidden: true }, this.undoText, this.undoBtn);
      this.panel.append(bar);
    }
    const u = this.undoRec;
    clearTimeout(this.undoT);
    if (!u) {
      bar.hidden = true;
      return;
    }
    const left = UNDO_SEC - (performance.now() - u.last) / 1000;
    if (left <= 0) {
      this.undoRec = null;
      bar.hidden = true;
      return;
    }
    setText(this.undoText, `${u.label}${u.count > 1 ? ` ×${u.count}` : ''}`);
    this.undoBtn.textContent = `Undo (${Math.ceil(left)})`;
    bar.hidden = false;
    this.undoT = setTimeout(() => this.renderUndo(), Math.min(1000, left * 1000 + 20));
  }
}
