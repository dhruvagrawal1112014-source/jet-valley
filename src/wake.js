// Wake: a small ripple-and-foam simulation pinned to the world around the jet, plus spray.
import * as THREE from 'three';
import { quad, QUAD_VERTEX } from './waves.js';
import { SKY_GLSL, skyUniforms } from './sky.js';
import { MASK_GLSL, maskUniforms } from './sunmask.js';

export const WAKE_SIZE = 320;
const RES = 512, STEP = 1 / 60;

export class Wake {
  constructor() {
    const make = () => new THREE.WebGLRenderTarget(RES, RES, {
      type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    });
    this.now = make(); this.next = make();
    this.pending = 0;
    this.strength = 0;
    this.center = new THREE.Vector2(); this.from = new THREE.Vector2(); this.to = new THREE.Vector2();
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: {
        state: { value: null }, center: { value: this.center }, oldCenter: { value: new THREE.Vector2(1e6, 1e6) },
        a: { value: new THREE.Vector2() }, b: { value: new THREE.Vector2() }, strength: { value: 0 }, radius: { value: 3 },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: `
        in vec2 vUv; out vec4 result; // height, previous height, foam
        uniform sampler2D state; uniform vec2 center, oldCenter, a, b; uniform float strength, radius;
        const float S = ${WAKE_SIZE.toFixed(1)}, T = 1. / ${RES.toFixed(1)};
        // The map repeats over the world; each texel stands for its copy nearest the jet.
        vec2 place(vec2 c) { return c + (fract(vUv - c / S + .5) - .5) * S; }
        void main() {
          vec2 p = place(center);
          vec4 s = texture(state, vUv);
          if (distance(p, place(oldCenter)) > 1.) s = vec4(0.);
          vec4 l = texture(state, vUv - vec2(T, 0.)), r = texture(state, vUv + vec2(T, 0.)), u = texture(state, vUv - vec2(0., T)), d = texture(state, vUv + vec2(0., T));
          float edge = smoothstep(.5, .44, max(abs(p.x - center.x), abs(p.y - center.y)) / S);
          float h = s.x + (s.x - s.y) * .988 + .1 * (l.x + r.x + u.x + d.x - 4. * s.x);
          float foam = mix(s.z, (l.z + r.z + u.z + d.z) * .25, .035) * .990 - .0003;
          if (strength > 0.) {
            vec2 ab = b - a, q = p - a;
            float t = clamp(dot(q, ab) / max(dot(ab, ab), 1e-4), 0., 1.), e = length(q - ab * t) / radius;
            h -= strength * .13 * (exp(-e * e) - .55 * exp(-(e - 1.7) * (e - 1.7) * 3.));
            // Two torn streaks under the wings and churned water between them.
            foam = max(foam, strength * (.8 * exp(-(e - 1.15) * (e - 1.15) * 9.) + .5 * exp(-e * e * 1.2)));
          }
          result = vec4(clamp(h, -1.2, 1.2) * .997 * edge, s.x * edge, max(foam, 0.) * edge, 1.);
        }`,
    });
  }

  // Called once per game step; the GPU work happens in render().
  update(dt, jet, overWater) {
    const low = THREE.MathUtils.smoothstep(32 - jet.position.y, 0, 25);
    this.strength = overWater && !jet.crashed ? low : 0;
    this.radius = 2.6 + jet.position.y * 0.16;
    this.pending = Math.min(this.pending + dt, 3 * STEP);
    this.to.set(jet.position.x, jet.position.z);
  }

  render(renderer) {
    const u = this.material.uniforms, steps = Math.floor(this.pending / STEP + 1e-6);
    if (!steps) return;
    this.pending -= steps * STEP;
    if (this.from.distanceTo(this.to) > 30) this.from.copy(this.to); // respawn
    u.strength.value = this.strength; u.radius.value = this.radius;
    this.center.copy(this.to);
    for (let i = 0; i < steps; i++) {
      u.a.value.lerpVectors(this.from, this.to, i / steps);
      u.b.value.lerpVectors(this.from, this.to, (i + 1) / steps);
      u.state.value = this.now.texture;
      quad(renderer, this.material, this.next);
      u.oldCenter.value.copy(this.center);
      [this.now, this.next] = [this.next, this.now];
    }
    this.from.copy(this.to);
  }
}

const COUNT = 2600;

export class Spray {
  constructor(scene, foamMap) {
    this.p = new Float32Array(COUNT * 3); this.look = new Float32Array(COUNT * 4); // size, opacity, turn, softness
    this.v = new Float32Array(COUNT * 3); this.age = new Float32Array(COUNT).fill(1); this.life = new Float32Array(COUNT).fill(1);
    this.size = new Float32Array(COUNT); this.mist = new Uint8Array(COUNT);
    this.next = 0; this.owed = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('look', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ...skyUniforms(), ...maskUniforms, foamMap: { value: null }, pixels: { value: 700 } },
      vertexShader: `attribute vec4 look; varying vec3 vLook, vLight; uniform float pixels;
        ${SKY_GLSL}
        ${MASK_GLSL}
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = min(look.x * projectionMatrix[1][1] * .5 * pixels / max(-mvPosition.z, .1), pixels * .3);
          // Clears before it reaches the lens, so it never hides the view.
          vLook = vec3(look.y * smoothstep(5., 14., -mvPosition.z), look.zw);
          // Droplets glow when the sun is behind them.
          float mu = max(dot(normalize(position - cameraPosition), sunDir), 0.);
          vLight = (skyLight + sunLight * sunlit(position) * (.22 + .5 * pow(mu, 6.))) / 3.1416 * .95;
        }`,
      fragmentShader: `varying vec3 vLook, vLight; uniform sampler2D foamMap;
        #include <common>
        void main() {
          vec2 q = gl_PointCoord - .5; float c = cos(vLook.y), s = sin(vLook.y);
          float r = length(q) * 2.;
          vec2 grain = texture2D(foamMap, mat2(c, s, -s, c) * q * .45 + vLook.y).rg;
          float a = smoothstep(1., .1, r + (grain.g - .5) * .9) * mix(1., .35 + .9 * grain.g, vLook.z);
          a *= vLook.x;
          if (a < .004) discard;
          gl_FragColor = vec4(vLight * (.85 + .3 * (.5 - q.y)), a);
        }`,
    }));
    this.points.material.uniforms.foamMap.value = foamMap;
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.onBeforeRender = (renderer) => {
      this.points.material.uniforms.pixels.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
    };
    scene.add(this.points);
  }

  update(dt, jet, strength) {
    const { p, v, look } = this, R = Math.random;
    const fx = -Math.sin(jet.yaw), fz = -Math.cos(jet.yaw);
    // Heavy only when really low; the wash merely mists the surface from higher up.
    this.owed = Math.min(this.owed + strength * strength * 1700 * dt, 90);
    for (; this.owed >= 1; this.owed--) {
      const i = this.next = (this.next + 1) % COUNT, side = R() < 0.5 ? -1 : 1, mist = R() < 0.4;
      const out = side * (1.2 + R() * 3.2), along = (R() - 0.6) * 9, carry = jet.speed * (0.35 + R() * 0.55);
      p[i * 3] = jet.position.x - fz * out + fx * along;
      p[i * 3 + 1] = 0.2;
      p[i * 3 + 2] = jet.position.z + fx * out + fz * along;
      const lateral = side * (2 + R() * 7), rise = (mist ? 3 : 6) + R() * (mist ? 6 : 13) * strength;
      v[i * 3] = fx * carry - fz * lateral; v[i * 3 + 1] = rise; v[i * 3 + 2] = fz * carry + fx * lateral;
      this.age[i] = 0; this.life[i] = mist ? 0.9 + R() * 0.9 : 0.5 + R() * 0.8;
      this.size[i] = mist ? 2 + R() * 2.2 : 0.25 + R() * 0.7;
      this.mist[i] = mist ? 1 : 0;
      look[i * 4 + 2] = R() * 6.28; look[i * 4 + 3] = mist ? 1 : 0.4;
    }
    let live = false;
    for (let i = 0; i < COUNT; i++) {
      if (this.age[i] >= this.life[i]) { look[i * 4 + 1] = 0; continue; }
      live = true;
      this.age[i] += dt;
      const t = Math.min(1, this.age[i] / this.life[i]), drag = Math.exp(-(this.mist[i] ? 2.6 : 1.3) * dt);
      v[i * 3] *= drag; v[i * 3 + 2] *= drag; v[i * 3 + 1] = v[i * 3 + 1] * drag - (this.mist[i] ? 3 : 9.8) * dt;
      for (let k = 0; k < 3; k++) p[i * 3 + k] += v[i * 3 + k] * dt;
      if (p[i * 3 + 1] < 0) this.age[i] = this.life[i];
      look[i * 4] = this.size[i] * (1 + t * (this.mist[i] ? 2 : 0.8));
      look[i * 4 + 1] = (1 - t) * Math.min(1, t * 12) * (this.mist[i] ? 0.42 : 0.9);
    }
    this.points.visible = live;
    this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.look.needsUpdate = true;
  }
}
