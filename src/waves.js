// 96 wave trains summed on the GPU every frame into three repeating tiles.
// Each train has its own length and direction and travels at the speed gravity gives it.
import * as THREE from 'three';

const G = 9.81, DEPTH = 9, PER_TILE = 32, RES = 256;
// Tile size, wavelength range and target slope, in metres. Sizes share no common factor.
export const TILES = [
  { size: 257, min: 14, max: 86, slope: 0.055, spread: 0.7 },
  { size: 59, min: 3, max: 13, slope: 0.095, spread: 1.0 },
  { size: 13, min: 0.6, max: 2.9, slope: 0.105, spread: 1.4 },
];
const WIND = -1.25; // main travel direction, radians from +x

let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function makeWaves({ size, min, max, slope, spread }) {
  const waves = [], used = new Set();
  while (waves.length < PER_TILE) {
    const length = min * (max / min) ** rand();
    const angle = WIND + (rand() + rand() + rand() - 1.5) * 2 * spread;
    // Whole numbers of waves per tile, so the tile repeats without a seam.
    const nx = Math.round(Math.cos(angle) * size / length), nz = Math.round(Math.sin(angle) * size / length);
    if ((!nx && !nz) || used.has(`${nx},${nz}`)) continue;
    used.add(`${nx},${nz}`);
    const k = Math.hypot(nx, nz) * 2 * Math.PI / size;
    waves.push({
      nx, nz, k,
      speed: Math.sqrt(G / k * Math.tanh(k * DEPTH)), // m/s, water-wave dispersion
      amp: slope * Math.sqrt(2 / PER_TILE) / k * (0.6 + rand() * 0.8),
      phase: rand() * Math.PI * 2,
    });
  }
  return waves;
}

export const quad = (() => {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (renderer, material, target, slice = 0) => {
    mesh.material = material;
    renderer.setRenderTarget(target, slice);
    renderer.render(scene, camera);
  };
})();
export const QUAD_VERTEX = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export class Waves {
  constructor() {
    this.tiles = TILES.map(t => {
      const target = new THREE.WebGLRenderTarget(RES, RES, {
        count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      });
      for (const tex of target.textures) tex.anisotropy = 4;
      return { waves: makeWaves(t), target, data: Array.from({ length: PER_TILE }, () => new THREE.Vector4()), size: t.size };
    });
    this.count = this.tiles.reduce((n, t) => n + t.waves.length, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: { waves: { value: null }, size: { value: 1 } },
      vertexShader: QUAD_VERTEX,
      fragmentShader: `
        layout(location = 0) out vec4 displacement; // x, height, z, dDx/dz
        layout(location = 1) out vec4 slopes;       // dh/dx, dh/dz, dDx/dx, dDz/dz
        in vec2 vUv;
        uniform vec4 waves[${PER_TILE}]; // cycles per tile x/z, amplitude, phase
        uniform float size;
        void main() {
          displacement = slopes = vec4(0.);
          for (int i = 0; i < ${PER_TILE}; i++) {
            vec4 w = waves[i];
            vec2 k = w.xy * 6.2831853 / size, d = normalize(k);
            float p = dot(w.xy, vUv) * 6.2831853 - w.w, s = sin(p) * w.z, c = cos(p) * w.z;
            displacement += vec4(-d.x * s, c, -d.y * s, -d.x * k.y * c);
            slopes += vec4(-k * s, -d * k * c);
          }
        }`,
    });
  }

  render(renderer, time) {
    for (const t of this.tiles) {
      t.waves.forEach((w, i) => t.data[i].set(w.nx, w.nz, w.amp, (w.k * w.speed * time + w.phase) % (Math.PI * 2)));
      this.material.uniforms.waves.value = t.data;
      this.material.uniforms.size.value = t.size;
      this.material.uniformsNeedUpdate = true;
      quad(renderer, this.material, t.target);
    }
  }
}
