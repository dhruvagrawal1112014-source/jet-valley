// Jet model (nose points to -Z) and arcade flight.
import * as THREE from 'three';
import { Stunts } from './stunts.js';
import { JETS } from './hangar.js';
import { heightAt, riverX } from './terrain.js';
import { fuselageSkin, panelSkin, intakeSkin, nozzleSkin, missileSkin, canopyGlass } from './jet-material.js';

export const CRUISE = 130, BOOST = 230, BRAKE = 75, CEILING = 900; // m/s, m

// Flat panel from [x, z] points, given a little thickness.
function panel(points, thick) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

const SIDE = 1.3; // m from the middle to each engine

// Slim body with a pointed nose, four front fins and four tail fins; the vertex colour marks the bands.
function missileGeometry() {
  const body = new THREE.LatheGeometry([[0, -1.6], [0.07, -1.4], [0.1, -1.15], [0.1, 1.4], [0.07, 1.45], [0, 1.45]].map(([r, z]) => new THREE.Vector2(r, z)), 10).rotateX(Math.PI / 2).toNonIndexed();
  const pos = [...body.attributes.position.array], nor = [...body.attributes.normal.array];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a), at = (r, z) => [c * r, s * r, z];
    for (const [z0, z1, z2, r] of [[-1, -0.7, -0.68, 0.3], [0.85, 1.2, 1.42, 0.42]]) for (const p of [at(0.08, z0), at(r, z1), at(0.08, z2), at(r, z1), at(r, z2), at(0.08, z2)]) { pos.push(...p); nor.push(-s, c, 0); }
  }
  const color = [];
  for (let i = 2; i < pos.length; i += 3) color.push(...(pos[i] < -1.2 ? [0.05, 0.05, 0.055] : Math.abs(pos[i] + 1.15) < 0.02 ? [0.5, 0.2, 0.03] : [0.55, 0.55, 0.53]));
  const g = new THREE.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', color]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return g;
}

// The white-hot face inside each nozzle and a short flame behind it.
function exhaust() {
  const group = new THREE.Group(), R = 0.75, disc = new THREE.RingGeometry(0, R, 28, 6), color = [];
  for (let i = 0; i < disc.attributes.position.count; i++) {
    const r = Math.hypot(disc.attributes.position.getX(i), disc.attributes.position.getY(i)) / R, k = 1 - r ** 3;
    color.push(8 + 25 * k, 1.7 + 17.5 * k, 0.2 + 6.5 * k * k);
  }
  disc.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  const hot = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const cone = new THREE.ConeGeometry(0.6, 4.2, 18, 8, true).rotateX(Math.PI / 2).translate(0, 0, 2.1), fade = [];
  for (let i = 0; i < cone.attributes.position.count; i++) { const k = (1 - cone.attributes.position.getZ(i) / 4.2) ** 3; fade.push(6 * k, 1.9 * k, 0.5 * k); }
  cone.setAttribute('color', new THREE.Float32BufferAttribute(fade, 3));
  const fire = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const s of [-1, 1]) { const a = new THREE.Mesh(disc, hot), b = new THREE.Mesh(cone, fire); a.position.set(s * SIDE, -0.1, 0); b.position.set(s * SIDE, -0.1, 0.05); group.add(a, b); }
  return group;
}

function buildModel() {
  const g = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
  };
  const profile = [[0, -8.5], [0.3, -7.4], [0.65, -5.5], [0.95, -3], [1.05, 0], [0.98, 3], [0.62, 5.4], [0.2, 6.6]];
  const fuselage = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 20).rotateX(Math.PI / 2);
  const skin = fuselageSkin(fuselage);
  // `part` tells hangar.js what it may reshape and repaint.
  const part = (m, name) => { m.userData.part = name; return m; };
  part(add(fuselage, skin), 'body').scale.set(1.15, 0.85, 1);
  // Two engines side by side, in the same painted skin.
  const engine = new THREE.LatheGeometry([[0.72, -1.8], [0.88, 0], [0.95, 3], [0.93, 5.6], [0.82, 6.6]].map(([r, z]) => new THREE.Vector2(r, z)), 20).rotateX(Math.PI / 2);
  for (let i = 0, p = engine.attributes.position, uv = engine.attributes.uv; i < p.count; i++) uv.setY(i, (p.getZ(i) + 8.5) / 15.1);
  add(new THREE.SphereGeometry(1, 20, 12), canopyGlass(), 0, 0.65, -3.2).scale.set(0.55, 0.6, 1.8);

  const WING = [[0.8, -3.2], [6.9, 3], [6.9, 4.3], [0.8, 4.6]], TAIL = [[1.6, 4.7], [4.5, 6.9], [4.5, 7.8], [1.6, 7]];
  const FIN = [[0, 3.6], [2.6, 6], [2.6, 7], [0, 6.6]];
  const sided = (points, thick) => [-1, 1].map(s => panel(points.map(([x, z]) => [s * x, z]), thick));
  const wings = sided(WING, 0.14), tails = sided(TAIL, 0.1), fins = [panel(FIN, 0.1), panel(FIN, 0.1)];
  const intake = new THREE.BoxGeometry(1.15, 1.3, 4.5);
  const wingMat = panelSkin(wings, WING), tailMat = panelSkin(tails, TAIL, { sooty: 0.6 }), finMat = panelSkin(fins, FIN, { sooty: 0.45 });
  const intakeMat = intakeSkin(intake), nozzleMat = nozzleSkin();
  const nozzle = new THREE.CylinderGeometry(0.74, 0.86, 1, 24, 1, true).rotateX(Math.PI / 2), pylon = new THREE.BoxGeometry(0.1, 0.45, 1.5);
  const missile = missileGeometry(), missileMat = missileSkin();
  [-1, 1].forEach((s, i) => {
    part(add(wings[i], wingMat, 0, -0.1, 0), 'wing');
    part(add(tails[i], tailMat), 'tail');
    add(engine, skin, s * SIDE, -0.1, 0).userData.engine = true;
    part(add(intake, intakeMat, s * SIDE, -0.2, -1.3), 'body');
    add(nozzle, nozzleMat, s * SIDE, -0.1, 6.95);
    // Missiles: one on the wingtip rail, two under the wing.
    for (const [x, y, z, size] of [[6.98, -0.03, 2.9, 0.8], [3.4, -0.62, 1.9, 1], [4.9, -0.55, 2.9, 0.9]]) {
      part(add(missile, missileMat, s * x, y, z), 'missile').scale.setScalar(size);
      if (x < 6) part(add(pylon, intakeMat, s * x, -0.28, z), 'pylon');
    }
    // Tail fin: a panel stood upright and canted outward.
    part(add(fins[i], finMat, s * 1.5, 0.55, 0), 'fin').rotation.z = Math.PI / 2 - s * 0.3;
  });
  const flame = exhaust();
  flame.position.z = 7;
  g.add(flame);
  g.userData.flame = flame;
  return g;
}

const STALL = 58, RIGHT = new THREE.Vector3(1, 0, 0);

export class Jet {
  constructor(scene) {
    this.stunts = new Stunts();
    this.tune = JETS[0]; // the chosen jet's strengths
    this.model = buildModel();
    this.model.rotation.order = 'YXZ';
    this.velocity = new THREE.Vector3();
    scene.add(this.model);
    this.respawn(0);
  }
  get position() { return this.model.position; }

  respawn(z) {
    this.position.set(riverX(z), 95, z);
    // Aim along the river.
    this.yaw = Math.atan2(riverX(z) - riverX(z - 200), 200);
    this.pitch = this.roll = 0;
    this.stunts.reset();
    this.over = 0;
    this.speed = CRUISE;
    this.crashed = false;
    this.model.visible = true;
    this.model.rotation.set(0, this.yaw, 0);
  }

  update(dt, input) {
    if (this.crashed) return;
    const ease = k => 1 - Math.exp(-k * dt);
    const s = this.stunts, swing = s.swing;
    s.update(dt, input, this, CEILING);
    if (s.guided) input = { ...input, x: 0, y: 0 };
    const target = s.move === 'cobra' && s.t < 1.1 ? STALL : input.boost ? BOOST * this.tune.boost : input.brake ? BRAKE : CRUISE;
    this.speed += (target - this.speed) * ease(target === STALL ? 2.4 : 1.2);
    this.roll += (-input.x * 1.15 - this.roll) * ease(3.5);
    this.pitch += (input.y * 0.75 - this.pitch) * ease(2.2);
    this.yaw += this.roll * 0.75 * this.tune.turn * dt; // banking turns the jet
    this.model.rotation.set(this.pitch, this.yaw, this.roll);
    this.velocity.set(0, 0, -this.speed).applyEuler(this.model.rotation);
    if (s.active) this.perform(s, swing);
    this.position.addScaledVector(this.velocity, dt);
    // A loop may go above the ceiling; afterwards the jet sinks back to it.
    if (s.guided) this.over = Math.max(CEILING, this.position.y);
    else this.over = Math.max(CEILING, this.over - 45 * dt);
    this.position.y = Math.min(this.position.y, this.over);
    const f = this.model.userData.flame, power = (this.speed - BRAKE) / (BOOST - BRAKE);
    f.scale.set(1, 1, 0.25 + power * 1.3 + Math.random() * 0.12);
    if (this.position.y < Math.max(0, heightAt(this.position.x, this.position.z)) + 2) {
      this.crash();
    }
  }
  // Lays the stunt over the normal flight.
  perform(s, [x0, y0]) {
    const base = this.model.quaternion.clone(), [x, y] = s.swing;
    this.velocity.set(0, 0, -this.speed).applyAxisAngle(RIGHT, s.mid).applyQuaternion(base);
    if (s.turn) this.position.add(new THREE.Vector3(x - x0, y - y0, 0).applyQuaternion(s.path).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw));
    this.model.quaternion.multiply(s.body);
  }
  crash() { this.crashed = true; this.model.visible = false; }
}
