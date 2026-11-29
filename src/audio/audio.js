// Synthesised audio (no asset files). The AudioContext is only created after the first
// user gesture, per browser autoplay policy.
export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.6;
    this.sfxOn = true;
    this.musicOn = true;
    this.musicVol = 1;
    this.sfxVol = 1;
    this.held = {}; // reasons to keep the AudioContext suspended (tab hidden, paused)
    this.thaw = 0;
    this.budget = 0; // sfx rate limiting
    this.last = {};
    this.nextNote = 0;
    this.step = 0;
  }

  setOptions(s) {
    this.volume = s.volume;
    this.sfxOn = s.sfx;
    this.musicOn = s.music;
    this.musicVol = s.musicVol ?? 1;
    this.sfxVol = s.sfxVol ?? 1;
    if (this.master) this.master.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.05);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicOn ? 0.5 * this.musicVol : 0, this.ctx.currentTime, 0.2);
    if (this.sfx) this.sfx.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.05);
    if (this.windGain) this.windGain.gain.setTargetAtTime(this.sfxOn ? 0.05 * this.sfxVol : 0, this.ctx.currentTime, 0.3);
  }

  /** Keep audio silent for a reason (e.g. 'hidden' tab, 'paused' by another tab) until released. */
  hold(reason, on) {
    if (on) this.held[reason] = true;
    else delete this.held[reason];
    if (!this.ctx) return;
    if (Object.keys(this.held).length) this.ctx.suspend?.();
    else if (this.ctx.state === 'suspended') this.ctx.resume?.();
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !Object.keys(this.held).length) this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume * 0.5;
    this.master.connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.gain.value = 1;
    this.sfx.connect(this.master);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.5 : 0;
    // soft echo for the music
    const delay = c.createDelay(1);
    delay.delayTime.value = 0.36;
    const fb = c.createGain();
    fb.gain.value = 0.32;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    this.musicBus.connect(this.master);
    this.musicBus.connect(delay);
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    lp.connect(this.master);
    this.noiseBuf = this.makeNoise(1.5);
    this.startWind();
    this.setOptions({ volume: this.volume, sfx: this.sfxOn, music: this.musicOn, musicVol: this.musicVol, sfxVol: this.sfxVol });
    if (Object.keys(this.held).length) this.ctx.suspend?.();
  }

  makeNoise(sec) {
    const c = this.ctx;
    const b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  startWind() {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.7;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = c.createGain();
    lfoG.gain.value = 300;
    lfo.connect(lfoG);
    lfoG.connect(f.frequency);
    this.windGain = c.createGain();
    this.windGain.gain.value = 0.05;
    src.connect(f);
    f.connect(this.windGain);
    this.windGain.connect(this.master);
    src.start();
    lfo.start();
  }

  canPlay(key, minGap) {
    if (!this.ctx || !this.sfxOn) return false;
    const now = this.ctx.currentTime;
    if (this.last[key] && now - this.last[key] < minGap) return false;
    this.last[key] = now;
    return true;
  }

  tone({ f = 440, f2 = null, type = 'sine', dur = 0.15, vol = 0.3, attack = 0.005, dest = null, when = 0 }) {
    const c = this.ctx;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest || this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ dur = 0.2, vol = 0.3, freq = 800, q = 1, type = 'lowpass' }) {
    const c = this.ctx;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  handleEvents(events) {
    if (!this.ctx || !this.sfxOn) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'hit':
          if (ev.src === 'poke') {
            if (this.canPlay('poke', 0.04)) {
              this.tone({ f: 190 + Math.random() * 30, f2: 70, type: 'triangle', dur: 0.12, vol: 0.35 });
              this.noise({ dur: 0.05, vol: 0.12, freq: 3000 });
            }
          } else if (ev.src === 'bonk' || ev.src === 'bonk2') {
            if (this.canPlay('bonk', 0.07)) this.tone({ f: 120 + Math.random() * 40, f2: 55, type: 'sine', dur: 0.1, vol: 0.18 });
          } else if (ev.src === 'sling') {
            if (this.canPlay('sling', 0.09)) this.noise({ dur: 0.08, vol: 0.12, freq: 1800, type: 'bandpass', q: 2 });
          }
          break;
        case 'crack':
          if (this.canPlay('crack', 0.12)) {
            this.noise({ dur: 0.25, vol: 0.25, freq: 4000, type: 'highpass' });
            this.tone({ f: 1400, f2: 300, type: 'square', dur: 0.08, vol: 0.05 });
          }
          break;
        case 'boom':
          if (this.canPlay('boom', 0.2)) {
            this.tone({ f: 80, f2: 30, type: 'sine', dur: 0.5, vol: 0.5 });
            this.noise({ dur: 0.4, vol: 0.3, freq: 400 });
          }
          break;
        case 'dep':
          if (this.canPlay('dep', 0.11)) this.tone({ f: 1200 + Math.random() * 600, type: 'sine', dur: 0.06, vol: 0.05 });
          break;
        case 'catch':
          if (this.canPlay('catch', 0.15)) this.tone({ f: 1800 + Math.random() * 400, f2: 2600, type: 'sine', dur: 0.1, vol: 0.04 });
          break;
        case 'smoke':
          if (this.canPlay('smoke', 0.6)) this.noise({ dur: 0.35, vol: 0.06, freq: 300 });
          break;
        case 'hire':
        case 'upgrade':
        case 'build':
        case 'burrow':
        case 'hearth':
        case 'perk':
          if (this.canPlay('buy', 0.05)) {
            this.tone({ f: 523, type: 'triangle', dur: 0.12, vol: 0.12 });
            this.tone({ f: 784, type: 'triangle', dur: 0.16, vol: 0.1, when: 0.05 });
          }
          break;
        case 'thaw':
          this.chord([261.6, 329.6, 392, 523.3], 2.2, 0.12);
          this.noise({ dur: 1.2, vol: 0.12, freq: 1200 });
          break;
        case 'rekindle':
          this.chord([196, 293.7, 392, 587.3], 2.8, 0.12);
          break;
        case 'finale':
          this.chord([261.6, 329.6, 392, 523.3, 659.3, 784], 5, 0.1);
          break;
        case 'sunmote':
          if (this.canPlay('mote', 1)) [1047, 1319, 1568].forEach((f, i) => this.tone({ f, type: 'sine', dur: 0.25, vol: 0.06, when: i * 0.07 }));
          break;
        case 'buff':
          [784, 988, 1175, 1568].forEach((f, i) => this.tone({ f, type: 'triangle', dur: 0.3, vol: 0.09, when: i * 0.06 }));
          break;
        default:
          break;
      }
    }
  }

  chord(freqs, dur, vol) {
    freqs.forEach((f, i) => this.tone({ f, type: 'triangle', dur, vol, attack: 0.15 + i * 0.05 }));
  }

  error() {
    if (this.canPlay('err', 0.15)) this.tone({ f: 140, f2: 110, type: 'square', dur: 0.1, vol: 0.05 });
  }

  // Gentle generative music: pentatonic plucks, minor in winter → major in spring.
  update(thaw) {
    this.thaw = thaw;
    if (!this.ctx || !this.musicOn) return;
    const now = this.ctx.currentTime;
    if (now < this.nextNote) return;
    const beat = 0.5;
    this.nextNote = Math.max(now, this.nextNote) + beat;
    this.step++;
    const minor = [0, 3, 5, 7, 10, 12, 15];
    const major = [0, 2, 4, 7, 9, 12, 14];
    const scale = thaw >= 5 ? major : minor;
    const root = 196 * Math.pow(2, (thaw % 5) / 12);
    const bar = this.step % 16;
    if (bar === 0) {
      this.tone({ f: root / 2, type: 'sine', dur: 3.8, vol: 0.06, attack: 0.8, dest: this.musicBus });
      this.tone({ f: (root / 2) * Math.pow(2, scale[3] / 12), type: 'sine', dur: 3.8, vol: 0.04, attack: 1, dest: this.musicBus });
    }
    const density = 0.3 + Math.min(0.35, thaw * 0.035);
    if (Math.random() < density) {
      const deg = scale[Math.floor(Math.random() * scale.length)];
      const f = root * 2 * Math.pow(2, deg / 12);
      this.tone({ f, type: 'triangle', dur: 0.9, vol: 0.05, attack: 0.01, dest: this.musicBus });
      if (thaw >= 7 && Math.random() < 0.15) {
        // birdsong
        this.tone({ f: 2400, f2: 3200, type: 'sine', dur: 0.08, vol: 0.025, dest: this.musicBus, when: 0.2 });
        this.tone({ f: 2600, f2: 3600, type: 'sine', dur: 0.06, vol: 0.02, dest: this.musicBus, when: 0.32 });
      }
    }
  }
}
