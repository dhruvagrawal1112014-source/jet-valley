// Short goals, one after another without end. Each counts something play.js reports.
import { sceneOf, sceneZ } from './layout.js';

const plural = (n, one, many = one + 's') => (n === 1 ? `a ${one}` : `${n} ${many}`);
const KINDS = [
  { key: 'roll', n: [3, 5, 8], text: n => `Do ${n} barrel rolls` },
  { key: 'under', n: [1, 2, 3], text: n => `Fly under ${plural(n, 'bridge')}`, secs: 90 },
  { key: 'kill', n: [2, 4, 6], text: n => `Shoot down ${n} enemy jets` },
  { key: 'loop', n: [1, 2, 3], text: n => `Fly ${plural(n, 'loop')}` },
  { key: 'close', n: [2, 4, 6], text: n => `Get ${n} close calls` },
  { key: 'low', n: [5, 9, 14], text: n => `Fly low for ${n} seconds` },
  { key: 'gun', n: [1, 2, 4], text: n => `Shoot down ${plural(n, 'jet')} with guns only` },
  { key: 'inverted', n: [5, 8, 12], text: n => `Fly upside down for ${n} seconds` },
  { key: 'combo', n: [3, 5, 8], most: true, text: n => `Reach a ×${n} combo` },
  { key: 'dodge', n: [1, 2, 3], text: n => `Dodge ${plural(n, 'missile')} with a trick` },
  { key: 'cables', n: [1, 1, 2], text: n => `Fly between ${n === 1 ? "a bridge's" : 'the'} road and cables${n > 1 ? ` ${n} times` : ''}`, secs: 90 },
  { key: 'underInverted', n: [1, 1, 2], text: n => `Fly under ${plural(n, 'bridge')} upside down`, secs: 110, from: 4 },
  { key: 'reach', n: [1, 1, 1], place: true, from: 2 },
];
const NAMES = { city: 'the city', harbour: 'the harbour', castle: 'the castle', arches: 'the rock arches', wind: 'the wind farm' };

export class Missions {
  constructor() { this.reset(); }
  reset() { this.done = this.given = 0; this.recent = []; this.now = null; this.rest = 3; }
  // The first ones teach the basics, then anything goes and the numbers grow.
  next(jet) {
    const open = KINDS.filter(k => (k.from ?? 0) <= this.done && !this.recent.includes(k.key));
    const kind = this.given < 3 ? [KINDS[0], KINDS[1], KINDS[2]][this.given] : open[Math.floor(Math.random() * open.length)], n = kind.n[Math.min(2, Math.floor(this.done / 5))];
    this.given++;
    this.recent = [kind.key, ...this.recent].slice(0, 5);
    const m = this.now = { ...kind, goal: n, got: 0, pay: 500 + this.done * 100, left: kind.secs ?? 0 };
    m.label = kind.place ? '' : kind.text(n);
    if (kind.place) {
      const z = jet.position.z, way = Math.cos(jet.yaw) >= 0 ? -1 : 1; let best = null;
      for (let k = Math.floor(-z / 2600) - 3; k < -z / 2600 + 4; k++) { const d = (sceneZ(k) - z) * way; if (d > 1500 && (!best || d < best.d)) best = { d, k }; }
      m.z = sceneZ(best.k); m.way = way; m.left = m.secs = Math.round((best.d - 500) / 165 / 5 + 1) * 5; m.label = `Reach ${NAMES[sceneOf(best.k)]} in time`;
    }
  }
  // Returns 'new', 'done' or 'failed' when something changes.
  update(dt, jet) {
    if (!this.now) { if ((this.rest -= dt) > 0) return null; this.next(jet); return 'new'; }
    const m = this.now;
    if (m.place && (jet.position.z - m.z) * m.way > -650) m.got = 1;
    if (m.got >= m.goal) { this.done++; this.now = null; this.rest = 2.5; this.last = m; return 'done'; }
    if (m.secs && (m.left -= dt) <= 0) { this.now = null; this.rest = 2.5; this.last = m; return 'failed'; }
    return null;
  }
  count(key, n) { const m = this.now; if (m && m.key === key) m.got = m.most ? Math.max(m.got, n) : m.got + n; }
}
