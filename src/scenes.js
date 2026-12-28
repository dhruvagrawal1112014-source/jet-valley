// The scenes between bridges. Each is built in small steps (yield), so loading never stutters.
import * as THREE from 'three';
import { heightAt, riverX } from './terrain.js';
import { castleSide, hash } from './layout.js';
import { builder, many, points, solidBox, v3, col } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0), RED = [30, 1.6, 0.8, 5], WARM = [24, 12, 4.2, 3];
const slopeAt = z => Math.atan2(riverX(z + 5) - riverX(z - 5), 10);
const pick = (list, h) => list[Math.floor(h * list.length) % list.length];
const lowest = (x, z, r) => Math.min(...[[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]].map(([a, b]) => heightAt(x + a, z + b)));

function add(site, mesh, solids = []) { site.group.add(mesh); site.solids.push(...solids); }

// Skyscrapers on both banks, tallest in the middle, with fireworks above.
function* city(world, site, k) {
  const boxes = [], drums = [], b = builder(site.origin), LONG = 690;
  const block = (list, q, turn) => {
    list.push({ ...q, turn });
    site.solids.push(solidBox(v3(q.x, q.y + q.h / 2, q.z), turn, q.w / 2 * (list === drums ? 0.88 : 1), q.h / 2, q.d / 2 * (list === drums ? 0.88 : 1)));
  };
  let n = 0;
  for (const side of [-1, 1]) for (let z = site.z + LONG; z >= site.z - LONG; z -= 54) for (const d of [116, 168, 220, 276]) {
    n++;
    const h = i => hash(n + i * 7.7, k + 11.3), px = riverX(z) + side * (d + (h(1) - 0.5) * 8), pz = z + (h(2) - 0.5) * 8, low = lowest(px, pz, 17);
    if (low > 105 || h(3) < 0.07) continue;
    const turn = slopeAt(z) + (h(4) < 0.12 ? 0.4 : 0), u = (z - site.z) / LONG, middle = Math.exp(-((u / 0.42) ** 2));
    const w = 25 + 13 * h(5), dd = 25 + 13 * h(6), y = low - 4, tall = (26 + 34 * h(7) + 165 * middle * h(8) ** 0.8 * (d < 230 ? 1 : 0.6)) + 6;
    const color = pick(['#b9ab98', '#8f8b88', '#a77a5f', '#c9c0b0', '#6f7780', '#94806c'], h(9)), at = { x: px, z: pz, color };
    b.at(px - site.x, y, pz - site.z, turn);
    let top = tall, lights = null;
    if (tall > 150 && h(10) < 0.4) { // round glass tower
      block(drums, { ...at, y, w: w * 1.05, d: w * 1.05, h: tall }, turn);
      b.round(v3(0, tall, 0), w * 0.5, w * 0.36, 7, col('#6b655e')); b.round(v3(0, tall + 7, 0), w * 0.2, 0.4, 24, col('#7d776f'), { solid: true }); lights = tall + 33;
    } else if (tall > 95) { // set-backs, then a crown
      const s1 = 0.45 + 0.2 * h(11), s2 = 0.76 + 0.1 * h(12);
      block(boxes, { ...at, y, w, d: dd, h: tall * s1 }, turn); block(boxes, { ...at, y: y + tall * s1, w: w * 0.8, d: dd * 0.8, h: tall * (s2 - s1) }, turn); block(boxes, { ...at, y: y + tall * s2, w: w * 0.58, d: dd * 0.58, h: tall * (1 - s2) }, turn);
      for (const [s, f] of [[s1, 1], [s2, 0.8], [1, 0.58]]) b.add(v3(0, tall * s, 0), v3(0, tall * s + 1.2, 0), w * f + 0.8, dd * f + 0.8, col('#6b655e'));
      if (h(13) < 0.6) { b.round(v3(0, tall + 1, 0), w * 0.24, 0.3, 34, col('#8a8378'), { sides: 4, solid: true }); lights = tall + 36; } else { b.add(v3(0, tall, 0), v3(0, tall + 6, 0), w * 0.34, dd * 0.34, col('#7c756c'), { solid: true }); lights = tall + 8; }
    } else {
      block(boxes, { ...at, y, w, d: dd, h: tall }, turn);
      b.add(v3(0, tall, 0), v3(0, tall + 1, 0), w + 0.5, dd + 0.5, col('#6b655e'));
      for (let i = 0; i < 3; i++) b.add(v3((h(20 + i) - 0.5) * w * 0.6, tall + 1, (h(24 + i) - 0.5) * dd * 0.6), v3((h(20 + i) - 0.5) * w * 0.6, tall + 3 + 2 * h(28 + i), (h(24 + i) - 0.5) * dd * 0.6), 3 + 3 * h(30 + i), 3 + 3 * h(33 + i), col('#8d877d'));
      if (h(15) < 0.3) { b.round(v3(w * 0.25, tall + 3, dd * 0.2), 2.4, 2.4, 4, col('#6a4a35')); b.round(v3(w * 0.25, tall + 7, dd * 0.2), 2.6, 0.1, 2, col('#4a3527')); }
    }
    if (lights) site.lights.push([px, y + lights, pz, ...RED]);
    if (n % 9 === 0) yield;
  }
  yield;
  for (const side of [-1, 1]) {
    add(site, world.ribbon(() => side * 198, site.z + LONG + 27, site.z - LONG - 27, site.x, 224, world.mat.paving, 6, 0.7, 26)); yield;
    for (let z = site.z + LONG + 27; z > site.z - LONG - 27; z -= 54) for (const d of [148, 200]) { const x = riverX(z) + side * d; if (heightAt(x, z) < 95) for (const e of [-7, 7]) site.lights.push([x + e, heightAt(x, z) + 7.5, z + e, 24, 12.5, 4.5, 2.6]); }
  }
  // The tallest one, a tapering spire beside the river.
  {
    const side = hash(k, 2.1) < 0.5 ? -1 : 1, x = riverX(site.z) + side * 142, z = site.z + 27, y = lowest(x, z, 20) - 4, turn = slopeAt(z) + Math.PI / 4;
    let at = 0;
    for (const [w, h] of [[44, 70], [37, 66], [30, 58], [23, 48], [16, 34]]) {
      block(boxes, { x, z, y: y + at, w, d: w, h, color: '#c8b48f' }, turn); at += h;
      b.at(x - site.x, y, z - site.z, turn).add(v3(0, at - 1, 0), v3(0, at + 1.5, 0), w + 1.4, w + 1.4, col('#b08a4a'));
    }
    b.round(v3(0, at, 0), 6, 0.4, 62, col('#c2a25c'), { sides: 8, solid: true });
    site.lights.push([x, y + at + 63, z, ...RED], [x, y + at + 30, z, ...RED]);
  }
  // Walls along the water with a row of lamps.
  for (const side of [-1, 1]) for (let z = site.z + LONG; z > site.z - LONG; z -= 26) {
    const a = v3(riverX(z) + side * 57 - site.x, 6.2, z - site.z), c = v3(riverX(z - 26) + side * 57 - site.x, 6.2, z - 26 - site.z);
    b.at(0, 0, 0).add(a, c, 3, 11, col('#9a9184')); b.add(a.clone().setY(12.4), c.clone().setY(12.4), 0.3, 1.3, col('#6d665c'));
    b.add(a.clone().setY(11), a.clone().setY(17), 0.22, 0.22, col('#2f2c2a')); site.lights.push([a.x + site.x, 17.3, a.z + site.z, ...WARM]);
  }
  yield;
  add(site, b.mesh(world.mat.stone, 'City'), b.solids);
  add(site, many(world.box, world.mat.tower, boxes, 'City')); add(site, many(world.drum, world.mat.drum, drums, 'City'));
  yield;
  const pos = [], fly = [], shell = [], q = v3();
  for (let s = 0; s < 6; s++) for (let i = 0; i < 260; i++) {
    const a = hash(i, 1.3) * 6.283, y = hash(i, 2.7) * 2 - 1, r = Math.sqrt(1 - y * y), z = -400 + s * 160, x = riverX(site.z + z) - site.x + (s % 2 ? 95 : -95);
    q.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(0.82 + 0.18 * hash(i, 5.5));
    pos.push(x, 285 + 35 * hash(s, 3.1), z); fly.push(q.x, q.y, q.z); shell.push(s * 0.173 + hash(k, s) * 0.1, 88 + 30 * hash(s, 8.8), hash(i, 9.9), i % 3 ? 0 : 1);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a, size] of [['position', pos, 3], ['fly', fly, 3], ['shell', shell, 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));
  const show = new THREE.Points(g, world.mat.sparks);
  show.position.copy(site.origin); show.frustumCulled = false; show.name = 'Fireworks'; show.renderOrder = 4;
  add(site, show);
}

// A working port: container ships, cranes, stacks of boxes and a lighthouse.
function* harbour(world, site, k) {
  const b = builder(site.origin), PAINTS = ['#a33b26', '#28557a', '#c98a2b', '#3f6b4c', '#b9b4aa', '#7a2f52', '#d0c9bb'].map(col), CRANE = col('#c9611f'), DARK = col('#2a2c30');
  const side = hash(k, 6.6) < 0.5 ? -1 : 1, X = (z, d) => riverX(z) + side * d - site.x;
  // Quay
  for (let z = 380; z > -380; z -= 20) { const a = v3(X(site.z + z, 60), 4.5, z), c = v3(X(site.z + z - 20, 60), 4.5, z - 20); b.at(0, 0, 0).add(a, c, 22, 12, col('#8b857b'), { solid: true }); b.add(a.clone().add(v3(-side * 11, 6, 0)), c.clone().add(v3(-side * 11, 6, 0)), 0.8, 0.7, col('#d0a02c')); }
  yield;
  const ship = (d, z, turn, paint, seed) => {
    b.at(X(site.z + z, d), 0, z, turn);
    b.add(v3(0, 3.6, 52), v3(0, 3.6, -36), 17, 9.5, paint, { solid: true }); b.add(v3(0, 3.6, -36), v3(0, 4.6, -58), 17, 9.5, paint, { w2: 1, h2: 11, solid: true });
    b.add(v3(0, 0, 52.2), v3(0, 0, -36), 17.2, 3.4, col('#6d1f16')); b.add(v3(0, 0, -36), v3(0, 0, -56), 17.2, 3.4, col('#6d1f16'), { w2: 1 });
    b.add(v3(0, 8.3, 40), v3(0, 25, 40), 15, 9, col('#ddd6c8'), { solid: true }); b.add(v3(0, 22, 40), v3(0, 24, 40), 15.4, 9.4, DARK); b.add(v3(-10, 26, 38), v3(10, 26, 38), 5, 1.4, col('#ddd6c8'), { solid: true });
    b.add(v3(0, 25, 46), v3(0, 33, 46), 4.6, 5.5, paint, { solid: true }); b.add(v3(0, 26, 38), v3(0, 38, 38), 0.4, 0.4, DARK);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) for (let l = 0; l < 2 + Math.floor(hash(r * 7 + c, seed) * 3); l++) b.add(v3(-6.3 + c * 2.52, 9.7 + l * 2.6, 27 - r * 12.6), v3(-6.3 + c * 2.52, 9.7 + l * 2.6, 15 - r * 12.6), 2.44, 2.5, pick(PAINTS, hash(r * 31 + c * 5 + l, seed)));
    b.solid(v3(0, 13.5, 27), v3(0, 13.5, -36), 16, 11);
    const s = Math.sin(turn), t = Math.cos(turn), light = (x, y, zz, c) => site.lights.push([X(site.z + z, d) + site.x + x * t + zz * s, y, site.z + z - x * s + zz * t, ...c]);
    for (let i = -2; i <= 2; i++) light(i * 3, 20, 35.2, [18, 11, 5, 1.6]);
    light(0, 38.5, 38, RED); light(0, 14, -55, WARM); light(9, 26, 38, [2, 22, 6, 2.4]); light(-9, 26, 38, [26, 2, 1.5, 2.4]);
  };
  ship(37, 120, slopeAt(site.z + 120), col('#1d3a55'), 1.5); yield;
  ship(37, -150, slopeAt(site.z - 150) + Math.PI, col('#7d2a1e'), 2.5); yield;
  // Ship-to-shore cranes reaching over the decks
  for (const z of [215, 130, 45, -95, -180, -260]) {
    b.at(X(site.z + z, 62), 10.5, z, slopeAt(site.z + z));
    const o = -side, up = hash(z, k) < 0.34;
    for (const x of [-7, 7]) for (const q of [-7, 7]) b.add(v3(x, 0, q), v3(x, 39, q), 1.4, 1.4, CRANE, { solid: true });
    for (const q of [-7, 7]) { b.add(v3(-7, 12, q), v3(7, 12, q), 1.2, 1.6, CRANE); b.add(v3(-7, 13, q), v3(7, 38, q), 0.6, 0.6, CRANE); b.add(v3(-o * 20, 40, q * 0.5), v3(o * 9, 40, q * 0.5), 1.4, 2.4, CRANE, { solid: true }); }
    for (const x of [-7, 7]) b.add(v3(x, 39, -7), v3(x, 39, 7), 1.2, 1.8, CRANE);
    b.add(v3(o * 6, 40, 0), v3(o * 3, 61, 0), 1.2, 5, CRANE, { solid: true }); b.add(v3(-o * 13, 42.5, -3), v3(-o * 13, 42.5, 3), 8, 5, col('#dcd5c6'), { solid: true });
    const tip = up ? v3(o * 26, 78, 0) : v3(o * 47, 40, 0);
    for (const q of [-3, 3]) b.add(v3(o * 9, 40, q), tip.clone().setZ(q), 1, 2, CRANE, { solid: true });
    b.add(v3(o * 3, 61, 0), tip, 0.3, 0.3, DARK); b.add(v3(o * 3, 61, 0), v3(-o * 19, 41, 0), 0.3, 0.3, DARK);
    if (!up) { b.add(v3(o * 27, 39, 0), v3(o * 27, 22, 0), 0.25, 0.25, DARK); b.add(v3(o * 27, 20.6, -6), v3(o * 27, 20.6, 6), 2.5, 2.6, pick(PAINTS, hash(z, 3)), { solid: true }); }
    const s = slopeAt(site.z + z); site.lights.push([X(site.z + z, 62) + site.x + o * 3 * Math.cos(s), 72.5, site.z + z - o * 3 * Math.sin(s), ...RED], [X(site.z + z, 62) + site.x, 48, site.z + z, 30, 22, 13, 4]);
  }
  yield;
  // Yard and sheds
  const sheds = [];
  for (let i = 0; i < 46; i++) {
    const z = 370 - (i % 23) * 32, d = i < 23 ? 104 : 134, x = X(site.z + z, d), y = lowest(x + site.x, site.z + z, 8) - 1, h = hash(i, k + 3.9);
    if (y > 60) continue;
    if (h < 0.22) { sheds.push({ x: x + site.x, y, z: site.z + z, w: 24, h: 10, d: 20, turn: slopeAt(site.z + z) + Math.PI / 2, color: pick(['#8f9aa0', '#a08a70', '#7a4c3c'], hash(i, 8)) }); continue; }
    b.at(x, y, z, slopeAt(site.z + z));
    const layers = 2 + Math.floor(h * 4);
    for (let l = 0; l < layers; l++) for (let c = 0; c < 6; c++) if (hash(i * 13 + c, l + k) > l * 0.16) b.add(v3(-7.5 + c * 3, 1.8 + l * 2.6, -6.1), v3(-7.5 + c * 3, 1.8 + l * 2.6, 6.1), 2.44, 2.5, pick(PAINTS, hash(i * 3 + c * 7 + l, 4.4)));
    b.solid(v3(0, layers * 1.3, -6), v3(0, layers * 1.3, 6), 17, layers * 2.6);
    if (i % 5 === 0) { b.add(v3(10.5, 0, 0), v3(10.5, 24, 0), 0.5, 0.5, DARK); site.lights.push([x + site.x + 10.5, y + 24.5, site.z + z, 34, 25, 15, 5]); }
  }
  for (const q of sheds) site.solids.push(solidBox(v3(q.x, q.y + 7, q.z), q.turn, q.w / 2, 7, q.d / 2));
  add(site, many(world.box, world.mat.wall, sheds, 'Harbour')); add(site, many(world.gable, world.mat.roof, sheds.map(q => ({ ...q, y: q.y + q.h, w: q.w * 1.04, h: 5, d: q.d * 1.06, color: '#5a5f63' })), 'Harbour'));
  yield;
  world.homes(site, { z: site.z, near: 20, far: 560, count: 46, seed: k + 140, side: -side });
  yield;
  // Lighthouse on its own rock across the water, sweeping two beams
  const z = -470, lx = riverX(site.z + z) - side * 60;
  b.at(lx - site.x, 0, z);
  b.round(v3(0, -8, 0), 15, 11, 14, col('#6f695f'), { sides: 9, solid: true });
  for (let i = 0; i < 5; i++) b.round(v3(0, 6 + i * 8, 0), 5.2 - i * 0.42, 4.78 - i * 0.42, 8, i % 2 ? col('#a83224') : col('#e4ddcf'), { sides: 20, solid: true });
  b.round(v3(0, 46, 0), 4.6, 4.6, 0.8, DARK, { sides: 20 }); b.round(v3(0, 46.8, 0), 2.3, 2.3, 4, col('#f2d9a0')); b.round(v3(0, 50.8, 0), 3, 0.2, 3, col('#a83224'), { solid: true });
  site.lights.push([lx, 48.8, site.z + z, 60, 42, 20, 13]);
  add(site, b.mesh(world.mat.steel, 'Harbour'), b.solids);
  const cone = new THREE.ConeGeometry(11, 210, 20, 1, true).translate(0, -105, 0).rotateX(Math.PI / 2), beam = new THREE.Group();
  world.mat.beam ??= new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float far, rim; void main() { far = -position.z / 210.; vec4 v = modelViewMatrix * vec4(position, 1.); rim = abs(dot(normalize(normalMatrix * normal), normalize(v.xyz))); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying float far, rim; void main() { float a = pow(1. - abs(far), 2.) * pow(rim, 2.5); gl_FragColor = vec4(vec3(1.5, 1.05, .5) * a, 1.); }' });
  for (const t of [0, Math.PI]) { const m = new THREE.Mesh(cone, world.mat.beam); m.rotation.y = t; m.name = 'Harbour'; m.updateMatrix(); beam.add(m); }
  beam.position.set(lx, 48.8, site.z + z);
  site.group.add(beam);
  site.moving.push(t => { beam.rotation.y = t * 0.7; });
}

// A castle on a terrace above the river, with a village at its feet.
function* castle(world, site, k) {
  const b = builder(site.origin), side = castleSide(k), x = riverX(site.z) + side * 165, z = site.z, WALL = col('#a3937a'), PALE = col('#b8a98f'), ROOF = col('#3c4a56'), WOOD = col('#4a3222'), GOLD = col('#c9a24a');
  const heights = []; for (let a = -60; a <= 60; a += 20) for (let c = -60; c <= 60; c += 20) heights.push(heightAt(x + a, z + c));
  const low = Math.min(...heights), Y = Math.max(low + 10, heights.sort((p, q) => p - q)[Math.floor(heights.length * 0.72)]), turn = slopeAt(z);
  const at = (px, pz) => { const c = Math.cos(turn), s = Math.sin(turn); return [x + px * c + pz * s, z - px * s + pz * c]; };
  const lamp = (px, y, pz, c = WARM) => { const [a, d] = at(px, pz); site.lights.push([a, Y + y, d, ...c]); };
  b.at(x - site.x, Y, 0, turn);
  b.add(v3(0, low - Y - 8, 0), v3(0, 0, 0), 122, 122, col('#8d806b'), { w2: 112, h2: 112, solid: true }); // terrace
  // Slits of light, crenellations and a pointed roof on every round tower.
  const tower = (px, pz, r, h, roof, y0 = 0) => {
    b.round(v3(px, y0, pz), r * 1.12, r, h * 0.25, WALL, { sides: 18, cap: false }); b.round(v3(px, y0 + h * 0.25, pz), r, r, h * 0.75, WALL, { sides: 18 });
    b.solid(v3(px, y0, pz), v3(px, y0 + h, pz), r * 1.8, r * 1.8);
    b.round(v3(px, y0 + h - 1, pz), r, r * 1.2, 2.4, PALE, { sides: 18 });
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; b.add(v3(px + Math.sin(a) * r * 1.1, y0 + h + 1.4, pz + Math.cos(a) * r * 1.1), v3(px + Math.sin(a) * r * 1.1, y0 + h + 3.2, pz + Math.cos(a) * r * 1.1), 1.3, 1.3, PALE); }
    if (roof) { b.round(v3(px, y0 + h + 1.6, pz), r * 1.02, 0.1, r * 2.5, ROOF, { sides: 18, solid: true }); b.add(v3(px, y0 + h + r * 2.5, pz), v3(px, y0 + h + r * 2.5 + 5, pz), 0.2, 0.2, GOLD); b.add(v3(px, y0 + h + r * 2.5 + 4, pz), v3(px + 3.6, y0 + h + r * 2.5 + 3.7, pz), 0.12, 1.9, col('#9e2b1f')); }
    for (let i = 0; i < 7; i++) { const a = hash(i, px + pz) * 6.283, y = y0 + h * (0.25 + 0.65 * hash(i, px - pz)); b.add(v3(px + Math.sin(a) * r * 0.9, y, pz + Math.cos(a) * r * 0.9), v3(px + Math.sin(a) * r * 0.9, y + 2, pz + Math.cos(a) * r * 0.9), r * 0.24, r * 0.24, WOOD); lamp(px + Math.sin(a) * (r + 0.4), y + 1, pz + Math.cos(a) * (r + 0.4), [22, 10, 3, 1.8]); }
  };
  const wall = (a, c, d, e, h) => {
    b.add(v3(a, h / 2, c), v3(d, h / 2, e), 4, h, WALL, { solid: true });
    const len = Math.hypot(d - a, e - c); for (let i = 1.5; i < len; i += 3) for (const o of [-1.6, 1.6]) { const t = i / len, nx = (e - c) / len * o, nz = -(d - a) / len * o; b.add(v3(a + (d - a) * t + nx, h, c + (e - c) * t + nz), v3(a + (d - a) * t + nx, h + 1.8, c + (e - c) * t + nz), 1.3, 1.3, PALE); }
  };
  const R = 48;
  for (const [a, c] of [[-R, -R], [R, -R], [R, R], [-R, R]]) tower(a, c, 7, 27, true);
  yield;
  wall(-R, -R, R, -R, 15); wall(-R, R, R, R, 15); wall(R * side, -R, R * side, R, 15); wall(-R * side, -R, -R * side, -10, 15); wall(-R * side, 10, -R * side, R, 15);
  // Gatehouse facing the river
  for (const q of [-8, 8]) tower(-R * side, q, 4.6, 22, false);
  b.add(v3(-R * side, 14, -8), v3(-R * side, 14, 8), 6, 12, WALL, { solid: true }); b.add(v3(-R * side - side * 0.5, 0, 0), v3(-R * side - side * 0.5, 9, 0), 6.5, 8, WOOD);
  lamp(-R * side - side * 5, 11, -5.5); lamp(-R * side - side * 5, 11, 5.5);
  yield;
  // Keep, great hall and the high tower
  b.add(v3(side * 14, 0, -6), v3(side * 14, 40, -6), 30, 34, WALL, { solid: true });
  for (let i = 0; i < 11; i++) for (const o of [-1, 1]) { b.add(v3(side * 14 - 15 + i * 3, 40, -6 + o * 17), v3(side * 14 - 15 + i * 3, 42.4, -6 + o * 17), 1.6, 1.6, PALE); b.add(v3(side * 14 + o * 15, 40, -23 + i * 3.4), v3(side * 14 + o * 15, 42.4, -23 + i * 3.4), 1.6, 1.6, PALE); }
  for (const [a, c] of [[-1, -23], [29, -23], [29, 11], [-1, 11]]) tower(side * a, c, 4.8, 47, true);
  tower(side * 16, -8, 8, 40, true, 38);
  b.add(v3(-side * 16, 0, 26), v3(-side * 16, 15, 26), 40, 17, PALE, { solid: true });
  const [hx, hz] = at(-side * 16, 26); add(site, many(world.gable, world.mat.roof, [{ x: hx, y: Y + 15, z: hz, w: 42, h: 11, d: 19, turn, color: '#4a3a34' }], 'Castle')); site.solids.push(solidBox(v3(hx, Y + 18, hz), turn, 20, 4, 8));
  for (let i = 0; i < 9; i++) { b.add(v3(-side * 16 - 16 + i * 4, 5, 17.2), v3(-side * 16 - 16 + i * 4, 10.5, 17.2), 1.5, 0.6, WOOD); lamp(-side * 16 - 16 + i * 4, 8, 16.6, [24, 12, 4, 2.6]); }
  for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) for (const o of [-1, 1]) if (hash(r * 9 + i, o + k) < 0.6) lamp(side * 14 + o * 15.6, 8 + r * 8, -19 + i * 5, [20, 9.5, 3, 2]);
  yield;
  add(site, b.mesh(world.mat.stone, 'Castle'), b.solids);
  world.homes(site, { z: site.z, near: 30, far: 520, count: 46, seed: k + 50, side: -side, church: true });
  yield;
  world.homes(site, { z: site.z, near: 110, far: 520, count: 30, seed: k + 80, side, church: false });
  yield;
  balloons(world, site, k, 5, 520);
}

function balloons(world, site, k, count, spread) {
  world.balloon ??= (() => {
    const profile = [[0.6, -11], [1.6, -10.6], [4.4, -7], [7.3, -2.6], [8.6, 1.5], [8.2, 5], [6.2, 8], [3.2, 9.7], [0, 10.3]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(22), 32).toNonIndexed(), p = g.attributes.position, c = [];
    for (let i = 0; i < p.count; i += 3) { const a = Math.atan2(p.getX(i) + p.getX(i + 1) + p.getX(i + 2), p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)), y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, s = Math.floor((a / 6.2832 + 1) * 16) % 2, band = y > 0.5 && y < 3.4; for (let j = 0; j < 3; j++) c.push(...(band ? [0.85, 0.8, 0.66] : s ? [1, 1, 1] : [0.28, 0.26, 0.3])); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    return g;
  })();
  world.mat.cloth ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, emissive: '#ff8a3c', emissiveIntensity: 0.16 });
  const list = [], basket = builder(v3());
  for (let i = 0; i < count; i++) {
    const h = j => hash(i + j * 5.3, k + 21.7), z = site.z + (h(1) - 0.5) * 2 * spread, side = i % 2 ? 1 : -1, x = riverX(z) + side * (58 + 130 * h(2)), size = 0.9 + 0.5 * h(3), floor = heightAt(x, z);
    list.push({ x, z, y: Math.max(70, floor + 35) + 120 * h(4), size, phase: h(5) * 6.28, color: pick(['#c23b22', '#e0892b', '#2f6d8c', '#7b3f8a', '#3d7a4e', '#d8b23a'], h(6)), solid: { c: v3(), ball: true, r: 9 * size } });
  }
  basket.add(v3(0, -15.6, 0), v3(0, -13.8, 0), 2.4, 2.4, col('#6b4526')); for (const a of [-1, 1]) for (const c of [-1, 1]) basket.add(v3(a, -13.8, c), v3(a * 1.2, -10.4, c * 1.2), 0.1, 0.1, col('#2b2623'));
  const baskets = basket.mesh(world.mat.plain, ''), cloth = many(world.balloon, world.mat.cloth, list.map(q => ({ ...q, w: q.size, h: q.size, d: q.size })), 'Balloons'), cane = many(baskets.geometry, world.mat.plain, list.map(q => ({ ...q, w: q.size, h: q.size, d: q.size })), 'Balloons'), o = new THREE.Object3D();
  cloth.frustumCulled = cane.frustumCulled = false;
  site.group.add(cloth, cane);
  const flames = points(list.map(() => [0, 0, 0, 40, 17, 5, 4]), site.origin, world.mat.lamp), where = flames.geometry.attributes.position;
  flames.frustumCulled = false; site.group.add(flames);
  site.solids.push(...list.map(q => q.solid));
  const drift = t => {
    list.forEach((q, i) => {
      o.position.set(q.x + Math.sin(t * 0.05 + q.phase) * 7, q.y + Math.sin(t * 0.21 + q.phase) * 4, q.z); o.rotation.y = t * 0.06 + q.phase; o.scale.setScalar(q.size); o.updateMatrix();
      cloth.setMatrixAt(i, o.matrix); cane.setMatrixAt(i, o.matrix); q.solid.c.copy(o.position); where.setXYZ(i, o.position.x - site.x, o.position.y - 11.5 * q.size, o.position.z - site.z);
    });
    where.needsUpdate = cloth.instanceMatrix.needsUpdate = cane.instanceMatrix.needsUpdate = true;
  };
  drift(world.time);
  site.moving.push(drift);
}

// Wind turbines on the slopes and a balloon festival over the river.
function* wind(world, site, k) {
  const b = builder(site.origin), WHITE = col('#d9d6cf'), mills = [];
  for (let i = 0; i < 22 && mills.length < 15; i++) {
    const z = site.z + 760 - i * 70 + (hash(i, k + 1.2) - 0.5) * 30, side = i % 2 ? 1 : -1, x = riverX(z) + side * (150 + 130 * hash(i, k + 2.3)), y = heightAt(x, z);
    if (y > 150) continue;
    const h = 74 + 16 * hash(i, k + 4.5), turn = (hash(i, k + 6.1) - 0.5) * 0.5;
    b.at(x - site.x, y - 3, z - site.z, turn);
    b.round(v3(0, 0, 0), 5, 4.4, 4.4, col('#8f897e'), { sides: 12 }); b.round(v3(0, 4, 0), 2.7, 1.4, h - 4, WHITE, { sides: 16 }); b.solid(v3(0, 0, 0), v3(0, h, 0), 3.4, 3.4);
    b.add(v3(0, h + 1, -3), v3(0, h + 1, 5.5), 3, 3.2, WHITE, { solid: true }); b.round(v3(0, h - 0.7, 6.2), 1.2, 1.2, 3.4, WHITE, { sides: 10 });
    site.lights.push([x, y + h + 1, z, ...RED]);
    const blades = [0, 1, 2].map(() => ({ c: v3(), ax: v3(), ay: v3(), az: v3(), h: [1.4, 0.5, 17], r: 17.2 }));
    site.solids.push(...blades);
    mills.push({ x: x + Math.sin(turn) * 6.8, y: y - 3 + h + 1, z: z + Math.cos(turn) * 6.8, turn, speed: 1.1 + 0.6 * hash(i, 9.2), phase: hash(i, 3.8) * 6, blades });
  }
  yield;
  add(site, b.mesh(world.mat.stone, 'Turbines'), b.solids);
  world.blade ??= (() => { const q = builder(v3()); q.add(v3(0, 1, 0), v3(0, 10, 0), 1.6, 0.9, WHITE, { w2: 3.1, h2: 0.7 }); q.add(v3(0, 10, 0), v3(0, 36, 0), 3.1, 0.7, WHITE, { w2: 0.6, h2: 0.2 }); return q.mesh(world.mat.plain, '').geometry; })();
  const spin = new THREE.InstancedMesh(world.blade, world.mat.plain, mills.length * 3), o = new THREE.Object3D();
  spin.name = 'Turbines'; spin.castShadow = spin.receiveShadow = true; spin.frustumCulled = false; o.rotation.order = 'YXZ';
  site.group.add(spin);
  const turnBlades = t => {
    mills.forEach((m, i) => m.blades.forEach((s, j) => {
      o.position.set(m.x, m.y, m.z); o.rotation.set(0, m.turn, m.phase + t * m.speed + j * 2.0944); o.updateMatrix(); spin.setMatrixAt(i * 3 + j, o.matrix);
      o.matrix.extractBasis(s.ax, s.az, s.ay); s.c.set(m.x, m.y, m.z).addScaledVector(s.az, 18.5);
    }));
    spin.instanceMatrix.needsUpdate = true;
  };
  turnBlades(world.time);
  site.moving.push(turnBlades);
  yield;
  balloons(world, site, k, 17, 820);
  yield;
  world.homes(site, { z: site.z, near: 20, far: 620, count: 40, seed: k + 120, church: true });
}

// Natural rock arches to fly through, sea stacks and waterfalls.
const rockNoise = (p, s) => { let v = 0, a = 1; for (let i = 0; i < 4; i++) { v += a * Math.sin(p.x * s + 1.7 * i + 1.3 * Math.sin(p.y * s * 0.9 + i)) * Math.cos(p.z * s * 1.1 - i) * Math.sin(p.y * s * 0.8 + 2.1 * i); s *= 2.1; a *= 0.5; } return v; };
function* arches(world, site, k) {
  for (let i = 0; i < 4; i++) {
    const z = site.z + 570 - i * 380 + (hash(i, k + 1.4) - 0.5) * 90, x0 = riverX(z), turn = slopeAt(z) + (hash(i, k + 2.2) - 0.5) * 0.35, W = 122 + 24 * hash(i, k + 3.1), H = 158 + 46 * hash(i, k + 4.9), c = Math.cos(turn), s = Math.sin(turn);
    const spine = a => v3(-Math.cos(a) * W, Math.sin(a) ** 0.8 * H - 4, Math.sin(a * 2 + i) * 9), thick = a => 15 + 15 * Math.abs(Math.cos(a)) ** 1.6 + 3 * Math.sin(a * 5 + i * 2);
    const N = 84, M = 26, pos = [], index = [], t = v3(), side = v3(), up = v3(), p = v3(), n = v3(), world3 = v3();
    for (let j = 0; j <= N; j++) {
      const a = 0.02 + (Math.PI - 0.04) * j / N, q = spine(a), r = thick(a);
      t.subVectors(spine(Math.min(Math.PI - 0.001, a + 0.02)), spine(Math.max(0.001, a - 0.02))).normalize(); side.set(0, 0, 1); up.crossVectors(side, t).normalize(); side.crossVectors(t, up);
      for (let m = 0; m <= M; m++) {
        const f = m / M * Math.PI * 2; n.copy(side).multiplyScalar(Math.cos(f) * 1.15).addScaledVector(up, Math.sin(f));
        p.copy(q).addScaledVector(n, r); world3.set(x0 + p.x * c + p.z * s, p.y, z - p.x * s + p.z * c);
        const bump = rockNoise(m === M ? world3.clone() : world3, 0.045) * 6.5 + Math.sin(world3.y * 0.42) * 0.9;
        p.addScaledVector(n, bump);
        pos.push(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
        if (j && m) { const e = j * (M + 1) + m; index.push(e - M - 2, e - M - 1, e - 1, e - M - 1, e, e - 1); }
      }
      if (j % 4 === 2) { const q2 = spine(a - 0.07), q3 = spine(a + 0.07), w = v => v3(x0 + v.x * c + v.z * s, v.y, z - v.x * s + v.z * c), sb = builder(v3()); sb.solid(w(q2), w(q3), r * 2.05, r * 2); site.solids.push(...sb.solids); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
    const nn = g.attributes.normal; for (let j = 0; j <= N; j++) { const a = j * (M + 1), e = a + M; p.set(nn.getX(a) + nn.getX(e), nn.getY(a) + nn.getY(e), nn.getZ(a) + nn.getZ(e)).normalize(); nn.setXYZ(a, p.x, p.y, p.z); nn.setXYZ(e, p.x, p.y, p.z); }
    const m = new THREE.Mesh(g, world.mat.rock);
    m.position.set(x0, 0, z); m.castShadow = m.receiveShadow = true; m.name = 'Arches';
    add(site, m);
    yield;
  }
  // Stacks standing in the shallows and on the banks
  for (let i = 0; i < 16; i++) {
    const h = j => hash(i + j * 3.3, k + 31.1), z = site.z + 760 - i * 98, side = i % 2 ? 1 : -1, x = riverX(z) + side * (48 + 90 * h(1)), y0 = Math.min(0, heightAt(x, z)) - 6, tall = 34 + 78 * h(2) ** 1.5, r = 8 + 9 * h(3), g = new THREE.CylinderGeometry(r * 0.55, r * 1.25, tall, 22, 20).translate(0, tall / 2, 0), q = g.attributes.position, p = v3();
    if (Math.abs(x - riverX(z) - side * 80) < r + 8) continue; // the road
    const ground = Math.max(0, heightAt(x, z));
    for (let j = 0; j < q.count; j++) { p.fromBufferAttribute(q, j); const l = Math.hypot(p.x, p.z), d = 1 + 0.16 * Math.sin(p.y * 0.2 + i), b = rockNoise(p.clone().add(v3(x, 0, z)), 0.06) * 4; if (l > 0.1) q.setXYZ(j, p.x * d + p.x / l * b, p.y + ground - 6 + (p.y > tall - 1 ? b * 0.6 : 0), p.z * d + p.z / l * b); else q.setY(j, p.y + ground - 6 + b * 0.6); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, world.mat.rock); m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; m.name = 'Arches';
    add(site, m, [solidBox(v3(x, ground - 6 + tall / 2, z), 0, r * 0.95, tall / 2, r * 0.95)]);
  }
  yield;
  // Waterfalls: strips of white water down the steepest gullies
  for (let i = 0; i < 6; i++) {
    const z = site.z + 640 - i * 250, side = i % 2 ? -1 : 1, pos = [], nor = [], lane = [], index = [], n = v3(), p = v3(), last = v3();
    let run = 0, x = riverX(z) + side * 350, q = z, made = 0;
    for (let j = 0; j < 130; j++) {
      const e = 4, h = heightAt(x, q), gx = (heightAt(x + e, q) - heightAt(x - e, q)) / (2 * e), gz = (heightAt(x, q + e) - heightAt(x, q - e)) / (2 * e), l = Math.hypot(gx, gz) || 1;
      n.set(-gx, 1, -gz).normalize(); p.set(x, h, q); if (j) run += p.distanceTo(last); last.copy(p);
      for (let m = 0; m < 5; m++) { const w = (m / 4 - 0.5) * 11, ax = -gz / l * w, az = gx / l * w; pos.push(x + ax - site.x, Math.max(heightAt(x + ax, q + az), h - 1) + 0.9, q + az - site.z); nor.push(n.x, n.y, n.z); lane.push(w, run); if (j && m) { const a = j * 5 + m; index.push(a - 6, a - 5, a - 1, a - 5, a, a - 1); } }
      made = j;
      if (h < 0.5) break;
      x += -gx / l * 3.2 - side * 0.9; q += -gz / l * 3.2;
    }
    if (made < 5) continue;
    const g = new THREE.BufferGeometry();
    for (const [name, a, s] of [['position', pos, 3], ['normal', nor, 3], ['lane', lane, 2]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, s));
    g.setIndex(index);
    const m = new THREE.Mesh(g, world.mat.falls); m.position.copy(site.origin); m.receiveShadow = true; m.name = 'Waterfalls'; add(site, m);
  }
}

export const SCENES = { city, harbour, castle, wind, arches };
