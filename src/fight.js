// The fight: raiders and airships, guns, homing missiles, locks, damage and explosions.
// play.js decides when they come and what they are worth.
import * as THREE from 'three';
import { heightAt, riverX } from './terrain.js';
import { EVERY, FIRST, bridgeZ, sceneOf } from './layout.js';
import { Puffs } from './wreck.js';
import { raider, raiderFire, airship, foeMaterial, AIRSHIP } from './foes.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), between = (a, b) => a + (b - a) * Math.random(), clamp = THREE.MathUtils.clamp;
const SHOTS = 160, ROCKETS = 14, FOES = 10, SCRAPS = 60, FORWARD = V(0, 0, -1), GUN_REACH = 850, LOCK_REACH = 1500;
const river = (z, off) => riverX(z) + off;

// Heights that are always clear on the line of the river: over the bridges, through the rock arches.
function clearHeight(z, y) {
  const k = Math.floor((FIRST - z) / EVERY), nearBridge = Math.min(Math.abs(z - bridgeZ(k)), Math.abs(z - bridgeZ(k + 1))) < 110;
  return clamp(y, 97, nearBridge ? 400 : sceneOf(k) === 'arches' ? 114 : 400);
}

export class Fight {
  constructor(scene, jet, foamMap, landmarks, events) {
    Object.assign(this, { scene, jet, landmarks, events, foes: [], shots: [], rockets: [], scraps: [], path: [], time: 0 });
    const paint = foeMaterial(), pool = (geo, mat, n, name) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.name = name; scene.add(m); return m; };
    this.body = pool(raider(), paint, FOES, 'Enemies'); this.body.castShadow = true;
    this.fire = pool(raiderFire(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), FOES, 'Enemies');
    this.ship = new THREE.Mesh(airship(), paint); this.ship.visible = false; this.ship.castShadow = this.ship.receiveShadow = true; this.ship.name = 'Airship'; scene.add(this.ship);
    this.tracers = pool(new THREE.BoxGeometry(0.16, 0.16, 11), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), SHOTS, 'Tracers');
    this.tubes = pool(new THREE.CylinderGeometry(0.16, 0.16, 3.2, 8).rotateX(Math.PI / 2), foeMaterialPlain(), ROCKETS, 'Missiles');
    this.torn = pool(new THREE.TetrahedronGeometry(0.9).scale(1, 0.25, 1), paint, SCRAPS, 'Debris');
    for (const m of [this.body, this.torn]) for (let i = 0; i < m.instanceMatrix.count; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
    for (let i = 0; i < SHOTS; i++) this.tracers.setColorAt(i, new THREE.Color(1, 1, 1));
    this.puffs = new Puffs(scene, foamMap);
    this.reset();
  }
  // Everything visible once, so its shaders are ready before the first fight.
  warm(on) { this.ship.visible = on; this.puffs.points.visible = true; for (const m of [this.body, this.fire, this.tracers, this.tubes, this.torn]) m.count = on ? 1 : 0; }

  reset() {
    this.foes.length = this.shots.length = this.rockets.length = this.scraps.length = this.path.length = 0;
    this.shield = this.jet.tune.shield; this.missiles = this.jet.tune.missiles; this.reload = 0; this.heat = this.side = 0; this.hurtAgo = 9;
    this.target = null; this.lock = 0; this.shake = 0; this.puffs.clear(); this.draw();
  }
  get danger() { return this.rockets.some(r => r.at === this.jet); }
  get tail() { return this.foes.some(f => f.kind === 'hunter' && f.delay < 2.4); }
  get way() { return Math.cos(this.jet.yaw) >= 0 ? -1 : 1; } // which way along the valley the player flies

  spawn(kind, i = 0) {
    if (this.foes.length >= FOES) return;
    const way = this.way, p = this.jet.position, far = kind === 'airship' ? 1300 : 700 + i * 70, z = p.z + way * far, level = clamp(p.y, 100, 300);
    const f = { kind, way, p: V(river(z, 0), kind === 'airship' ? 250 : level, z), v: V(0, 0, way * 120), q: new THREE.Quaternion(), bank: 0, phase: between(0, 6.28), gap: 115 + i * 50, off: 0, age: 0, delay: 3.8, next: between(2, 4), hp: kind === 'airship' ? 70 : kind === 'ace' ? 20 : 7, r: kind === 'airship' ? 20 : 7.5 };
    f.full = f.hp;
    if (kind === 'hunter') f.p.copy(this.path[0]?.p ?? p).setY(p.y + 200);
    this.foes.push(f);
    return f;
  }

  update(dt, ask, camera) {
    const j = this.jet;
    this.time += dt; this.hurtAgo += dt;
    this.shake *= Math.exp(-4 * dt);
    if (!j.crashed) {
      this.path.push({ t: this.time, p: j.position.clone(), q: j.model.quaternion.clone() });
      while (this.path.length > 2 && this.path[0].t < this.time - 5) this.path.shift();
      if (this.hurtAgo > 5) this.shield = Math.min(j.tune.shield, this.shield + 9 * dt);
      if (this.missiles < j.tune.missiles && (this.reload += dt) > 5) { this.missiles++; this.reload = 0; }
      this.aim(dt);
      this.guns(dt, ask);
      if (ask.missile) this.launch();
    } else { this.target = null; this.lock = 0; }
    for (const f of [...this.foes]) { f.age += dt; if (f.kind === 'airship') this.flyShip(f, dt); else if (f.kind === 'hunter') this.hunt(f, dt); else this.run(f, dt); if (!j.crashed && this.ram(f)) return; }
    this.fly(dt);
    this.home(dt);
    for (const s of this.scraps) { s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.a += s.w * dt; s.life -= dt; if (Math.random() < dt * 14 && s.life > 1) this.smoke(s.p, 0.7, 0.5); }
    this.scraps = this.scraps.filter(s => s.life > 0 && s.p.y > 0);
    this.puffs.update(dt);
    this.draw();
  }

  // The best target near the nose. Holding it there for a moment locks on.
  aim(dt) {
    const nose = FORWARD.clone().applyQuaternion(this.jet.model.quaternion), to = V(); let best = null, score = 0;
    if (this.jet.stunts.move === 'cobra') nose.copy(this.jet.velocity).normalize();
    for (const f of this.foes) { const d = to.subVectors(f.p, this.jet.position).length(), c = to.dot(nose) / d; if (d > LOCK_REACH || c < 0.86) continue; const s = c * 2 - d / 2600 + (f === this.target ? 0.12 : 0); if (!best || s > score) { best = f; score = s; } }
    if (best !== this.target) { this.target = best; this.lock = 0; }
    const was = this.lock;
    if (best) { this.lock = Math.min(1, this.lock + dt / 0.55); if (was < 1 && this.lock === 1) this.events.locked(); }
    this.line = best ? to.subVectors(best.p, this.jet.position).normalize().dot(nose) : 0;
  }
  guns(dt, ask) {
    this.heat -= dt;
    const t = this.target, near = t && t.p.distanceTo(this.jet.position) < GUN_REACH && this.line > 0.955, auto = ask.auto && near;
    this.firing = !!(ask.fire || auto);
    if (!this.firing || this.heat > 0) return;
    this.heat = 0.062; this.side = 1 - this.side;
    const q = this.jet.model.quaternion, from = V(this.side ? 1.1 : -1.1, 0.1, -5).applyQuaternion(q).add(this.jet.position), dir = FORWARD.clone().applyQuaternion(q);
    if (near) dir.copy(t.p).addScaledVector(t.v, from.distanceTo(t.p) / 900).sub(from).normalize(); // guns turn a little toward the target
    dir.x += between(-1, 1) * 0.0045; dir.y += between(-1, 1) * 0.0045;
    this.shoot(from, dir.normalize().multiplyScalar(900), true);
    this.events.shot();
  }
  shoot(p, v, mine) { if (this.shots.length < SHOTS) this.shots.push({ p, v, mine, life: 1.3 }); }
  launch() {
    if (this.missiles < 1) return this.events.empty();
    this.missiles--; this.reload = 0;
    const s = this.missiles % 2 ? 1 : -1, q = this.jet.model.quaternion;
    this.rocket(V(s * 4, -1.2, 1).applyQuaternion(q).add(this.jet.position), FORWARD.clone().applyQuaternion(q).multiplyScalar(this.jet.speed + 60), this.target && this.lock > 0.35 ? this.target : null, true);
    this.events.launched();
  }
  rocket(p, v, at, mine) { if (this.rockets.length < ROCKETS) this.rockets.push({ p, v, at, mine, life: mine ? 5 : 6.5, age: 0 }); }

  // Ahead of the player, weaving along the river.
  run(f, dt) {
    const p = this.jet.position, way = this.way, ahead = (p.z - f.p.z) * -way, ease = k => 1 - Math.exp(-k * dt), t = f.age, wild = f.kind === 'ace' ? 1.5 : 1;
    f.face = (f.face ?? f.way) + (way - (f.face ?? f.way)) * ease(1.6); // turns round with the player
    const speed = clamp(this.jet.speed + (f.gap - ahead) * 0.45, 55, 320), z = f.p.z + f.face * speed * dt;
    if (ahead < -260 && f.age > 3) { this.toHunter(f); return; }
    const hurry = this.target === f ? 1.5 : 1;
    f.phase += dt * 0.75 * hurry * wild;
    const off = Math.sin(f.phase) * 33, y = clearHeight(z, clamp(p.y, 97, 260) + Math.sin(f.phase * 1.37 + 1) * 26 * wild + (1 - Math.abs(f.face)) * 60 + (ahead < 70 ? 22 : 0));
    f.off += (off - f.off) * ease(1.6);
    this.place(f, V(river(z, f.off), f.p.y + (y - f.p.y) * ease(1.5), z), dt);
    if (f.kind === 'ace' && (f.next -= dt) < 0 && ahead > 120) { f.next = between(4.5, 7); this.rocket(f.p.clone(), f.v.clone().multiplyScalar(-0.4), this.jet, false); this.events.incoming(); }
  }
  toHunter(f) { f.kind = 'hunter'; f.delay = 3.2; f.stay = 0; }
  // On the player's tail: flies exactly where the player has just been, so it never hits anything.
  hunt(f, dt) {
    const j = this.jet;
    f.stay = (f.stay ?? 0) + dt;
    f.delay = Math.max(1.0, f.delay - dt * (f.delay > 1.6 ? 0.55 : 0.12));
    const when = this.time - f.delay, spot = this.path.find(s => s.t >= when) ?? this.path[this.path.length - 1];
    if (!spot) return;
    const goal = V(Math.sin(f.age * 1.3) * 5, 5, 0).applyQuaternion(spot.q).add(spot.p);
    f.blend = Math.min(1, (f.blend ?? 0) + dt / 2.5);
    this.place(f, V().lerpVectors(f.p, goal, f.blend < 1 ? 1 - Math.exp(-(2 + 9 * f.blend) * dt) : 1), dt);
    // Loops, the turn back, the cobra or hard braking make it shoot past into the player's sights.
    const trick = j.stunts.move, slow = j.speed < 88;
    if (!j.crashed && f.delay < 2.6 && (trick || slow || f.stay > 15)) {
      f.kind = 'raider'; f.gap = 230; f.off = clamp(f.p.x - riverX(f.p.z), -40, 40); f.age = 0; f.face = this.way * (trick === 'back' ? -1 : 1); f.stay = 0; f.blend = 0;
      if (trick || slow) this.events.shaken(f);
      return;
    }
    if (j.crashed || f.delay > 1.7) return;
    if ((f.next -= dt) < 0) { // guns in short bursts, now and then a missile
      f.burst = (f.burst ?? 0) + 1; f.next = f.burst % 7 ? 0.12 : between(1.3, 2.4);
      if (f.burst % 7 === 0 && Math.random() < 0.45 && !this.danger) { this.rocket(f.p.clone(), f.v.clone().multiplyScalar(0.8), j, false); this.events.incoming(); return; }
      const wide = (0.05 + 0.05 * Math.min(1, Math.abs(j.roll)) + (j.stunts.active ? 0.1 : 0)) * (j.tune.sneaky ? 1.8 : 1), dir = V().copy(j.position).addScaledVector(j.velocity, f.p.distanceTo(j.position) / 620).sub(f.p).normalize();
      dir.x += between(-wide, wide); dir.y += between(-wide, wide);
      this.shoot(f.p.clone().addScaledVector(dir, 10), dir.multiplyScalar(620), false); this.events.foeShot(f.p);
    }
  }
  flyShip(f, dt) {
    const p = this.jet.position, way = this.way, ahead = (p.z - f.p.z) * -way, ease = k => 1 - Math.exp(-k * dt);
    f.face = (f.face ?? way) + (way - (f.face ?? way)) * ease(0.35);
    const speed = clamp(this.jet.speed * 0.96 + (320 - ahead) * 0.3, 20, 260), z = f.p.z + f.face * speed * dt;
    this.place(f, V(river(z, 0) + Math.sin(f.age * 0.12) * 30, 206 + Math.sin(f.age * 0.3) * 6, z), dt, 0.6);
    const d = f.p.distanceTo(p);
    if (this.jet.crashed || d > 900 || (f.next -= dt) > 0) return;
    f.burst = (f.burst ?? 0) + 1; f.next = f.burst % 14 ? 0.13 : 2.4;
    if (f.burst % 28 === 0 && !this.danger) { this.rocket(f.p.clone().add(V(0, -22, 0)), V(0, -60, 0), this.jet, false); this.events.incoming(); }
    const from = f.p.clone().add(V(f.burst % 2 ? 12 : -12, -16, 0)), dir = V().copy(p).addScaledVector(this.jet.velocity, d / 480).sub(from).normalize();
    dir.x += between(-0.055, 0.055); dir.y += between(-0.055, 0.055);
    this.shoot(from, dir.multiplyScalar(480), false); if (f.burst % 2) this.events.foeShot(from);
  }
  // Moves a foe and points it where it is going, leaning into its turns.
  place(f, to, dt, stiff = 5) {
    if (dt <= 0) return;
    const v = V().subVectors(to, f.p).divideScalar(dt), was = f.v.clone();
    f.p.copy(to); f.v.lerp(v, 1 - Math.exp(-stiff * dt));
    const yaw = Math.atan2(-f.v.x, -f.v.z), flat = Math.hypot(f.v.x, f.v.z);
    let turn = yaw - Math.atan2(-was.x, -was.z); turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
    f.bank += (clamp(turn * 1.7, -1.3, 1.3) - f.bank) * (1 - Math.exp(-3 * dt));
    f.q.setFromEuler(new THREE.Euler(Math.atan2(f.v.y, flat), yaw, f.kind === 'airship' ? 0 : f.bank, 'YXZ'));
    if (f.hp < f.full * 0.5 && Math.random() < dt * 24) this.smoke(f.p, f.r > 10 ? 4 : 1.3, 0.45);
  }

  ram(f) {
    const p = this.jet.position;
    if (f.kind === 'airship') { const o = V().subVectors(p, f.p).applyQuaternion(f.q.clone().conjugate()), l = o.z / (AIRSHIP.long + 5), r = Math.hypot(o.x, o.y > 0 ? o.y : o.y * 0.8) / (AIRSHIP.wide + 5); if (l * l + r * r > 1) return false; }
    else if (f.age < 2.5 || f.p.distanceTo(p) > 9) return false;
    if (f.kind !== 'airship') this.kill(f, 'ram');
    this.events.dead(f.kind === 'airship' ? 'Hit an airship' : 'Mid-air collision');
    return true;
  }
  touches(f, p, pad) {
    if (f.kind !== 'airship') return f.p.distanceToSquared(p) < (f.r + pad) ** 2;
    const o = V().subVectors(p, f.p).applyQuaternion(f.q.clone().conjugate()); return (o.z / (AIRSHIP.long + pad)) ** 2 + (o.x * o.x + o.y * o.y) / (AIRSHIP.wide + 3 + pad) ** 2 < 1;
  }
  fly(dt) {
    const p = V();
    for (const s of this.shots) {
      const steps = Math.ceil(s.v.length() * dt / 7);
      for (let i = 1; i <= steps && s.life > 0; i++) {
        p.copy(s.p).addScaledVector(s.v, dt * i / steps);
        if (s.mine) { const f = this.foes.find(f => this.touches(f, p, 2.5)); if (f) { s.life = 0; this.spark(p, 5); this.damage(f, 1, 'gun'); } }
        else if (!this.jet.crashed && p.distanceToSquared(this.jet.position) < 25) { s.life = 0; this.spark(p, 6); this.hurt(4, 'Shot down'); }
      }
      s.p.addScaledVector(s.v, dt); s.life -= dt;
      if (s.life > 0 && s.p.y < Math.max(0, heightAt(s.p.x, s.p.z))) { s.life = 0; if (s.mine) this.puffs.emit(s.p, V(0, 6, 0), { size: 1.4, grow: 2, life: 0.7, tint: 0.4, alpha: 0.5, drag: 1, rise: -6 }); }
    }
    this.shots = this.shots.filter(s => s.life > 0);
  }
  home(dt) {
    for (const r of this.rockets) {
      r.age += dt; r.life -= dt;
      const j = this.jet, at = r.at, top = r.mine ? 460 : 285 + r.age * 12;
      if (at && (r.mine ? this.foes.includes(at) : !j.crashed)) {
        const pos = r.mine ? at.p : at.position, vel = r.mine ? at.v : at.velocity, d = r.p.distanceTo(pos);
        // A roll, a loop or any other trick at the last moment throws it off.
        if (!r.mine && d < 85 && (j.stunts.move || j.stunts.turn === 'roll')) { r.at = null; r.life = Math.min(r.life, 1.1); this.events.dodged(); }
        else {
          const want = V().copy(pos).addScaledVector(vel, Math.min(0.7, d / 500)).sub(r.p).normalize(), now = r.v.clone().normalize(), angle = now.angleTo(want), most = (r.mine ? 3.4 : 2.1) * Math.min(1, r.age * 3) * dt;
          if (angle > 1e-3) now.lerp(want, Math.min(1, most / angle)).normalize();
          r.v.copy(now.multiplyScalar(Math.min(top, r.v.length() + 420 * dt)));
          if (d < (r.mine ? (at.kind === 'airship' ? 21 : 13) : 9)) { r.life = 0; this.blast(r.p, 1); if (r.mine) this.damage(at, 9, 'missile'); else this.hurt(30, 'Hit by a missile'); continue; }
        }
      } else r.v.setLength(Math.min(top, r.v.length() + 300 * dt));
      r.p.addScaledVector(r.v, dt);
      const back = V().copy(r.v).multiplyScalar(-0.012).add(r.p);
      this.puffs.emit(back, V().copy(r.v).multiplyScalar(0.05), { size: 0.8, grow: 3, life: 1.5, heat: 0.35, tint: 0.75, alpha: 0.42, drag: 2, rise: 0.3 });
      if (r.life > 0 && (r.p.y < Math.max(0, heightAt(r.p.x, r.p.z)) || this.landmarks.blocked(r.p, 1))) { r.life = 0; this.blast(r.p, 0.8); }
      else if (r.life <= 0) this.blast(r.p, 0.35);
    }
    this.rockets = this.rockets.filter(r => r.life > 0);
  }

  damage(f, n, how) {
    f.hp -= n; this.events.hit(f);
    if (f.hp <= 0) this.kill(f, how);
  }
  kill(f, how) {
    const i = this.foes.indexOf(f);
    if (i < 0) return;
    this.foes.splice(i, 1);
    if (f.kind === 'airship') for (let k = 0; k < 7; k++) this.blast(V(between(-9, 9), between(-9, 9), (k / 6 - 0.5) * AIRSHIP.long * 1.8).applyQuaternion(f.q).add(f.p), 2.2, f.v);
    else this.blast(f.p, 2.6, f.v);
    for (let k = 0; k < (f.kind === 'airship' ? 40 : 14) && this.scraps.length < SCRAPS; k++) this.scraps.push({ p: f.p.clone().add(V(between(-3, 3), between(-2, 2), between(-6, 6) * (f.r / 7.5)).applyQuaternion(f.q)), v: f.v.clone().multiplyScalar(0.55).add(V(between(-26, 26), between(-8, 30), between(-26, 26))), a: 0, w: between(-12, 12), axis: V(between(-1, 1), between(-1, 1), between(-1, 1)).normalize(), life: between(2, 4.5), s: between(0.6, f.r > 10 ? 4 : 1.9) });
    if (how !== 'ram') this.missiles = Math.min(this.jet.tune.missiles, this.missiles + 1);
    this.events.killed(f, how);
  }
  hurt(n, how) {
    if (this.jet.crashed) return;
    this.shield -= n; this.hurtAgo = 0; this.shake = Math.min(1, this.shake + n / 40);
    this.events.hurt(n);
    if (this.shield <= 0) { this.shield = 0; this.events.dead(how); }
  }

  smoke(p, size, alpha) { this.puffs.emit(p, V(between(-2, 2), between(0, 3), between(-2, 2)), { size, grow: 2.6, life: between(0.9, 1.8), heat: Math.random() < 0.3 ? 0.6 : 0, tint: 0.07, alpha, drag: 1, rise: 1.5 }); }
  spark(p, n) { for (let i = 0; i < n; i++) this.puffs.emit(p, V(between(-25, 25), between(-18, 25), between(-25, 25)), { size: between(0.4, 0.9), grow: 0.2, life: between(0.15, 0.4), heat: 1.1, tint: 0.1, alpha: 0.9, drag: 1.5, rise: -9 }); }
  blast(p, size, v = V()) {
    const drift = V().copy(v).multiplyScalar(0.3), dir = (a, b) => V(between(-1, 1), between(-1, 1), between(-1, 1)).normalize().multiplyScalar(between(a, b) * size).add(drift);
    for (let i = 0; i < 4; i++) this.puffs.emit(p, dir(0, 2), { size: 4.5 * size, grow: 2.2, life: 0.22 + i * 0.05, heat: 1.25, tint: 0.3, alpha: 0.95, drag: 2, rise: 0 }); // the flash
    for (let i = 0; i < 22 * Math.min(size, 1.6); i++) this.puffs.emit(p, dir(2, 15), { size: between(3, 6) * size, grow: 1.7, life: between(0.4, 1), heat: 1, tint: 0.05, alpha: 0.8, drag: 2.4, rise: 3 });
    for (let i = 0; i < 12 * Math.min(size, 1.6); i++) this.puffs.emit(p, dir(1, 9), { size: between(3, 6) * size, grow: 2.6, life: between(1.8, 3.6), heat: 0.1, tint: 0.05, alpha: 0.5, drag: 1.4, rise: 2.5 });
    for (let i = 0; i < 26 * Math.min(size, 1.6); i++) this.puffs.emit(p, dir(22, 60), { size: between(0.3, 0.8), grow: 0.2, life: between(0.4, 1.1), heat: 1.15, tint: 0.1, alpha: 0.95, drag: 1.1, rise: -9 });
    const d = p.distanceTo(this.jet.position);
    this.shake = Math.min(1, this.shake + size * 0.5 * Math.max(0, 1 - d / 260));
    this.events.boom(d, size);
  }

  draw() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(1, 1, 1), c = new THREE.Color(); let n = 0;
    this.ship.visible = false;
    for (const f of this.foes) {
      if (f.kind === 'airship') { this.ship.visible = true; this.ship.position.copy(f.p); this.ship.quaternion.copy(f.q); continue; }
      m.compose(f.p, f.q, s.setScalar(f.kind === 'ace' ? 1.9 : 1.6)); this.body.setMatrixAt(n, m); this.body.setColorAt(n, f.gold || f.kind === 'ace' ? c.setRGB(3.2, 2.2, 0.7) : c.setRGB(1, 1, 1));
      m.compose(f.p, f.q, s.set(s.x, s.y, s.z * (0.85 + 0.25 * Math.random()))); this.fire.setMatrixAt(n++, m);
    }
    this.body.count = this.fire.count = n;
    this.shots.forEach((b, i) => { m.compose(b.p, q.setFromUnitVectors(FORWARD, V().copy(b.v).normalize()), s.set(b.mine ? 1 : 1.2, b.mine ? 1 : 1.2, b.mine ? 1 : 0.8)); this.tracers.setMatrixAt(i, m); this.tracers.setColorAt(i, b.mine ? c.setRGB(34, 20, 6) : c.setRGB(40, 5, 2)); });
    this.tracers.count = this.shots.length;
    this.rockets.forEach((r, i) => { m.compose(r.p, q.setFromUnitVectors(FORWARD, V().copy(r.v).normalize()), s.setScalar(r.mine ? 1.1 : 1.8)); this.tubes.setMatrixAt(i, m); });
    this.tubes.count = this.rockets.length;
    this.scraps.forEach((b, i) => { m.compose(b.p, q.setFromAxisAngle(b.axis, b.a), s.setScalar(b.s)); this.torn.setMatrixAt(i, m); });
    this.torn.count = this.scraps.length;
    for (const o of [this.body, this.fire, this.tracers, this.tubes, this.torn]) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }
}
function foeMaterialPlain() { return new THREE.MeshStandardMaterial({ color: '#c9c7c0', roughness: 0.4, metalness: 0.3 }); }
