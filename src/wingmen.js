// Two jets in loose formation, and vapour trails off every wingtip in hard turns.
// Company only: they follow the player and never touch anything.
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { SKY_GLSL, skyUniforms } from './sky.js';
import { MASK_GLSL, maskUniforms } from './sunmask.js';

const SLOTS = [new THREE.Vector3(-21, 0.5, -17), new THREE.Vector3(25, 6, -46)]; // right, up, back from the player, m
const TIP = 6.95, POINTS = 46;

export class Wingmen {
  constructor(scene, jet, landmarks) {
    this.landmarks = landmarks;
    const keep = jet.model.userData;
    jet.model.userData = {};
    this.all = SLOTS.map((slot, i) => {
      const model = jet.model.clone(true);
      model.rotation.order = 'YXZ';
      scene.add(model);
      return { model, slot, i, flame: model.children[jet.model.children.indexOf(keep.flame)], offset: slot.clone(), velocity: new THREE.Vector3(), roll: 0, was: null, now: null };
    });
    jet.model.userData = keep;
    this.time = 0;
    this.gone = false;
    this.trails = [jet, ...this.all].flatMap(who => [-1, 1].map(s => new Trail(scene, who, s)));
    this.reset(jet);
  }

  reset(jet) {
    for (const w of this.all) { w.offset.copy(w.slot); w.roll = 0; this.follow(w, jet, 0); w.was = this.pose(w); w.now = this.pose(w); }
    this.trails.forEach(t => t.clear());
  }
  pose(w) { return { p: w.model.position.clone(), q: w.model.quaternion.clone() }; }

  follow(w, jet, dt) {
    // The slot leans with the player's bank, and each pilot reacts a little late.
    const t = this.time, target = w.slot.clone(), lean = jet.roll * 0.45, ease = k => 1 - Math.exp(-k * dt), before = w.model.position.clone();
    target.set(w.slot.x * Math.cos(lean), w.slot.y + w.slot.x * Math.sin(lean) + jet.pitch * 9, w.slot.z);
    // Something in the way: line up ahead of the player, along the same safe path.
    if (dt && (w.look = (w.look ?? 0) - dt) <= 0) {
      w.look = 0.1;
      const ahead = v => new THREE.Vector3(-Math.sin(jet.yaw) * v, 0, -Math.cos(jet.yaw) * v).add(w.model.position), wide = new THREE.Vector3(w.slot.x, w.slot.y, w.slot.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, jet.yaw).add(jet.position);
      if ([10, 50, 95, 145, 200, 260].some(v => this.landmarks.blocked(ahead(v), 9) || this.landmarks.blocked(ahead(v).sub(w.model.position).add(wide), 9))) w.tuck = 1.2;
    }
    w.tuck = Math.max(0, (w.tuck ?? 0) - dt);
    if (w.tuck > 0) target.set(w.slot.x * 0.08, 1.5 + w.i * 2, -34 - w.i * 24);
    target.x += Math.sin(t * 0.55 + w.i * 2.1) * 1.3; target.y += Math.sin(t * 0.8 + w.i * 1.3) * 0.8; target.z += Math.sin(t * 0.37 + w.i) * 2.2;
    w.offset.lerp(target, dt ? ease(2.1) : 1);
    const p = (jet.stunts.guided ? w.model.position.copy(w.offset).applyQuaternion(jet.stunts.frame) : w.model.position.copy(w.offset)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, jet.yaw).add(jet.position);
    // Look ahead and stay well above the land.
    let floor = 0;
    for (const d of [0, 60, 130]) floor = Math.max(floor, heightAt(p.x - Math.sin(jet.yaw) * d, p.z - Math.cos(jet.yaw) * d));
    w.lift = dt ? w.lift + (Math.max(0, floor + 9 - p.y) - w.lift) * ease(3) : Math.max(0, floor + 9 - p.y);
    p.y = Math.max(p.y + w.lift, heightAt(p.x, p.z) + 5, 5);
    w.roll += (jet.roll * 1.05 + (target.x - w.offset.x) * -0.05 - w.roll) * (dt ? ease(2.6) : 1);
    w.model.rotation.set(jet.pitch * 0.9 + Math.sin(t * 0.9 + w.i * 3) * 0.012, jet.yaw, w.roll);
    if (jet.stunts.guided || jet.stunts.turn) w.model.quaternion.multiply(jet.stunts.body); // they fly the figure too
    if (dt) w.velocity.subVectors(p, before).divideScalar(dt);
  }

  update(dt, jet) {
    this.time += dt;
    if (!jet.crashed && this.gone) { this.gone = false; this.reset(jet); }
    for (const w of this.all) {
      w.was = w.now;
      if (jet.crashed) { // break away, climbing outwards
        this.gone = true;
        const out = Math.sign(w.slot.x);
        w.roll += (-out * 1.0 - w.roll) * (1 - Math.exp(-2.5 * dt));
        w.velocity.y += (42 - w.velocity.y) * (1 - Math.exp(-1.4 * dt));
        w.model.position.addScaledVector(w.velocity, dt);
        w.model.position.y = Math.max(w.model.position.y, heightAt(w.model.position.x, w.model.position.z) + 6);
        w.model.rotation.set(Math.min(0.5, w.model.rotation.x + 0.5 * dt), w.model.rotation.y - out * 0.35 * dt, w.roll);
      } else this.follow(w, jet, dt);
      w.now = this.pose(w);
      w.flame.scale.set(1, 1, 0.55 + 0.12 * Math.sin(this.time * 47 + w.i * 2) + (jet.speed - 130) * 0.006);
    }
    const pull = Math.min(1, Math.max(0, Math.abs(jet.roll) * 1.15 + Math.abs(jet.pitch) * 0.5 - 0.42 + jet.stunts.strain));
    for (const t of this.trails) t.update(dt, jet.crashed && t.who === jet ? 0 : pull);
  }

  // Part-way through the last step, for the sub-frames of a recording.
  place(t) { for (const w of this.all) { w.model.position.lerpVectors(w.was.p, w.now.p, t); w.model.quaternion.slerpQuaternions(w.was.q, w.now.q, t); } }
}

// A ribbon of cold air left behind a wingtip. It always faces the camera.
class Trail {
  constructor(scene, who, side) {
    Object.assign(this, { who, side, spots: [], strength: 0 });
    const g = new THREE.BufferGeometry(), index = [];
    for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.p = new Float32Array(POINTS * 6); this.d = new Float32Array(POINTS * 6); this.a = new Float32Array(POINTS * 6);
    g.setIndex(index);
    for (const [n, a] of [['position', this.p], ['dir', this.d], ['info', this.a]]) g.setAttribute(n, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    Trail.material ??= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...skyUniforms(), ...maskUniforms },
      vertexShader: `attribute vec3 dir, info; varying vec2 vInfo; varying vec3 vLight; ${SKY_GLSL}\n${MASK_GLSL}
        void main() {
          vec3 eye = normalize(position - cameraPosition), p = position + normalize(cross(dir, eye) + 1e-5) * info.x * info.y;
          vInfo = vec2(info.x, info.z); vLight = (skyLight + sunLight * sunlit(position) * (.35 + .9 * pow(max(dot(eye, sunDir), 0.), 4.))) / 3.1416;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: 'varying vec2 vInfo; varying vec3 vLight; void main() { float a = 1. - vInfo.x * vInfo.x; gl_FragColor = vec4(vLight, a * a * vInfo.y); }',
    });
    this.mesh = new THREE.Mesh(g, Trail.material);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.name = 'Vapour'; this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }
  clear() { this.spots.length = 0; this.mesh.visible = false; }
  update(dt, pull) {
    this.strength += (pull - this.strength) * (1 - Math.exp(-5 * dt));
    const tip = new THREE.Vector3(this.side * TIP, 0, 4.4).applyQuaternion(this.who.model.quaternion).add(this.who.model.position);
    for (const s of this.spots) s.age += dt;
    // The newest point rides on the wingtip; every 5 m it is left behind and a new one begins.
    if (this.spots.length > 1 && this.spots[1].p.distanceTo(tip) < 5) Object.assign(this.spots[0], { p: tip, s: this.strength, age: 0 });
    else this.spots.unshift({ p: tip, s: this.strength, age: 0 });
    this.spots.length = Math.min(this.spots.length, POINTS);
    const seen = this.mesh.visible = this.spots.length > 2 && this.spots.some(s => s.s > 0.02);
    if (!seen) return;
    const last = this.spots.length - 1, dir = new THREE.Vector3();
    for (let i = 0; i < POINTS; i++) {
      const s = this.spots[Math.min(i, last)], n = this.spots[Math.min(i + 1, last)], b = this.spots[Math.max(0, Math.min(i, last) - 1)], end = 1 - Math.min(i, last) / (POINTS - 1);
      dir.subVectors(b.p, n.p).normalize();
      for (const [k, e] of [[0, -1], [1, 1]]) {
        const at = (i * 2 + k) * 3;
        s.p.toArray(this.p, at); dir.toArray(this.d, at);
        this.a[at] = e; this.a[at + 1] = 0.05 + s.age * 0.32; this.a[at + 2] = 0.62 * s.s * end * Math.min(1, s.age * 30 + 0.3);
      }
    }
    for (const n of ['position', 'dir', 'info']) this.mesh.geometry.attributes[n].needsUpdate = true;
  }
}
