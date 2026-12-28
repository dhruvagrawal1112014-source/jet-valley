// Keyboard and touch, merged into { x: right, y: climb, boost, brake }.
export class Input {
  constructor(canvas, boostButton, tricks, arms) {
    this.keys = new Set();
    this.stick = { x: 0, y: 0 };
    this.touchBoost = false;
    const used = /^(Arrow|Space|Key[WASD]|Shift)/;
    addEventListener('keydown', e => { if (used.test(e.code)) { this.keys.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // Tricks. A tap counts even when it is shorter than a frame.
    const KEYS = { KeyQ: 'left', KeyE: 'right', KeyF: 'loop', KeyG: 'back', KeyX: 'cobra', KeyV: 'flip', KeyC: 'side', KeyJ: 'fire', KeyK: 'missile' };
    this.held = new Set(); this.tapped = new Set();
    const down = name => { this.held.add(name); this.tapped.add(name); };
    addEventListener('keydown', e => { if (KEYS[e.code] && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) down(KEYS[e.code]); });
    addEventListener('keyup', e => this.held.delete(KEYS[e.code]));
    addEventListener('blur', () => this.held.clear());
    this.auto = matchMedia('(pointer: coarse)').matches; // on touch screens the guns fire by themselves when lined up
    for (const b of [...tricks.children, ...arms.children]) {
      let name;
      b.addEventListener('pointerdown', () => { name = b.dataset.do === 'roll' ? (this.stick.x < -0.15 ? 'left' : 'right') : b.dataset.do; down(name); });
      for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => this.held.delete(name));
    }

    let id = null, sx = 0, sy = 0;
    const clamp = v => Math.max(-1, Math.min(1, v / 80));
    canvas.addEventListener('pointerdown', e => {
      if (id !== null) return;
      id = e.pointerId; sx = e.clientX; sy = e.clientY; canvas.setPointerCapture(id);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId === id) this.stick = { x: clamp(e.clientX - sx), y: clamp(sy - e.clientY) };
    });
    const end = e => { if (e.pointerId === id) { id = null; this.stick = { x: 0, y: 0 }; } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    boostButton.addEventListener('pointerdown', () => { this.touchBoost = true; });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) boostButton.addEventListener(t, () => { this.touchBoost = false; });
  }
  read() {
    const on = (...c) => (c.some(k => this.keys.has(k)) ? 1 : 0);
    const clamp = v => Math.max(-1, Math.min(1, v));
    const tap = this.tapped, now = k => this.held.has(k) || tap.has(k);
    this.tapped = new Set();
    return {
      roll: now('left') - now('right') ? (now('left') ? -1 : 1) : 0, flip: now('flip'), side: now('side'),
      loop: tap.has('loop'), back: tap.has('back'), cobra: tap.has('cobra'), fire: now('fire'), missile: tap.has('missile'), auto: this.auto,
      x: clamp(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.stick.x),
      y: clamp(on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + this.stick.y),
      boost: !!on('ShiftLeft', 'ShiftRight') || this.touchBoost,
      brake: !!on('Space'),
    };
  }
}
