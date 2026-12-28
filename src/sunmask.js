// Which points can the mountains hide from the sun? For every spot on a map around the jet
// this stores the height below which the sun is blocked, so any point in the air or on the
// ground is tested with a single lookup.
import * as THREE from 'three';
import { quad, QUAD_VERTEX } from './waves.js';
import { SUN_DIR } from './sky.js';

const SPAN = 8192, RES = 1024, SNAP = 256;
const slope = SUN_DIR.y / Math.hypot(SUN_DIR.x, SUN_DIR.z);
const flat = new THREE.Vector2(SUN_DIR.x, SUN_DIR.z).normalize();

// The same function as heightAt() in terrain.js, which stays the one used for flying.
const HEIGHT_GLSL = /* glsl */`
float hash(ivec2 p) { uint h = uint(p.x) * 374761393u ^ uint(p.y) * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; return float(h ^ (h >> 16)) / 4294967296.; }
float vnoise(vec2 p) { ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + ivec2(1, 0)), f.x), mix(hash(i + ivec2(0, 1)), hash(i + 1), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17., 31.); a *= .5; } return s; }
float heightAt(vec2 p) {
  float d = abs(p.x - (sin(p.y * .0011) * 260. + sin(p.y * .0027 + 1.) * 90.));
  float r = 1. - abs(fbm(p * .0022) * 2. - 1.);
  return mix(-9., 10., smoothstep(25., 75., d)) + fbm(p * .012) * 14. * smoothstep(40., 120., d) + smoothstep(110., 620., d) * (90. + r * r * 430.);
}`;

export const maskUniforms = { sunMask: { value: null }, maskCenter: { value: new THREE.Vector2(1e7, 1e7) } };
export const MASK_GLSL = /* glsl */`
uniform sampler2D sunMask; uniform vec2 maskCenter;
// 1 in sunlight, 0 behind a mountain; the edge softens with distance from the ridge.
float sunlit(vec3 p) {
  vec2 m = textureLod(sunMask, (p.xz - maskCenter) / ${SPAN.toFixed(1)} + .5, 0.).rg;
  float w = 2. + m.g * .012;
  return smoothstep(-w, w, p.y - m.r);
}`;

// Makes the mountains block a standard material's direct sunlight.
export function maskSun(shader) {
  Object.assign(shader.uniforms, maskUniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSunPos;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 sunPos = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        sunPos = instanceMatrix * sunPos;
      #endif
      vSunPos = (modelMatrix * sunPos).xyz;`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSunPos;\n${MASK_GLSL}`)
    .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
      float sunSeen = sunlit(vSunPos);
      reflectedLight.directDiffuse *= sunSeen; reflectedLight.directSpecular *= sunSeen;`);
}

export class SunMask {
  constructor() {
    const make = () => new THREE.WebGLRenderTarget(RES, RES, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });
    this.a = make(); this.b = make();
    this.center = maskUniforms.maskCenter.value;
    const material = fragmentShader => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: QUAD_VERTEX, fragmentShader,
      uniforms: { center: { value: this.center }, map: { value: null }, shift: { value: new THREE.Vector2() }, reach: { value: 0 } },
    });
    // Start 24 m toward the sun so ground never shades itself.
    this.first = material(`in vec2 vUv; out vec2 result; uniform vec2 center; ${HEIGHT_GLSL}
      void main() { result = vec2(heightAt(center + (vUv - .5) * ${SPAN.toFixed(1)} + vec2(${flat.x}, ${flat.y}) * 24.) - ${(24 * slope).toFixed(5)}, 24.); }`);
    // Each pass doubles how far toward the sun the map has looked: 8 m, 16 m ... 4 km.
    this.double = material(`in vec2 vUv; out vec2 result; uniform sampler2D map; uniform vec2 shift; uniform float reach;
      void main() { vec2 near = texture(map, vUv).rg, far = texture(map, vUv + shift).rg + vec2(-reach * ${slope.toFixed(6)}, reach); result = far.r > near.r ? far : near; }`);
  }

  // Rebuilt only when the jet has moved on by a few hundred metres.
  update(renderer, position) {
    const x = Math.round((position.x + flat.x * 1400) / SNAP) * SNAP, z = Math.round((position.z + flat.y * 1400) / SNAP) * SNAP;
    if (x === this.center.x && z === this.center.y) return;
    this.center.set(x, z);
    quad(renderer, this.first, this.a);
    for (let reach = SPAN / RES; reach < 3200; reach *= 2) {
      this.double.uniforms.map.value = this.a.texture;
      this.double.uniforms.reach.value = reach;
      this.double.uniforms.shift.value.copy(flat).multiplyScalar(reach / SPAN);
      quad(renderer, this.double, this.b);
      [this.a, this.b] = [this.b, this.a];
    }
    maskUniforms.sunMask.value = this.a.texture;
    renderer.setRenderTarget(null);
  }
}
