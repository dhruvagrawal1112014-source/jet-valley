// Keyboard and touch, merged into { x: right, y: climb, boost, brake }.
export class Input {
  constructor(canvas, boostButton) {
    this.keys = new Set();
    this.stick = { x: 0, y: 0 };
    this.touchBoost = false;
    const used = /^(Arrow|Space|Key[WASD]|Shift)/;
    addEventListener('keydown', e => { if (used.test(e.code)) { this.keys.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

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
    return {
      x: clamp(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.stick.x),
      y: clamp(on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + this.stick.y),
      boost: !!on('ShiftLeft', 'ShiftRight') || this.touchBoost,
      brake: !!on('Space'),
    };
  }
}
