// Physically based terrain: triplanar rock at three sizes, strata, grass, snow, wet stone.
import * as THREE from 'three';
import { maskSun } from './sunmask.js';

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = t => t * t * (3 - 2 * t);

// Value noise that repeats every `p` cells, so the texture tiles.
function noise(x, y, p, s) {
  const ix = Math.floor(x), iy = Math.floor(y), u = fade(x - ix), v = fade(y - iy);
  const a = ix % p, b = iy % p, c = (a + 1) % p, d = (b + 1) % p;
  const top = hash(a, b, s) * (1 - u) + hash(c, b, s) * u, low = hash(a, d, s) * (1 - u) + hash(c, d, s) * u;
  return top * (1 - v) + low * v;
}

// R: height, G/B: height slope along u/v, A: colour variation.
function rockTexture(anisotropy) {
  const N = 512, h = new Float32Array(N * N), data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sum = 0, amp = 0.5, p = 5;
    for (let o = 0; o < 6; o++, p *= 2, amp *= 0.52) {
      const n = noise(x / N * p, y / N * p, p, o);
      // Creased low octaves read as fractures, plain high ones as grain.
      sum += amp * (o < 4 ? 1 - Math.abs(n * 2 - 1) : n);
    }
    h[y * N + x] = sum;
  }
  const byte = v => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, at = (a, b) => h[((y + b + N) % N) * N + (x + a + N) % N], q = x / N, r = y / N;
    data[i * 4] = byte((h[i] - 0.25) / 0.75 * 255);
    data[i * 4 + 1] = byte(127.5 + (at(1, 0) - at(-1, 0)) * 900);
    data[i * 4 + 2] = byte(127.5 + (at(0, 1) - at(0, -1)) * 900);
    data[i * 4 + 3] = byte((noise(q * 7, r * 7, 7, 20) * 0.5 + noise(q * 21, r * 21, 21, 21) * 0.3 + noise(q * 90, r * 90, 90, 22) * 0.2) * 255);
  }
  return finish(new THREE.DataTexture(data, N, N), anisotropy);
}

// Vertical sequence of rock beds. R: tone, G: how far the bed juts out, B: warmth.
function strataTexture() {
  const N = 512, data = new Uint8Array(N * 4);
  for (let y = 0, k = 0; y < N; k++) {
    const thick = 6 + Math.floor(hash(k, 1, 30) ** 2 * 46), tone = hash(k, 2, 30), out = hash(k, 3, 30), warm = hash(k, 4, 30);
    for (let j = 0; j < thick && y < N; j++, y++)
      data.set([tone * 255, (out * 0.8 + 0.2 * Math.sin(j / thick * Math.PI)) * 255, warm * 255, 255], y * 4);
  }
  return finish(new THREE.DataTexture(data, 1, N), 1);
}

function finish(t, anisotropy) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

const PARS = /* glsl */`
uniform sampler2D rockMap, strataMap; uniform vec4 rockMean;
varying vec3 vWorld, vWorldN;

// Triplanar sample. h: height and tone, g: height slope in world space.
// Each size is turned by its own angle so the three never line up into a grid.
// Sides with no weight are skipped. Weights reach exactly zero there, so no edge can show.
void triplanar(vec3 p, vec3 w, float size, float angle, out vec2 h, out vec3 g) {
  mat2 m = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) / size;
  vec4 a = rockMean, b = rockMean, c = rockMean;
  vec2 ua = m * p.zy, ub = m * p.xz + .37, uc = m * p.xy + .71;
  if (w.x > 0.) a = texture2D(rockMap, ua);
  if (w.y > 0.) b = texture2D(rockMap, ub);
  if (w.z > 0.) c = texture2D(rockMap, uc);
  m *= size;
  h = a.ra * w.x + b.ra * w.y + c.ra * w.z;
  a = a * 2. - 1.; b = b * 2. - 1.; c = c * 2. - 1.;
  a.gb = a.gb * m; b.gb = b.gb * m; c.gb = c.gb * m; // back to world axes
  g = vec3(0., a.b, a.g) * w.x + vec3(b.g, 0., b.b) * w.y + vec3(c.g, c.b, 0.) * w.z;
}`;

const SURFACE = /* glsl */`
vec3 n0 = normalize(vWorldN);
vec3 tw = pow(abs(n0), vec3(5.)); tw /= tw.x + tw.y + tw.z;
tw = max(tw - .025, 0.); tw /= tw.x + tw.y + tw.z;
float footprint = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
vec2 hS, hM, hL; vec3 gS, gM, gL;
// The smallest size averages out once a pixel covers more than about a metre of ground.
float tiny = smoothstep(1.3, .8, footprint);
hS = rockMean.ra; gS = vec3(0.);
if (tiny > 0.) { triplanar(vWorld, tw, 5.3, .6, hS, gS); hS = mix(rockMean.ra, hS, tiny); gS *= tiny; }
triplanar(vWorld, tw, 34., 1.3, hM, gM);
triplanar(vWorld, tw, 210., .25, hL, gL);
float up = n0.y, y = vWorld.y, dist = length(vViewPosition);

// Bedded rock: layers tilt slightly and fold gently over a kilometre or so.
float fold = texture2D(rockMap, vWorld.xz / 2600., 3.).a - .5;
float bed = y + vWorld.x * .05 + vWorld.z * .025 + fold * 38. + (hM.x - .5) * 3. + (hS.x - .5) * .9;
vec3 s1 = texture2D(strataMap, vec2(.5, bed / 150.)).rgb, s2 = texture2D(strataMap, vec2(.5, bed / 47. + .3)).rgb;
float eps = .5 + dist * .0015;
float ledge = (texture2D(strataMap, vec2(.5, (bed + eps) / 150.)).g - s1.g) + .5 * (texture2D(strataMap, vec2(.5, (bed + eps) / 47. + .3)).g - s2.g);
float steep = 1. - smoothstep(.72, .93, up);
float tone = mix(.5, s1.r * .65 + s2.r * .35, (.3 + .5 * steep) * (.55 + .8 * hL.x));
float warm = mix(.5, s1.b * .6 + s2.b * .4, steep);
vec3 rock = mix(vec3(.085, .082, .082), vec3(.33, .305, .275), tone);
rock *= mix(vec3(.90, .98, 1.08), vec3(1.16, .98, .78), warm);
float relief = hS.x * .34 + hM.x * .26 + hL.x * .4;
rock *= .3 + 1.4 * relief;
// Broken faces: fractures and weathering interrupt the beds.
float crack = 1. - smoothstep(.10, .55, hL.x * .5 + hM.x * .25 + hS.x * .25);
rock *= 1. - .5 * crack;
rock *= .8 + .4 * hM.y;
float cavity = smoothstep(.18, .6, relief);
vec3 grad = gS * .85 + gM * .95 + gL * 1.15;
grad.y += ledge * 1.5 * steep;
float rough = .93 - .16 * hS.x;

// Gravel on ground that is too high for grass and too low for snow.
float flatness = smoothstep(.80, .90, up);
rock = mix(rock, vec3(.20, .18, .15) * (.6 + .8 * hS.x), flatness * .6);

// Grass: gentle slopes only, below the tree line.
float ragged = (hM.x - .5) * .16 + (hS.x - .5) * .07;
float grass = smoothstep(.82, .885, up + ragged * .6) * (1. - smoothstep(170., 235., y + (hL.y - .5) * 110. + ragged * 120.));
grass *= smoothstep(4.6, 7.5, y + ragged * 14.);
vec3 turf = mix(vec3(.045, .085, .020), vec3(.135, .165, .048), clamp(hL.y * .9 + hM.y * .7 - .35, 0., 1.));
turf = mix(turf, vec3(.20, .17, .075), smoothstep(90., 210., y) * .55);
turf *= .62 + .38 * hS.x + .36 * hM.x;
rock = mix(rock, turf, grass);
rough = mix(rough, .97, grass);
grad = mix(grad, gS * .22 + gM * .2, grass);
cavity = mix(cavity, 1., grass * .7);

// Snow: only high, and the slope limit is a hard gate, so steep rock stays bare.
float snow = smoothstep(285., 345., y + (hL.y - .5) * 90. + ragged * 60.) * smoothstep(.70, .79, up + ragged * .5 + (hM.y - .5) * .12) * step(.68, up);
rock = mix(rock, vec3(.80, .85, .91), snow);
rough = mix(rough, .62 + .15 * hS.y, snow);
grad = mix(grad, gM * .22 + gL * .15 + gS * .08, snow);
cavity = mix(cavity, 1., snow);

// Waterline: soaked stone is darker, smoother and keeps its relief.
float wet = 1. - smoothstep(2.4, 5., y + ragged * 9.);
rock = mix(rock, vec3(.040, .043, .044) * (.45 + 1.3 * relief), wet);
rough = mix(rough, .24 + .3 * hS.x, wet);

vec3 nW = normalize(n0 - (grad - dot(grad, n0) * n0) * .8);
diffuseColor.rgb = rock;`;

export function terrainMaterial(anisotropy) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = { rockMap: { value: rockTexture(anisotropy) }, strataMap: { value: strataTexture() } };
  const sum = [0, 0, 0, 0], texels = uniforms.rockMap.value.image.data;
  texels.forEach((v, i) => { sum[i & 3] += v; });
  uniforms.rockMean = { value: new THREE.Vector4(...sum.map(v => v / texels.length * 4 / 255)) };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld, vWorldN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWorld = (modelMatrix * vec4(position, 1.)).xyz; vWorldN = normal;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(nW, 0.)).xyz);')
      .replace('#include <aomap_fragment>', `float ao = mix(.35, 1., cavity);
        reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;`);
    maskSun(s);
  };
  return mat;
}
