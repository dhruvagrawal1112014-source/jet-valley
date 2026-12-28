// Spruces. Close to the camera: a bark trunk with whorls of needle-textured boughs.
// Further off: a light tiered shape with matching outline and colours.
import * as THREE from 'three';
import { maskSun } from './sunmask.js';

const NEAR = 420, STEP = 12, MOST = 400; // m drawn in detail (covers the sun shadow map), m between updates, trees
const HEIGHT = 14.6, BOTTOM = 2; // m, for a tree of scale 1

let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + (b - a) * rand();
const reachAt = y => 4.2 * Math.max(0, 1 - y / HEIGHT) ** 0.85 + 0.25; // branch length at a height

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}

// One bough seen from above: base at the bottom, side twigs covered in needles.
function boughTexture(anisotropy) {
  const N = 256, g = canvas(N, N);
  g.lineCap = 'round';
  const needles = (x0, y0, x1, y1, size) => {
    const len = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    g.strokeStyle = '#4a3a29'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    for (let d = 0; d < len; d += 1.7) for (const s of [-1, 1]) {
      const l = size * between(0.7, 1.15) * Math.min(1, (len - d) / 14 + 0.5), lean = between(0.5, 1), t = d / len;
      const light = between(0.4, 1.3) * (0.7 + 0.5 * t);
      g.strokeStyle = `rgb(${62 * light | 0},${94 * light | 0},${(56 + 12 * rand()) * light | 0})`;
      g.lineWidth = between(1, 1.7);
      g.beginPath(); g.moveTo(x0 + dx * d, y0 + dy * d);
      g.lineTo(x0 + dx * (d + l * lean) - dy * l * s, y0 + dy * (d + l * lean) + dx * l * s); g.stroke();
    }
  };
  for (let y = 236; y > 34; y -= 19) for (const s of [-1, 1]) {
    const t = 1 - y / N, len = (Math.sin(Math.min(1, t * 1.25 + 0.16) * Math.PI) * 0.75 + 0.25) * 98 * between(0.85, 1.1);
    needles(N / 2, y + between(-3, 3), N / 2 + s * len * 0.86, y - len * 0.5, 9);
  }
  needles(N / 2, 252, N / 2, 12, 10);

  // Smaller copies for distance, built by hand so the needles keep their coverage instead of fading out.
  let size = N, data = new Uint8ClampedArray(g.getImageData(0, 0, N, N).data);
  const flat = [60, 90, 58], covered = (d, k) => { let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] * k > 110; return n / (d.length / 4); };
  for (let i = 0; i < data.length; i += 4) if (!data[i + 3]) data.set(flat, i);
  const want = covered(data, 1), mipmaps = [{ data, width: size, height: size }];
  while (size > 1) {
    const half = size / 2, out = new Uint8ClampedArray(half * half * 4);
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const sum = [0, 0, 0, 0];
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = ((y * 2 + j) * size + x * 2 + i) * 4, a = data[k + 3] + 1; for (let c = 0; c < 3; c++) sum[c] += data[k + c] * a; sum[3] += a; }
      out.set([sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3], (sum[3] - 4) / 4], (y * half + x) * 4);
    }
    let lo = 0.2, hi = 8;
    for (let i = 0; i < 12; i++) { const k = (lo + hi) / 2; if (covered(out, k) < want) lo = k; else hi = k; }
    const shown = out.slice();
    for (let i = 3; i < out.length; i += 4) shown[i] = out[i] * hi;
    mipmaps.push({ data: shown, width: half, height: half });
    data = out; size = half;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.image = mipmaps[0]; t.mipmaps = mipmaps;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}

// Bark: upright plates split by dark cracks. The same marks drive colour, height and roughness.
function barkMaps() {
  const W = 128, H = 256, color = canvas(W, H), bump = canvas(W, H);
  color.fillStyle = '#5b4a3b'; bump.fillStyle = '#999';
  for (const g of [color, bump]) g.fillRect(0, 0, W, H);
  for (let i = 0; i < 520; i++) {
    const x = rand() * W, y = rand() * H, w = between(3, 9), h = between(8, 30), v = between(0.55, 1.25);
    color.fillStyle = `rgba(${104 * v | 0},${84 * v | 0},${68 * v | 0},.7)`; bump.fillStyle = `rgba(${170 * v | 0},${170 * v | 0},${170 * v | 0},.8)`;
    for (const g of [color, bump]) for (const dx of [0, -W]) for (const dy of [0, -H]) {
      g.fillRect(x + dx, y + dy, w, h);
      const old = g.fillStyle; g.fillStyle = g === bump ? '#000' : 'rgba(24,18,14,.75)'; g.fillRect(x + dx + w, y + dy, 1.4, h); g.fillRect(x + dx, y + dy + h, w, 1.2); g.fillStyle = old;
    }
  }
  const wrap = g => { const t = new THREE.CanvasTexture(g.canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 5); return t; };
  const map = wrap(color), height = wrap(bump);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap: height, roughnessMap: height };
}

// Collects vertices; shade is how much light reaches that depth inside the crown.
function builder() {
  const pos = [], nor = [], uv = [], col = [], index = [];
  return {
    get count() { return pos.length / 3; },
    vertex(p, n, u, v, c) { n.normalize(); pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); col.push(...c); },
    face(...i) { index.push(...i); },
    done() {
      const g = new THREE.BufferGeometry();
      for (const [name, a, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
      return g.setIndex(index);
    },
  };
}

function boughs() {
  const b = builder(), out = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  let turn = 0;
  const LEVELS = 26;
  for (let k = 0; k < LEVELS; k++) {
    const y = BOTTOM + (HEIGHT - 1.3 - BOTTOM) * (k / (LEVELS - 1)) ** 0.92, count = Math.round(8 - 3.6 * k / LEVELS);
    for (let i = 0; i < count; i++) {
      const a = turn + (i + between(-0.22, 0.22)) / count * 6.283, len = reachAt(y) * between(0.62, 1.12), wide = len * 0.42 + 0.25;
      const start = y + between(-0.4, 0.4), rise = 0.1 + 0.5 * k / LEVELS + between(-0.12, 0.12), droop = 0.55 - 0.25 * k / LEVELS + between(-0.12, 0.2);
      out.set(Math.cos(a), 0, Math.sin(a)); side.set(-out.z, 0, out.x);
      const at = b.count;
      for (let r = 0; r < 3; r++) for (let s = -1; s <= 1; s++) {
        const t = r / 2;
        p.copy(out).multiplyScalar(len * t).addScaledVector(side, s * wide);
        p.y = start + len * (rise * t - droop * t * t) - Math.abs(s) * wide * 0.6;
        // Rounded normals make the crown shade as one soft volume, not as flat cards.
        n.copy(out).multiplyScalar(0.55 + 0.5 * t).addScaledVector(side, s * 0.45); n.y = 0.55;
        const c = (0.22 + 0.85 * t) * (s ? 0.92 : 1.08);
        b.vertex(p, n, 0.5 + s * 0.5, 1 - t, [c, c, c * (1 - 0.08 * t)]);
      }
      for (let r = 0; r < 2; r++) for (let s = 0; s < 2; s++) { const v = at + r * 3 + s; b.face(v, v + 1, v + 3, v + 1, v + 4, v + 3); }
    }
    turn += 2.4;
  }
  // The leading shoot.
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3, at = b.count;
    side.set(Math.cos(a), 0, Math.sin(a));
    for (const [s, t] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      p.copy(side).multiplyScalar(s * 0.55); p.y = HEIGHT - 2.1 + t * 2.3;
      n.copy(side).multiplyScalar(s); n.y = 0.6;
      b.vertex(p, n, 0.5 + s * 0.5, 1 - t, [0.9, 0.9, 0.85]);
    }
    b.face(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  }
  // Every second bough goes first, so shadows can be cast by that half alone.
  const g = b.done(), whole = [...g.index.array], first = [], rest = [];
  for (let i = 0; i < whole.length; i += 24) (i / 24 % 2 ? rest : first).push(...whole.slice(i, i + 24));
  g.userData.half = first.length;
  return g.setIndex([...first, ...rest]);
}

function trunk() {
  const g = new THREE.CylinderGeometry(0.04, 0.42, HEIGHT - 0.4, 9, 6, true).translate(0, (HEIGHT - 0.4) / 2 - 0.5, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { p.setX(i, p.getX(i) * 1.7); p.setZ(i, p.getZ(i) * 1.7); } // root flare
  return g;
}

function tiers() {
  const b = builder(), TIERS = 6, SIDES = 8, p = new THREE.Vector3(), n = new THREE.Vector3(), green = [0.052, 0.098, 0.048];
  const paint = v => green.map(c => c * v);
  for (let k = 0; k < TIERS; k++) {
    const y = BOTTOM - 0.6 + (HEIGHT - 2.4 - BOTTOM) * k / (TIERS - 1), top = Math.min(HEIGHT, y + 3.6 - k * 0.12), at = b.count;
    for (let i = 0; i < SIDES; i++) {
      const a = (i + k * 0.5) / SIDES * 6.283, r = reachAt(y + 0.6) * (i % 2 ? 0.86 : 0.52) * between(0.92, 1.08);
      p.set(Math.cos(a) * r, y + (i % 2 ? -0.15 : 0.35), Math.sin(a) * r);
      n.set(Math.cos(a), 0.5, Math.sin(a));
      b.vertex(p, n, 0, 0, paint(1));
      p.set(0, top, 0); n.set(Math.cos(a), 0.7, Math.sin(a));
      b.vertex(p, n, 0, 0, paint(0.42));
    }
    for (let i = 0; i < SIDES; i++) b.face(at + i * 2, at + i * 2 + 1, at + (i + 1) % SIDES * 2);
  }
  const at = b.count;
  for (let i = 0; i < 4; i++) for (const y of [-0.5, 3]) { const a = i * Math.PI / 2; p.set(Math.cos(a) * 0.4, y, Math.sin(a) * 0.4); n.set(p.x, 0, p.z); b.vertex(p, n, 0, 0, [0.09, 0.065, 0.045]); }
  for (let i = 0; i < 4; i++) { const v = at + i * 2, w = at + (i + 1) % 4 * 2; b.face(v, v + 1, w, w, v + 1, w + 1); }
  return b.done();
}

// Needles let some sun through: they glow when seen against the light.
function foliage(shader) {
  maskSun(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
    .replace('float sunSeen =', `float against = max(dot(geometryViewDir, -directLight.direction), 0.);
      reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.25, 1.1, .45) * (.03 + .22 * against * against * against);
      reflectedLight.directSpecular *= .3; // needles shadow each other at grazing angles
      float sunSeen =`);
}

export class Trees {
  constructor(scene, anisotropy) {
    this.farGeo = tiers();
    this.split = { value: new THREE.Vector3(1e7, 1e7, NEAR) };
    this.farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.8, side: THREE.DoubleSide });
    this.farMat.onBeforeCompile = shader => {
      foliage(shader);
      shader.uniforms.split = this.split;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 split;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (distance(instanceMatrix[3].xz, split.xy) < split.z) gl_Position = vec4(2., 2., 2., 1.); // the detailed one stands here');
    };
    const needles = new THREE.MeshStandardMaterial({ map: boughTexture(anisotropy), vertexColors: true, roughness: 0.85, envMapIntensity: 0.7, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true });
    needles.onBeforeCompile = foliage;
    needles.customProgramCacheKey = () => 'needles';
    this.farMat.customProgramCacheKey = () => 'far trees';
    const bark = new THREE.MeshStandardMaterial({ ...barkMaps(), bumpScale: 3, roughness: 1.3, envMapIntensity: 0.6 });
    bark.onBeforeCompile = maskSun;
    this.near = [new THREE.InstancedMesh(boughs(), needles, MOST), new THREE.InstancedMesh(trunk(), bark, MOST)];
    this.near[0].instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    this.near[1].instanceMatrix = this.near[0].instanceMatrix;
    for (const m of this.near) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; scene.add(m); }
    const crown = this.near[0].geometry;
    this.near[0].onBeforeShadow = () => crown.setDrawRange(0, crown.userData.half);
    this.near[0].onAfterShadow = () => crown.setDrawRange(0, Infinity);
    this.object = new THREE.Object3D();
    this.color = new THREE.Color();
  }

  // The trees of one piece of land; spots are { x, y, z, scale, pick } with pick a fixed random number.
  plant(spots) {
    const mesh = new THREE.InstancedMesh(this.farGeo, this.farMat, Math.max(1, spots.length)), o = this.object;
    spots.forEach(({ x, y, z, scale, pick }, i) => {
      const other = pick * 57.3 % 1, third = pick * 911.7 % 1;
      o.position.set(x, y, z);
      o.rotation.y = pick * 6.283;
      o.scale.set(scale * (0.86 + other * 0.24), scale, scale * (0.86 + other * 0.24));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      const light = 0.78 + third * 0.4; // from blue-green to olive
      mesh.setColorAt(i, this.color.setRGB(light * (0.82 + other * 0.5), light, light * (1.12 - other * 0.4)));
    });
    mesh.count = spots.length;
    mesh.receiveShadow = true;
    this.stale = true;
    return mesh;
  }

  // Hands the trees around the camera over to the detailed meshes.
  update(eye, chunks) {
    const s = this.split.value;
    if (!this.stale && Math.hypot(eye.x - s.x, eye.z - s.y) < STEP) return;
    this.stale = false;
    s.x = eye.x; s.y = eye.z;
    const [mesh] = this.near, to = mesh.instanceMatrix.array, tint = mesh.instanceColor.array;
    let n = 0;
    for (const { trees } of chunks.values()) {
      const from = trees.instanceMatrix.array;
      for (let i = 0; i < trees.count && n < MOST; i++) {
        if (Math.hypot(from[i * 16 + 12] - s.x, from[i * 16 + 14] - s.y) >= NEAR) continue;
        for (let k = 0; k < 16; k++) to[n * 16 + k] = from[i * 16 + k];
        for (let k = 0; k < 3; k++) tint[n * 3 + k] = trees.instanceColor.array[i * 3 + k];
        n++;
      }
    }
    for (const m of this.near) m.count = n;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
}
