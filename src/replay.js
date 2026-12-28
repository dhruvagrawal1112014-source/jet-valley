// Shows a crash again in slow motion from beside the point of impact, over and over until the next flight.
import * as THREE from 'three';
import { heightAt } from './terrain.js';

const BEFORE = 1.7, AFTER = 2.6, SLOW = 0.32; // s, s, speed
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Replay {
  constructor(jet, wreck, landmarks) { Object.assign(this, { jet, wreck, landmarks, on: false, past: [], time: 0 }); }
  record(dt) { // called with every step of normal flight
    this.time += dt;
    this.past.push({ t: this.time, p: this.jet.position.clone(), q: this.jet.model.quaternion.clone() });
    while (this.past.length > 2 && this.past[0].t < this.time - BEFORE - 0.3) this.past.shift();
  }
  clear() { this.past.length = 0; this.stop(); }
  crashed(hit) { this.hit = hit; this.at = this.jet.position.clone(); this.speed = this.jet.velocity.clone(); }

  start(camera) {
    if (this.past.length < 3) return false;
    const { at, speed } = this, way = speed.clone().setY(0).normalize(), side = V(-way.z, 0, way.x), clear = p => p.y > Math.max(0, heightAt(p.x, p.z)) + 4 && !this.landmarks.blocked(p, 3);
    const seen = p => { for (let i = 1; i < 12; i++) if (!clear(V().lerpVectors(p, at, i / 14))) return false; return true; };
    this.views = [];
    // Try places around the crash; keep those with an open line to it.
    for (const [back, out, up] of [[22, 34, 9], [22, -34, 9], [48, 26, 16], [48, -26, 16], [12, 52, 22], [12, -52, 22], [66, 14, 26], [80, 0, 38]]) { const p = at.clone().addScaledVector(way, -back).addScaledVector(side, out); p.y += up; if (clear(p) && seen(p)) this.views.push(p); }
    if (!this.views.length) this.views.push(at.clone().addScaledVector(way, -40).setY(Math.max(at.y, heightAt(at.x, at.z)) + 45));
    this.camera = camera; this.fov = camera.fov; this.on = true; this.round = -1; this.wreck.slow = true;
    this.begin();
    return true;
  }
  begin() { this.round++; this.now = -BEFORE; this.gone = false; this.wreck.active = this.wreck.group.visible = false; this.wreck.puffs.clear(); this.eye = this.views[this.round % this.views.length]; }

  step(dt) {
    const { jet, camera, past } = this, slow = dt * (this.now < -0.8 ? 0.65 : SLOW), end = past[past.length - 1].t;
    this.now += slow;
    if (this.now < 0) {
      const t = end + this.now, i = Math.max(1, past.findIndex(s => s.t >= t)), a = past[i - 1], b = past[i], f = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
      jet.position.lerpVectors(a.p, b.p, f); jet.model.quaternion.slerpQuaternions(a.q, b.q, f); jet.model.visible = true;
    } else {
      if (!this.gone) { this.gone = true; const l = past[past.length - 1]; jet.position.copy(this.at); jet.model.quaternion.copy(l.q); jet.velocity.copy(this.speed); this.wreck.start(jet, this.hit, this.landmarks); }
      jet.position.copy(this.at); jet.model.visible = false;
      this.wreck.update(slow, jet);
    }
    const look = jet.position.clone().addScaledVector(this.speed, Math.max(0, this.now) * 0.12);
    camera.position.copy(this.eye).addScaledVector(this.speed, this.now * 0.02);
    camera.up.set(0, 1, 0); camera.lookAt(look);
    camera.fov = 48; camera.updateProjectionMatrix();
    if (this.now > AFTER) this.begin();
    return slow;
  }
  stop() {
    if (!this.on) return;
    this.on = this.wreck.slow = false;
    this.camera.fov = this.fov; this.camera.updateProjectionMatrix();
    this.jet.position.copy(this.at);
  }
}
