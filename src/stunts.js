// Acrobatics, laid over the normal flight. Without a stunt nothing here touches the jet.
// Two things can run together: a move in the pitch direction (loop, turn back, cobra) and
// a turn about the nose (roll, upside down, on its side). So the jet can roll inside a loop.
import * as THREE from 'three';

const { PI } = Math, RADIUS = 75, BARREL = 4.5; // m
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const around = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);

export class Stunts {
  constructor() { this.reset(); }
  reset() {
    this.move = this.turn = null; // what is being flown now
    this.loop = this.nose = this.spin = this.view = 0; // rad; nose: cobra; view: how far the camera is rolled
    this.rate = 0; this.wish = null;
  }
  get active() { return !!(this.move || this.turn); }
  get guided() { return this.move === 'loop' || this.move === 'back'; } // these fly the jet themselves
  get ahead() { return this.guided ? Math.cos(this.loop) : 1; }
  get strain() { return this.guided || this.move === 'cobra' ? 1 : this.turn ? 0.75 : 0; }
  // The path through the air, the view behind it, and the jet itself, each relative to the normal flight.
  get path() { return around(X, this.loop); }
  get frame() { return this.path.multiply(around(Z, this.view)); }
  get body() { return around(X, this.loop + this.nose).multiply(around(Z, this.spin + this.lean)); }

  // ask: { roll: -1 | 0 | 1, flip, side: held; loop, back, cobra: just pressed }
  update(dt, ask, jet, ceiling) {
    // A key pressed near the end of one move starts the next.
    const pressed = ['loop', 'back', 'cobra'].find(k => ask[k]);
    if (pressed) this.wish = { kind: pressed, left: 0.7 };
    if (this.wish && !this.move && !(this.wish.kind === 'back' && this.turn)) {
      this.move = this.wish.kind; this.wish = null;
      this.t = 0; this.exit = false;
      this.down = this.move === 'back' && jet.position.y + RADIUS * 2 + 15 > ceiling ? -1 : 1; // too high to go over the top
    }
    if (this.wish && (this.wish.left -= dt) <= 0) this.wish = null;
    if (!this.turn && this.move !== 'back') {
      if (ask.roll) this.start('roll', ask.roll);
      else if (ask.flip) this.start('flip', jet.roll > 0 ? -1 : 1);
      else if (ask.side) this.start('side', jet.roll > 0 ? -1 : 1);
    }
    this.pitching(dt, jet);
    this.lean = 0;
    if (this.turn) this.rolling(dt, ask, jet);
  }
  start(kind, side) { this.turn = kind; this.side = side; this.rate = 0; this.done = 0; this.since = 0; }

  pitching(dt, jet) {
    this.mid = this.loop;
    if (!this.move) return;
    this.t += dt;
    if (this.move === 'cobra') {
      this.nose = 1.95 * smooth(this.t / 0.5) * (1 - smooth((this.t - 0.95) / 0.85));
      if (this.t > 1.8) { this.move = null; this.nose = 0; }
      return;
    }
    if (this.exit) { // upside down after the half loop: roll upright, and the view with it
      this.spin = this.view = PI + PI * smooth((this.t - 0.1) / 1.1);
      if (this.t > 1.2) { this.move = null; this.spin = this.view = 0; }
      return;
    }
    if (this.down < 0 && this.t < 1) { this.spin = this.view = PI * smooth(this.t / 0.9); return; } // roll over first, then pull down
    const end = this.move === 'loop' ? 2 * PI : PI, l = Math.abs(this.loop), left = end - l;
    const firm = Math.min(1, 0.25 + l * 1.5, 0.25 + left * 1.5 + (end === PI ? 0.3 : 0));
    const next = Math.min(end, l + jet.speed / RADIUS * firm * dt);
    this.mid = this.down * (l + next) / 2;
    this.loop = this.down * next;
    if (next < end) return;
    // A full loop ends as it began. After half of one, the jet simply faces the other way.
    this.loop = 0;
    if (end === 2 * PI) { this.move = null; return; }
    this.mid = 0;
    jet.yaw += PI; jet.pitch *= -1; jet.roll *= -1;
    if (this.down < 0) { this.move = null; this.spin = this.view = 0; } else { this.exit = true; this.t = 0; this.spin = this.view = PI; }
  }

  rolling(dt, ask, jet) {
    const brief = (this.since += dt) < 1; // a quick tap still shows the figure
    const held = this.turn === 'roll' ? ask.roll === this.side : (this.turn === 'flip' ? ask.flip : ask.side) || brief;
    if (this.turn === 'roll') {
      const whole = Math.max(1, Math.ceil(this.done / (2 * PI) - 1e-6)) * 2 * PI, left = held ? 9 : whole - this.done;
      this.rate = Math.min(5.6, this.rate + 26 * dt, 1.3 + left * 5);
      this.done += this.rate * dt;
      if (!held && this.done >= whole) { this.turn = null; this.done = 0; }
    } else {
      const goal = held ? (this.turn === 'flip' ? PI : PI / 2) : this.turn === 'flip' ? (this.done > PI / 2 ? 2 * PI : 0) : 0, left = goal - this.done;
      this.rate += (Math.max(-5.6, Math.min(5.6, left * 6)) - this.rate) * (1 - Math.exp(-14 * dt));
      this.done += this.rate * dt;
      if (!held && Math.abs(goal - this.done) < 0.015) { this.turn = null; this.done = 0; }
    }
    this.spin = -this.side * this.done;
    // On its side it should stay on its side in a turn.
    if (this.turn === 'side') this.lean = -jet.roll * 0.75 * Math.min(1, this.done / (PI / 2));
  }
  // A rolling jet winds round its path a little, like a corkscrew.
  get swing() { return this.turn ? [-Math.sin(this.spin) * BARREL, (1 - Math.cos(this.spin)) * BARREL] : [0, 0]; }
}
