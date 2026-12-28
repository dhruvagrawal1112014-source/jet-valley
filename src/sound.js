// All sound is made here from noise and a few oscillators; there are no audio files.
// Browsers allow sound only after a key press or touch, so it starts with the first one.
const LEVEL = 0.55;
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = v => Math.max(0, Math.min(1, v));

export class Sound {
  constructor() {
    this.ctx = null;
    this.crashed = false;
    const wake = () => {
      if (!this.ctx) {
        const Context = window.AudioContext ?? window.webkitAudioContext;
        if (!Context) return;
        this.build(new Context());
      }
      if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume();
    };
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'touchend']) addEventListener(type, wake, { passive: true });
    // Nothing is drawn while the tab is hidden, so be quiet too.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else this.ctx.resume();
    });
  }

  build(ctx) {
    this.ctx = ctx;
    const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filter = (type, frequency, Q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = Q; return f; };
    const chain = (...nodes) => { nodes.reduce((a, b) => { a.connect(b); return b; }); return nodes[nodes.length - 1]; };
    this.gain = gain; this.filter = filter; this.chain = chain;

    // Limits the sum, so a crash on top of everything else never distorts.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -7; limit.knee.value = 6; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.18;
    this.out = gain(0);
    chain(this.out, limit, gain(0.78), ctx.destination); // headroom, so peaks never clip
    this.out.gain.setTargetAtTime(LEVEL, ctx.currentTime, 0.4);

    this.white = this.noise(5, false);
    this.brown = this.noise(7, true);
    const play = (buffer, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.start(); return s; };
    const tone = (type, frequency) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = frequency; o.start(); return o; };
    const wobble = (rate, depth, param) => chain(tone('sine', rate), gain(depth)).connect(param);

    // Engine: exhaust roar, a deep body under it, afterburner crackle and turbine whine.
    this.engine = gain(1);
    chain(this.engine, filter('highpass', 65), this.out); // lower than this only muddies small speakers
    this.roar = filter('lowpass', 500); this.roarGain = gain(0);
    chain(play(this.brown), filter('highpass', 170, 0.5), this.roar, this.roarGain, this.engine);
    wobble(5.3, 0.05, this.roarGain.gain);
    this.body = filter('bandpass', 75, 1.1); this.bodyGain = gain(0);
    chain(play(this.brown, 0.73), this.body, this.bodyGain, this.engine);
    const crackle = ctx.createWaveShaper();
    crackle.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.sign(x) * Math.max(0, Math.abs(x) - 0.22) ** 1.5 * 2.4; });
    this.burnGain = gain(0);
    chain(play(this.brown, 1.9), crackle, filter('bandpass', 420, 0.5), this.burnGain, this.engine);
    this.whineGain = gain(0);
    this.whine = [1, 1.008, 2.02].map((ratio, i) => {
      const o = tone(i === 2 ? 'sine' : 'triangle', 900 * ratio);
      chain(o, gain([0.5, 0.4, 0.22][i]), this.whineGain);
      return { o, ratio };
    });
    chain(this.whineGain, filter('lowpass', 5200), this.engine);

    // Wind over the canopy, with slow gusts.
    this.wind = filter('bandpass', 700, 0.55); this.windGain = gain(0);
    chain(play(this.white), this.wind, this.windGain, this.out);
    wobble(0.31, 90, this.wind.frequency); wobble(0.83, 60, this.wind.frequency);

    // Water: a broad hiss that differs left and right, plus heavier churning.
    this.spray = gain(0); this.spray.connect(this.out);
    for (const side of [-1, 1]) {
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      if (pan.pan) pan.pan.value = side * 0.7;
      const part = gain(0.5);
      chain(play(this.white, side < 0 ? 0.83 : 1.07), filter('highpass', 1500), filter('lowpass', 7500), part, pan, this.spray);
      wobble(side < 0 ? 6.1 : 7.7, 0.14, part.gain);
    }
    chain(play(this.brown, 2.3), filter('bandpass', 520, 0.6), gain(0.9), this.spray);
    this.rainGain = gain(0); chain(play(this.white, 0.9), filter('highpass', 2100), filter('lowpass', 7800), this.rainGain, this.out);
    this.band = gain(this.wantMusic ? 0.5 : 0); this.band.connect(this.out);
    this.bassFilter = filter('lowpass', 520, 2); this.bassFilter.connect(this.band);
  }

  // A stretch of noise whose end runs smoothly into its start.
  noise(seconds, soft) {
    const { ctx } = this, rate = ctx.sampleRate, n = Math.floor(seconds * rate), fade = Math.floor(rate * 0.1);
    const buffer = ctx.createBuffer(1, n, rate), out = buffer.getChannelData(0), raw = new Float32Array(n + fade);
    let v = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      raw[i] = soft ? (v = (v + 0.03 * w) / 1.02) * 4.2 : w * 0.5;
    }
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, i / fade); // the overlap is blended at equal power
      out[i] = i < fade ? raw[i] * Math.sqrt(t) + raw[n + i] * Math.sqrt(1 - t) : raw[i];
    }
    return buffer;
  }

  // speed: 0 at braking speed, 1 at full boost. throttle: what the pilot asks for. spray: 0 to 1.
  // turn: how hard the jet is being steered, 0 to 1.
  update({ speed, throttle, spray, turn, crashed, overWater }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, to = (param, value, time) => param.setTargetAtTime(value, now, time);
    if (crashed && !this.crashed) this.crash(overWater);
    if (crashed !== this.crashed) to(this.engine.gain, crashed ? 0 : 1, crashed ? 0.03 : 0.35);
    this.crashed = crashed;
    const s = clamp01(speed), power = clamp01(throttle * 0.65 + s * 0.35), burn = clamp01((throttle - 0.6) / 0.4);
    to(this.roar.frequency, mix(480, 1900, power), 0.18);
    to(this.roarGain.gain, mix(0.42, 0.8, power), 0.15);
    to(this.body.frequency, mix(78, 118, power), 0.25);
    to(this.bodyGain.gain, mix(0.2, 0.36, power), 0.2);
    to(this.burnGain.gain, burn * 0.7, burn ? 0.12 : 0.25);
    to(this.whineGain.gain, mix(0.014, 0.022, power), 0.3);
    for (const { o, ratio } of this.whine) to(o.frequency, mix(760, 1500, s * 0.7 + power * 0.3) * ratio, 0.35);
    to(this.wind.frequency, mix(480, 1350, s) + turn * 260, 0.25);
    to(this.windGain.gain, crashed ? 0.02 : mix(0.16, 0.42, s) + turn * 0.16, crashed ? 0.1 : 0.25);
    to(this.spray.gain, crashed ? 0 : spray * spray * 0.75, 0.09);
  }

  // ---- Short sounds of the game. Each is a few nodes that end by themselves.
  burst({ noise = 'white', rate = 1, type = 'bandpass', from = 800, to = from, q = 0.8, level = 0.5, attack = 0.004, decay = 0.2, wait = 0 }) {
    if (!this.ctx) return;
    const { ctx, gain } = this, at = ctx.currentTime + 0.005 + wait, s = ctx.createBufferSource(), f = this.filter(type, from, q), g = gain(0);
    s.buffer = this[noise]; s.playbackRate.value = rate; s.loop = true;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(level, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    this.chain(s, f, g, this.out); s.start(at, Math.random() * 3); s.stop(at + attack + decay + 0.05);
  }
  tone({ type = 'sine', from = 440, to = from, level = 0.15, attack = 0.005, decay = 0.2, wait = 0, into = this.out, when }) {
    if (!this.ctx) return;
    const { ctx } = this, at = when ?? ctx.currentTime + 0.005 + wait, o = ctx.createOscillator(), g = this.gain(0);
    o.type = type; o.frequency.setValueAtTime(from, at); if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(level, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    this.chain(o, g, into); o.start(at); o.stop(at + attack + decay + 0.05);
  }
  gun() { this.burst({ from: 1500, to: 380, level: 0.5, decay: 0.06 }); this.tone({ type: 'square', from: 170, to: 60, level: 0.12, decay: 0.05 }); }
  foeGun(d) { const k = Math.max(0, 1 - d / 700); if (k > 0.05) this.burst({ from: 900, to: 260, level: 0.32 * k, decay: 0.07 }); }
  launch() { this.burst({ from: 500, to: 2600, q: 0.5, level: 0.9, attack: 0.03, decay: 0.9 }); this.burst({ noise: 'brown', rate: 1.6, type: 'lowpass', from: 900, to: 200, level: 1.6, decay: 0.7 }); }
  empty() { this.tone({ type: 'square', from: 190, level: 0.05, decay: 0.07 }); }
  locked() { this.tone({ type: 'triangle', from: 1320, level: 0.11, decay: 0.07 }); this.tone({ type: 'triangle', from: 1760, level: 0.11, decay: 0.12, wait: 0.08 }); }
  struck() { this.burst({ from: 2200, to: 500, q: 2.5, level: 0.8, decay: 0.12 }); this.tone({ from: 120, to: 50, level: 0.5, decay: 0.15 }); }
  alarm() { for (let i = 0; i < 2; i++) this.tone({ type: 'sawtooth', from: 520, to: 740, level: 0.055, attack: 0.02, decay: 0.2, wait: i * 0.24 }); }
  boom(d, size = 1) {
    const k = Math.max(0.08, 1 - d / 1600) * Math.min(1.6, size), wait = Math.min(1.2, d / 900);
    this.burst({ noise: 'brown', rate: 1.3, type: 'lowpass', from: 2600, to: 110, level: 3.6 * k, decay: 1.3, wait }); this.burst({ from: 900, to: 300, q: 0.4, level: 0.8 * k, decay: 0.5, wait });
    this.tone({ from: 110, to: 34, level: 0.9 * k, decay: 0.7, wait });
  }
  thunder(wait) { if (!this.ctx) return; for (const [w, l, d] of [[0, 2.2, 0.5], [0.22, 2.6, 1.8], [0.9, 1.5, 3]]) this.burst({ noise: 'brown', rate: 0.8, type: 'lowpass', from: 1100, to: 90, level: l, attack: 0.03, decay: d, wait: wait + w }); }
  // Higher with every step of the combo, along a scale so it always sounds right.
  good(step) { const f = 392 * 2 ** ([0, 2, 4, 7, 9][step % 5] / 12 + Math.floor(Math.min(step, 14) / 5)); this.tone({ type: 'triangle', from: f, level: 0.13, decay: 0.16 }); this.tone({ from: f * 2, level: 0.05, decay: 0.25, wait: 0.04 }); }
  fanfare() { [0, 4, 7, 12].forEach((n, i) => this.tone({ type: 'triangle', from: 523 * 2 ** (n / 12), level: 0.14, decay: i === 3 ? 0.6 : 0.16, wait: i * 0.09 })); }
  sad() { this.tone({ type: 'triangle', from: 330, to: 247, level: 0.1, decay: 0.4 }); }
  // A missile is coming: beeps, faster the nearer it is. d = 0: none.
  warning(d) { if (!d || !this.ctx) return; const now = this.ctx.currentTime; if (now < (this.nextBeep ?? 0)) return; this.nextBeep = now + Math.min(0.4, 0.07 + d / 1500); this.tone({ type: 'square', from: 980, level: 0.06, decay: 0.05 }); }
  hush(on) { if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : LEVEL, this.ctx.currentTime, 0.08); }
  setRain(k) { if (this.ctx) this.rainGain.gain.setTargetAtTime(k * 0.2, this.ctx.currentTime, 0.4); }

  // ---- Music: a driving minor-key sequence built bar by bar. More parts join as the fight heats up.
  music(on) { this.wantMusic = on; if (this.ctx) this.band.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.2); }
  score(heat) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.wantMusic) return;
    const beat = 60 / 118 / 4, now = this.ctx.currentTime;
    if (!this.nextNote || this.nextNote < now - 0.3) this.nextNote = now + 0.1;
    while (this.nextNote < now + 0.25) { this.note(this.count = ((this.count ?? -1) + 1) % 256, this.nextNote, beat, heat); this.nextNote += beat; }
  }
  note(i, when, beat, heat) {
    const s = i % 16, bar = Math.floor(i / 16) % 8, root = [0, 0, -4, -4, 3, 3, -2, -2][bar], into = this.band, hz = n => 55 * 2 ** ((n + root) / 12), minor = bar > 1; // Am, F, C, G
    const chord = minor ? [0, 4, 7] : [0, 3, 7];
    if (s % 2 === 0) this.tone({ type: 'sawtooth', from: hz(s % 8 === 6 ? 12 : 0), level: 0.16, decay: beat * 1.5, into: this.bassFilter, when });
    if (s === 0) for (const n of chord) this.tone({ type: 'triangle', from: hz(24 + n), level: 0.035, attack: beat * 3, decay: beat * 13, into, when });
    if (heat > 0.25 && s % 4 === 0) this.tone({ from: 135, to: 42, level: 0.62, decay: 0.16, into, when });
    if (heat > 0.25 && s % 8 === 4) this.hiss(when, 1700, 0.24, 0.13);
    if (heat > 0.45 && s % 2 === 1) this.hiss(when, 8200, 0.06, 0.03);
    if (heat > 0.6) { const n = [0, 1, 2, 1, 2, 0, 1, 2][(s + bar) % 8]; this.tone({ type: 'square', from: hz(36 + chord[n] + (s % 8 === 7 ? 12 : 0)), level: 0.028, decay: beat * 0.9, into, when }); }
  }
  hiss(when, f, level, decay) { const s = this.ctx.createBufferSource(), g = this.gain(0); s.buffer = this.white; g.gain.setValueAtTime(level, when); g.gain.exponentialRampToValueAtTime(0.0001, when + decay); this.chain(s, this.filter('highpass', f), g, this.band); s.start(when, Math.random() * 3); s.stop(when + decay + 0.02); }

  // One burst: a thump that drops in pitch, a tearing blast, then rubble or falling water.
  crash(water) {
    const { ctx, gain, filter, chain } = this, t = ctx.currentTime + 0.01;
    const burst = (buffer, rate, f, level, attack, decay, delay = 0) => {
      const s = ctx.createBufferSource(), g = gain(0), at = t + delay;
      s.buffer = buffer; s.playbackRate.value = rate; s.loop = true;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(level, at + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
      chain(s, f, g, this.out);
      s.start(at, Math.random() * 3); s.stop(at + attack + decay + 0.05);
    };
    const thump = ctx.createOscillator(), g = gain(0);
    thump.frequency.setValueAtTime(140, t); thump.frequency.exponentialRampToValueAtTime(38, t + 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.6, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
    chain(thump, g, this.out); thump.start(t); thump.stop(t + 1);

    const blast = filter('lowpass', 4200);
    blast.frequency.setValueAtTime(water ? 2600 : 4200, t); blast.frequency.exponentialRampToValueAtTime(140, t + 1.3);
    burst(this.brown, 1.4, blast, 5, 0.008, 1.7);
    burst(this.brown, 2.4, filter('bandpass', 700, 0.4), 4, 0.01, 1.1);
    burst(this.white, 1, filter('highpass', 1800), water ? 0.7 : 1.4, 0.004, 0.25);
    if (water) {
      burst(this.white, 0.9, filter('bandpass', 1900, 0.4), 1.8, 0.09, 2, 0.05);
      burst(this.white, 1.2, filter('highpass', 3200), 0.45, 0.3, 1.8, 0.3);
    } else for (let i = 0; i < 12; i++) { // pieces landing, fewer and quieter as time goes on
      const delay = 0.12 + (i / 12) ** 1.5 * 1.3 + Math.random() * 0.06;
      burst(this.white, 1, filter('bandpass', 350 + Math.random() * 1900, 2.5), 3.2 * (1 - i / 16), 0.003, 0.1 + Math.random() * 0.18, delay);
    }
  }
}
