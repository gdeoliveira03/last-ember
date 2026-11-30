// Small DOM helpers shared by every part of the interface.
import { unitIcon } from '../render/sprites.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// Restartable one-shot CSS animation (purchase flash / refusal shake).
export function flashOnce(el, cls) {
  el.classList.remove('bought', 'nope');
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(el._flashT);
  el._flashT = setTimeout(() => el.classList.remove(cls), 450);
}

export const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A pixel portrait of a Nub type (copied from the cached sprite, scaled up crisply by CSS).
export function portrait(type, cls = 'portrait') {
  const src = unitIcon(type);
  const c = h('canvas', { class: cls, width: src.width, height: src.height, 'aria-hidden': 'true' });
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

// Press and hold a buy button to keep buying (after a short delay), like holding the Ember.
// `step` buys once and returns false to stop (refused, maxed, or the row was rebuilt).
export function holdToRepeat(btn, step) {
  let timer = null;
  let repeated = false;
  const stop = () => {
    clearTimeout(timer);
    clearInterval(timer);
    timer = null;
  };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    repeated = false;
    stop();
    timer = setTimeout(() => {
      timer = setInterval(() => {
        if (!btn.isConnected || !step()) return stop();
        repeated = true;
      }, 110);
    }, 420);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  // The click that ends a hold must not buy one more.
  btn.addEventListener('click', (e) => {
    if (!repeated) return;
    repeated = false;
    e.stopImmediatePropagation();
  }, true);
}

export function setText(el, txt) {
  if (el._t !== txt) {
    el._t = txt;
    el.textContent = txt;
  }
}
