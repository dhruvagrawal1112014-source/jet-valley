// The things along the valley: suspension bridges with a town, a road down each bank with
// traffic, and a scene between every two bridges. Buildings and bridges are solid.
import * as THREE from 'three';
import { heightAt, meshHeight, riverX, treeSpots, SIZE } from './terrain.js';
import { EVERY, ROAD as LANE, bridgeZ, sceneZ, sceneOf, hash } from './layout.js';
import { builder, materials, many, points, solidBox, v3, col } from './kit.js';
import { SCENES } from './scenes.js';

const SEEN = 2700; // m
const DECK = 64, RISE = 6, TOWER = 172, HALF = 125, ANCHOR = 262, WIDE = 11;
const lerp = (a, b, t) => a + (b - a) * t;
const deckAt = s => DECK + RISE * Math.max(0, 1 - (s / HALF) ** 2);
const PAINT = col('#a34a2b'), ROAD = col('#3b3a3a'), STONE = col('#8c8478'), STEEL = col('#57504b'), CABLE = col('#1c1513');

// Gable roof over the unit square, with a chimney.
function roofGeometry() {
  const a = [-.5, 0, .5], b = [.5, 0, .5], c = [.5, 0, -.5], d = [-.5, 0, -.5], e = [-.5, 1, 0], f = [.5, 1, 0], v = [];
  const quad = (p, q, r, s) => v.push(...p, ...q, ...r, ...p, ...r, ...s);
  quad(a, b, f, e); quad(c, d, e, f); v.push(...b, ...c, ...f, ...d, ...a, ...e); quad(d, c, b, a);
  const [x0, x1, z0, z1] = [.2, .29, -.2, -.1], box = (y, x, z) => [x, y, z];
  quad(box(.3, x0, z1), box(.3, x1, z1), box(1.25, x1, z1), box(1.25, x0, z1)); quad(box(.3, x1, z0), box(.3, x0, z0), box(1.25, x0, z0), box(1.25, x1, z0));
  quad(box(.3, x1, z1), box(.3, x1, z0), box(1.25, x1, z0), box(1.25, x1, z1)); quad(box(.3, x0, z0), box(.3, x0, z1), box(1.25, x0, z1), box(1.25, x0, z0));
  quad(box(1.25, x0, z1), box(1.25, x1, z1), box(1.25, x1, z0), box(1.25, x0, z0));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

// The jet as a set of points close enough together that nothing slips between them.
const JET = [];
for (let z = -8; z <= 7; z += 1.5) JET.push(v3(0, 0, z));
for (let x = 1.4; x <= 7; x += 1.4) JET.push(v3(x, 0, 3), v3(-x, 0, 3));
JET.push(v3(1.9, 1.6, 6), v3(-1.9, 1.6, 6), v3(2.2, 2.9, 6.6), v3(-2.2, 2.9, 6.6), v3(3.6, 0, -0.5), v3(-3.6, 0, -0.5));
const PAD = 0.7;

// How deep point p is inside a solid grown by r, and the way out. Null when it is outside.
const d = v3(), out = v3();
function inside(s, p, r) {
  d.subVectors(p, s.c);
  if (s.ball) { const l = d.length(); return l < s.r + r ? { depth: s.r + r - l, n: out.copy(d).divideScalar(l || 1) } : null; }
  const x = d.dot(s.ax), y = d.dot(s.ay), z = d.dot(s.az), a = s.h[0] + r - Math.abs(x), b = s.h[1] + r - Math.abs(y), c = s.h[2] + r - Math.abs(z);
  if (a <= 0 || b <= 0 || c <= 0) return null;
  if (a < b && a < c) return { depth: a, n: out.copy(s.ax).multiplyScalar(Math.sign(x) || 1) };
  return b < c ? { depth: b, n: out.copy(s.ay).multiplyScalar(Math.sign(y) || 1) } : { depth: c, n: out.copy(s.az).multiplyScalar(Math.sign(z) || 1) };
}

export class Landmarks {
  constructor(scene, rock) {
    this.scene = scene;
    this.sites = new Map(); this.jobs = new Map();
    this.solid = true;
    this.time = 0;
    this.mat = { ...materials(), rock };
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 32).translate(0, 0.5, 0);
    this.gable = roofGeometry();
    this.carBody = new THREE.BoxGeometry(1.9, 1.3, 4.4).translate(0, 0.8, 0);
    // One of each, shown only while the shaders are prepared at the start.
    const warm = this.warm = new THREE.Group(), one = [{ x: 0, y: -500, z: 0, w: 1, h: 1, d: 1 }], tiny = builder(v3(0, -500, 0));
    tiny.add(v3(0, 0, 0), v3(0, 1, 0), 1, 1, STONE);
    for (const k of ['steel', 'stone', 'plain']) warm.add(tiny.mesh(this.mat[k], ''));
    for (const [g, k] of [[this.box, 'wall'], [this.gable, 'roof'], [this.box, 'tower'], [this.drum, 'drum'], [this.box, 'steelBox']]) if (this.mat[k]) warm.add(many(g, this.mat[k], one, ''));
    warm.add(this.ribbon(() => 0, 0, -10, 0, 4, this.mat.road, 1), points([[0, -500, 0, 1, 1, 1, 1]], v3(), this.mat.lamp));
    scene.add(warm);
  }
  ready() { this.scene.remove(this.warm); }
  sceneOf(k) { return sceneOf(k); }

  // Starts the nearest missing site and builds it a little per step, so nothing stutters.
  update(pos, budget = 1) {
    const from = Math.floor((bridgeZ(0) - pos.z - SEEN) / EVERY), to = Math.ceil((bridgeZ(0) - pos.z + SEEN) / EVERY), wanted = [];
    for (let k = from; k <= to; k++) for (const [name, z, reach] of [[`bridge ${k}`, bridgeZ(k), SEEN], [`scene ${k}`, sceneZ(k), SEEN + 700]])
      if (Math.abs(z - pos.z) < reach && !this.sites.has(name)) wanted.push([Math.abs(z - pos.z), name, k, z]);
    wanted.sort((a, b) => a[0] - b[0]);
    for (const [, name, k, z] of wanted) {
      if (budget <= 0) break;
      if (!this.jobs.has(name)) this.jobs.set(name, { site: this.blank(k, z) });
      const job = this.jobs.get(name);
      job.work ??= name[0] === 'b' ? this.crossing(k, job.site) : this.between(k, job.site);
      do { budget--; job.done = job.work.next().done; } while (!job.done && budget > 0);
      if (!job.done) break;
      this.jobs.delete(name);
      this.finish(name, job.site);
    }
    for (const [name, s] of this.sites) if (Math.abs(s.z - pos.z) > SEEN + 1300) {
      this.scene.remove(s.group);
      s.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh || o.isPoints) o.geometry.dispose(); });
      this.sites.delete(name);
    }
  }
  blank(k, z) { return { k, z, x: riverX(z), group: new THREE.Group(), solids: [], lights: [], moving: [], origin: v3(riverX(z), 0, z) }; }
  finish(name, s) {
    if (s.lights.length) s.group.add(points(s.lights, s.origin, this.mat.lamp));
    s.group.traverse(o => o.updateMatrix());
    this.scene.add(s.group);
    this.sites.set(name, s);
  }

  animate(dt, pos) {
    this.time += dt;
    this.mat.time.value = this.time;
    for (const s of this.sites.values()) if (Math.abs(s.z - pos.z) < SEEN) for (const m of s.moving) m(this.time, dt);
  }

  // Solids that could matter within `reach` of a point.
  around(p, reach) {
    const list = [];
    for (const s of this.sites.values()) if (Math.abs(s.z - p.z) < 1500 + reach) for (const q of s.solids) if (Math.abs(q.c.x - p.x) < q.r + reach && Math.abs(q.c.z - p.z) < q.r + reach && q.c.distanceToSquared(p) < (q.r + reach) ** 2) list.push(q);
    return list;
  }

  // Did the jet touch anything on its way from `before` to where it is now?
  hit(before, jet) {
    if (!this.solid) return null;
    const way = v3().subVectors(jet.position, before), far = way.length(), near = this.around(jet.position, 12 + far);
    if (!near.length) return null;
    const points = JET.map(p => p.clone().applyQuaternion(jet.model.quaternion)), steps = Math.max(1, Math.ceil(far / 1.3)), at = v3();
    for (let i = 1; i <= steps; i++) for (const q of points) {
      at.copy(before).addScaledVector(way, i / steps).add(q);
      for (const s of near) { const c = inside(s, at, PAD); if (c) return { point: at.clone(), normal: c.n.clone(), position: v3().copy(before).addScaledVector(way, i / steps) }; }
    }
    return null;
  }
  blocked(p, r, near = this.around(p, r)) { return this.solid && near.some(s => inside(s, p, r)); }
  contact(p, r, near) { let best = null; for (const s of near) { const c = inside(s, p, r); if (c && (!best || c.depth > best.depth)) best = { depth: c.depth, n: c.n.clone() }; } return best; }

  * crossing(k, site) {
    const z0 = site.z, x0 = site.x, turn = Math.atan2(riverX(z0 + 5) - riverX(z0 - 5), 10), cos = Math.cos(turn), sin = Math.sin(turn);
    const ground = (s, t) => heightAt(x0 + s * cos + t * sin, z0 - s * sin + t * cos), lights = [];
    const b = builder(site.origin).at(0, 0, 0, turn);
    this.bridge(b, ground, lights);
    site.lights.push(...lights.map(([s, y, t, ...c]) => [x0 + s * cos + t * sin, y, z0 - s * sin + t * cos, ...c]));
    site.group.add(b.mesh(this.mat.steel, 'Bridge')); site.solids.push(...b.solids);
    yield;
    this.homes(site, { z: z0, near: 48, far: 380, count: 78, seed: k });
    yield;
    yield* this.roads(site);
    yield;
    this.boats(site);
  }
  * between(k, site) { yield* SCENES[sceneOf(k)](this, site, k); }

  bridge(b, ground, lights) {
    const v = v3, hit = { solid: true }, warm = [26, 13, 4.5, 3.2], red = [30, 1.6, .8, 5];
    const end = [-1, 1].map(d => { let s = HALF; while (s < 620 && Math.min(ground(d * s, -WIDE), ground(d * s, WIDE)) < DECK + 4) s += 6; return s + 10; });
    // Deck, kerbs, rails and the truss that stiffens it.
    const PANEL = 9;
    for (const [i, d] of [[0, -1], [1, 1]]) for (let s = 0; s < end[i]; s += PANEL) {
      const e = Math.min(s + PANEL, end[i]), y = deckAt(s), y2 = deckAt(e), odd = Math.round(s / PANEL) % 2;
      b.add(v(d * s, y, 0), v(d * e, y2, 0), WIDE * 2, 0.7, ROAD);
      b.solid(v(d * s, (y - 6) , 0), v(d * e, (y2 - 6), 0), WIDE * 2, 15);
      for (const t of [-WIDE, WIDE]) {
        b.add(v(d * s, y - 0.3, t), v(d * e, y2 - 0.3, t), 0.9, 1.5, PAINT);
        b.add(v(d * s, y + 1.5, t), v(d * e, y2 + 1.5, t), 0.22, 0.22, PAINT);
        b.add(v(d * s, y - 7, t * 0.94), v(d * e, y2 - 7, t * 0.94), 0.8, 0.8, PAINT);
        b.add(v(d * s, y, t * 0.94), v(d * s, y - 7, t * 0.94), 0.42, 0.42, PAINT);
        b.add(v(d * (odd ? s : e), odd ? y : y2, t * 0.94), v(d * (odd ? e : s), (odd ? y2 : y) - 7, t * 0.94), 0.5, 0.5, PAINT);
      }
      b.add(v(d * s, y - 7, -WIDE * 0.94), v(d * s, y - 7, WIDE * 0.94), 0.5, 0.5, PAINT);
      b.add(v(d * s, y - 7, -WIDE * 0.94), v(d * e, y2 - 7, WIDE * 0.94), 0.3, 0.3, PAINT);
      if (Math.round(s / PANEL) % 4 === 2) for (const t of [-WIDE, WIDE]) {
        b.add(v(d * s, y, t), v(d * s, y + 7.5, t), 0.25, 0.25, STEEL);
        b.add(v(d * s, y + 7.5, t), v(d * s, y + 7.9, t * 0.8), 0.18, 0.18, STEEL);
        lights.push([d * s, y + 7.6, t * 0.8, ...warm]);
      }
    }
    for (const [i, d] of [[0, -1], [1, 1]]) {
      const s = d * HALF, T = WIDE + 1.6, anchor = Math.min(ANCHOR, end[i] - 4), base = t => Math.min(ground(s, t), 30) - 14;
      // Tower: stepped, tapering legs tied by deep crossbeams and one X under the road.
      const steps = [[0, 1], [DECK - 9, 0.86], [104, 0.74], [138, 0.63], [TOWER, 0.52]];
      for (const t of [-T, T]) {
        const y0 = base(t);
        b.add(v(s, y0, t), v(s, Math.max(0, ground(s, t)) + 7, t), 13, 10, STONE, { w2: 11.5, h2: 8.5, solid: true });
        for (let j = 1; j < steps.length; j++) {
          const [a, w] = steps[j - 1], [c, w2] = steps[j], lo = j === 1 ? y0 : a;
          b.add(v(s, lo, t), v(s, c, t), 7 * w, 5 * w, PAINT, { w2: 7 * (w * 0.4 + w2 * 0.6), h2: 5 * (w * 0.4 + w2 * 0.6), solid: true });
          for (const f of [-1, 1]) b.add(v(s + f * 3.4 * w, lo, t), v(s + f * 3.4 * w2, c, t), 0.6, 2.6 * w, PAINT, { h2: 2.6 * w2 }); // raised ribs
        }
        b.add(v(s, TOWER, t), v(s, TOWER + 3, t), 5.4, 4.2, PAINT, { w2: 3, h2: 2.4, solid: true });
        lights.push([s, TOWER + 5, t, ...red]);
      }
      for (const [y, h] of [[DECK - 10, 4], [100, 5.5], [134, 5], [TOWER - 3, 5.5]]) for (const f of [-1, 1]) b.add(v(s + f * 1.5, y, -T), v(s + f * 1.5, y, T), 1.3, h, PAINT, hit);
      const foot = Math.max(8, ground(s, 0) + 8);
      for (const f of [-1, 1]) b.add(v(s, foot, -T * f), v(s, DECK - 12, T * f), 1.8, 1.8, PAINT, hit);
      // Main cables: a parabola between the towers, then straight down to the anchor.
      for (const t of [-WIDE, WIDE]) {
        const main = x => 79 + (TOWER + 1 - 79) * (x / HALF) ** 2, N = 26;
        for (let j = 0; j < N; j++) { const a = HALF * j / N, c = HALF * (j + 1) / N; b.add(v(d * a, main(a), t), v(d * c, main(c), t), 0.95, 0.95, PAINT, hit); }
        const back = x => lerp(TOWER + 1, DECK + 1, (x - HALF) / (anchor - HALF)) - 9 * Math.sin((x - HALF) / (anchor - HALF) * Math.PI);
        for (let j = 0; j < 14; j++) { const a = lerp(HALF, anchor, j / 14), c = lerp(HALF, anchor, (j + 1) / 14); b.add(v(d * a, back(a), t), v(d * c, back(c), t), 0.95, 0.95, PAINT, hit); }
        for (let x = PANEL; x < anchor - 6; x += PANEL) if (Math.abs(x - HALF) > 5) b.add(v(d * x, deckAt(x), t), v(d * x, x < HALF ? main(x) : back(x), t), 0.24, 0.24, CABLE, hit);
        b.add(v(d * (anchor - 7), DECK - 5, t), v(d * (anchor + 7), DECK - 5, t), 6, 14, STONE, hit);
      }
      // Approach piers, down to the ground.
      for (let x = HALF + 46; x < end[i] - 16; x += 46) {
        const low = Math.min(ground(d * x, -8), ground(d * x, 8));
        if (low > DECK - 9) break;
        for (const t of [-8, 8]) b.add(v(d * x, ground(d * x, t) - 5, t), v(d * x, DECK - 8, t), 5.5, 4, STONE, { w2: 4, h2: 3, solid: true });
        b.add(v(d * x, DECK - 8.4, -11), v(d * x, DECK - 8.4, 11), 4.4, 2.4, STONE, hit);
      }
      // Portal where the road enters the mountain.
      const p = d * (end[i] - 12);
      for (const t of [-13.5, 13.5]) b.add(v(p, DECK - 18, t), v(p, DECK + 13, t), 12, 5, STONE, hit);
      b.add(v(p, DECK + 13, -16), v(p, DECK + 13, 16), 12, 5, STONE, hit);
      lights.push([p - d * 7, DECK + 8, -9, ...warm], [p - d * 7, DECK + 8, 9, ...warm]);
    }
  }

  // Houses on both banks with lit windows, clear of trees and the road.
  homes(site, { z: z0, near: from, far, count, seed: k, side: only, church = true }) {
    const homes = [], trees = new Map(), tall = builder(site.origin);
    const near = (x, z) => {
      const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE), key = `${cx},${cz}`;
      if (!trees.has(key)) trees.set(key, treeSpots(cx, cz));
      return trees.get(key).some(t => Math.hypot(t.x - x, t.z - z) < 10);
    };
    for (let i = 0; i < 460 && homes.length < count; i++) {
      const a = hash(i, k + 0.5), side = only ?? (hash(i, k + 9.1) < 0.62 ? 1 : -1); // one bank is busier
      const z = z0 + (hash(i, k + 3.3) < 0.7 ? -1 : 1) * (from + (far - from) * a * a), x = riverX(z) + side * (97 + 140 * hash(i, k + 5.7) ** 1.7), h = heightAt(x, z);
      if (h < 7.5 || h > 50 || near(x, z)) continue;
      const w = 9 + 6 * hash(i, k + 1.9), d = 7.5 + 2.5 * hash(i, k + 2.7), corner = [[-6, -5], [6, -5], [-6, 5], [6, 5]].map(([p, q]) => heightAt(x + p, z + q));
      const low = Math.min(...corner), high = Math.max(...corner);
      if (high - low > 5 || homes.some(o => Math.hypot(o.x - x, o.z - z) < 16)) continue;
      const floors = hash(i, k + 6.1) < 0.45 ? 2 : 1, slope = Math.atan2(riverX(z + 5) - riverX(z - 5), 10);
      homes.push({ x, z, y: low - 0.8, w, d, h: high - low + 2.7 + floors * 2.9, turn: slope + Math.PI / 2 + (hash(i, k + 7.7) - 0.5) * 0.7, color: ['#d9cfbe', '#c9b699', '#b9836a', '#8d5a43', '#d8d4cc', '#9aa19a'][Math.floor(hash(i, k + 8.2) * 6)], roof: ['#6d3b2a', '#54382c', '#3f4146', '#7a4a33'][Math.floor(hash(i, k + 4.6) * 4)] });
    }
    if (!homes.length) return;
    // The house nearest the middle of town becomes a church.
    if (church) {
      const c = homes[0], s = Math.sin(c.turn), t = Math.cos(c.turn);
      Object.assign(c, { w: 20, d: 10, h: c.h + 2.5, color: '#d8d2c4', roof: '#3f4146' });
      tall.at(c.x - site.x + t * 12, c.y, c.z - site.z - s * 12, c.turn);
      tall.add(v3(0, 0, 0), v3(0, 24, 0), 6.5, 6.5, col('#cfc7b6'), { solid: true });
      tall.add(v3(0, 24, 0), v3(0, 25, 0), 7.4, 7.4, col('#a39b8b'));
      tall.round(v3(0, 25, 0), 4.4, 0.06, 15, col('#39464a'), { sides: 4, solid: true });
      tall.add(v3(0, 40, 0), v3(0, 43, 0), 0.25, 0.25, col('#c9a24a')); tall.add(v3(-0.8, 41.9, 0), v3(0.8, 41.9, 0), 0.25, 0.25, col('#c9a24a'));
      site.group.add(tall.mesh(this.mat.stone, 'Town')); site.solids.push(...tall.solids);
      site.lights.push([c.x + t * 12 + s * 4, c.y + 20, c.z - s * 12 + t * 4, 22, 12, 4, 4]);
    }
    homes.forEach((q, n) => {
      const s = Math.sin(q.turn), t = Math.cos(q.turn), f = q.d / 2 + 1.5;
      site.lights.push([q.x + s * f, q.y + q.h - 1.2, q.z + t * f, 20, 10, 3.4, 2.4]);
      if (n % 2) site.lights.push([q.x - s * f, q.y + q.h - 2, q.z - t * f, 18, 11, 5, 2]);
      site.solids.push(solidBox(v3(q.x, q.y + (q.h + q.d * 0.25) / 2, q.z), q.turn, q.w / 2, (q.h + q.d * 0.25) / 2, q.d / 2));
    });
    site.group.add(many(this.box, this.mat.wall, homes, 'Town'), many(this.gable, this.mat.roof, homes.map(q => ({ ...q, y: q.y + q.h - 0.05, w: q.w * 1.1, h: q.d * 0.48, d: q.d * 1.18, color: q.roof })), 'Town'));
  }

  // A strip laid on the drawn ground. path(z): distance from the river's middle.
  ribbon(path, z0, z1, x0, wide, material, step = 5, lift = 0.3, ACROSS = 4) {
    const n = Math.round(Math.abs(z1 - z0) / step), pos = [], nor = [], lane = [], index = [], normal = v3();
    for (let i = 0; i <= n; i++) {
      const z = z0 + (z1 - z0) * i / n, tilt = (riverX(z + 4) + path(z + 4) - riverX(z - 4) - path(z - 4)) / 8, l = Math.hypot(1, tilt);
      for (let j = 0; j <= ACROSS; j++) {
        const e = (j / ACROSS - 0.5) * wide, x = riverX(z) + path(z) + e / l, zz = z - e * tilt / l;
        pos.push(x - x0, meshHeight(x, zz, normal) + lift, zz - z0); nor.push(normal.x, normal.y, normal.z); lane.push(e, (z0 - z));
        if (i && j) { const a = i * (ACROSS + 1) + j; index.push(a - ACROSS - 2, a - ACROSS - 1, a - 1, a - ACROSS - 1, a, a - 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a, s] of [['position', pos, 3], ['normal', nor, 3], ['lane', lane, 2]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, s));
    if (z1 > z0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
    g.setIndex(index); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.position.set(x0, 0, z0); m.receiveShadow = true; m.name = 'Road';
    return m;
  }

  // A road along each bank, street lamps near the towns, and cars that keep driving.
  * roads(site) {
    const z0 = site.z + EVERY / 2, z1 = site.z - EVERY / 2, N = 260, cars = [], posts = builder(site.origin);
    const track = [-1, 1].map(side => {
      site.group.add(this.ribbon(() => side * LANE, z0, z1, site.x, 9.4, this.mat.road));
      return Float32Array.from({ length: N + 1 }, (_, i) => { const z = lerp(z0, z1, i / N); return meshHeight(riverX(z) + side * LANE, z) + 0.35; });
    });
    yield;
    for (const side of [-1, 1]) for (let i = -13; i <= 13; i++) {
      const z = site.z + i * 34, x = riverX(z) + side * (LANE + 6), y = meshHeight(x, z);
      if (Math.abs(i) < 1) continue;
      posts.at(x - site.x, y, z - site.z);
      posts.add(v3(0, -1, 0), v3(0, 7.5, 0), 0.2, 0.2, STEEL); posts.add(v3(0, 7.5, 0), v3(-side * 2.6, 7.9, 0), 0.16, 0.16, STEEL);
      site.lights.push([x - side * 2.6, y + 7.6, z, 24, 12.5, 4.5, 2.8]);
    }
    site.group.add(posts.mesh(this.mat.steel, 'Town'));
    for (let i = 0; i < 54; i++) cars.push({ side: i % 2, way: hash(i, site.k + 1.1) < 0.5 ? 1 : -1, u: hash(i, site.k + 2.2), speed: 15 + 13 * hash(i, site.k + 3.3) });
    const body = many(this.carBody, this.mat.car ??= new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.3 }), cars.map((c, i) => ({ x: 0, y: 0, z: 0, w: 1, h: 1, d: 1, color: ['#b8bcc0', '#22262b', '#7d1f1a', '#1e3a5c', '#d7d2c6', '#4b4f45'][i % 6] })), 'Cars');
    body.frustumCulled = false;
    const glow = points(cars.flatMap(() => [[0, 0, 0, 30, 24, 15, 1.9], [0, 0, 0, 26, 1.8, 0.7, 1.5]]), site.origin, this.mat.lamp), where = glow.geometry.attributes.position, o = new THREE.Object3D();
    glow.frustumCulled = false;
    site.group.add(body, glow);
    const drive = time => {
      cars.forEach((c, i) => {
        const u = (((c.u + c.way * c.speed * time / EVERY) % 1) + 1) % 1, z = lerp(z0, z1, u), i0 = Math.min(N - 1, Math.floor(u * N)), f = u * N - i0, y = lerp(track[c.side][i0], track[c.side][i0 + 1], f);
        const slope = (riverX(z - 3) - riverX(z + 3)) / 6, x = riverX(z) + (c.side ? LANE : -LANE) + c.way * 1.8; // keep right
        o.position.set(x, y, z); o.rotation.y = Math.atan2(-slope * c.way, c.way) + 0; o.updateMatrix(); body.setMatrixAt(i, o.matrix);
        for (const [k, e] of [[0, 2.4], [1, -2.4]]) where.setXYZ(i * 2 + k, x - site.x + slope * c.way * e, y + 0.8, z - site.z - c.way * e);
      });
      body.instanceMatrix.needsUpdate = where.needsUpdate = true;
    };
    drive(this.time);
    site.moving.push(drive);
  }

  // Sailing boats and jetties along the water.
  boats(site) {
    const b = builder(site.origin), list = [], HULLS = ['#e8e2d6', '#7a2a20', '#23384c', '#3d5a4a'];
    for (let i = 0; i < 16; i++) {
      const z = site.z + (hash(i, site.k + 0.7) - 0.5) * EVERY * 0.96, side = hash(i, site.k + 1.7) < 0.5 ? -1 : 1, x = riverX(z) + side * (20 + 14 * hash(i, site.k + 2.9));
      if (Math.abs(z - site.z) < 40) continue;
      const turn = Math.atan2(riverX(z + 5) - riverX(z - 5), 10) + (hash(i, site.k + 5.1) - 0.5) * 0.6 + (i % 2 ? Math.PI : 0), paint = col(HULLS[i % 4]);
      b.at(x - site.x, 0, z - site.z, turn);
      b.add(v3(0, 0.4, 4), v3(0, 0.4, -1), 2.6, 1.6, paint, { solid: true }); b.add(v3(0, 0.4, -1), v3(0, 0.7, -5), 2.6, 1.6, paint, { w2: 0.15, h2: 1.2 });
      b.add(v3(0, 1.4, 2.6), v3(0, 1.4, -0.2), 1.6, 0.8, col('#cbbfa8')); b.add(v3(0, 1, -0.6), v3(0, 12.5, -0.6), 0.16, 0.16, STEEL); b.add(v3(0, 2.4, -0.5), v3(0, 2.4, 4), 0.14, 0.14, STEEL);
      list.push({ x: x - site.x, z: z - site.z, turn });
      site.lights.push([x, 12.8, z, 14, 12, 9, 1.4]);
    }
    site.group.add(b.mesh(this.mat.steel, 'Boats')); site.solids.push(...b.solids);
    const pos = [], color = [], q = v3();
    for (const s of list) for (const tri of [[[0, 2.6, -0.4], [0, 12.2, -0.4], [0.7, 2.6, 3.9]], [[0, 1.6, -4.8], [0, 11, -0.8], [0.8, 2.2, -0.9]]]) for (const p of tri) { q.set(...p).applyAxisAngle(THREE.Object3D.DEFAULT_UP, s.turn); pos.push(q.x + s.x, q.y, q.z + s.z); color.push(0.82, 0.78, 0.7); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.computeVertexNormals();
    const sails = new THREE.Mesh(g, this.mat.plain);
    sails.position.copy(site.origin); sails.castShadow = true; sails.name = 'Boats';
    site.group.add(sails);
  }
}
