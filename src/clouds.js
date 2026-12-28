// Ray-marched clouds cut from a tiling 3D Perlin-Worley texture: a broken layer above the
// peaks and single clouds along the valley. The jet leaves a tunnel in any it flies through.
import * as THREE from 'three';
import { quad, QUAD_VERTEX } from './waves.js';
import { heightAt, riverX } from './terrain.js';
import { SUN_DIR } from './sky.js';

const NEAR = 5, POINTS = 6;     // single clouds drawn at once, path points kept per cloud
const SPACING = 1250;           // m of valley per cloud
const BASE = 960, THICK = 300;  // layer, m; the jet's ceiling is 900 and the peaks end near 540

// R: billowy Perlin-Worley shape. G, B, A: Worley noise at rising frequency, for eroding edges.
function noiseVolume(renderer, size) {
  const target = new THREE.WebGL3DRenderTarget(size, size, size, { depthBuffer: false });
  const t = target.texture;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { z: { value: 0 } }, vertexShader: QUAD_VERTEX,
    fragmentShader: `in vec2 vUv; out vec4 result; uniform float z;
      vec3 hash3(ivec3 p, int n) {
        uvec3 q = uvec3((p % n + n) % n) + uvec3(n * 7);
        q = q * 1664525u + 1013904223u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; q ^= q >> 16u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y;
        return vec3(q & 0xffffu) / 65535.;
      }
      float worley(vec3 p, int n) {
        p *= float(n); ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float d = 1.;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int k = -1; k <= 1; k++) {
          vec3 o = vec3(x, y, k) + hash3(i + ivec3(x, y, k), n) - f; d = min(d, dot(o, o));
        }
        return 1. - sqrt(d);
      }
      float perlin(vec3 p, int n) {
        p *= float(n); ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.); float c[8];
        for (int k = 0; k < 8; k++) { ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2); c[k] = dot(hash3(i + o, n) * 2. - 1., f - vec3(o)); }
        return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z);
      }
      void main() {
        vec3 p = vec3(vUv, z);
        float w4 = worley(p, 4), w8 = worley(p, 8), w16 = worley(p, 16), w28 = worley(p, 28);
        float pn = .5 + .75 * (perlin(p, 4) + .5 * perlin(p, 8) + .25 * perlin(p, 16));
        float billow = w4 * .625 + w8 * .25 + w16 * .125;
        result = vec4(clamp(mix(billow, 1., clamp(pn, 0., 1.) * .62) * 1.25 - .32, 0., 1.), w8, w16, w28);
      }`,
  });
  for (let i = 0; i < size; i++) {
    material.uniforms.z.value = (i + 0.5) / size;
    quad(renderer, material, target, i);
  }
  renderer.setRenderTarget(null);
  material.dispose();
  return t;
}

export const CLOUD_GLSL = /* glsl */`
uniform highp sampler3D cloudNoise; uniform float cloudTime;
uniform vec4 cloudAt[${NEAR}], cloudSize[${NEAR}], cloudPath[${NEAR * POINTS}]; // centre + in use, radii + path length, point + age

float layerDensity(vec3 p, bool fine) {
  float h = (p.y - ${BASE.toFixed(1)}) / ${THICK.toFixed(1)};
  if (h <= 0. || h >= 1.) return 0.;
  vec3 q = p + vec3(9., 0., 5.) * cloudTime;
  float patches = textureLod(cloudNoise, vec3(q.xz / 5200., .37), 0.).r * .65 + textureLod(cloudNoise, vec3(q.zx / 2300., .81), 0.).r * .35;
  float shape = textureLod(cloudNoise, q / vec3(1150., 900., 1150.), 0.).r;
  float d = (shape - .54) * 1.5 + (patches - .5) * 2.4 + .02 - .5 * h * h - .5 * smoothstep(.14, 0., h);
  d += mood.z * .85 * smoothstep(0., .1, h);
  if (d <= 0.) return 0.;
  if (fine) { vec3 e = textureLod(cloudNoise, q / 240., 0.).gba; d -= (1. - dot(e, vec3(.55, .3, .15))) * .42 * smoothstep(.75, 0., d); }
  return clamp(d * 2.6, 0., 1.);
}

// How open the tunnel is at p (0: untouched, 1: empty) and the cloud squeezed up around it.
vec2 tunnel(int c, vec3 p, float ragged) {
  int n = int(cloudSize[c].w); float open = 0., rim = 0.;
  for (int i = 0; i < ${POINTS - 1}; i++) {
    if (i + 1 >= n) break;
    vec4 a = cloudPath[c * ${POINTS} + i], b = cloudPath[c * ${POINTS} + i + 1];
    vec3 ab = b.xyz - a.xyz, q = p - a.xyz;
    float t = clamp(dot(q, ab) / max(dot(ab, ab), .01), 0., 1.), age = max(mix(a.w, b.w, t), 0.);
    // Punched open at once, widens for a second, then slowly fills in.
    float r = (14. + 11. * (1. - exp(-age * 1.8))) * (1. - smoothstep(14., 45., age)) * (1. + (ragged - .5) * .7);
    if (r < .5) continue;
    float e = length(q - ab * t) / r;
    open = max(open, 1. - smoothstep(.72, 1.08, e));
    rim = max(rim, exp(-pow((e - 1.3) * 3.4, 2.)) * smoothstep(0., 6., r));
  }
  return vec2(open, rim);
}

float singleDensity(int c, vec3 p, bool fine) {
  vec3 q = (p - cloudAt[c].xyz) / cloudSize[c].xyz;
  q.y *= q.y < 0. ? 1.45 : 1.; // flatter underneath
  float inside = 1. - length(q);
  if (inside <= 0.) return 0.;
  vec3 s = p + vec3(1.5, .6, 1.) * cloudTime;
  float shape = textureLod(cloudNoise, s / 215., 0.).r;
  float d = min(inside * 1.7, .62) + (shape - .56) * 2.6 - .16;
  if (d <= 0.) return 0.;
  vec3 e = fine ? textureLod(cloudNoise, s / 92., 0.).gba : vec3(.55);
  d -= (1. - dot(e, vec3(.5, .3, .2))) * .62 * smoothstep(.9, 0., d);
  d = clamp(d * 2.4, 0., 1.);
  if (cloudSize[c].w > 1.5 && d > 0.) { vec2 w = tunnel(c, p, e.x); d = d * (1. - w.x) * (1. + 1.3 * w.y); }
  return d;
}

// Sunlight that survives the cloud, with three rounds of ever softer scattering. Thin edges
// between the eye and the sun pass the strong forward lobe: that is the bright rim.
vec3 cloudLight(float shade, float mu, float seen, float height, float d) {
  float sun = 0., a = 1., b = 1., g = 1.;
  for (int i = 0; i < 3; i++) {
    sun += a * exp(-shade * b) * (.62 * hg(mu, .84 * g) + .38 * hg(mu, -.12 * g));
    a *= .44; b *= .34; g *= .5;
  }
  float powder = 1. - .55 * exp(-d * 5.) * (1. - smoothstep(-.2, .9, mu)); // dark creases when lit from the front
  return sunLight * sun * seen * powder * 1.9 + skyLight / 3.1416 * mix(.55, 1.35, height);
}

// Adds one finished cloud behind what is already in 'sum', seen through the air before it.
void layIn(inout vec4 sum, vec3 color, float alpha, float at, vec3 from, vec3 dir, vec3 air, float airTo, float farA, float farB) {
  if (alpha < .002) return;
  float s = smoothstep(farA, farB, at), d = min(at, REACH);
  vec3 t = through(from.y, dir.y, d), all = through(from.y, dir.y, airTo);
  vec3 share = clamp((1. - t) / max(1. - all, 1e-4), 0., 1.);
  color = mix(color, skyColor(dir) * alpha, s) * t + air * share * alpha;
  sum.rgb += color * (1. - sum.a);
  sum.a += alpha * (1. - sum.a);
}

// Premultiplied colour and cover of every cloud along a ray that ends at 'limit'.
vec4 clouds(vec3 from, vec3 dir, float limit, float jitter, vec3 air, float airTo, int steps, int layerSteps) {
  vec4 sum = vec4(0.); float mu = dot(dir, sunDir);
  for (int c = 0; c < ${NEAR}; c++) { // sorted nearest first
    if (cloudAt[c].w < .5 || sum.a > .985) continue;
    vec3 r = cloudSize[c].xyz * 1.06, o = (from - cloudAt[c].xyz) / r, v = dir / r;
    float A = dot(v, v), B = dot(o, v), C = dot(o, o) - 1., D = B * B - A * C;
    if (D <= 0.) continue;
    D = sqrt(D);
    float t0 = max((-B - D) / A, 0.), t1 = min((-B + D) / A, limit);
    if (t1 <= t0) continue;
    // Shorter steps up close, so the tunnel wall stays crisp around the camera.
    // About 6 m a step close by, longer far away where the cloud covers few pixels.
    int n = clamp(int((t1 - t0) / (6. + t0 * .008)) + 1, 6, steps);
    float T = 1., at = 0., w = 0.; vec3 color = vec3(0.), light = vec3(0.); bool fresh = true;
    for (int i = 0; i < n; i++) {
      float k = 1. / float(n), u = (float(i) + jitter) * k;
      float t = t0 + (t1 - t0) * u * mix(u, 1., .45), dt = (t1 - t0) * k * (.45 + 1.1 * u);
      vec3 p = from + dir * t;
      float d = singleDensity(c, p, true);
      if (d < .004) { fresh = true; continue; }
      // Light changes slowly inside the cloud, so every second step reuses the last result.
      if (fresh) {
        float shade = 0., s = 5.;
        for (int j = 0; j < 5; j++) { shade += singleDensity(c, p + sunDir * s * (1. + jitter * .5), j < 2) * s; s *= 2.; }
        light = cloudLight(shade * .085, mu, sunlit(p), clamp((p.y - cloudAt[c].y) / cloudSize[c].y * .5 + .5, 0., 1.), d);
      }
      fresh = !fresh;
      float stepT = exp(-d * .07 * dt), hit = T * (1. - stepT);
      color += light * hit; at += t * hit; w += hit; T *= stepT;
      if (T < .015) { T = 0.; break; }
    }
    float seen = 1. - smoothstep(2300., 3000., at / max(w, 1e-4));
    layIn(sum, color * seen, (1. - T) * seen, at / max(w, 1e-4), from, dir, air, airTo, 900., 2700.);
  }
  float up = max(dir.y, 1e-4), t0 = (${BASE.toFixed(1)} - from.y) / up, t1 = min(t0 + min(${THICK.toFixed(1)} / up, 3200.), limit);
  if (dir.y > .035 && t1 > t0 && t0 < 17000. && sum.a < .985) {
    int n = clamp(int((t1 - t0) / 38.) + 1, 14, layerSteps); // looking up, the layer is thin
    float T = 1., at = 0., w = 0., dt = (t1 - t0) / float(n); vec3 color = vec3(0.);
    for (int i = 0; i < n; i++) {
      float t = t0 + (float(i) + jitter) * dt; vec3 p = from + dir * t;
      float d = layerDensity(p, true);
      if (d < .004) continue;
      float shade = 0., s = 16.;
      for (int j = 0; j < 5; j++) { shade += layerDensity(p + sunDir * s * (1. + jitter * .5), false) * s; s *= 2.; }
      vec3 light = cloudLight(shade * .024, mu, 1., (p.y - ${BASE.toFixed(1)}) / ${THICK.toFixed(1)}, d);
      float stepT = exp(-d * .016 * dt), hit = T * (1. - stepT);
      color += light * hit; at += t * hit; w += hit; T *= stepT;
      if (T < .015) { T = 0.; break; }
    }
    layIn(sum, color, 1. - T, at / max(w, 1e-4), from, dir, air, airTo, 3000., 16000.);
  }
  return sum;
}`;

const fract = x => x - Math.floor(x);

export class Clouds {
  constructor(renderer, noiseSize) {
    const vectors = n => Array.from({ length: n }, () => new THREE.Vector4());
    this.time = 0;
    this.known = new Map(); // valley section -> cloud
    this.near = [];
    this.uniforms = {
      cloudNoise: { value: noiseVolume(renderer, noiseSize) }, cloudTime: { value: 0 },
      cloudAt: { value: vectors(NEAR) }, cloudSize: { value: vectors(NEAR) }, cloudPath: { value: vectors(NEAR * POINTS) },
    };
  }

  // The cloud of one valley section: on the river line, at cruising height, in sunlight if possible.
  make(k) {
    const rnd = n => fract(Math.sin(k * 127.1 + n * 311.7) * 43758.5453);
    let z = 0, x = 0;
    const y = 108 + rnd(1) * 26;
    for (let i = 0; i < 7; i++) {
      z = -(k + 0.62 + fract(rnd(2) + i * 0.382) * 0.5 - 0.25) * SPACING;
      x = riverX(z) + (rnd(3) - 0.5) * 50;
      let lit = true;
      for (let t = 40; t < 2600 && lit; t += 30) lit = y + SUN_DIR.y * t > heightAt(x + SUN_DIR.x * t, z + SUN_DIR.z * t);
      if (lit) break;
    }
    return { center: new THREE.Vector3(x, y, z), radii: new THREE.Vector3(92 + rnd(4) * 40, 46 + rnd(5) * 16, 85 + rnd(6) * 45), path: [] };
  }

  update(dt, jet) {
    this.time += dt;
    const section = Math.floor(-jet.position.z / SPACING);
    this.near.length = 0;
    for (let k = section - 2; k <= section + 2; k++) {
      if (!this.known.has(k)) this.known.set(k, this.make(k));
      this.near.push(this.known.get(k));
    }
    for (const k of this.known.keys()) if (Math.abs(k - section) > 6) this.known.delete(k);
    if (jet.crashed) return;
    const p = jet.position;
    for (const c of this.near) {
      const r = c.radii, inside = Math.hypot((p.x - c.center.x) / (r.x + 30), (p.y - c.center.y) / (r.y + 25), (p.z - c.center.z) / (r.z + 30)) < 1;
      const last = c.path[c.path.length - 1];
      if (!inside) { c.flying = false; continue; }
      if (!c.flying || !last || last.p.distanceTo(p) > 90) { // a new pass replaces the old tunnel
        c.path = [{ p: p.clone(), t: this.time }, { p: p.clone(), t: this.time }];
        c.flying = true;
      }
      // The newest point rides just ahead of the nose; a fixed one is dropped every so often.
      const head = c.path[c.path.length - 1], before = c.path[c.path.length - 2];
      head.p.copy(p).addScaledVector(jet.velocity, 26 / Math.max(jet.speed, 1)); head.t = this.time;
      if (before.p.distanceTo(p) > (r.x + r.z + 60) / (POINTS - 1.5) && c.path.length < POINTS)
        c.path.splice(-1, 0, { p: p.clone(), t: this.time });
    }
  }

  // Sort for the camera about to draw and hand the clouds to the shaders.
  prepare(eye) {
    const u = this.uniforms;
    u.cloudTime.value = this.time;
    const order = [...this.near].sort((a, b) => a.center.distanceToSquared(eye) - b.center.distanceToSquared(eye));
    for (let i = 0; i < NEAR; i++) {
      const c = order[i];
      u.cloudAt.value[i].w = 0;
      if (!c) continue;
      u.cloudAt.value[i].set(...c.center.toArray(), 1);
      u.cloudSize.value[i].set(...c.radii.toArray(), c.path.length);
      c.path.forEach((q, j) => u.cloudPath.value[i * POINTS + j].set(...q.p.toArray(), this.time - q.t));
    }
  }
}
