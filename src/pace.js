// Keeps the game at 60 frames a second on dense screens by drawing slightly fewer pixels.
// Acts only when frames really arrive late, and undoes it if that turns out not to help
// (a slow processor, or a screen that refreshes less often).
const WINDOW = 60, LATE = 17.6; // frames looked at together, ms

export class Pace {
  constructor(full, apply) {
    this.full = this.ratio = full;
    this.least = Math.min(full, Math.max(1, full * 0.6)); // never below one pixel per CSS pixel
    this.apply = apply;
    this.times = [];
    this.skip = 120; // loading and first-use hitches
    this.late = 0;
    this.done = full <= 1;
  }
  frame(ms) {
    if (this.done || ms > 250) return;
    if (this.skip > 0) { this.skip--; return; }
    if (this.times.push(ms) < WINDOW) return;
    const typical = this.times.sort((a, b) => a - b)[WINDOW >> 1];
    this.times.length = 0;
    if (typical < LATE) { this.late = 0; return; }
    if (++this.late < 2) return;
    this.first ??= typical;
    if (this.ratio > this.least) this.set(Math.max(this.least, this.ratio * 0.88));
    else {
      this.done = true;
      if (typical > this.first * 0.92) this.set(this.full);
    }
  }
  set(ratio) { this.ratio = ratio; this.late = 1; this.skip = 15; this.apply(ratio); }
}
