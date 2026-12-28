// Sky colour from Rayleigh and Mie scattering, integrated through a spherical atmosphere.
// The sun does not move, so it is solved once at start-up into a small lookup texture.
// weather.js recolours it: SKY_TINT multiplies the sky, MOOD is fog, stars, cloud cover, lightning.
import * as THREE from 'three';

const ELEVATION = 7.5 * Math.PI / 180, AZIMUTH = 4 * Math.PI / 180; // azimuth measured from straight down the valley (-z)
export const SUN_DIR = new THREE.Vector3(Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(AZIMUTH) * Math.cos(ELEVATION));
const SUN_POWER = 17; // sunlight above the atmosphere, in scene units

const GROUND = 6371e3, TOP = 6471e3, HR = 8000, HM = 1200; // m
const BETA_R = [5.802e-6, 13.558e-6, 33.1e-6], BETA_M = 5.0e-6, BETA_O = [0.65e-6, 1.881e-6, 0.085e-6], G = 0.78;
const W = 96, H = 64;

const phaseR = mu => 3 / (16 * Math.PI) * (1 + mu * mu);
const phaseM = mu => 3 / (8 * Math.PI) * (1 - G * G) * (1 + mu * mu) / ((2 + G * G) * (1 + G * G - 2 * G * mu) ** 1.5);
const ozone = h => Math.max(0, 1 - Math.abs(h - 25e3) / 15e3);
const toTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TOP * TOP));

// Rayleigh, Mie and ozone optical depth from height h (m) out to space.
function depthToSpace(h, mu, steps = 10) {
  const r = GROUND + h, len = toTop(r, mu);
  if (r * r * (mu * mu - 1) + GROUND * GROUND > 0 && mu < 0) return [1e9, 1e9, 1e9]; // planet in the way
  let R = 0, M = 0, O = 0;
  for (let i = 0; i < steps; i++) {
    // Squared spacing puts the samples where the air is dense.
    const a = (i / steps) ** 2 * len, b = ((i + 1) / steps) ** 2 * len, t = (a + b) / 2, d = b - a;
    const y = Math.sqrt(r * r + t * t + 2 * r * mu * t) - GROUND;
    R += Math.exp(-y / HR) * d; M += Math.exp(-y / HM) * d; O += ozone(y) * d;
  }
  return [R, M, O];
}
const transmit = ([R, M, O], c) => Math.exp(-(BETA_R[c] * R + BETA_M * 1.11 * M + BETA_O[c] * O));

function scatter(dir) {
  const out = [0, 0, 0], r0 = GROUND + 200, mu = dir.dot(SUN_DIR), len = toTop(r0, dir.y), steps = 26;
  const pR = phaseR(mu), pM = phaseM(mu);
  let R = 0, M = 0, O = 0;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) ** 2 * len, b = ((i + 1) / steps) ** 2 * len, t = (a + b) / 2, d = b - a;
    const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * dir.y * t), y = r - GROUND;
    const dR = Math.exp(-y / HR) * d, dM = Math.exp(-y / HM) * d, dO = ozone(y) * d;
    const sun = depthToSpace(y, (r0 * SUN_DIR.y + t * mu) / r);
    const seen = [R + dR / 2 + sun[0], M + dM / 2 + sun[1], O + dO / 2 + sun[2]];
    // Light that has already bounced once arrives from everywhere, so its phase is flat.
    const back = [R + dR / 2 + sun[0] * 0.25, M + dM / 2 + sun[1] * 0.25, O + dO / 2];
    for (let c = 0; c < 3; c++) {
      out[c] += transmit(seen, c) * (BETA_R[c] * dR * pR + BETA_M * dM * pM) * SUN_POWER;
      out[c] += transmit(back, c) * (BETA_R[c] * dR + BETA_M * dM) / (4 * Math.PI) * SUN_POWER * 0.28;
    }
    R += dR; M += dM; O += dO;
  }
  // Dusty evening air: gold and rose instead of plain white around the sun.
  const near = Math.max(0, mu) ** 3;
  return out.map((v, c) => v * (1 + near * ([1.14, 0.75, 0.54][c] - 1)) * [1.06, 0.94, 0.99][c]);
}

const direct = depthToSpace(200, SUN_DIR.y, 40);
export const SUN_LIGHT = new THREE.Vector3(...[0, 1, 2].map(c => SUN_POWER * transmit(direct, c) * [1.2, 0.83, 0.6][c])); // after the air has reddened it
export const SKY_LIGHT = new THREE.Vector3(); // light falling on level ground from the whole sky

const data = new Uint16Array(W * H * 4);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  // Finest near the horizon and near the sun.
  const el = ((j + 0.5) / H) ** 2 * Math.PI / 2, az = AZIMUTH + ((i + 0.5) / W) ** 2 * Math.PI, k = (j * W + i) * 4;
  const c = scatter(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)));
  const area = 2 * (2 * (i + 0.5) / W / W * Math.PI) * (2 * (j + 0.5) / H / H * Math.PI / 2) * Math.cos(el) * Math.sin(el);
  SKY_LIGHT.add(new THREE.Vector3(...c).multiplyScalar(area));
  for (let n = 0; n < 4; n++) data[k + n] = THREE.DataUtils.toHalfFloat(n < 3 ? c[n] : 1);
}
const skyMap = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
skyMap.magFilter = skyMap.minFilter = THREE.LinearFilter;
skyMap.needsUpdate = true;

export const SKY_TINT = new THREE.Vector3(1, 1, 1), MOOD = new THREE.Vector4(1, 0, 0, 0);
export const skyUniforms = () => ({ skyTint: { value: SKY_TINT }, mood: { value: MOOD }, skyMap: { value: skyMap }, sunDir: { value: SUN_DIR }, sunLight: { value: SUN_LIGHT }, skyLight: { value: SKY_LIGHT } });
export const SKY_GLSL = /* glsl */`
uniform sampler2D skyMap; uniform vec3 skyTint; uniform vec4 mood; uniform vec3 sunDir, sunLight, skyLight;
vec3 skyColor(vec3 d) {
  float el = asin(clamp(d.y, 0., 1.)) / 1.5707963;
  float az = acos(clamp(dot(normalize(d.xz + 1e-6), normalize(sunDir.xz)), -1., 1.)) / 3.1415927;
  vec3 c = textureLod(skyMap, sqrt(vec2(az, el)), 0.).rgb * skyTint;
  c = mix(c, skyLight * (.2 + .16 * smoothstep(.0, .5, d.y)), mood.z);
  return c + vec3(.62, .72, .86) * mood.w * 1.6;
}`;

export function skyDome() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...skyUniforms(), disc: { value: 1 } },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); gl_Position = p.xyww; }`, // at the far end, so only pixels nothing else covered are drawn
    fragmentShader: `varying vec3 vDir; uniform float disc; ${SKY_GLSL}
      void main() {
        vec3 d = normalize(vDir), c = skyColor(d);
        float a = acos(clamp(dot(d, sunDir), -1., 1.));
        c += (1. - mood.z) * sunLight * disc * (9. * smoothstep(.0085, .0065, a) + .5 * exp(-a * 60.));
        if (mood.y > .01 && d.y > 0.) { // stars, and a band where they crowd together
          vec3 q = d * 210., cell = floor(q), o = fract(q) - .5; vec3 r = fract(sin(vec3(dot(cell, vec3(12.9, 78.2, 37.7)), dot(cell, vec3(39.3, 11.1, 83.1)), dot(cell, vec3(73.1, 52.2, 9.7)))) * 43758.5);
          float band = exp(-pow(dot(d, normalize(vec3(.75, .35, .55))) * 4., 2.));
          float s = smoothstep(.30, .02, length(o - (r - .5) * .6)) * step(.972 - .035 * band, r.x) * pow(r.y, 3.);
          c += (s * mix(vec3(1., .8, .6), vec3(.65, .8, 1.), r.z) * 5. + band * vec3(.010, .013, .024)) * mood.y * smoothstep(.02, .25, d.y) * disc;
        }
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  return mesh;
}
