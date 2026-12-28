// Crash physics. The jet breaks into its own parts, each a rigid body with mass, spin and
// contact against the ground that is drawn: they bounce, scrape, tumble, skip off water and sink.
// Only for show: when a crash happens and when the next jet starts is decided elsewhere.
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { SKY_GLSL, skyUniforms } from './sky.js';
import { MASK_GLSL, maskUniforms } from './sunmask.js';

const G = 9.81, TICK = 1 / 120, CELL = 15; // CELL: spacing of the terrain mesh, m
const SHARDS = 36, PUFFS = 1500, BURN = 14; // s that the wreck keeps burning
const V = () => new THREE.Vector3();
const between = (a, b) => a + (b - a) * Math.random();

// Keeps the part of a geometry on one side of the plane x, y or z = at.
function cut(geo, axis, at, above) {
  const src = geo.index ? geo.toNonIndexed() : geo, names = ['position', 'normal', 'uv'], out = names.map(() => []);
  const arrays = names.map(n => src.attributes[n]), side = i => (arrays[0].getComponent(i, axis) - at) * (above ? 1 : -1);
  const read = i => arrays.map(a => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
  for (let t = 0; t < arrays[0].count; t += 3) {
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const i = t + k, j = t + (k + 1) % 3, a = side(i), b = side(j);
      if (a >= 0) poly.push(read(i));
      if (a >= 0 !== b >= 0) { const f = a / (a - b), p = read(i), q = read(j); poly.push(p.map((v, n) => v.map((x, c) => x + (q[n][c] - x) * f))); }
    }
    for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) v.forEach((x, n) => out[n].push(...x));
  }
  const g = new THREE.BufferGeometry();
  names.forEach((n, i) => g.setAttribute(n, new THREE.Float32BufferAttribute(out[i], arrays[i].itemSize)));
  return g;
}

class Body {
  constructor(size, mass) {
    this.mass = mass;
    this.p = V(); this.v = V(); this.w = V(); this.q = new THREE.Quaternion();
    this.wasP = V(); this.wasQ = new THREE.Quaternion();
    const [x, y, z] = [size.x, size.y, size.z].map(s => Math.max(s, 0.25));
    // Inverse inertia of a box, and its corners as the points that can touch.
    this.inv = new THREE.Vector3(12 / (mass * (y * y + z * z)), 12 / (mass * (x * x + z * z)), 12 / (mass * (x * x + y * y)));
    this.corners = Array.from({ length: 8 }, (_, i) => new THREE.Vector3((i & 1 ? 0.5 : -0.5) * size.x, (i & 2 ? 0.5 : -0.5) * size.y, (i & 4 ? 0.5 : -0.5) * size.z));
    this.reach = size.length() / 2;
  }
  remember() { this.wasP.copy(this.p); this.wasQ.copy(this.q); }
}

export class Wreck {
  constructor(scene, jet, foamMap) {
    this.parts = [];
    this.active = false;
    this.owed = 0;
    this.time = this.fire = 0;
    this.known = new Map(); // ground heights at mesh corners
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    // Bake every part of the model in place, cut the long ones, and centre each piece on itself.
    for (const m of jet.model.children) {
      if (m === jet.model.userData.flame) continue;
      m.updateMatrix();
      const whole = m.geometry.clone().applyMatrix4(m.matrix), type = m.geometry.type;
      let pieces = [whole];
      if (type === 'LatheGeometry' && !m.userData.engine) pieces = [cut(whole, 2, -3.4, false), cut(cut(whole, 2, -3.4, true), 2, 2.6, false), cut(whole, 2, 2.6, true)];
      whole.computeBoundingBox();
      const span = whole.boundingBox;
      if (type === 'ExtrudeGeometry' && span.max.x - span.min.x > 4) { const right = span.max.x > 3; pieces = [cut(whole, 0, right ? 3.3 : -3.3, right), cut(whole, 0, right ? 3.3 : -3.3, !right)]; }
      for (const geo of pieces) {
        geo.computeBoundingBox();
        const home = geo.boundingBox.getCenter(V()), size = geo.boundingBox.getSize(V());
        geo.translate(-home.x, -home.y, -home.z);
        const mesh = new THREE.Mesh(geo, m.material);
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        const heavy = type === 'LatheGeometry', small = size.length() < 4.2 && !m.geometry.type.includes('Cyl');
        this.parts.push({ mesh, home, burns: heavy && !small, body: new Body(size, heavy ? 2200 : 60 + size.x * size.z * 45) });
      }
    }
    // Torn scraps of skin.
    const scrap = new THREE.BufferGeometry();
    scrap.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.35, .1, .12, -.5, .5, 0, .1, -.5, 0, -.35, .5, 0, .1, -.15, -.1, .5], 3));
    scrap.computeVertexNormals();
    this.scraps = new THREE.InstancedMesh(scrap, new THREE.MeshStandardMaterial({ color: '#4a4d50', metalness: 0.7, roughness: 0.55, side: THREE.DoubleSide }), SHARDS);
    this.scraps.frustumCulled = false;
    this.scraps.castShadow = true;
    this.group.add(this.scraps);
    this.shards = Array.from({ length: SHARDS }, () => { const s = between(0.3, 1.1); return { scale: s, body: new Body(new THREE.Vector3(s, s * 0.2, s), 6 * s) }; });
    this.puffs = new Puffs(scene, foamMap);
  }

  // Height and slope of the drawn ground: the same triangles as the terrain mesh.
  corner(i, j) {
    const key = i * 100003 + j;
    let h = this.known.get(key);
    if (h === undefined) this.known.set(key, h = heightAt(i * CELL, j * CELL));
    return h;
  }
  ground(x, z, normal) {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), f = x / CELL - i, g = z / CELL - j;
    const b = this.corner(i, j + 1), d = this.corner(i + 1, j);
    let sx, sz, h;
    if (f + g < 1) { const a = this.corner(i, j); sx = d - a; sz = b - a; h = a + f * sx + g * sz; }
    else { const c = this.corner(i + 1, j + 1); sx = c - b; sz = c - d; h = c - (1 - f) * sx - (1 - g) * sz; }
    normal.set(-sx / CELL, 1, -sz / CELL).normalize();
    return h;
  }

  get bodies() { return [...this.parts, ...this.shards]; }

  start(jet, hit = null, landmarks = null) {
    const speed = jet.velocity.length(), heading = jet.velocity.clone().normalize(), at = jet.position.clone(), n = V();
    this.active = this.group.visible = true;
    this.time = this.owed = 0; this.fire = BURN;
    this.known.clear(); this.puffs.clear();
    const wet = this.wet = this.ground(at.x, at.z, n) < 0 && !hit;
    this.landmarks = landmarks;
    this.near = landmarks ? landmarks.around(at, 170) : []; // solids the pieces can strike
    if (hit) n.copy(hit.normal);
    if (wet) n.set(0, 1, 0);
    // Head-on hits shatter and scatter the jet; grazing ones leave most of its speed.
    const hard = THREE.MathUtils.clamp(-heading.dot(n) * 1.5, 0.1, 1);
    // Begin where the whole aircraft is still clear of the slope it flew into.
    const low = V(), slope = V(), clear = () => this.parts.every(({ home }) => { low.copy(home).applyQuaternion(jet.model.quaternion).add(at); return low.y > this.ground(low.x, low.z, slope) + 0.3 && !(hit && landmarks.blocked(low, 0.6, this.near)); });
    for (let i = 0; i < 24 && !clear(); i++) at.addScaledVector(heading, -0.4).addScaledVector(n, 0.1);
    this.origin = at.clone();

    const spin = new THREE.Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).multiplyScalar(1 + hard * 2), arm = V();
    const launch = (b, offset, loose) => {
      arm.copy(offset).applyQuaternion(jet.model.quaternion);
      b.p.copy(at).add(arm); b.q.copy(jet.model.quaternion);
      b.v.copy(jet.velocity).multiplyScalar(between(0.38, 0.68) - hard * 0.15 * loose);
      b.v.add(V().crossVectors(spin, arm));
      // The blast throws pieces outward and away from the surface.
      b.v.addScaledVector(arm.normalize(), between(3, 9) * loose).addScaledVector(n, between(2, 10) * loose * (0.4 + hard));
      b.w.copy(spin).add(new THREE.Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).multiplyScalar((2 + hard * 7) * loose));
      b.rest = false; b.inWater = false; b.puffed = 0; b.lift = between(0.75, 1.02);
      b.remember();
    };
    for (const { home, body, burns } of this.parts) launch(body, home, burns ? 0.5 : 1);
    for (const { body } of this.shards) launch(body, new THREE.Vector3(between(-3, 3), between(-0.4, 0.8), between(-5, 6)), 1.8);

    const drift = jet.velocity.clone().multiplyScalar(0.16), P = this.puffs, dir = V();
    const throwOut = (a, b) => dir.set(between(-1, 1), between(-1, 1), between(-1, 1)).normalize().multiplyScalar(between(a, b)).addScaledVector(n, b * 0.6).add(drift);
    // Water or soil thrown up from the surface in uneven jets around the point of impact.
    const foot = V();
    if (hit) { // steel and stone: a shower of sparks and grey dust instead of soil
      for (let i = 0; i < 90; i++) P.emit(hit.point, throwOut(8, 34), { size: between(0.25, 0.6), grow: 0.2, life: between(0.4, 1.3), heat: 1.1, tint: 0.1, alpha: 0.9, drag: 0.9, rise: -G });
      for (let i = 0; i < 40; i++) P.emit(hit.point, throwOut(2, 12), { size: between(1.2, 3), grow: 2.4, life: between(1, 2.6), tint: 0.3, alpha: 0.5, drag: 1.6, rise: -2 });
    } else for (let k = 0; k < 16; k++) {
      const a = between(0, 6.283), out = between(1, 9), up = wet ? between(14, 32) : between(7, 24) * (0.6 + hard * 0.4), x = Math.cos(a), z = Math.sin(a), reach = between(0.5, 5);
      for (let i = 0; i < 15; i++) {
        const t = (i + Math.random()) / 15; // slow, thick base; fast, thin tip
        foot.set(at.x + x * reach + between(-0.8, 0.8), 0.2, at.z + z * reach + between(-0.8, 0.8));
        if (!wet) foot.y += this.ground(foot.x, foot.z, slope);
        dir.set(x * out * t + between(-1, 1), 0, z * out * t + between(-1, 1)).addScaledVector(n, up * (0.15 + 0.85 * t)).addScaledVector(drift, 0.4 + 0.6 * t);
        this.kick(foot, dir, wet, between(0.6, 1.1) * (wet ? 3.4 - 2.2 * t : 2 - 1.4 * t));
      }
    }
    for (let i = 0; i < 26; i++) P.emit(at, throwOut(0, 9), { size: between(3, 6), grow: 3, life: between(2.2, 4.5), heat: 0.12, tint: wet ? 0.35 : 0.05, alpha: 0.5, drag: 1.5, rise: 3.2 });
    for (let i = 0; i < 34; i++) P.emit(at, throwOut(0, 12), { size: between(3, 6), grow: 1.8, life: between(0.5, 1.2), heat: wet ? 0.6 : 1, tint: 0.05, alpha: 0.75, drag: 2.6, rise: 4 });
  }

  // Dirt, snow or water thrown up where something hits.
  kick(at, v, wet, size) {
    const snow = at.y > 330;
    this.puffs.emit(at, v, wet ? { size, grow: 1.5, life: between(1.2, 2.6), tint: 1.5, alpha: 0.7, drag: 0.35, rise: -G }
      : { size, grow: 2.2, life: between(0.9, 2.2), tint: snow ? 0.8 : [0.17, 0.12, 0.08], alpha: 0.6, drag: 0.8, rise: -7 });
  }

  tick(b, dt) {
    if (b.rest) return;
    const n = this.n ??= V(), r = this.r ??= V(), vp = this.vp ??= V(), x = this.x ??= V(), push = this.push ??= V(), back = this.back ??= new THREE.Quaternion();
    b.v.y -= G * dt;
    b.v.multiplyScalar(Math.exp(-0.06 * dt)); b.w.multiplyScalar(Math.exp(-0.25 * dt));
    b.p.addScaledVector(b.v, dt);
    const turn = b.w.length();
    if (turn > 1e-4) b.q.premultiply(back.setFromAxisAngle(x.copy(b.w).divideScalar(turn), turn * dt)).normalize();

    const invInertia = v => v.applyQuaternion(back.copy(b.q).conjugate()).multiply(b.inv).applyQuaternion(b.q);
    const impulse = j => { b.v.addScaledVector(j, 1 / b.mass); b.w.add(invInertia(x.crossVectors(r, j))); };
    const give = d => 1 / b.mass + x.copy(invInertia(x.crossVectors(r, d))).cross(r).dot(d); // speed gained at the point per unit of push

    // Bridges and buildings: bounce off, scrape along, or come to rest on top.
    if (this.near.length) {
      const c = this.landmarks.contact(b.p, Math.min(b.reach * 0.55, 1.6), this.near);
      if (c) {
        const into = b.v.dot(c.n);
        b.p.addScaledVector(c.n, Math.min(c.depth, 1.2));
        if (into < 0) {
          b.v.addScaledVector(c.n, -into * (into < -3 ? 1.32 : 1));
          b.v.multiplyScalar(into < -3 ? 0.86 : Math.exp(-2.4 * dt)); b.w.multiplyScalar(into < -3 ? 0.9 : Math.exp(-4 * dt));
          if (into < -9 && this.time - b.puffed > 0.08) { b.puffed = this.time; for (let i = 0; i < 5; i++) this.puffs.emit(b.p, vp.set(between(-6, 6), between(-2, 7), between(-6, 6)).addScaledVector(b.v, 0.2), { size: between(0.2, 0.5), grow: 0.2, life: between(0.3, 0.8), heat: 1, tint: 0.1, alpha: 0.9, drag: 1, rise: -G }); }
        }
        if (c.n.y > 0.8 && b.v.length() < 0.5) { b.rest = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); return; }
      }
    }
    const floor = this.ground(b.p.x, b.p.z, n);
    if (floor < 0 && b.p.y < b.reach * 0.5) {
      const under = THREE.MathUtils.clamp(0.5 - b.p.y / Math.max(b.reach, 0.4), 0, 1);
      if (!b.inWater && b.p.y < 0.2) {
        b.inWater = true;
        const flat = Math.hypot(b.v.x, b.v.z);
        for (let i = 0; i < Math.min(14, 2 + b.reach * 4); i++) this.kick(b.p, vp.set(b.v.x * 0.25 + between(-4, 4), between(3, 6 + flat * 0.1), b.v.z * 0.25 + between(-4, 4)), true, between(0.4, 0.8 + b.reach * 0.4));
        if (flat > 25 && -b.v.y < flat * 0.4) { b.v.y = -b.v.y * between(0.3, 0.6) + flat * 0.03; b.v.x *= 0.72; b.v.z *= 0.72; } // skips like a stone
      } else if (b.p.y > 1) b.inWater = false;
      if (under > 0) {
        b.lift = Math.max(0.55, b.lift - 0.05 * dt); // fills up and goes down
        b.v.y += G * b.lift * under * 1.15 * dt;
        b.v.multiplyScalar(Math.exp(-1.9 * under * dt)); b.w.multiplyScalar(Math.exp(-2.2 * under * dt));
      }
    }
    if (b.p.y - b.reach > floor + 3 && n.y > 0.9) return;

    let touching = 0, deepest = 0, hit = 0;
    for (const c of b.corners) {
      r.copy(c).applyQuaternion(b.q);
      const depth = (this.ground(b.p.x + r.x, b.p.z + r.z, n) - b.p.y - r.y) * n.y;
      if (depth <= 0) continue;
      touching++;
      if (depth > deepest) { deepest = depth; push.copy(n); }
      vp.crossVectors(b.w, r).add(b.v);
      const into = vp.dot(n);
      if (into >= 0) continue;
      hit = Math.max(hit, -into);
      const jn = -(1 + (into < -3 ? 0.28 : 0)) * into / give(n);
      const slide = vp.addScaledVector(n, -into), fast = slide.length(); // sideways part of the motion
      const normal = this.normal ??= V(); normal.copy(n).multiplyScalar(jn);
      if (fast > 1e-3) { slide.divideScalar(fast); normal.addScaledVector(slide, -Math.min(0.65 * jn, fast / give(slide))); }
      impulse(normal);
    }
    if (!touching) return;
    b.p.addScaledVector(push, Math.min(deepest * 0.6, 1.5));
    const pace = b.v.length();
    // Metal digs into soil, which stops it far sooner than friction alone.
    b.v.multiplyScalar(Math.exp(-(0.9 + pace * 0.012) * dt)); b.w.multiplyScalar(Math.exp(-1.6 * dt));
    if (floor > 0 && this.time - b.puffed > 0.05 && (hit > 6 || pace > 14) && b.reach > 0.5) {
      b.puffed = this.time;
      for (let i = 0; i < 2 + Math.min(4, hit * 0.2); i++) this.kick(b.p, vp.set(b.v.x * 0.3 + between(-3, 3), between(1, 3 + hit * 0.25), b.v.z * 0.3 + between(-3, 3)), false, between(0.5, 0.7 + b.reach * 0.45));
    }
    if (pace < 0.35 && b.w.length() < 0.35 && touching > 2) { b.rest = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
  }

  update(dt, jet) {
    if (!this.active) return;
    for (const { body } of this.bodies) body.remember();
    const all = this.bodies, tick = this.slow ? TICK / 4 : TICK; // slow motion needs finer steps
    this.owed = Math.min(this.owed + dt, 0.05);
    for (; this.owed >= tick - 1e-9; this.owed -= tick) { this.time += tick; for (const { body } of all) this.tick(body, tick); }

    // Fire and smoke from the heavy pieces until they burn out or go under.
    this.fire -= dt;
    if (this.fire > 0) for (const { body: b, burns } of this.parts) {
      if (!burns || b.p.y < 0) continue;
      const strength = Math.min(1, this.fire / 5), moving = Math.min(1, b.v.length() / 40);
      for (let k = Math.random() < dt * (16 + 34 * moving) * strength ? 1 : 0; k; k--)
        this.puffs.emit(b.p, V().copy(b.v).multiplyScalar(0.3).add(new THREE.Vector3(between(-1, 1), between(1, 3), between(-1, 1))), { size: between(1.1, 2.4), grow: 1.2, life: between(0.35, 0.8), heat: 0.8 * strength, tint: 0.05, alpha: 0.7, drag: 2, rise: 5 });
      if (Math.random() < dt * (5 + 14 * moving) * strength)
        this.puffs.emit(b.p, V().copy(b.v).multiplyScalar(0.12).add(new THREE.Vector3(between(-1, 1), between(2, 4), between(-1, 1))), { size: between(1.6, 2.8), grow: 4, life: between(3, 5.5), tint: 0.045, alpha: 0.42, drag: 0.7, rise: 1.6 });
    }
    this.puffs.update(dt);
    this.place(1);
    if (!jet.crashed && jet.position.distanceTo(this.origin) > 2600) { this.active = this.group.visible = false; this.puffs.clear(); }
  }

  // Shows the pieces part-way through the last step; recordings draw several moments per frame.
  place(t) {
    if (!this.active) return;
    for (const { mesh, body } of this.parts) { mesh.position.lerpVectors(body.wasP, body.p, t); mesh.quaternion.slerpQuaternions(body.wasQ, body.q, t); }
    const m = this.m ??= new THREE.Matrix4(), p = V(), q = new THREE.Quaternion(), s = V();
    this.shards.forEach(({ body, scale }, i) => this.scraps.setMatrixAt(i, m.compose(p.lerpVectors(body.wasP, body.p, t), q.slerpQuaternions(body.wasQ, body.q, t), s.setScalar(scale))));
    this.scraps.instanceMatrix.needsUpdate = true;
  }
}

// Soft sprites for fire, smoke, dirt and splashes.
export class Puffs {
  constructor(scene, foamMap) {
    this.p = new Float32Array(PUFFS * 3); this.look = new Float32Array(PUFFS * 4); this.tint = new Float32Array(PUFFS * 3); // look: size, cover, turn, heat
    this.v = new Float32Array(PUFFS * 3); this.age = new Float32Array(PUFFS).fill(1); this.life = new Float32Array(PUFFS).fill(1);
    this.kind = new Array(PUFFS); this.next = 0;
    const geo = new THREE.BufferGeometry();
    for (const [name, data, n] of [['position', this.p, 3], ['look', this.look, 4], ['tint', this.tint, 3]]) geo.setAttribute(name, new THREE.BufferAttribute(data, n).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...skyUniforms(), ...maskUniforms, foamMap: { value: foamMap }, pixels: { value: 700 } },
      vertexShader: `attribute vec4 look; attribute vec3 tint; varying vec3 vLook, vColor; uniform float pixels;
        ${SKY_GLSL}
        ${MASK_GLSL}
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          vec4 nearer = projectionMatrix * vec4(mvPosition.xy, min(mvPosition.z + look.x * .6, -.5), 1.);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w; // not sliced by the ground behind
          gl_PointSize = look.y <= 0. ? 0. : min(look.x * projectionMatrix[1][1] * .5 * pixels / max(-mvPosition.z, .1), pixels * .5);
          vLook = vec3(look.y * smoothstep(3., 11., -mvPosition.z), look.zw);
          float mu = max(dot(normalize(position - cameraPosition), sunDir), 0.);
          vColor = tint * (skyLight + sunLight * sunlit(position) * (.3 + .4 * pow(mu, 5.))) / 3.1416;
        }`,
      fragmentShader: `varying vec3 vLook, vColor; uniform sampler2D foamMap;
        void main() {
          vec2 q = gl_PointCoord - .5; float c = cos(vLook.y), s = sin(vLook.y), r = length(q) * 2.;
          vec2 at = mat2(c, s, -s, c) * q;
          float n = texture2D(foamMap, at * .55 + vLook.y).g * .6 + texture2D(foamMap, at * 1.3 - vLook.y).g * .4;
          float a = smoothstep(1., .25, r + (n - .5) * 1.5) * smoothstep(1., .8, r) * vLook.x;
          if (a < .004) discard;
          // Flames: white-hot where dense, red where thin.
          float heat = vLook.z * smoothstep(.25, .75, n + (1. - r) * .35);
          vec3 fire = mix(vec3(1., .13, .015), vec3(1., .52, .17), heat) * heat * heat * 34.;
          gl_FragColor = vec4((vColor * (.8 + .5 * (n - .5) - .35 * q.y) + fire) * a, a * (1. - .55 * heat));
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.onBeforeRender = renderer => { this.points.material.uniforms.pixels.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height; };
    this.points.visible = false;
    scene.add(this.points);
  }
  clear() { this.age.fill(1); this.life.fill(1); for (let i = 0; i < PUFFS; i++) this.look[i * 4 + 1] = 0; this.points.visible = false; }
  emit(at, v, kind) {
    const i = this.next = (this.next + 1) % PUFFS, t = kind.tint;
    at.toArray(this.p, i * 3); v.toArray(this.v, i * 3);
    this.age[i] = 0; this.life[i] = kind.life; this.kind[i] = kind;
    this.look[i * 4 + 2] = Math.random() * 6.28;
    for (let k = 0; k < 3; k++) this.tint[i * 3 + k] = t[k] ?? t;
  }
  update(dt) {
    const { p, v, look } = this;
    let live = false;
    for (let i = 0; i < PUFFS; i++) {
      if (this.age[i] >= this.life[i]) { look[i * 4 + 1] = 0; continue; }
      live = true;
      this.age[i] += dt;
      const k = this.kind[i], t = Math.min(1, this.age[i] / this.life[i]), drag = Math.exp(-k.drag * dt);
      for (let c = 0; c < 3; c++) { v[i * 3 + c] *= drag; if (c === 1) v[i * 3 + 1] += k.rise * dt; p[i * 3 + c] += v[i * 3 + c] * dt; }
      look[i * 4] = k.size * (1 + k.grow * Math.sqrt(t));
      look[i * 4 + 1] = k.alpha * Math.min(1, t * 14) * (1 - t) ** 1.2;
      look[i * 4 + 3] = (k.heat ?? 0) * (1 - t) ** 1.4;
    }
    this.points.visible = live;
    for (const name of ['position', 'look', 'tint']) this.points.geometry.attributes[name].needsUpdate = true;
  }
}
