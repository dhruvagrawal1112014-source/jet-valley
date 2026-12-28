// The time of day and the weather. The light keeps its direction and changes its colour, so
// the low sun of the evening becomes the moon at night. Everything reads the shared values in sky.js.
import * as THREE from 'three';
import { SUN_LIGHT, SKY_LIGHT, SKY_TINT, MOOD, SKY_GLSL, skyUniforms } from './sky.js';

const SUN = SUN_LIGHT.clone(), SKY = SKY_LIGHT.clone(), GREY = new THREE.Vector3(0.62, 0.72, 0.86);
// sun and sky: multipliers on the evening light. fog: density. stars, cover (clouds), rain: 0 to 1. gain: camera exposure.
const LOOKS = {
  Sunset: { sun: [1, 1, 1], sky: [1, 1, 1], fog: 1, stars: 0, cover: 0, rain: 0, gain: 1 },
  Dusk: { sun: [0.34, 0.2, 0.3], sky: [0.34, 0.3, 0.62], fog: 1.15, stars: 0.35, cover: 0, rain: 0, gain: 1.25 },
  Night: { sun: [0.055, 0.115, 0.27], sky: [0.018, 0.045, 0.15], fog: 0.8, stars: 1, cover: 0, rain: 0, gain: 1.7 },
  Storm: { sun: [0.03, 0.05, 0.08], sky: [0.03, 0.045, 0.075], fog: 2.2, stars: 0, cover: 1, rain: 1, gain: 1.5 },
  Sunrise: { sun: [0.85, 0.72, 1], sky: [0.95, 0.72, 1.05], fog: 1.7, stars: 0.1, cover: 0, rain: 0, gain: 1.1 },
  Morning: { sun: [1.1, 1.75, 3], sky: [0.62, 1.05, 1.75], fog: 0.55, stars: 0, cover: 0, rain: 0, gain: 0.92 },
};
const ORDER = ['Sunset', 'Dusk', 'Night', 'Storm', 'Sunrise', 'Morning'], HOLD = 62, BLEND = 14; // s
const DROPS = 2600, BOX = 70; // m

export class Weather {
  constructor(scene, lighting, film) {
    Object.assign(this, { lighting, film, time: 0, flash: 0, wait: 5, shown: 0, onThunder: null });
    const seed = [], end = [];
    for (let i = 0; i < DROPS; i++) { const s = [Math.random(), Math.random(), Math.random()]; seed.push(...s, ...s); end.push(0, 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(seed, 3)); g.setAttribute('end', new THREE.Float32BufferAttribute(end, 1));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...skyUniforms(), time: { value: 0 }, wind: { value: new THREE.Vector3() }, amount: { value: 0 } },
      vertexShader: `attribute float end; uniform float time; uniform vec3 wind; varying float vFade; const float B = ${BOX}.;
        void main() { vec3 p = mod(position * B + vec3(4., -52., 2.) * time - cameraPosition, B) - B * .5; vFade = smoothstep(B * .5, 8., length(p)) * (1. - end * .8);
          p += cameraPosition + (vec3(4., -52., 2.) - wind) * end * .022; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `varying float vFade; uniform float amount; ${SKY_GLSL} void main() { gl_FragColor = vec4((skyLight * .10 + .05) * vFade * amount, 1.); }`,
    }));
    this.rain.frustumCulled = false; this.rain.name = 'Rain'; this.rain.renderOrder = 5; this.rain.visible = false;
    // A forked bolt, redrawn for every strike.
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(38, 46, 80), side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -900, 0, 1, -900, 0, 0, -901, 0], 3));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.bolt.name = 'Lightning';
    scene.add(this.rain, this.bolt);
    this.now = structuredClone(LOOKS.Sunset);
  }
  get name() { return ORDER[Math.floor((this.time + BLEND / 2) / HOLD) % ORDER.length]; }

  update(dt, jet, camera) {
    this.time += dt;
    const i = Math.floor(this.time / HOLD), into = this.time - i * HOLD, t = Math.min(1, Math.max(0, (into - (HOLD - BLEND)) / BLEND)), s = t * t * (3 - 2 * t);
    this.blend(LOOKS[ORDER[i % 6]], LOOKS[ORDER[(i + 1) % 6]], s);
    const rain = this.now.rain;
    this.rain.visible = rain > 0.02;
    this.rain.material.uniforms.time.value = this.time % 1000; this.rain.material.uniforms.amount.value = rain; this.rain.material.uniforms.wind.value.copy(jet.crashed ? this.rain.material.uniforms.wind.value.set(0, 0, 0) : jet.velocity);
    if (rain > 0.6 && (this.wait -= dt) <= 0) { this.wait = 3.5 + Math.random() * 7; this.strike(jet, camera); }
    this.flash *= Math.exp(-7 * dt);
    if (this.flash > 0.3 && Math.random() < dt * 9) this.flash = Math.min(1, this.flash + 0.5); // flickers
    this.bolt.visible = this.flash > 0.25;
    this.apply();
    if (Math.abs(s - this.shown) > 0.13 || (s === 0 && this.shown)) { this.shown = s; this.lighting.refresh(); }
  }
  blend(a, b, t) {
    const n = this.now, mix = (x, y) => x + (y - x) * t;
    for (const k in a) n[k] = Array.isArray(a[k]) ? a[k].map((v, i) => mix(v, b[k][i])) : mix(a[k], b[k]);
  }
  apply() {
    const n = this.now, f = this.flash;
    SKY_TINT.set(...n.sky);
    SUN_LIGHT.set(SUN.x * n.sun[0], SUN.y * n.sun[1], SUN.z * n.sun[2]);
    SKY_LIGHT.set(SKY.x * n.sky[0], SKY.y * n.sky[1], SKY.z * n.sky[2]);
    if (n.cover) SKY_LIGHT.lerp(new THREE.Vector3().copy(GREY).multiplyScalar(SKY.y * 0.055), n.cover);
    SKY_LIGHT.addScaledVector(GREY, f * 6);
    MOOD.set(n.fog, n.stars, n.cover, f);
    this.film.develop.uniforms.gain.value = n.gain;
    this.lighting.tint(f);
  }
  strike(jet, camera) {
    this.flash = 1;
    const away = 500 + Math.random() * 900, side = (Math.random() - 0.5) * 900, fx = -Math.sin(jet.yaw), fz = -Math.cos(jet.yaw);
    const at = new THREE.Vector3(jet.position.x + fx * away - fz * side, 760, jet.position.z + fz * away + fx * side), pos = [], right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const branch = (p, w, down, lean) => {
      while (p.y > down) {
        const q = p.clone().add(new THREE.Vector3((Math.random() - 0.5 + lean) * 46, -18 - Math.random() * 26, (Math.random() - 0.5) * 40)), a = right.clone().multiplyScalar(w);
        for (const v of [p.clone().sub(a), p.clone().add(a), q.clone().add(a), p.clone().sub(a), q.clone().add(a), q.clone().sub(a)]) pos.push(v.x, v.y, v.z);
        if (w > 0.8 && Math.random() < 0.2) branch(q.clone(), w * 0.45, q.y - 90 - Math.random() * 130, Math.random() < 0.5 ? -0.7 : 0.7);
        p = q;
      }
    };
    branch(at, 1.7, 0, 0);
    this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.BufferGeometry(); this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.onThunder?.(away / 340 * 0.6);
  }
}
