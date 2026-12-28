// Jet model (nose points to -Z) and arcade flight.
import * as THREE from 'three';
import { heightAt, riverX } from './terrain.js';
import { fuselageSkin, panelSkin, intakeSkin, nozzleSkin, canopyGlass } from './jet-material.js';

export const CRUISE = 130, BOOST = 230, BRAKE = 75, CEILING = 900; // m/s, m

// Flat panel from [x, z] points, given a little thickness.
function panel(points, thick) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function buildModel() {
  const g = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
  };
  const profile = [[0, -8.5], [0.3, -7.4], [0.65, -5.5], [0.95, -3], [1.1, 0], [1.1, 4], [0.85, 6.6]];
  const fuselage = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 20).rotateX(Math.PI / 2);
  add(fuselage, fuselageSkin(fuselage)).scale.set(1.15, 0.85, 1);
  add(new THREE.SphereGeometry(1, 20, 12), canopyGlass(), 0, 0.65, -3.2).scale.set(0.55, 0.6, 1.8);

  const WING = [[0.8, -2.5], [6.2, 3], [6.2, 4.2], [0.8, 4.4]], TAIL = [[0.7, 4.6], [3, 6.6], [3, 7.4], [0.7, 6.8]];
  const FIN = [[0, 3.6], [2.6, 6], [2.6, 7], [0, 6.6]];
  const sided = (points, thick) => [-1, 1].map(s => panel(points.map(([x, z]) => [s * x, z]), thick));
  const wings = sided(WING, 0.14), tails = sided(TAIL, 0.1), fins = [panel(FIN, 0.1), panel(FIN, 0.1)];
  const intake = new THREE.BoxGeometry(0.7, 0.9, 4.5);
  const wingMat = panelSkin(wings, WING), tailMat = panelSkin(tails, TAIL, { sooty: 0.6 }), finMat = panelSkin(fins, FIN, { sooty: 0.45 });
  const intakeMat = intakeSkin(intake);
  [-1, 1].forEach((s, i) => {
    add(wings[i], wingMat, 0, -0.1, 0);
    add(tails[i], tailMat);
    add(intake, intakeMat, s * 1.2, -0.25, 0.2);
    // Tail fin: a panel stood upright and canted outward.
    add(fins[i], finMat, s * 0.75, 0.4, 0).rotation.z = Math.PI / 2 - s * 0.3;
  });
  add(new THREE.CylinderGeometry(0.8, 0.95, 1, 20, 1, true).rotateX(Math.PI / 2), nozzleSkin(), 0, 0, 6.9);
  const flame = add(new THREE.ConeGeometry(0.62, 5, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 2.5),
    new THREE.MeshBasicMaterial({ color: '#ffab5c', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }), 0, 0, 7);
  flame.castShadow = flame.receiveShadow = false;
  flame.material.color.multiplyScalar(2.4); // offsets the camera exposure, so the flame keeps its brightness
  g.userData.flame = flame;
  return g;
}

export class Jet {
  constructor(scene) {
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
    this.speed = CRUISE;
    this.crashed = false;
    this.model.visible = true;
    this.model.rotation.set(0, this.yaw, 0);
  }

  update(dt, input) {
    if (this.crashed) return;
    const ease = k => 1 - Math.exp(-k * dt);
    const target = input.boost ? BOOST : input.brake ? BRAKE : CRUISE;
    this.speed += (target - this.speed) * ease(1.2);
    this.roll += (-input.x * 1.15 - this.roll) * ease(3.5);
    this.pitch += (input.y * 0.75 - this.pitch) * ease(2.2);
    this.yaw += this.roll * 0.75 * dt; // banking turns the jet
    this.model.rotation.set(this.pitch, this.yaw, this.roll);
    this.velocity.set(0, 0, -this.speed).applyEuler(this.model.rotation);
    this.position.addScaledVector(this.velocity, dt);
    this.position.y = Math.min(this.position.y, CEILING);
    const f = this.model.userData.flame, power = (this.speed - BRAKE) / (BOOST - BRAKE);
    f.scale.set(1, 1, 0.25 + power * 1.3 + Math.random() * 0.12);
    if (this.position.y < Math.max(0, heightAt(this.position.x, this.position.z)) + 2) {
      this.crashed = true;
      this.model.visible = false;
    }
  }
}
