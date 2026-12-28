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
