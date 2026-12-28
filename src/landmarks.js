// Suspension bridges over the river, each with a small lit town on its banks.
// Scenery only: nothing here is solid, and the land and trees are untouched.
import * as THREE from 'three';
import { heightAt, riverX, treeSpots, SIZE } from './terrain.js';
import { maskSun } from './sunmask.js';

const FIRST = -900, EVERY = 2600, SEEN = 2700; // m: first bridge, distance between them, drawn within
const DECK = 64, RISE = 6, TOWER = 172, HALF = 125, ANCHOR = 262, WIDE = 11;
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const lerp = (a, b, t) => a + (b - a) * t;
const deckAt = s => DECK + RISE * Math.max(0, 1 - (s / HALF) ** 2);

const PAINT = new THREE.Color('#a34a2b'), ROAD = new THREE.Color('#3b3a3a'), STONE = new THREE.Color('#8c8478'), STEEL = new THREE.Color('#57504b'), CABLE = new THREE.Color('#1c1513');

// Collects straight beams into one mesh.
function beams() {
  const pos = [], nor = [], col = [], half = [], index = [];
  const z = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  return {
    add(a, b, w, h, color, w2 = w, h2 = h) {
      z.subVectors(b, a).normalize();
      x.set(0, 1, 0).cross(z); if (x.lengthSq() < 1e-4) x.set(1, 0, 0); x.normalize();
      y.crossVectors(z, x);
      const corner = (end, i, j) => p.copy(end ? b : a).addScaledVector(x, i * (end ? w2 : w) / 2).addScaledVector(y, j * (end ? h2 : h) / 2);
      const quad = (dir, ...c) => {
        const at = pos.length / 3;
        for (const [e, i, j] of c) { corner(e, i, j); pos.push(p.x, p.y, p.z); nor.push(dir.x, dir.y, dir.z); col.push(color.r, color.g, color.b); half.push(Math.min(w, h) / 2); }
        index.push(at, at + 1, at + 2, at, at + 2, at + 3);
      };
      quad(n.copy(x), [0, 1, -1], [0, 1, 1], [1, 1, 1], [1, 1, -1]);
      quad(n.copy(x).negate(), [0, -1, 1], [0, -1, -1], [1, -1, -1], [1, -1, 1]);
      quad(n.copy(y), [0, 1, 1], [0, -1, 1], [1, -1, 1], [1, 1, 1]);
      quad(n.copy(y).negate(), [0, -1, -1], [0, 1, -1], [1, 1, -1], [1, -1, -1]);
      quad(n.copy(z), [1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]);
      quad(n.copy(z).negate(), [0, 1, -1], [0, -1, -1], [0, -1, 1], [0, 1, 1]);
    },
    done() {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
      g.setAttribute('thick', new THREE.Float32BufferAttribute(half, 1));
      return g.setIndex(index);
    },
  };
}

const NOISE = /* glsl */`
float h21(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }`;

function steelMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.15 });
  m.onBeforeCompile = shader => {
    maskSun(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float thick; varying vec3 vPlace;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvPlace = position;
      // Cables never get thinner than about a pixel, so they do not break into dots far away.
      transformed += normal * clamp(distance((modelMatrix * vec4(position, 1.)).xyz, cameraPosition) * .0014 - thick, 0., 1.1);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPlace;\n${NOISE}\nfloat rust;`)
      // Rain streaks, faded paint, rust where water sits, and plate seams.
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = vPlace.x + vPlace.z * 1.7, streak = vn(vec2(along * 2.3, vPlace.y * .16)), patchy = vn(vec2(along * .22, vPlace.y * .3)) * .6 + vn(vec2(along, vPlace.y * 1.1)) * .4;
        rust = smoothstep(.56, .8, patchy * .65 + streak * .45);
        diffuseColor.rgb *= .74 + .5 * streak;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085, .036, .018), rust * .75);
        float seam = abs(fract(vPlace.y / 5.) - .5) * 5.; diffuseColor.rgb *= 1. - .45 * smoothstep(.1 + fwidth(vPlace.y), .04, .5 * 5. - seam) * step(fwidth(vPlace.y), .4);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, rust);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - rust;');
  };
  m.customProgramCacheKey = () => 'bridge';
  return m;
}

// Plaster or timber walls with real-sized windows, some of them lit.
function wallMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  m.onBeforeCompile = shader => {
    maskSun(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoom; varying vec3 vFace; flat varying float vHome;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRoom = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vFace = normal;
        vHome = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 4375.85);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRoom; varying vec3 vFace; flat varying float vHome;\n${NOISE}\nfloat glass, glow;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 w = vec2(abs(vFace.x) > .5 ? vRoom.z : vRoom.x, vRoom.y - 1.6), cell = floor(w / vec2(2.9, 2.9)), q = w - (cell + .5) * vec2(2.9, 2.9), soft = max(fwidth(w), .02);
        vec2 inside = smoothstep(vec2(.48, .68) + soft, vec2(.48, .68) - soft * .2, abs(q)), frame = smoothstep(vec2(.62, .82) + soft, vec2(.62, .82), abs(q));
        float side = step(abs(vFace.y), .5) * step(0., w.y);
        glass = inside.x * inside.y * side; float trim = frame.x * frame.y * side - glass;
        glass *= 1. - .8 * smoothstep(.06, .03, min(abs(q.x), abs(q.y - .15))) * step(soft.x, .06);
        float on = step(.66, h21(cell + vHome * 91. + vFace.xz * 7.));
        diffuseColor.rgb *= .8 + .35 * vn(w * vec2(1.4, .5) + vHome * 40.);
        diffuseColor.rgb *= mix(.55, 1., smoothstep(-1.6, 1.2, w.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .56, .5), trim * .8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.02, .025, .03), glass);
        glow = glass * on * (.55 + .45 * smoothstep(-.7, .5, -q.y)) * (.5 + .5 * h21(cell * 3.1 + vHome));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .12, glass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(vec3(5.2, 1.9, .42), vec3(4.6, 2.3, .75), vHome) * glow;');
  };
  m.customProgramCacheKey = () => 'walls';
  return m;
}

function roofMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  m.onBeforeCompile = shader => {
    maskSun(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRoom;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float row = vRoom.y / .28, line = smoothstep(.0, .35, fract(row)), clear = 1. - smoothstep(.25, .8, fwidth(row));
        diffuseColor.rgb *= mix(1., .55 + .5 * line, clear) * (.7 + .55 * h21(vec2(floor(vRoom.x / .35 + floor(row) * .5), floor(row))) * clear + .28 * (1. - clear));`);
  };
  m.customProgramCacheKey = () => 'roofs';
  return m;
}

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

export class Landmarks {
  constructor(scene) {
    this.scene = scene;
    this.sites = new Map();
    this.steel = steelMaterial(); this.wall = wallMaterial(); this.roof = roofMaterial();
    this.body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.gable = roofGeometry();
    // Lamps: small glowing dots that never shrink below a pixel or two.
    this.lamp = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { pixels: { value: 700 } },
      vertexShader: `attribute vec4 tint; varying vec3 vTint; uniform float pixels;
        void main() { vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v;
          float size = tint.w * projectionMatrix[1][1] * .5 * pixels / max(-v.z, 1.); gl_PointSize = clamp(size, 2.6, 90.); vTint = tint.rgb * clamp(size / 2.6, .35, 1.); }`,
      fragmentShader: `varying vec3 vTint; void main() { float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r * r * 22.) + .1 * pow(max(1. - r, 0.), 3.); gl_FragColor = vec4(vTint * a, 1.); }`,
    });
  }

  update(pos, budget = 1) {
    const from = Math.ceil((FIRST - pos.z - SEEN) / EVERY), to = Math.floor((FIRST - pos.z + SEEN) / EVERY);
    for (let k = from; k <= to && budget > 0; k++) if (!this.sites.has(k)) { this.sites.set(k, this.build(k)); budget--; }
    for (const [k, s] of this.sites) if (Math.abs(FIRST - k * EVERY - pos.z) > SEEN + 500) {
      this.scene.remove(s);
      s.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh || o.isPoints) o.geometry.dispose(); });
      this.sites.delete(k);
    }
  }

  build(k) {
    const z0 = FIRST - k * EVERY, x0 = riverX(z0), turn = Math.atan2(riverX(z0 + 5) - riverX(z0 - 5), 10);
    const site = new THREE.Group(), bridge = new THREE.Group(), cos = Math.cos(turn), sin = Math.sin(turn);
    bridge.position.set(x0, 0, z0); bridge.rotation.y = turn;
    const ground = (s, t) => heightAt(x0 + s * cos + t * sin, z0 - s * sin + t * cos);
    const lights = [];
    const mesh = new THREE.Mesh(this.bridge(ground, lights), this.steel);
    mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'Bridge';
    const world = lights.map(([s, y, t, ...c]) => [x0 + s * cos + t * sin, y, z0 - s * sin + t * cos, ...c]);
    bridge.add(mesh);
    site.add(bridge, ...this.town(k, z0, world), this.glow(world, x0, z0));
    site.traverse(o => o.updateMatrix());
    this.scene.add(site);
    return site;
  }

  bridge(ground, lights) {
    const b = beams(), v = (x, y, z) => new THREE.Vector3(x, y, z), warm = [26, 13, 4.5, 3.2], red = [30, 1.6, .8, 5];
    const end = [-1, 1].map(d => { let s = HALF; while (s < 620 && Math.min(ground(d * s, -WIDE), ground(d * s, WIDE)) < DECK + 4) s += 6; return s + 10; });
    // Deck, kerbs, rails and the truss that stiffens it.
    const PANEL = 9;
    for (const [i, d] of [[0, -1], [1, 1]]) for (let s = 0; s < end[i]; s += PANEL) {
      const e = Math.min(s + PANEL, end[i]), y = deckAt(s), y2 = deckAt(e), odd = Math.round(s / PANEL) % 2;
      b.add(v(d * s, y, 0), v(d * e, y2, 0), WIDE * 2, 0.7, ROAD);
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
        b.add(v(s, y0, t), v(s, Math.max(0, ground(s, t)) + 7, t), 13, 10, STONE, 11.5, 8.5);
        for (let j = 1; j < steps.length; j++) {
          const [a, w] = steps[j - 1], [c, w2] = steps[j], lo = j === 1 ? y0 : a;
          b.add(v(s, lo, t), v(s, c, t), 7 * w, 5 * w, PAINT, 7 * (w * 0.4 + w2 * 0.6), 5 * (w * 0.4 + w2 * 0.6));
          for (const f of [-1, 1]) b.add(v(s + f * 3.4 * w, lo, t), v(s + f * 3.4 * w2, c, t), 0.6, 2.6 * w, PAINT, 0.6, 2.6 * w2); // raised ribs
        }
        b.add(v(s, TOWER, t), v(s, TOWER + 3, t), 5.4, 4.2, PAINT, 3, 2.4);
        lights.push([s, TOWER + 5, t, ...red]);
      }
      for (const [y, h] of [[DECK - 10, 4], [100, 5.5], [134, 5], [TOWER - 3, 5.5]]) for (const f of [-1, 1]) b.add(v(s + f * 1.5, y, -T), v(s + f * 1.5, y, T), 1.3, h, PAINT);
      const foot = Math.max(8, ground(s, 0) + 8);
      for (const f of [-1, 1]) b.add(v(s, foot, -T * f), v(s, DECK - 12, T * f), 1.8, 1.8, PAINT);
      // Main cables: a parabola between the towers, then straight down to the anchor.
      for (const t of [-WIDE, WIDE]) {
        const main = x => 79 + (TOWER + 1 - 79) * (x / HALF) ** 2, N = 26;
        for (let j = 0; j < N; j++) { const a = HALF * j / N, c = HALF * (j + 1) / N; b.add(v(d * a, main(a), t), v(d * c, main(c), t), 0.95, 0.95, PAINT); }
        const back = x => lerp(TOWER + 1, DECK + 1, (x - HALF) / (anchor - HALF)) - 9 * Math.sin((x - HALF) / (anchor - HALF) * Math.PI);
        for (let j = 0; j < 14; j++) { const a = lerp(HALF, anchor, j / 14), c = lerp(HALF, anchor, (j + 1) / 14); b.add(v(d * a, back(a), t), v(d * c, back(c), t), 0.95, 0.95, PAINT); }
        for (let x = PANEL; x < anchor - 6; x += PANEL) if (Math.abs(x - HALF) > 5) b.add(v(d * x, deckAt(x), t), v(d * x, x < HALF ? main(x) : back(x), t), 0.24, 0.24, CABLE);
        b.add(v(d * (anchor - 7), DECK - 5, t), v(d * (anchor + 7), DECK - 5, t), 6, 14, STONE);
      }
      // Approach piers, down to the ground.
      for (let x = HALF + 46; x < end[i] - 16; x += 46) {
        const low = Math.min(ground(d * x, -8), ground(d * x, 8));
        if (low > DECK - 9) break;
        for (const t of [-8, 8]) b.add(v(d * x, ground(d * x, t) - 5, t), v(d * x, DECK - 8, t), 5.5, 4, STONE, 4, 3);
        b.add(v(d * x, DECK - 8.4, -11), v(d * x, DECK - 8.4, 11), 4.4, 2.4, STONE);
      }
      // Portal where the road enters the mountain.
      const p = d * (end[i] - 12);
      for (const t of [-13.5, 13.5]) b.add(v(p, DECK - 18, t), v(p, DECK + 13, t), 12, 5, STONE);
      b.add(v(p, DECK + 13, -16), v(p, DECK + 13, 16), 12, 5, STONE);
      lights.push([p - d * 7, DECK + 8, -9, ...warm], [p - d * 7, DECK + 8, 9, ...warm]);
    }
    return b.done();
  }

  town(k, z0, lights) {
    const homes = [], trees = new Map();
    const near = (x, z) => {
      const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE), key = `${cx},${cz}`;
      if (!trees.has(key)) trees.set(key, treeSpots(cx, cz));
      return trees.get(key).some(t => Math.hypot(t.x - x, t.z - z) < 11);
    };
    for (let i = 0; i < 420 && homes.length < 78; i++) {
      const a = hash(i, k + 0.5), side = hash(i, k + 9.1) < 0.62 ? 1 : -1; // one bank is busier
      const z = z0 + (hash(i, k + 3.3) < 0.7 ? -1 : 1) * (48 + 330 * a * a), x = riverX(z) + side * (74 + 150 * hash(i, k + 5.7) ** 1.7), h = heightAt(x, z);
      if (h < 7.5 || h > 46 || near(x, z)) continue;
      const w = 9 + 6 * hash(i, k + 1.9), d = 7.5 + 2.5 * hash(i, k + 2.7), corner = [[-6, -5], [6, -5], [-6, 5], [6, 5]].map(([p, q]) => heightAt(x + p, z + q));
      const low = Math.min(...corner), high = Math.max(...corner);
      if (high - low > 5 || homes.some(o => Math.hypot(o.x - x, o.z - z) < 16)) continue;
      const floors = hash(i, k + 6.1) < 0.45 ? 2 : 1, slope = Math.atan2(riverX(z + 5) - riverX(z - 5), 10);
      homes.push({ x, z, y: low - 0.8, w, d, h: high - low + 2.4 + floors * 2.9, turn: slope + Math.PI / 2 + (hash(i, k + 7.7) - 0.5) * 0.7, i });
    }
    const walls = new THREE.InstancedMesh(this.body, this.wall, Math.max(1, homes.length)), roofs = new THREE.InstancedMesh(this.gable, this.roof, Math.max(1, homes.length));
    const o = new THREE.Object3D(), c = new THREE.Color();
    homes.forEach((q, n) => {
      o.position.set(q.x, q.y, q.z); o.rotation.y = q.turn; o.scale.set(q.w, q.h, q.d); o.updateMatrix(); walls.setMatrixAt(n, o.matrix);
      walls.setColorAt(n, c.set(['#d9cfbe', '#c9b699', '#b9836a', '#8d5a43', '#d8d4cc', '#9aa19a'][Math.floor(hash(q.i, k + 8.2) * 6)]));
      o.position.y = q.y + q.h - 0.05; o.scale.set(q.w * 1.1, q.d * 0.48, q.d * 1.18); o.updateMatrix(); roofs.setMatrixAt(n, o.matrix);
      roofs.setColorAt(n, c.set(['#6d3b2a', '#54382c', '#3f4146', '#7a4a33'][Math.floor(hash(q.i, k + 4.6) * 4)]));
      const s = Math.sin(q.turn), t = Math.cos(q.turn), f = q.d / 2 + 1.5;
      lights.push([q.x + s * f, q.y + q.h - 1.2, q.z + t * f, 20, 10, 3.4, 2.4]);
      if (n % 2) lights.push([q.x - s * f, q.y + q.h - 2, q.z - t * f, 18, 11, 5, 2]);
    });
    for (const m of [walls, roofs]) { m.count = homes.length; m.castShadow = m.receiveShadow = true; m.name = 'Town'; }
    return [walls, roofs];
  }

  glow(lights, x0, z0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lights.flatMap(([x, y, z]) => [x - x0, y, z - z0]), 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(lights.flatMap(l => l.slice(3)), 4));
    const p = new THREE.Points(g, this.lamp);
    p.position.set(x0, 0, z0);
    p.name = 'Lamps'; p.renderOrder = 4;
    p.onBeforeRender = renderer => { this.lamp.uniforms.pixels.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height; };
    return p;
  }
}
