// Canvas renderer. Reads sim state; never mutates it. All randomness here is cosmetic.
import {
  W, H, GROUND, EMBER_X, EMBER_Y, EMBER_R, HEAP_X0, COL_W, NCOLS, HEAP_MAX_H, HOARD_X, GRAVITY,
  BUILDINGS, MAX_THAW, CRACK_MIN_HEAT,
} from '../config.js';
import { palette, CINDER, mixHex } from './palette.js';
import { nubSprite, emberSprites, heapTexture, makeCanvas, hash, vnoise, shade, NUB_COLORS } from './sprites.js';
import { drawPixelText } from './font.js';
import { sparkPos, sunmotePos, surfaceY } from '../sim/world.js';
import { getStats, kin } from '../sim/stats.js';
import { fmt } from '../ui/format.js';

const MAX_FX = 1500;
// Where village huts appear on the far hills (in order, from the Burrow hill leftwards) and where
// path lanterns stand (between buildings, clear of the Ember).
const HUT_X = [520, 498, 474, 452, 428, 404, 380, 356, 330, 304, 278, 252, 226, 200, 176];
const LANTERN_X = [392, 418, 448, 476, 512, 548, 574, 602, 630, 132, 8, 44];

/** Where a Nub's head is (world px), for hover hit-tests and "these are your X" arrows. */
export function unitAnchor(u) {
  switch (u.type) {
    case 'kite': return { x: u.x + 2, y: u.y - 20 };
    case 'wisp': return { x: u.x, y: u.y - 3 };
    case 'dig': return { x: u.x, y: u.y - 4 };
    default: return { x: u.x, y: u.y - 9 };
  }
}
const TAU = Math.PI * 2;
const TEXT_SCALE = 2; // floating damage / delivery numbers: the 3×5 font at 2× so they read at a glance
const rnd = Math.random;

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    canvas.width = W;
    canvas.height = H;
    this.g = canvas.getContext('2d', { alpha: false });
    this.g.imageSmoothingEnabled = false;
    this.ember = emberSprites(EMBER_R);
    this.palThaw = -1;
    this.pal = palette(0);
    this.bg = makeCanvas(W, H);
    this.fg = makeCanvas(W, H - GROUND);
    this.bgOld = makeCanvas(W, H);
    this.fgOld = makeCanvas(W, H - GROUND);
    this.fade = 1;
    this.heapTex = null;
    this.fx = [];
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
    this.flashColor = '255,255,255';
    this.hitFlash = 0;
    this.cracks = [];
    this.depAcc = 0;
    this.depT = 0;
    this.lastHeights = new Float64Array(NCOLS);
    this.sink = null;
    this.precip = [];
    this.trails = new Map();
    this.time = 0;
    this.finale = null;
    this.particles = 'high';
    this.shakeOn = true;
    this.pokeTextT = 0;
    this.hlHover = null; // building id whose Nubs are marked while something is hovered
    this.hlPulse = null; // { b, until }: a timed mark (first hire, chip tap)
    for (let i = 0; i < 140; i++) this.precip.push(this.newPrecip(true));
  }

  /** Mark every Nub of building `b` (and the building) while hovered; null clears. */
  setHover(b) {
    this.hlHover = b || null;
  }

  /** Mark building `b`'s Nubs for a few seconds. */
  pulse(b, sec = 4) {
    this.hlPulse = { b, until: this.time + sec };
  }

  drawHighlight(g, S) {
    let b = this.hlHover;
    if (!b && this.hlPulse && this.time < this.hlPulse.until) b = this.hlPulse.b;
    if (!b) return;
    const bob = Math.round(Math.sin(this.time * 6) * 1.5);
    const arrow = (ax, ay) => {
      const x = Math.round(ax);
      const y = Math.round(ay) + bob;
      g.fillStyle = '#1a1420';
      g.fillRect(x - 3, y - 1, 7, 3);
      g.fillRect(x - 2, y + 2, 5, 1);
      g.fillRect(x - 1, y + 3, 3, 1);
      g.fillStyle = '#ffcf6a';
      g.fillRect(x - 2, y, 5, 1);
      g.fillRect(x - 1, y + 1, 3, 1);
      g.fillRect(x, y + 2, 1, 1);
    };
    for (const u of S.units) {
      if (u.type !== b) continue;
      const a = unitAnchor(u);
      arrow(a.x, a.y - 6);
    }
    if (b === 'hoard' || S.b[b]?.built) arrow(b === 'hoard' ? HOARD_X : BUILDINGS[b].x, GROUND - 46);
  }

  setOptions(settings) {
    this.particles = settings.particles;
    this.shakeOn = settings.shake;
    this.flashOn = settings.flash !== false;
  }

  toWorld(clientX, clientY) {
    const r = this.cv.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
  }

  // ------------------------------------------------------------ events → effects
  handleEvents(S, events) {
    const lowFx = this.particles === 'low';
    for (const ev of events) {
      switch (ev.type) {
        case 'hit':
          if (ev.src === 'poke') {
            this.hitFlash = Math.max(this.hitFlash, 0.35);
            this.ring(ev.x, ev.y, '#ffe9b0', 9);
            if (this.time - this.pokeTextT > 0.12) {
              this.pokeTextT = this.time;
              this.text(ev.x + 6, ev.y - 8, fmt(ev.dmg), '#ffe9b0');
            }
          } else if (ev.src === 'bonk' || ev.src === 'bonk2') {
            this.hitFlash = Math.max(this.hitFlash, 0.12);
            if (!lowFx || rnd() < 0.3) this.puff(ev.x, ev.y, 2, '#ffd9a0', 30);
          } else if (ev.src === 'sling') {
            this.puff(ev.x, ev.y, lowFx ? 2 : 4, '#e8f4ff', 40);
          } else if (ev.src === 'meteor') {
            // a shooting star streaks down to where its sparks start
            this.line(ev.x + 26, ev.y - 34, ev.x, ev.y, '#fff1b8');
            this.puff(ev.x, ev.y, lowFx ? 2 : 5, '#ffe9a8', 50);
          }
          break;
        case 'crack':
          this.hitFlash = 0.6;
          this.cracks.push({ x: ev.x, y: ev.y, t: 0, seed: rnd() * 1000 });
          this.addShake(1.5);
          this.text(ev.x + 4, ev.y - 12, fmt(ev.dmg), '#9fe6ff');
          this.puff(ev.x, ev.y, lowFx ? 4 : 10, '#bfefff', 70);
          break;
        case 'boom':
          this.hitFlash = 0.8;
          this.addShake(3.5);
          this.ring(ev.x, ev.y, '#ffffff', 22);
          this.text(ev.x + 6, ev.y - 16, fmt(ev.dmg), '#ffffff');
          this.puff(ev.x, ev.y, lowFx ? 8 : 22, '#eaf4ff', 90);
          break;
        case 'dep':
          this.depAcc += ev.amt;
          if (!lowFx && rnd() < 0.5) this.puff(HOARD_X + (rnd() - 0.5) * 14, GROUND - 8, 1, this.pal.cinder, 20);
          break;
        case 'smoke':
          this.smoke(ev.x, GROUND - HEAP_MAX_H - 2);
          break;
        case 'catch':
          this.line(ev.x, ev.y, ev.ux, ev.uy, '#9ff3ff');
          break;
        case 'thaw':
          if (this.flashOn) this.flash = 1;
          this.flashColor = '255,240,210';
          this.addShake(4);
          this.sink = { h: Float64Array.from(this.lastHeights), t: 0 };
          for (let i = 0; i < (lowFx ? 20 : 60); i++) {
            const c = Math.floor(rnd() * NCOLS);
            this.puff(HEAP_X0 + c * COL_W + 2, GROUND - this.lastHeights[c], 1, CINDER[Math.max(0, ev.level - 1)], 60);
          }
          // Celebration: light rings from the Ember and warm motes rising across the valley.
          this.pushFx({ k: 'ring', x: EMBER_X, y: EMBER_Y - 10, vx: 0, vy: 0, g: 0, life: 0, max: 0.9, color: '#ffe9a8', r: 70 });
          this.pushFx({ k: 'ring', x: EMBER_X, y: EMBER_Y - 10, vx: 0, vy: 0, g: 0, life: 0, max: 1.3, color: '#ffcf6a', r: 120 });
          for (let i = 0; i < (lowFx ? 40 : 140); i++) {
            this.pushFx({
              k: i % 3 ? 'dot' : 'ember', x: rnd() * W, y: GROUND - rnd() * 30, vx: (rnd() - 0.5) * 10, vy: -(18 + rnd() * 45), g: -6,
              life: 0, max: 1.6 + rnd() * 1.6, color: ['#ffcf6a', '#fff1b8', '#ff9a3a'][i % 3],
            });
          }
          break;
        case 'rekindle':
          if (this.flashOn) this.flash = 1;
          this.flashColor = '200,220,255';
          this.sink = { h: Float64Array.from(this.lastHeights), t: 0 };
          break;
        case 'finale':
          this.finale = { t: 0 };
          if (this.flashOn) this.flash = 0.6;
          break;
        case 'build':
        case 'hire':
        case 'upgrade': {
          const x = ev.b && BUILDINGS[ev.b] ? BUILDINGS[ev.b].x : HOARD_X;
          this.puff(x, GROUND - 10, lowFx ? 3 : 8, '#ffffff', 40);
          break;
        }
        case 'burrow':
          this.puff(600, 262, 6, '#ffffff', 30);
          break;
        case 'buff':
          for (let i = 0; i < 24; i++) this.puff(ev.x, ev.y, 1, '#ffe37a', 80);
          break;
        default:
          break;
      }
    }
  }

  addShake(a) {
    if (this.shakeOn) this.shake = Math.min(6, this.shake + a);
  }

  pushFx(p) {
    if (this.fx.length >= MAX_FX) this.fx.shift();
    this.fx.push(p);
  }

  puff(x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const v = speed * (0.3 + rnd() * 0.7);
      this.pushFx({ k: 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, g: 160, life: 0, max: 0.35 + rnd() * 0.4, color });
    }
  }

  smoke(x, y) {
    for (let i = 0; i < 3; i++) {
      this.pushFx({ k: 'smoke', x: x + (rnd() - 0.5) * 20, y, vx: (rnd() - 0.5) * 6, vy: -10 - rnd() * 8, g: 0, life: 0, max: 1.4 + rnd(), color: '#6a6470' });
    }
  }

  ring(x, y, color, r) {
    this.pushFx({ k: 'ring', x, y, vx: 0, vy: 0, g: 0, life: 0, max: 0.3, color, r });
  }

  line(x1, y1, x2, y2, color) {
    this.pushFx({ k: 'line', x: x1, y: y1, x2, y2, vx: 0, vy: 0, g: 0, life: 0, max: 0.25, color });
  }

  text(x, y, str, color) {
    if (this.texts.length > 40) this.texts.shift();
    this.texts.push({ x, y, str, color, life: 0, max: 1.0 });
  }

  newPrecip(scatter) {
    return { x: rnd() * W, y: scatter ? rnd() * GROUND : -4, s: rnd(), ph: rnd() * TAU };
  }

  // ------------------------------------------------------------ palette & static layers
  buildLayers(thaw) {
    const p = palette(thaw);
    this.pal = p;
    // keep the previous layers for a crossfade
    this.bgOld.getContext('2d').drawImage(this.bg, 0, 0);
    this.fgOld.getContext('2d').drawImage(this.fg, 0, 0);
    this.fade = this.palThaw < 0 ? 1 : 0;
    this.palThaw = thaw;

    const g = this.bg.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const c0 = hexRgb(p.sky0);
    const c1 = hexRgb(p.sky1);
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const bands = 18;
    for (let y = 0; y < H; y++) {
      const t = Math.min(1, Math.pow(y / GROUND, 1.25));
      const bt = t * bands;
      const b0 = Math.floor(bt);
      const frac = bt - b0;
      for (let x = 0; x < W; x++) {
        const th = (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        const band = Math.min(bands, b0 + (frac > th ? 1 : 0)) / bands;
        const i = (y * W + x) * 4;
        d[i] = c0[0] + (c1[0] - c0[0]) * band;
        d[i + 1] = c0[1] + (c1[1] - c0[1]) * band;
        d[i + 2] = c0[2] + (c1[2] - c0[2]) * band;
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // stars
    if (p.stars > 0.02) {
      for (let i = 0; i < 220; i++) {
        const x = Math.floor(hash(i, 1, 3) * W);
        const y = Math.floor(hash(i, 2, 3) * 190);
        const a = p.stars * (0.3 + hash(i, 3, 3) * 0.7);
        g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        g.fillRect(x, y, 1, 1);
      }
    }
    // far mountains
    g.fillStyle = p.far;
    for (let x = 0; x < W; x++) {
      const h = 175 + vnoise(x / 60, 0, 21) * 55 + vnoise(x / 18, 0, 22) * 12;
      g.fillRect(x, Math.floor(h), 1, GROUND - Math.floor(h));
    }
    // snowcaps on far mountains (fade with thaw)
    g.fillStyle = `rgba(255,255,255,${(0.25 * (1 - thaw / 10)).toFixed(3)})`;
    for (let x = 0; x < W; x++) {
      const h = 175 + vnoise(x / 60, 0, 21) * 55 + vnoise(x / 18, 0, 22) * 12;
      if (h < 200) g.fillRect(x, Math.floor(h), 1, 3);
    }
    // near hills
    g.fillStyle = p.near;
    const hillY = (this.hillY = []);
    for (let x = 0; x < W; x++) {
      const h = 248 + vnoise(x / 45, 5, 31) * 26;
      hillY.push(h);
      g.fillRect(x, Math.floor(h), 1, GROUND - Math.floor(h));
    }
    // burrow hill (right)
    g.fillStyle = shade(p.near, 0.08);
    for (let x = 540; x < W; x++) {
      const t = (x - 540) / 100;
      const h = 262 - Math.sin(Math.min(1, t) * 1.57) * 22;
      g.fillRect(x, Math.floor(h), 1, GROUND - Math.floor(h));
    }
    // pine trees on the hills
    for (let i = 0; i < 30; i++) {
      const x = Math.floor(hash(i, 9, 5) * 525);
      const base = Math.floor(hillY[x]) + 3;
      const ht = 11 + Math.floor(hash(i, 8, 5) * 13);
      g.fillStyle = shade(p.tree, -0.2);
      g.fillRect(x, base - 1, 1, 3);
      for (let k = 2; k < ht; k++) {
        const tier = (k - 2) % 5;
        const w = Math.max(0, Math.floor(((ht - k) * 0.42)) - (tier === 0 ? 1 : 0));
        g.fillStyle = p.tree;
        g.fillRect(x - w, base - k, w * 2 + 1, 1);
        if (tier === 4 && w > 0) {
          if (p.grassAmt > 0.3) {
            g.fillStyle = p.leaf;
            g.fillRect(x - w, base - k, w, 1);
          } else {
            g.fillStyle = `rgba(255,255,255,${(0.65 * (1 - thaw / 5)).toFixed(3)})`;
            g.fillRect(x - w, base - k, w * 2 + 1, 1);
          }
        }
      }
      g.fillStyle = p.tree;
      g.fillRect(x, base - ht, 1, 1);
    }
    g.fillStyle = p.fog;
    g.fillRect(0, 230, W, GROUND - 230);

    // foreground ground layer (y from GROUND to H)
    const f = this.fg.getContext('2d');
    const fh = H - GROUND;
    {
      const gi = f.createImageData(W, fh);
      const gd = gi.data;
      const base = hexRgb(p.dirt);
      const band = hexRgb(shade(p.dirt, -0.12));
      const light = hexRgb(shade(p.dirt, 0.18));
      const dark = hexRgb(p.dirt2);
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < W; x++) {
          const bnd = Math.floor((y + vnoise(x / 40, y / 30, 41) * 6) / 10) % 2 === 1;
          const sp = hash(x, y, 4);
          const col = sp > 0.985 ? light : sp < 0.012 ? dark : bnd ? band : base;
          const i = (y * W + x) * 4;
          gd[i] = col[0];
          gd[i + 1] = col[1];
          gd[i + 2] = col[2];
          gd[i + 3] = 255;
        }
      }
      f.putImageData(gi, 0, 0);
    }
    // stones
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(hash(i, 4, 9) * W);
      const y = 8 + Math.floor(hash(i, 5, 9) * (fh - 10));
      f.fillStyle = shade(p.dirt2, -0.2);
      f.fillRect(x, y, 3, 2);
      f.fillStyle = shade(p.dirt, 0.25);
      f.fillRect(x, y, 2, 1);
    }
    // snow / turf crust
    f.fillStyle = p.shade;
    f.fillRect(0, 0, W, 4);
    f.fillStyle = p.snow;
    f.fillRect(0, 0, W, 2);
    for (let x = 0; x < W; x++) {
      if (hash(x, 1, 13) > 0.7) {
        f.fillStyle = p.snow;
        f.fillRect(x, 2, 1, 1 + Math.floor(hash(x, 2, 13) * 2));
      }
    }
    this.grass = [];
    if (p.grassAmt > 0) {
      for (let x = 0; x < W; x++) {
        if (hash(x, 7, 2) < p.grassAmt * 0.45) this.grass.push({ x, h: 1 + Math.floor(hash(x, 8, 2) * 3) });
      }
    }
    this.flowers = [];
    if (p.flowerAmt > 0) {
      const cols = ['#ffd36a', '#f2b8d0', '#ffffff', '#b0a0ff'];
      for (let i = 0; i < 90 * p.flowerAmt; i++) {
        this.flowers.push({ x: Math.floor(hash(i, 3, 77) * W), c: cols[Math.floor(hash(i, 4, 77) * cols.length)] });
      }
    }
    this.heapTex = heapTexture(NCOLS * COL_W, HEAP_MAX_H + 2, p.cinder);
    this.buildGrassLayer();
    if (this.onPalette) this.onPalette(p);
  }

  // ------------------------------------------------------------ main draw
  render(S, alpha, dt) {
    const g = this.g;
    this.time += dt;
    if (S.thaw !== this.palThaw) this.buildLayers(S.thaw);
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / 2.5);

    let ox = 0;
    let oy = 0;
    if (this.shake > 0.05) {
      ox = Math.round((rnd() - 0.5) * this.shake * 2);
      oy = Math.round((rnd() - 0.5) * this.shake * 2);
      this.shake *= Math.pow(0.02, dt);
    } else this.shake = 0;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.setTransform(1, 0, 0, 1, ox, oy);

    // sky & hills (crossfade on palette change)
    if (this.fade < 1) {
      g.drawImage(this.bgOld, 0, 0);
      g.globalAlpha = this.fade;
      g.drawImage(this.bg, 0, 0);
      g.globalAlpha = 1;
    } else g.drawImage(this.bg, 0, 0);
    this.drawSkyFx(g, S);
    this.drawVillage(g, S);
    this.drawBurrows(g, S);
    this.drawSunspire(g, S);
    this.drawBuildings(g, S);
    this.drawLanterns(g, S);
    this.drawEmber(g, S);
    // ground
    if (this.fade < 1) {
      g.drawImage(this.fgOld, 0, GROUND);
      g.globalAlpha = this.fade;
      g.drawImage(this.fg, 0, GROUND);
      g.globalAlpha = 1;
    } else g.drawImage(this.fg, 0, GROUND);
    this.drawGrass(g);
    this.drawTunnel(g, S);
    this.drawHeap(g, S, dt);
    this.drawHoard(g, S);
    this.drawUnits(g, S, alpha, dt);
    this.drawProjectiles(g, S);
    this.drawSparks(g, S);
    this.drawHighlight(g, S);
    this.drawSunmote(g, S);
    this.drawFx(g, dt);
    this.drawPrecip(g, dt, S.valley && S.valley.id === 'blizzard');
    this.drawTexts(g, dt);
    this.drawDepositText(S, dt);
    this.drawFinale(g, S, dt);

    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.flash > 0.01) {
      g.fillStyle = `rgba(${this.flashColor},${(this.flash * 0.7).toFixed(3)})`;
      g.fillRect(0, 0, W, H);
      this.flash *= Math.pow(0.15, dt);
    }
    this.hitFlash *= Math.pow(0.002, dt);
    for (let c = 0; c < NCOLS; c++) this.lastHeights[c] = S.heights[c];
  }

  drawSkyFx(g, S) {
    const p = this.pal;
    const t = this.time;
    const ev = S.valley && S.valley.id;
    // Aurora Night lights the sky up whatever the season; a Warm Front tints it gold.
    const aurora = ev === 'aurora' ? Math.max(p.aurora, 0.9) : p.aurora;
    if (ev === 'warmfront') {
      g.fillStyle = 'rgba(255,170,90,0.06)';
      g.fillRect(0, 0, W, GROUND);
    }
    if (aurora > 0.02) {
      g.globalCompositeOperation = 'lighter';
      for (let band = 0; band < 2; band++) {
        g.fillStyle = band ? 'rgb(160,90,255)' : 'rgb(80,255,170)';
        for (let x = 0; x < W; x += 4) {
          const y = 40 + band * 26 + Math.sin(x / 70 + t * 0.25 + band) * 14 + Math.sin(x / 23 + t * 0.6) * 4;
          const a = aurora * (0.05 + 0.05 * Math.sin(x / 40 + t * 0.8 + band * 2));
          if (a <= 0.002) continue;
          g.globalAlpha = a;
          g.fillRect(x, Math.floor(y), 4, 18);
        }
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    if (p.stars > 0.05) {
      for (let i = 0; i < 12; i++) {
        const tw = Math.sin(t * 2 + i * 7.1);
        if (tw < 0.6) continue;
        const x = Math.floor(hash(i, 1, 99) * W);
        const y = Math.floor(hash(i, 2, 99) * 170);
        g.fillStyle = `rgba(255,255,255,${(p.stars * (tw - 0.6) * 2.5).toFixed(3)})`;
        g.fillRect(x - 1, y, 3, 1);
        g.fillRect(x, y - 1, 1, 3);
      }
    }
    if (S.ended && (!this.finale || this.finale.t > 7)) {
      // the rekindled sun
      const pulse = 1 + Math.sin(t * 1.5) * 0.05;
      const gr = g.createRadialGradient(320, 58, 4, 320, 58, 70 * pulse);
      gr.addColorStop(0, 'rgba(255,250,210,0.95)');
      gr.addColorStop(0.25, 'rgba(255,210,120,0.55)');
      gr.addColorStop(1, 'rgba(255,170,90,0)');
      g.fillStyle = gr;
      g.fillRect(240, 0, 160, 140);
      g.fillStyle = '#fff6d8';
      circle(g, 320, 58, 14);
    }
  }

  // ------------------------------------------------------------ the valley grows with you
  // Everything here follows the current state, so a Rekindle resets it and it grows back.
  // Kept small and faded toward the fog so it reads as background, not clutter.

  // Huts on the far hills: more appear as the Burrows grow; windows glow at night.
  drawVillage(g, S) {
    const tiers = [[10, 2], [25, 4], [50, 7], [100, 11], [150, 15]];
    let huts = 0;
    for (const [b, n] of tiers) if (S.burrows >= b) huts = n;
    if (!huts || !this.hillY) return;
    const p = this.pal;
    const wall = mixHex(shade(p.near, -0.25), p.far, 0.35);
    const roof = mixHex(p.thaw < 4 ? p.snow : '#4a2f24', p.far, 0.4);
    const night = 0.25 + 0.75 * p.stars;
    for (let i = 0; i < huts; i++) {
      const x = HUT_X[i];
      const base = Math.floor(this.hillY[x]) + 3;
      g.fillStyle = wall;
      g.fillRect(x - 2, base - 3, 5, 3);
      g.fillStyle = roof;
      g.fillRect(x - 3, base - 4, 7, 1);
      g.fillRect(x - 2, base - 5, 5, 1);
      g.fillRect(x - 1, base - 6, 3, 1);
      g.fillStyle = wall;
      g.fillRect(x + 2, base - 7, 1, 2); // chimney
      const flick = 0.85 + 0.15 * Math.sin(this.time * 3 + i * 1.7);
      g.fillStyle = `rgba(255,196,110,${(night * flick).toFixed(3)})`;
      g.fillRect(x - 1, base - 2, 1, 1);
      if (i % 3 === 0) g.fillRect(x + 1, base - 2, 1, 1);
      // a wisp of chimney smoke now and then
      const ph = (this.time * 0.6 + i * 0.37) % 1;
      if (ph < 0.7) {
        g.fillStyle = `rgba(210,210,225,${(0.35 * (1 - ph / 0.7)).toFixed(3)})`;
        g.fillRect(x + 2 + Math.round(Math.sin(ph * 6 + i) * 1), base - 9 - Math.floor(ph * 8), 1, 1);
      }
    }
  }

  // Lanterns along the path: one for every 8 upgrade levels bought this run (up to 12).
  drawLanterns(g, S) {
    let levels = 0;
    for (const b of Object.keys(S.b)) for (const k in S.b[b].up) if (k !== 'foreman') levels += S.b[b].up[k];
    const n = Math.min(LANTERN_X.length, Math.floor(levels / 8));
    for (let i = 0; i < n; i++) {
      const x = LANTERN_X[i];
      g.fillStyle = '#2a1e18';
      g.fillRect(x, GROUND - 7, 1, 7);
      g.fillRect(x - 1, GROUND - 8, 3, 1);
      const a = 0.75 + 0.25 * Math.sin(this.time * 4 + i * 2.3);
      g.fillStyle = `rgba(255,180,90,${(0.18 * a).toFixed(3)})`;
      g.fillRect(x - 2, GROUND - 11, 5, 4);
      g.fillStyle = `rgba(255,214,140,${a.toFixed(3)})`;
      g.fillRect(x, GROUND - 10, 1, 2);
    }
  }

  drawBurrows(g, S) {
    const n = Math.min(S.burrows, 150);
    for (let i = 0; i < n; i++) {
      // deterministic scatter over the burrow hill, filling from the top down
      const x = 546 + Math.floor(hash(i, 1, 61) * 90);
      const yTop = 262 - Math.sin(Math.min(1, (x - 540) / 100) * 1.57) * 22;
      const depth = Math.min(1, i / 150);
      const y = Math.floor(yTop + 3 + (hash(i, 2, 61) * 0.5 + depth * 0.5) * (GROUND - yTop - 8));
      g.fillStyle = shade(this.pal.near, -0.45);
      g.fillRect(x + 1, y, 2, 1);
      g.fillRect(x, y + 1, 4, 2);
      if (hash(i, 3, 61) > 0.55) {
        g.fillStyle = 'rgba(255,190,120,0.7)';
        g.fillRect(x + 1 + (i % 2), y + 2, 1, 1);
      }
    }
  }

  drawSunspire(g, S) {
    if (!S.ended) return;
    const built = this.finale ? Math.min(1, this.finale.t / 2) : 1;
    const h = Math.floor(150 * built);
    const x = 300;
    g.fillStyle = '#3b2f45';
    g.fillRect(x - 6, GROUND - h, 12, h);
    g.fillStyle = '#5a4868';
    g.fillRect(x - 6, GROUND - h, 3, h);
    for (let y = GROUND - h + 6; y < GROUND; y += 12) {
      g.fillStyle = '#ffcf6a';
      g.fillRect(x - 1, y, 2, 3);
    }
    g.fillStyle = '#ffcf6a';
    g.fillRect(x - 9, GROUND - h, 18, 3);
  }

  drawBuildings(g, S) {
    const p = this.pal;
    for (const id of Object.keys(BUILDINGS)) {
      if (id === 'hoard') continue;
      const B = S.b[id];
      const x = BUILDINGS[id].x;
      if (!B.built) continue;
      drawBuilding(g, id, x, p, this.time, S);
    }
  }

  drawEmber(g, S) {
    const st = getStats(S);
    const heat = S.heat / 100;
    const e = this.ember;
    const ex = EMBER_X - EMBER_R - 1;
    const ey = EMBER_Y - EMBER_R - 1;
    const lift = this.finale ? Math.min(1, Math.max(0, (this.finale.t - 2) / 5)) : 0;
    const yOff = -Math.floor(easeInOut(lift) * 230);
    // outer glow: dull orange when cold, a wide golden glow when hot
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.2);
    const glowA = Math.min(0.75, 0.14 + heat * 0.42 + this.hitFlash * 0.25 + pulse * 0.05);
    const gR = Math.round(255);
    const gG = Math.round(120 + heat * 90);
    const gB = Math.round(50 + heat * 70);
    const reach = EMBER_R * (2.2 + heat * 1.6);
    const gr = g.createRadialGradient(EMBER_X, EMBER_Y + yOff, EMBER_R * 0.6, EMBER_X, EMBER_Y + yOff, reach);
    gr.addColorStop(0, `rgba(${gR},${gG},${gB},${glowA.toFixed(3)})`);
    gr.addColorStop(1, `rgba(${gR},${gG - 30},${gB - 20},0)`);
    g.fillStyle = gr;
    g.fillRect(EMBER_X - reach, EMBER_Y + yOff - reach, reach * 2, reach * 2);
    this.drawFlames(g, heat, yOff);
    // crust
    const jx = this.hitFlash > 0.3 ? Math.round((rnd() - 0.5) * 2) : 0;
    g.drawImage(e.crust, ex + jx, ey + yOff);
    // cracks glow
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.min(1, 0.3 + heat * 0.7 + pulse * 0.1 + this.hitFlash * 0.6);
    g.drawImage(e.glow, ex + jx, ey + yOff);
    if (this.hitFlash > 0.02) {
      g.globalAlpha = Math.min(0.6, this.hitFlash * 0.6);
      g.drawImage(e.glow, ex + jx - 1, ey + yOff);
      g.drawImage(e.glow, ex + jx + 1, ey + yOff);
    }
    g.globalAlpha = 1;
    // thermal crack flashes
    for (let i = this.cracks.length - 1; i >= 0; i--) {
      const c = this.cracks[i];
      c.t += 1 / 60;
      if (c.t > 0.35) {
        this.cracks.splice(i, 1);
        continue;
      }
      g.fillStyle = `rgba(200,245,255,${(1 - c.t / 0.35).toFixed(3)})`;
      let x = c.x;
      let y = c.y;
      for (let k = 0; k < 14; k++) {
        x += -1.6 + hash(k, 1, c.seed | 0) * 1.2;
        y += (hash(k, 2, c.seed | 0) - 0.4) * 2.4;
        g.fillRect(Math.round(x), Math.round(y + yOff), 1, 1);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // frost from chill: an icy tint over the whole Ember, a frost cap and twinkles
    const chillF = st.maxChill > 0 ? Math.min(1, S.chill / st.maxChill) : 0;
    if (chillF > 0.02) {
      g.save();
      g.beginPath();
      g.arc(EMBER_X, EMBER_Y + yOff, EMBER_R, 0, TAU);
      g.clip();
      g.fillStyle = `rgba(150,210,255,${(chillF * 0.2).toFixed(3)})`;
      g.fillRect(EMBER_X - EMBER_R, EMBER_Y + yOff - EMBER_R, EMBER_R * 2, EMBER_R * 2);
      g.restore();
      const tw = Math.floor(chillF * 6);
      for (let i = 0; i < tw; i++) {
        const ph = this.time * 1.3 + i * 2.1;
        if (Math.sin(ph * 3) < 0.6) continue;
        const a = -Math.PI * (0.1 + 0.8 * hash(i, Math.floor(ph), 77));
        const rr = EMBER_R - 3 - hash(i, 3, 77) * 10;
        g.fillStyle = '#ffffff';
        g.fillRect(Math.round(EMBER_X + Math.cos(a) * rr), Math.round(EMBER_Y + yOff + Math.sin(a) * rr), 1, 1);
      }
    }
    // steam when it is hot and chilled at once
    if (chillF > 0.2 && heat > 0.4 && this.particles !== 'low' && rnd() < 0.12) {
      this.pushFx({ k: 'smoke', x: EMBER_X - 14 + rnd() * 28, y: EMBER_Y + yOff - EMBER_R + 2, vx: (rnd() - 0.5) * 6, vy: -14 - rnd() * 8, g: 0, life: 0, max: 1.4, color: '#e8f4ff' });
    }
    if (chillF > 0.02) {
      g.fillStyle = `rgba(200,235,255,${(0.25 + chillF * 0.6).toFixed(3)})`;
      const n = Math.floor(chillF * 70);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI * hash(i, 1, 51);
        const r = EMBER_R - 1 - hash(i, 2, 51) * 5;
        g.fillRect(Math.round(EMBER_X + Math.cos(a) * r), Math.round(EMBER_Y + yOff + Math.sin(a) * r), 1, 1);
      }
    }
  }

  // Flames along the top of the Ember: none when cold, small and orange when warm, tall with
  // white-hot cores at Heat 40+ (hot enough for snowballs to crack it).
  drawFlames(g, heat, yOff) {
    if (heat < 0.08 || this.finale) return;
    const hot = heat * 100 >= CRACK_MIN_HEAT;
    const n = Math.round(5 + heat * 13);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI * (0.16 + 0.68 * ((k + 0.5) / n));
      const bx = Math.round(EMBER_X + Math.cos(a) * (EMBER_R - 1));
      const by = Math.round(EMBER_Y + yOff + Math.sin(a) * (EMBER_R - 1));
      const fl = 0.55 + 0.45 * Math.sin(this.time * (8 + (k % 3)) + k * 1.9);
      const hgt = Math.max(1, Math.round((2 + heat * 12) * fl * (0.6 + 0.4 * Math.sin(k * 2.3 + 1))));
      for (let y = 0; y < hgt; y++) {
        const f = y / hgt;
        g.globalAlpha = 0.95 - f * 0.6;
        g.fillStyle = f < 0.3 ? (hot ? '#fff4c8' : '#ffcf6a') : f < 0.65 ? '#ff9a3a' : '#e8502a';
        const sway = Math.round(Math.sin(this.time * 5 + k + y * 0.4) * f * 1.5);
        g.fillRect(bx + sway, by - y - 1, hot && f < 0.4 ? 2 : 1, 1);
      }
    }
    g.globalAlpha = 1;
    if (this.particles !== 'low' && rnd() < heat * 0.25) {
      const a = -Math.PI * (0.2 + 0.6 * rnd());
      this.pushFx({ k: 'ember', x: EMBER_X + Math.cos(a) * EMBER_R, y: EMBER_Y + yOff + Math.sin(a) * EMBER_R - 4, vx: (rnd() - 0.5) * 8, vy: -20 - rnd() * 25, g: -4, life: 0, max: 0.9 + rnd() * 0.8, color: hot ? '#fff1b8' : '#ffb35a' });
    }
  }

  drawGrass(g) {
    if (this.grassLayer) g.drawImage(this.grassLayer, 0, GROUND - 6);
  }

  buildGrassLayer() {
    const p = this.pal;
    if (!this.grass.length && !this.flowers.length) {
      this.grassLayer = null;
      return;
    }
    const c = makeCanvas(W, 7);
    const g = c.getContext('2d');
    const y0 = 6; // layer row that sits on the ground line
    g.fillStyle = p.grass;
    for (const b of this.grass) {
      if (b.x >= HEAP_X0 && b.x < HEAP_X0 + NCOLS * COL_W) continue;
      g.fillRect(b.x, y0 - b.h, 1, b.h);
    }
    for (const f of this.flowers) {
      if (f.x >= HEAP_X0 - 2 && f.x < HEAP_X0 + NCOLS * COL_W + 2) continue;
      g.fillStyle = p.grass;
      g.fillRect(f.x, y0 - 2, 1, 2);
      g.fillStyle = f.c;
      g.fillRect(f.x - 1, y0 - 3, 3, 1);
      g.fillRect(f.x, y0 - 4, 1, 1);
    }
    this.grassLayer = c;
  }

  drawTunnel(g, S) {
    if (!S.b.dig.built) return;
    const y = GROUND + 9;
    g.fillStyle = 'rgba(10,6,12,0.55)';
    g.fillRect(HEAP_X0, y - 3, HOARD_X - HEAP_X0 + 4, 7);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(HEAP_X0, y + 4, HOARD_X - HEAP_X0 + 4, 1);
    g.fillStyle = this.pal.cinder;
    for (const pk of S.packets) {
      g.fillRect(Math.round(pk.x) - 1, y, 3, 2);
      g.fillStyle = '#fff4c0';
      g.fillRect(Math.round(pk.x), y, 1, 1);
      g.fillStyle = this.pal.cinder;
    }
  }

  drawHeap(g, S, dt) {
    const tex = this.heapTex;
    const th = tex.height;
    const t = this.time;
    // sinking heap (thaw / rekindle)
    if (this.sink) {
      this.sink.t += dt;
      const k = 1 - this.sink.t / 1.6;
      if (k <= 0) this.sink = null;
      else {
        g.globalAlpha = Math.max(0, k);
        for (let c = 0; c < NCOLS; c++) {
          const h = Math.round(this.sink.h[c] * k);
          if (h <= 0) continue;
          g.drawImage(tex, c * COL_W, th - h, COL_W, h, HEAP_X0 + c * COL_W, GROUND - h + Math.round((1 - k) * 6), COL_W, h);
        }
        g.globalAlpha = 1;
      }
    }
    const top = shade(this.pal.cinder, 0.45);
    for (let c = 0; c < NCOLS; c++) {
      const h = Math.round(S.heights[c]);
      if (h <= 0) {
        if (S.heap[c] > 0.01) {
          g.fillStyle = this.pal.cinder;
          g.fillRect(HEAP_X0 + c * COL_W + 1, GROUND - 1, 2, 1);
        }
        continue;
      }
      const x = HEAP_X0 + c * COL_W;
      g.drawImage(tex, c * COL_W, th - h, COL_W, h, x, GROUND - h, COL_W, h);
      g.fillStyle = top;
      g.fillRect(x, GROUND - h, COL_W, 1);
      // twinkling embers
      const tw = hash(c, Math.floor(t * 3 + c), 7);
      if (tw > 0.8) {
        g.fillStyle = '#fff4c8';
        g.fillRect(x + Math.floor(tw * 10) % COL_W, GROUND - h + Math.floor(hash(c, 3, Math.floor(t * 3)) * h), 1, 1);
      }
    }
    // heat shimmer above a big heap
    const fill = S.heapTotal / Math.max(1, getStats(S).heapCap);
    if (fill > 0.5 && this.particles !== 'low' && rnd() < fill * 0.5) {
      const c = Math.floor(rnd() * NCOLS);
      const h = S.heights[c];
      if (h > 2) this.pushFx({ k: 'ember', x: HEAP_X0 + c * COL_W + 2, y: GROUND - h, vx: (rnd() - 0.5) * 4, vy: -8 - rnd() * 10, g: 0, life: 0, max: 1 + rnd(), color: this.pal.cinder });
    }
  }

  drawHoard(g, S) {
    const x = HOARD_X;
    const fillH = Math.min(9, Math.max(1, Math.log10(S.cinders + 1) * 1.1));
    const pit = S.b.hoard.up.pit || 0;
    const polish = S.b.hoard.up.polish || 0;
    // Deeper Pit: extra crates stack up beside the Hoard (one per 4 levels, up to 3)
    for (let k = 0; k < Math.min(3, Math.floor(pit / 4)); k++) {
      const cx = x + 14 + (k % 2) * 7;
      const cy = GROUND - 5 - (k >= 2 ? 5 : 0);
      g.fillStyle = '#5a3a22';
      g.fillRect(cx, cy, 6, 5);
      g.fillStyle = '#7a5230';
      g.fillRect(cx, cy, 6, 1);
    }
    // pile
    g.fillStyle = this.pal.cinder;
    const ph = Math.round(fillH);
    for (let i = 0; i < 20; i++) {
      const hh = Math.max(0, ph - Math.abs(i - 10) * 0.6);
      g.fillRect(x - 10 + i, GROUND - 6 - Math.round(hh), 1, Math.round(hh));
    }
    g.fillStyle = '#fff1b8';
    if (Math.sin(this.time * 5) > 0.3) g.fillRect(x - 2, GROUND - 6 - ph, 1, 1);
    // Polish: the pile glints more
    for (let k = 0; k < polish; k++) {
      if (Math.sin(this.time * (3 + k) + k * 2.1) > 0.6) g.fillRect(x - 6 + k * 5, GROUND - 6 - Math.max(1, ph - 2), 1, 1);
    }
    // crate
    g.fillStyle = '#5a3a22';
    g.fillRect(x - 12, GROUND - 7, 24, 7);
    g.fillStyle = '#7a5230';
    g.fillRect(x - 12, GROUND - 7, 24, 2);
    g.fillRect(x - 12, GROUND - 3, 24, 1);
    g.fillStyle = '#3a2414';
    g.fillRect(x - 12, GROUND - 7, 1, 7);
    g.fillRect(x + 11, GROUND - 7, 1, 7);
    g.fillRect(x - 1, GROUND - 7, 1, 7);
    // the Hearth: a small campfire left of the Hoard that grows with the Hearth items owned
    const coals = Object.keys(S.hearth).length;
    if (coals > 0) {
      const fx = x - 20;
      g.fillStyle = '#3a2414';
      g.fillRect(fx - 3, GROUND - 1, 7, 1);
      g.fillRect(fx - 2, GROUND - 2, 5, 1);
      const hgt = 2 + Math.min(5, coals);
      for (let k = 0; k < 3; k++) {
        const fl = 0.6 + 0.4 * Math.sin(this.time * (9 + k) + k * 2);
        const hh = Math.max(1, Math.round(hgt * fl * (k === 1 ? 1 : 0.7)));
        g.fillStyle = k === 1 ? '#ffcf6a' : '#ff8a3a';
        g.fillRect(fx - 1 + k, GROUND - 2 - hh, 1, hh);
      }
      g.fillStyle = `rgba(255,150,70,${(0.12 + coals * 0.015).toFixed(3)})`;
      g.fillRect(fx - 6, GROUND - 12, 13, 11);
    }
  }

  drawUnits(g, S, alpha, dt) {
    const lowFx = this.particles === 'low';
    // Kinship look: a matching scarf at the first milestone, a little crown at the second.
    const tier = this.kinTier || (this.kinTier = {});
    for (const b in S.b) {
      const ms = BUILDINGS[b].kinship || [];
      tier[b] = ms[1] && kin(S, ms[1].id) ? 2 : ms[0] && kin(S, ms[0].id) ? 1 : 0;
    }
    for (const u of S.units) {
      const x = Math.round(u.px + (u.x - u.px) * alpha);
      const y = Math.round(u.py + (u.y - u.py) * alpha);
      switch (u.type) {
        case 'bonk': {
          let fr = 'stand';
          if (u.s === 'wind') fr = 'squash';
          else if (u.s === 'leap' || u.s === 'air') fr = 'stretch';
          else if (u.s === 'walk' && Math.abs(u.x - u.tx) > 0.5) fr = Math.floor(u.walk / 3) % 2 ? 'walkB' : 'stand';
          this.blit(g, nubSprite('bonk', fr, u.face, tier.bonk), x, y);
          break;
        }
        case 'haul': {
          const moving = u.s === 'go' || u.s === 'back';
          const fr = moving ? (Math.floor(u.walk / 3) % 2 ? 'walkB' : 'stand') : u.s === 'scoop' ? 'squash' : 'stand';
          const spr = nubSprite('haul', fr, u.face, tier.haul);
          this.blit(g, spr, x, y);
          if (u.carry > 0) {
            g.fillStyle = this.pal.cinder;
            g.fillRect(x - 2, y - spr.height - 2, 4, 2);
            g.fillStyle = '#fff1b8';
            g.fillRect(x - 1, y - spr.height - 3, 1, 1);
          }
          break;
        }
        case 'sling': {
          const fr = u.anim > 0 ? 'act' : 'stand';
          this.blit(g, nubSprite('sling', fr, -1, tier.sling), x, y);
          break;
        }
        case 'bellows': {
          const ph = Math.sin(this.time * 6 + u.ph);
          const fr = ph > 0.3 ? 'squash' : 'stand';
          this.blit(g, nubSprite('bellows', fr, 1, tier.bellows), x, y);
          // bellows prop
          const open = ph > 0.3 ? 1 : 3;
          g.fillStyle = '#7a4a26';
          g.fillRect(x + 4, y - 4, 4, open);
          g.fillStyle = '#4a2a16';
          g.fillRect(x + 8, y - 3, 2, 1);
          if (!lowFx && ph > 0.95 && rnd() < 0.25) {
            this.pushFx({ k: 'dot', x: x + 10, y: y - 3, vx: 30, vy: -4, g: 0, life: 0, max: 0.4, color: 'rgba(255,255,255,0.6)' });
          }
          break;
        }
        case 'kite': {
          const kx = x + 2;
          const ky = y - 16 + Math.round(Math.sin(this.time * 3 + u.ph) * 2);
          g.fillStyle = 'rgba(255,255,255,0.45)';
          lineDot(g, x, y - 5, kx, ky + 3);
          g.fillStyle = NUB_COLORS.accent.kite;
          g.fillRect(kx - 1, ky - 3, 3, 1);
          g.fillRect(kx - 2, ky - 2, 5, 2);
          g.fillRect(kx - 1, ky, 3, 1);
          g.fillRect(kx, ky + 1, 1, 2);
          g.fillStyle = '#e0533d';
          g.fillRect(kx, ky - 2, 1, 2);
          this.blit(g, nubSprite('kite', 'stretch', u.face, tier.kite), x, y);
          if (u.carry > 0) {
            g.fillStyle = this.pal.cinder;
            g.fillRect(x - 2, y, 5, 2);
          }
          break;
        }
        case 'dig': {
          const fr = u.digging && Math.sin(this.time * 10 + u.ph) > 0 ? 'squash' : 'stand';
          this.blit(g, nubSprite('dig', fr, u.face, tier.dig), x, y + 4);
          if (u.digging && !lowFx && rnd() < 0.08) this.puff(x, GROUND - surfaceHeight(S, x), 1, this.pal.dirt, 25);
          break;
        }
        case 'boulder': {
          const moving = u.s === 'walk' && Math.abs(u.x - u.tx) > 0.5;
          const fr = u.s === 'push' ? (Math.floor(u.walk / 3) % 2 ? 'walkB' : 'squash') : moving ? (Math.floor(u.walk / 3) % 2 ? 'walkB' : 'stand') : 'stand';
          this.blit(g, nubSprite('boulder', fr, u.s === 'push' ? -1 : u.face, tier.boulder), x, y);
          if (u.s === 'push' && u.br > 0) {
            const bx = x - u.br - 3;
            const by = Math.round(surfaceY(S, bx) - u.br);
            g.fillStyle = '#a9bfd8';
            circle(g, bx, by, u.br);
            g.fillStyle = '#eef6ff';
            circle(g, bx - 1, by - 1, Math.max(1, u.br - 1.5));
            g.fillStyle = '#ffffff';
            g.fillRect(bx - Math.floor(u.br / 2), by - Math.floor(u.br / 2), 2, 1);
          }
          break;
        }
        case 'wisp': {
          let tr = this.trails.get(u.id);
          if (!tr) {
            tr = [];
            this.trails.set(u.id, tr);
          }
          tr.push(x, y);
          if (tr.length > 12) tr.splice(0, 2);
          g.fillStyle = '#a0f5ff';
          for (let i = 0; i < tr.length; i += 2) {
            g.globalAlpha = (i / tr.length) * 0.5;
            g.fillRect(tr[i], tr[i + 1], 1, 1);
          }
          const glow = u.anim > 0 ? 0.9 : 0.5 + Math.sin(this.time * 4 + u.ph) * 0.2;
          g.globalAlpha = glow * 0.35;
          g.fillRect(x - 2, y - 2, 5, 5);
          g.globalAlpha = 1;
          g.fillStyle = '#dffcff';
          g.fillRect(x - 1, y - 1, 2, 2);
          break;
        }
      }
    }
    if (this.trails.size > 400) this.trails.clear();
  }

  blit(g, spr, x, y) {
    g.drawImage(spr, x - (spr.width >> 1), y - spr.height + 2);
  }

  drawProjectiles(g, S) {
    for (const b of S.balls) {
      const x = b.x0 + b.vx * b.t;
      const y = b.y0 + b.vy * b.t + 0.5 * GRAVITY * b.t * b.t;
      g.fillStyle = '#9fb8d4';
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
    }
  }

  drawSparks(g, S) {
    const p = { x: 0, y: 0 };
    const q = { x: 0, y: 0 };
    const col = this.pal.cinder;
    const dim = shade(col, -0.35);
    const n = S.sparks.length;
    const step = this.particles === 'low' && n > 200 ? 2 : 1;
    for (let i = 0; i < n; i += step) {
      const sp = S.sparks[i];
      sparkPos(sp, p);
      const t0 = sp.t;
      sp.t = Math.max(0, t0 - 0.03);
      sparkPos(sp, q);
      sp.t = t0;
      g.fillStyle = dim;
      g.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      g.fillStyle = sp.amt > 50 ? '#fff4c0' : col;
      g.fillRect(Math.round(p.x), Math.round(p.y), sp.amt > 200 ? 2 : 1, sp.amt > 200 ? 2 : 1);
    }
  }

  drawSunmote(g, S) {
    const pos = sunmotePos(S);
    if (!pos) return;
    const t = this.time;
    const x = Math.round(pos.x);
    const y = Math.round(pos.y);
    const life = S.sunmote.active.t;
    const blink = life > 9 && Math.sin(t * 20) > 0 ? 0.4 : 1;
    const gr = g.createRadialGradient(x, y, 1, x, y, 16);
    gr.addColorStop(0, `rgba(255,230,120,${(0.7 * blink).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(255,200,80,0)');
    g.fillStyle = gr;
    g.fillRect(x - 16, y - 16, 32, 32);
    g.fillStyle = `rgba(255,248,200,${blink})`;
    g.fillRect(x - 1, y - 2, 3, 5);
    g.fillRect(x - 2, y - 1, 5, 3);
    const r = 5 + Math.sin(t * 6) * 1.5;
    g.fillStyle = `rgba(255,230,140,${(0.8 * blink).toFixed(3)})`;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + t;
      g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1);
    }
  }

  drawFx(g, dt) {
    const arr = this.fx;
    let w = 0;
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i];
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = 1 - p.life / p.max;
      if (p.k === 'dot' || p.k === 'ember') {
        g.globalAlpha = p.k === 'ember' ? a * 0.8 : a;
        g.fillStyle = p.color;
        g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      } else if (p.k === 'smoke') {
        g.globalAlpha = a * 0.5;
        g.fillStyle = p.color;
        const s = 2 + Math.floor((p.life / p.max) * 4);
        g.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      } else if (p.k === 'ring') {
        g.globalAlpha = a;
        g.fillStyle = p.color;
        const r = p.r * (0.3 + 0.7 * (p.life / p.max));
        for (let k = 0; k < 16; k++) {
          const ang = (k / 16) * TAU;
          g.fillRect(Math.round(p.x + Math.cos(ang) * r), Math.round(p.y + Math.sin(ang) * r), 1, 1);
        }
      } else if (p.k === 'line') {
        g.globalAlpha = a;
        g.fillStyle = p.color;
        lineDot(g, p.x, p.y, p.x2, p.y2);
      }
      arr[w++] = p;
    }
    arr.length = w;
    g.globalAlpha = 1;
  }

  drawPrecip(g, dt, blizzard = false) {
    const p = this.pal;
    const n = this.particles === 'low' ? 50 : this.precip.length;
    const t = this.time;
    for (let i = 0; i < n; i++) {
      const f = this.precip[i];
      if (p.precip === 'snow' || blizzard) {
        // a Blizzard drives the snow sideways, fast, in any season
        f.y += (blizzard ? 45 + f.s * 40 : 10 + f.s * 12) * dt;
        f.x += blizzard ? -(70 + f.s * 50) * dt : Math.sin(t * 0.8 + f.ph) * 6 * dt - 3 * dt;
        g.fillStyle = `rgba(255,255,255,${(0.35 + f.s * 0.5).toFixed(3)})`;
        g.fillRect(Math.round(f.x), Math.round(f.y), f.s > 0.8 ? 2 : 1, f.s > 0.8 ? 2 : 1);
      } else if (p.precip === 'rain') {
        if (i % 2) continue;
        f.y += (140 + f.s * 60) * dt;
        f.x -= 20 * dt;
        g.fillStyle = 'rgba(190,210,255,0.35)';
        g.fillRect(Math.round(f.x), Math.round(f.y), 1, 3);
      } else {
        if (i % 3) continue;
        f.y += (8 + f.s * 8) * dt;
        f.x += (Math.sin(t * 1.4 + f.ph) * 14 + 6) * dt;
        g.fillStyle = f.s > 0.5 ? 'rgba(255,190,215,0.85)' : 'rgba(255,255,255,0.8)';
        g.fillRect(Math.round(f.x), Math.round(f.y), 2, 1);
      }
      if (f.y > GROUND || f.x < -4 || f.x > W + 4) Object.assign(f, this.newPrecip(false), { x: rnd() * (W + 40) });
    }
  }

  drawTexts(g, dt) {
    let w = 0;
    for (const tx of this.texts) {
      tx.life += dt;
      if (tx.life >= tx.max) continue;
      const y = tx.y - tx.life * 14;
      g.globalAlpha = Math.min(1, (1 - tx.life / tx.max) * 2);
      drawPixelText(g, tx.str, tx.x, y, tx.color, TEXT_SCALE);
      this.texts[w++] = tx;
    }
    this.texts.length = w;
    g.globalAlpha = 1;
  }

  drawDepositText(S, dt) {
    this.depT += dt;
    if (this.depT >= 0.8 && this.depAcc > 0) {
      this.text(HOARD_X, GROUND - 22, `+${fmt(this.depAcc)}`, this.pal.cinder);
      this.depAcc = 0;
      this.depT = 0;
    }
  }

  drawFinale(g, S, dt) {
    if (!this.finale) return;
    const f = this.finale;
    f.t += dt;
    const k = Math.min(1, Math.max(0, (f.t - 4) / 4));
    if (k > 0 && f.t < 10) {
      g.fillStyle = `rgba(255,230,180,${(Math.sin(k * Math.PI) * 0.6).toFixed(3)})`;
      g.fillRect(0, 0, W, H);
    }
    if (f.t > 12) this.finale = null;
  }
}

// ------------------------------------------------------------------ helpers
function hexRgb(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function circle(g, cx, cy, r) {
  const rr = r * r;
  for (let y = -Math.ceil(r); y <= Math.ceil(r); y++) {
    const w = Math.floor(Math.sqrt(Math.max(0, rr - y * y)));
    if (w <= 0 && y * y > rr) continue;
    g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
  }
}

function lineDot(g, x1, y1, x2, y2) {
  const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    g.fillRect(Math.round(x1 + (x2 - x1) * t), Math.round(y1 + (y2 - y1) * t), 1, 1);
  }
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function surfaceHeight(S, x) {
  return GROUND - surfaceY(S, x);
}

// Simple procedural buildings (rects), drawn on the ground line.
function drawBuilding(g, id, x, p, t, S) {
  const y = GROUND;
  const L = (u) => S.b[id].up[u] || 0;
  const wood = '#5d3d27';
  const woodL = '#7d5636';
  const roof = shade(p.snow, -0.05);
  const stone = '#5a5868';
  const stoneL = '#77758a';
  switch (id) {
    case 'haul':
      g.fillStyle = wood;
      g.fillRect(x - 10, y - 12, 20, 12);
      g.fillStyle = woodL;
      g.fillRect(x - 10, y - 12, 20, 2);
      g.fillStyle = roof;
      for (let i = 0; i < 7; i++) g.fillRect(x - 12 + i, y - 13 - i, 24 - i * 2, 1);
      g.fillStyle = '#1a1014';
      g.fillRect(x - 3, y - 7, 6, 7);
      g.fillStyle = NUB_COLORS.accent.haul;
      g.fillRect(x + 5, y - 9, 4, 3);
      // Bigger Baskets: baskets stacked by the door; Sleds: a sled parked outside
      for (let k = 0; k < Math.min(3, Math.floor(L('baskets') / 3)); k++) {
        g.fillStyle = k % 2 ? '#a8763c' : NUB_COLORS.accent.haul;
        g.fillRect(x - 16 + (k % 2) * 4, y - 3 - Math.floor(k / 2) * 3, 3, 3);
      }
      if (L('sleds')) {
        g.fillStyle = woodL;
        g.fillRect(x + 12, y - 3, 7, 2);
        g.fillStyle = '#cfd6e6';
        g.fillRect(x + 11, y - 1, 9, 1);
      }
      break;
    case 'bonk':
      g.fillStyle = stone;
      g.fillRect(x - 11, y - 13, 22, 13);
      g.fillStyle = stoneL;
      for (let i = 0; i < 4; i++) g.fillRect(x - 11 + i * 6, y - 13 + (i % 2) * 5, 4, 2);
      g.fillStyle = '#1a1014';
      g.fillRect(x - 4, y - 8, 8, 8);
      g.fillStyle = '#3a3040';
      g.fillRect(x + 9, y - 26, 1, 14);
      g.fillStyle = NUB_COLORS.accent.bonk;
      g.fillRect(x + 10, y - 26 + (Math.sin(t * 3) > 0 ? 0 : 1), 6, 4);
      // Harder Heads: a second banner, then a third
      for (let k = 1; k <= Math.min(2, Math.floor(L('heads') / 4)); k++) {
        const bx = x - 9 - (k - 1) * 4;
        g.fillStyle = '#3a3040';
        g.fillRect(bx, y - 22 - k * 2, 1, 10 + k * 2);
        g.fillStyle = k === 1 ? '#c04434' : '#ffcf6a';
        g.fillRect(bx - 4, y - 22 - k * 2 + (Math.sin(t * 3 + k) > 0 ? 0 : 1), 4, 3);
      }
      break;
    case 'sling':
      g.fillStyle = wood;
      for (let i = 0; i < 4; i++) g.fillRect(x - 10 + i * 6, y - 8, 2, 8);
      g.fillRect(x - 10, y - 6, 22, 1);
      g.fillStyle = '#eef6ff';
      circle(g, x + 2, y - 3, 2);
      circle(g, x - 3, y - 2, 2);
      circle(g, x, y - 6, 2);
      // Packed Snow: the snowball pile grows into a pyramid beside the yard
      {
        const balls = Math.min(6, Math.floor(L('packed') / 2));
        const spots = [[16, -2], [20, -2], [24, -2], [18, -5], [22, -5], [20, -8]];
        for (let k = 0; k < balls; k++) circle(g, x + spots[k][0], y + spots[k][1], 2);
      }
      break;
    case 'bellows': {
      g.fillStyle = stone;
      g.fillRect(x - 12, y - 16, 22, 16);
      g.fillStyle = '#2a1a1a';
      g.fillRect(x - 6, y - 9, 8, 6);
      const glow = 0.4 + Math.sin(t * 5) * 0.2 + (S.heat / 100) * 0.4;
      g.fillStyle = `rgba(255,140,50,${glow.toFixed(3)})`;
      g.fillRect(x - 5, y - 8, 6, 4);
      g.fillStyle = stoneL;
      // Big Lungs: the chimney grows taller and smokes more
      const lungs = L('lungs');
      const chim = 9 + Math.min(6, lungs);
      g.fillRect(x + 4, y - 15 - chim, 4, chim);
      for (let k = 0; k <= Math.min(3, Math.floor(lungs / 2)); k++) {
        const ph = (t * 0.8 + k * 0.29) % 1;
        g.fillStyle = `rgba(200,200,210,${(0.45 * (1 - ph)).toFixed(3)})`;
        g.fillRect(x + 5 + Math.round(Math.sin(ph * 5 + k) * 2), y - 17 - chim - Math.floor(ph * 12), 2, 2);
      }
      break;
    }
    case 'kite':
      g.fillStyle = wood;
      g.fillRect(x - 1, y - 34, 3, 34);
      g.fillRect(x - 8, y - 30, 16, 2);
      g.fillRect(x - 6, y - 18, 12, 2);
      g.fillStyle = NUB_COLORS.accent.kite;
      g.fillRect(x - 8, y - 33, 3, 3);
      g.fillStyle = '#4fa3e0';
      g.fillRect(x + 5, y - 33, 3, 3);
      // Tailwind: practice kites flying on strings above the roost
      for (let k = 0; k < Math.min(3, L('tail')); k++) {
        const kx = x - 10 + k * 10;
        const ky = y - 48 - (k % 2) * 6 + Math.round(Math.sin(t * 2 + k * 1.3) * 2);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        for (let s = 0; s < 6; s++) g.fillRect(Math.round(x + (kx - x) * (s / 6)), Math.round(y - 34 + (ky + 3 - (y - 34)) * (s / 6)), 1, 1);
        g.fillStyle = k === 1 ? '#4fa3e0' : NUB_COLORS.accent.kite;
        g.fillRect(kx - 1, ky - 1, 3, 1);
        g.fillRect(kx - 2, ky, 5, 2);
        g.fillRect(kx - 1, ky + 2, 3, 1);
      }
      break;
    case 'dig':
      g.fillStyle = p.dirt;
      for (let i = 0; i < 6; i++) g.fillRect(x - 9 + i, y - 1 - i, 18 - i * 2, 1);
      g.fillStyle = '#120a0a';
      g.fillRect(x - 3, y - 4, 6, 4);
      g.fillStyle = NUB_COLORS.accent.dig;
      g.fillRect(x + 5, y - 7, 1, 4);
      g.fillRect(x + 4, y - 8, 3, 1);
      // Sharp Claws: lanterns at the tunnel mouth (then a second); Twin Tunnels: a second mouth
      for (let k = 0; k < Math.min(2, Math.floor(L('claws') / 3)); k++) {
        const lx = x - 6 + k * 12;
        g.fillStyle = '#2a1e18';
        g.fillRect(lx, y - 7, 1, 4);
        g.fillStyle = `rgba(255,214,140,${(0.75 + 0.25 * Math.sin(t * 4 + k)).toFixed(3)})`;
        g.fillRect(lx, y - 8, 1, 1);
      }
      if (L('twin')) {
        g.fillStyle = p.dirt;
        for (let i = 0; i < 4; i++) g.fillRect(x + 12 + i, y - 1 - i, 10 - i * 2, 1);
        g.fillStyle = '#120a0a';
        g.fillRect(x + 15, y - 3, 4, 3);
      }
      break;
    case 'boulder':
      g.fillStyle = p.shade;
      for (let i = 0; i < 9; i++) g.fillRect(x - 12 + i, y - 1 - i, 24 - i * 2, 1);
      g.fillStyle = '#eef6ff';
      circle(g, x - 3, y - 11, 3);
      circle(g, x + 3, y - 10, 2);
      // Heavier Snow: a great snowball waits on the hill, growing with the upgrade
      if (L('heavy') >= 2) {
        const rr = Math.min(7, 3 + Math.floor(L('heavy') / 3));
        g.fillStyle = '#a9bfd8';
        circle(g, x + 9, y - rr - 1, rr);
        g.fillStyle = '#eef6ff';
        circle(g, x + 8, y - rr - 2, Math.max(1, rr - 1.5));
      }
      break;
    case 'wisp':
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        const sx = Math.round(x + Math.cos(a) * 9);
        const sy = y - 1 + Math.round(Math.sin(a) * 2);
        g.fillStyle = stone;
        g.fillRect(sx - 1, sy - 7, 3, 7);
        // Bright Wisps: more of the standing stones light up, and brighter
        const lit = i < 1 + Math.min(4, L('bright'));
        const glow = lit ? 0.55 + 0.35 * Math.sin(t * 2 + i) : 0.15;
        g.fillStyle = `rgba(160,245,255,${glow.toFixed(3)})`;
        g.fillRect(sx, sy - 6, 1, lit && L('bright') >= 5 ? 4 : 2);
      }
      break;
    default:
      break;
  }
}

export { MAX_THAW };
