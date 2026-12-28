// What the enemies look like: a raider and a war airship, each one merged mesh with painted corners.
import * as THREE from 'three';
import { maskSun } from './sunmask.js';

const flat = (points, thick) => new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: thick, bevelEnabled: false }).rotateX(-Math.PI / 2);
const lathe = (points, sides) => new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(r, z)), sides).rotateX(Math.PI / 2);

function merge(parts) {
  const pos = [], nor = [], color = [], c = new THREE.Color();
  for (const [geo, paint] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position;
    pos.push(...p.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < p.count; i++) { if (typeof paint === 'function') c.set(paint(p.getX(i), p.getY(i), p.getZ(i), i)); else c.set(paint); color.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', color]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  return g;
}
export function foeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide });
  m.onBeforeCompile = maskSun; m.customProgramCacheKey = () => 'foe';
  return m;
}
export function raider() {
  const BODY = '#23262b', RED = '#c4231a', EDGE = '#3b4047', both = f => [-1, 1].flatMap(f);
  return merge([
    [lathe([[0, -9], [0.35, -7.4], [0.85, -4.6], [1.15, -1], [1.2, 3], [0.95, 6.4]], 12).scale(1.25, 0.8, 1), (x, y, z) => (z < -7.2 ? RED : BODY)],
    [new THREE.SphereGeometry(1, 12, 8).scale(0.5, 0.55, 1.9).translate(0, 0.72, -3.4), '#e08a1e'],
    ...both(s => [
      [flat([[0.6, -4.5], [6.4, 4.6], [5.2, 5.4], [0.6, 5.2]].map(([x, z]) => [x * s, z]), 0.16), BODY],
      [flat([[5.2, 2.75], [6.4, 4.65], [5.2, 5.45], [4.6, 5.4]].map(([x, z]) => [x * s, z]), 0.2).translate(0, 0.02, 0), RED],
      [flat([[0.7, -5.4], [2.9, -3.9], [2.9, -3.2], [0.8, -3.6]].map(([x, z]) => [x * s, z]), 0.1).translate(0, 0.25, 0), RED],
      [flat([[0, 2.4], [2.7, 5.6], [2.7, 6.8], [0, 6.2]], 0.12).rotateZ(Math.PI / 2 - s * 0.45).translate(s * 1.1, 0.4, 0), (x, y) => (y > 2 ? RED : EDGE)],
      [lathe([[0.75, 1.5], [0.85, 5], [0.72, 7.2]], 12).translate(s * 0.95, -0.15, 0), EDGE],
      [new THREE.CylinderGeometry(0.1, 0.1, 3, 6).rotateX(Math.PI / 2).translate(s * 3.4, -0.35, 1.8), '#8a8d90'],
    ]),
  ]);
}
// Glowing nozzles, drawn additively in real light levels.
export function raiderFire() {
  const parts = [-1, 1].flatMap(s => [[new THREE.CircleGeometry(0.62, 14).translate(s * 0.95, -0.15, 7.1), 1], [new THREE.ConeGeometry(0.5, 3.6, 12, 1, true).rotateX(Math.PI / 2).translate(s * 0.95, -0.15, 8.9), 0.2]]);
  const g = merge(parts.map(([a]) => [a, '#fff'])), c = g.attributes.color; let i = 0;
  for (const [a, k] of parts) for (let n = (a.index ?? a.attributes.position).count; n--; i++) c.setXYZ(i, 26 * k, 6.5 * k, 2.4 * k);
  return g;
}
export const AIRSHIP = { long: 62, wide: 15 };
export function airship() {
  const { long: L, wide: R } = AIRSHIP, hull = [], gold = '#b98a35', dark = '#2b2e33';
  for (let i = 0; i <= 28; i++) { const t = i / 28; hull.push([R * Math.sin(Math.PI * t ** 0.86) ** 0.62, (t - 0.5) * 2 * L]); }
  const parts = [[lathe(hull, 28), (x, y, z, i) => { const a = Math.floor((Math.atan2(x, y) + Math.PI) / (Math.PI / 7)); return z < -L * 0.86 ? '#8f1f17' : Math.abs(((z + 200) % 22) - 11) < 1.6 ? gold : a % 2 ? '#5b5f66' : '#4a4e55'; }],
    [new THREE.BoxGeometry(6, 5, 34).translate(0, -R - 1.6, -8), dark], [new THREE.BoxGeometry(6.2, 1, 34.2).translate(0, -R - 0.6, -8), '#e7a23c'],
    [new THREE.BoxGeometry(8, 1.2, 20).translate(0, -R - 4.4, -8), gold]];
  for (let i = 0; i < 4; i++) parts.push([flat([[R * 0.45, L * 0.55], [R * 1.75, L * 0.82], [R * 1.75, L * 1.0], [R * 0.1, L * 0.95]], 0.8).rotateZ(i * Math.PI / 2 + Math.PI / 4), (x, y) => (Math.hypot(x, y) > R * 1.35 ? '#8f1f17' : dark)]);
  for (const s of [-1, 1]) for (const z of [-24, 20]) parts.push([lathe([[0, -7], [2.6, -5], [2.8, 3], [1.4, 6]], 12).translate(s * (R + 6), -5, z), dark], [new THREE.BoxGeometry(8, 0.8, 3).translate(s * (R + 1.5), -5, z), gold], [new THREE.CylinderGeometry(4.6, 4.6, 0.2, 18, 1, true).rotateX(Math.PI / 2).translate(s * (R + 6), -5, z + 6.2), gold]);
  return merge(parts);
}
