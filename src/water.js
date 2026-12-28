// Sea surface: summed waves, Fresnel, a mirrored render of the scene, depth colour, foam and wake.
import * as THREE from 'three';
import { Waves, TILES } from './waves.js';
import { Wake, Spray, WAKE_SIZE } from './wake.js';
import { SKY_GLSL, skyUniforms } from './sky.js';
import { MASK_GLSL, maskUniforms } from './sunmask.js';
import { sceneTarget } from './atmosphere.js';
import { heightAt, riverX } from './terrain.js';
import { timed } from './perf.js';

const SPOKES = 192, NEAR_RINGS = 150, FAR_RINGS = 22;

// Rings around the camera: fine underfoot, coarse at the horizon. position = (cos, cell size, sin) * radius.
function surfaceGeometry() {
  const pos = [], index = [], radii = [0];
  let r = 1.5;
  for (let i = 0; i < NEAR_RINGS; i++, r *= 1.036) radii.push(r);
  for (let i = 0; i < FAR_RINGS; i++, r *= 1.13) radii.push(r);
  radii.forEach((rad, i) => {
    const cell = Math.max(rad * 2 * Math.PI / SPOKES, rad - (radii[i - 1] ?? 0));
    for (let s = 0; s < SPOKES; s++) pos.push(Math.cos(s / SPOKES * 2 * Math.PI) * rad, cell, Math.sin(s / SPOKES * 2 * Math.PI) * rad);
    if (i) for (let s = 0; s < SPOKES; s++) {
      const a = (i - 1) * SPOKES + s, b = (i - 1) * SPOKES + (s + 1) % SPOKES;
      index.push(a, b, a + SPOKES, b, b + SPOKES, a + SPOKES);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

// Tiling foam pattern. R: bubbly lace, G: soft clouds.
function foamTexture() {
  const N = 256, data = new Uint8Array(N * N * 4);
  const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const cells = (u, v, n, s) => {
    const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y);
    let a = 9, b = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = (ix + i + n) % n, cy = (iy + j + n) % n;
      const d = Math.hypot(ix + i + hash(cx, cy, s) - x, iy + j + hash(cx, cy, s + 9) - y);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return b - a; // 0 on the walls between bubbles
  };
  const soft = (u, v, n, s) => {
    const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y), f = t => t * t * (3 - 2 * t), p = f(x - ix), q = f(y - iy);
    const h = (i, j) => hash((ix + i) % n, (iy + j) % n, s);
    return (h(0, 0) * (1 - p) + h(1, 0) * p) * (1 - q) + (h(0, 1) * (1 - p) + h(1, 1) * p) * q;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    const cloud = soft(u, v, 5, 1) * 0.45 + soft(u, v, 11, 2) * 0.3 + soft(u, v, 27, 3) * 0.17 + soft(u, v, 61, 4) * 0.08;
    const w = (cloud - 0.5) * 0.12, wu = (u + w + 1) % 1, wv = (v + w + 1) % 1;
    const lace = Math.max(1 - cells(wu, wv, 9, 20) * 3.2, (1 - cells(wu, wv, 23, 40) * 3) * 0.8, 0);
    data.set([lace * 255, cloud * 255, 0, 255], i);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const SHARED = /* glsl */`
uniform sampler2D bedMap, wakeMap; uniform vec2 wakeCenter; uniform float bedCell; uniform int bedRes;
// Terrain height under a point, read from the same triangles that are drawn.
float bedAt(vec2 p) {
  vec2 g = p / bedCell, f = fract(g); ivec2 i = ivec2(floor(g));
  #define BED(x, y) texelFetch(bedMap, ivec2(mod(vec2(i + ivec2(x, y)), float(bedRes))), 0).r
  float b = BED(0, 1), d = BED(1, 0);
  if (f.x + f.y < 1.) { float a = BED(0, 0); return a + f.x * (d - a) + f.y * (b - a); }
  float c = BED(1, 1); return c + (1. - f.x) * (b - c) + (1. - f.y) * (d - c);
}
vec4 wakeAt(vec2 p) {
  vec2 q = abs(p - wakeCenter) / ${WAKE_SIZE.toFixed(1)};
  return max(q.x, q.y) > .49 ? vec4(0.) : textureLod(wakeMap, p / ${WAKE_SIZE.toFixed(1)}, 0.);
}`;

const VERTEX = /* glsl */`
uniform sampler2D disp0, disp1; uniform vec2 center;
varying vec2 vRest; varying vec3 vWorld; varying vec4 vMirror; uniform mat4 mirror;
${SHARED}
#include <common>
void main() {
  vRest = center + position.xz;
  float cell = position.y, calm = smoothstep(.2, 5., -bedAt(vRest)) * smoothstep(1400., 500., length(position.xz));
  vec3 d = textureLod(disp0, vRest / ${TILES[0].size.toFixed(1)}, log2(max(cell * 256. / ${TILES[0].size.toFixed(1)}, 1.))).xyz
         + textureLod(disp1, vRest / ${TILES[1].size.toFixed(1)}, log2(max(cell * 256. / ${TILES[1].size.toFixed(1)}, 1.))).xyz;
  vWorld = vec3(vRest.x, 0., vRest.y) + d * calm;
  vWorld.y += wakeAt(vRest).x * min(1., 3. / cell);
  vMirror = mirror * vec4(vWorld.x, 0., vWorld.z, 1.);
  vec4 mvPosition = viewMatrix * vec4(vWorld, 1.);
  gl_Position = projectionMatrix * mvPosition;
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D disp0, disp1, disp2, slope0, slope1, slope2, mirrorMap, foamMap;
uniform mat4 mirror; uniform float time;
varying vec2 vRest; varying vec3 vWorld; varying vec4 vMirror;
${SHARED}
${SKY_GLSL}
${MASK_GLSL}
#include <common>
void main() {
  float depth = vWorld.y - bedAt(vWorld.xz), sun = sunlit(vWorld);
  if (depth <= 0.) discard;
  vec3 toEye = cameraPosition - vWorld; float dist = length(toEye); vec3 V = toEye / dist;

  // Wave slopes. Swell dies out over the shallows, small ripples persist.
  float calm = smoothstep(.2, 5., -bedAt(vRest)), ripple = mix(.35, 1., calm) * mix(1., .55, smoothstep(60., 400., dist));
  vec2 u0 = vRest / ${TILES[0].size.toFixed(1)}, u1 = vRest / ${TILES[1].size.toFixed(1)}, u2 = vRest / ${TILES[2].size.toFixed(1)};
  vec4 s = texture2D(slope0, u0) * calm + texture2D(slope1, u1) * ripple + texture2D(slope2, u2) * ripple;
  float dxz = texture2D(disp0, u0).a * calm + texture2D(disp1, u1).a * ripple + texture2D(disp2, u2).a * ripple * .6;
  vec4 wake = wakeAt(vRest);
  const float T = ${(WAKE_SIZE / 512).toFixed(4)};
  if (max(abs(vRest.x - wakeCenter.x), abs(vRest.y - wakeCenter.y)) < ${(WAKE_SIZE / 2).toFixed(1)}) {
    s.x += (wakeAt(vRest + vec2(T, 0.)).x - wakeAt(vRest - vec2(T, 0.)).x) / (2. * T);
    s.y += (wakeAt(vRest + vec2(0., T)).x - wakeAt(vRest - vec2(0., T)).x) / (2. * T);
  }
  vec2 slope = clamp(s.xy / max(1. + s.zw, .4), -1.2, 1.2);
  vec3 N = normalize(vec3(-slope.x, 1., -slope.y));

  // Fresnel, averaged over the ripples too small to see at this distance.
  float rough = mix(.05, .16, smoothstep(20., 700., dist));
  float NV = max(dot(N, V), .02);
  float F = .02 + .98 * pow(1. - NV, 5. * exp(-2.69 * rough)) / (1. + 22.7 * pow(rough, 1.5));

  // Mirrored scene, looked up where the tilted surface would send the ray.
  vec4 m = mirror * vec4(vWorld.x + N.x * min(9. + dist * .16, 60.), 0., vWorld.z + N.z * min(9. + dist * .16, 60.), 1.);
  vec2 uvM = m.w > 0. ? m.xy / m.w : vMirror.xy / vMirror.w;
  uvM = mix(vMirror.xy / vMirror.w, uvM, .8);
  // Five taps along the vertical: ripples smear reflections up and down, not sideways.
  vec3 reflection = vec3(0.);
  float smear = .004 + .012 * smoothstep(5., 300., dist);
  for (int i = -2; i <= 2; i++)
    reflection += texture2D(mirrorMap, clamp(uvM + vec2(0., float(i) * smear), .002, .998), .8).rgb * (.3 - .05 * abs(float(i)));
  reflection /= 1.2;

  // Water body: turquoise over the shallows, deep blue-green in the channel.
  vec3 light = (sunLight * sun * .22 + skyLight) / PI * 1.5;
  float thick = depth / max(V.y * .6 + .4, .2);
  vec3 body = mix(vec3(.07, .33, .33), vec3(.030, .165, .215), 1. - exp(-depth * .42));
  body = mix(body, vec3(.012, .060, .105), 1. - exp(-max(depth - 1.5, 0.) * .34));
  // Light through the thin tops of the waves.
  body += vec3(.03, .13, .13) * smoothstep(.1, .9, vWorld.y) * (.4 + .6 * pow(max(dot(-V, sunDir), 0.), 2.));
  body = mix(body, vec3(dot(body, vec3(.33))) * vec3(.62, .72, .78), mood.z * .85); // grey under storm clouds
  body *= light;
  float opacity = 1. - exp(-thick * .62);

  // Sun glitter.
  vec3 H = normalize(V + sunDir);
  float a2 = pow(rough + .03, 2.), nh = max(dot(N, H), 0.), k = nh * nh * (a2 - 1.) + 1.;
  float glint = min(a2 / (PI * k * k), 60.) * .25 * (.02 + .98 * pow(1. - max(dot(V, H), 0.), 5.)) / max(NV, .15);
  vec3 spec = sunLight * glint * sun;

  // Foam: where crests fold over, along the shore, and in the wake.
  vec2 drift = vec2(.3, -.9) * time * .25;
  vec2 fA = texture2D(foamMap, (vRest + drift) / 7.3).rg, fB = texture2D(foamMap, (vRest.yx - drift) / 23.).rg;
  float lace = fA.r * .75 + fB.g * .55;
  float fold = (1. + s.z) * (1. + s.w) - dxz * dxz;
  float crest = smoothstep(.86, .42, fold + (fB.g - .5) * .3) * .8 * calm;
  // Swash runs up the bank in uneven pulses.
  float surge = .5 + .5 * sin(time * 1.15 + fB.g * 9. + (vRest.x + vRest.y) * .045);
  float edge = 1. - smoothstep(.10, 1. + .8 * surge, depth);
  float lines = smoothstep(.72, 1., sin(depth * 3.6 + time * 1.15 + fB.g * 3.)) * smoothstep(2.9, .7, depth) * .7 * smoothstep(160., 40., dist);
  float want = max(max(edge, lines), max(crest, min(wake.z, 1.)));
  // Coverage sets how much of the lace shows: thin webs first, solid only at full strength.
  float far = smoothstep(60., 500., dist);
  float foam = mix(smoothstep(1. - want, 1.55 - want, lace * .95), want * .55, far) * smoothstep(0., .2, want);
  vec3 foamColor = vec3(.86, .92, .94) * (skyLight + sunLight * sun * (.12 + max(dot(N, sunDir), 0.))) / PI;

  vec3 color = mix(body * opacity, reflection, F) + spec;
  float alpha = 1. - (1. - opacity) * (1. - F);
  color = mix(color, foamColor, foam * .93);
  alpha = mix(alpha, 1., foam * .93);
  float shore = smoothstep(0., .12, depth);
  gl_FragColor = vec4(color / max(alpha, .01), alpha * shore);
}`;

export class Water {
  constructor(scene, bed, mirrorScale, atmosphere, dome) {
    this.atmosphere = atmosphere;
    this.dome = dome;
    this.time = 0;
    this.waves = new Waves();
    this.wake = new Wake();
    const foamMap = this.foamMap = foamTexture();
    this.spray = new Spray(scene, foamMap);
    this.mirrorScale = mirrorScale;
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.mirrored = sceneTarget(0); // the surface blurs it anyway
    this.camera = new THREE.PerspectiveCamera();
    const [a, b, c] = this.waves.tiles.map(t => t.target.textures);
    const material = new THREE.ShaderMaterial({
      transparent: true, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: {
        ...skyUniforms(), ...maskUniforms,
        center: { value: new THREE.Vector2() }, wakeCenter: { value: new THREE.Vector2() },
        mirror: { value: new THREE.Matrix4() }, time: { value: 0 },
        bedCell: { value: bed.cell }, bedRes: { value: bed.res },
      },
    });
    const maps = { bedMap: bed.texture, wakeMap: null, mirrorMap: this.target.texture, foamMap,
      disp0: a[0], disp1: b[0], disp2: c[0], slope0: a[1], slope1: b[1], slope2: c[1] };
    for (const k in maps) material.uniforms[k] = { value: maps[k] };
    this.mesh = new THREE.Mesh(surfaceGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1; // before the flame and spray
    scene.add(this.mesh);
  }

  update(dt, jet) {
    this.time += dt;
    this.wake.update(dt, jet, heightAt(jet.position.x, jet.position.z) < -0.3);
    this.spray.update(dt, jet, this.wake.strength);
  }

  // Call before drawing the scene with this camera.
  prepare(renderer, scene, camera) {
    const u = this.mesh.material.uniforms;
    const shadows = renderer.shadowMap.autoUpdate;
    timed('Wave simulation', () => this.waves.render(renderer, this.time));
    timed('Wake simulation', () => this.wake.render(renderer));
    u.wakeMap.value = this.wake.now.texture;
    u.wakeCenter.value.copy(this.wake.center);
    u.time.value = this.time;
    u.center.value.set(camera.matrixWorld.elements[12], camera.matrixWorld.elements[14]);

    const w = Math.max(1, Math.round(renderer.domElement.width * this.mirrorScale)), h = Math.max(1, Math.round(renderer.domElement.height * this.mirrorScale));
    this.target.setSize(w, h);
    this.mirrored.setSize(w, h);
    this.aim(camera, u.mirror.value);
    this.crop(camera, u.mirror.value, w, h);
    this.mesh.visible = false;
    this.dome.material.uniforms.disc.value = 0; // the surface adds its own glitter
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mirrored);
    renderer.clear();
    timed('Reflection: scene', () => renderer.render(scene, this.camera));
    this.atmosphere.mirror(renderer, this.mirrored, this.camera, this.target);
    renderer.shadowMap.autoUpdate = shadows;
    this.mesh.visible = true;
    this.dome.material.uniforms.disc.value = 1;
  }

  // Limits the mirrored picture to where the river appears, plus what bent rays can reach.
  crop(camera, matrix, w, h) {
    const eye = camera.matrixWorld.elements, p = this.point ??= new THREE.Vector4();
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    const add = () => { x0 = Math.min(x0, p.x / p.w); x1 = Math.max(x1, p.x / p.w); y0 = Math.min(y0, p.y / p.w); y1 = Math.max(y1, p.y / p.w); };
    const a = this.pointA ??= new THREE.Vector4(), b = this.pointB ??= new THREE.Vector4();
    const at = (q, z, side) => q.set(riverX(z) + side * 100, 0, z, 1).applyMatrix4(matrix);
    for (const side of [-1, 1]) for (let dz = -2400; dz < 2400; dz += 40) {
      const z = eye[14] + dz;
      at(a, z, side); at(b, z + 40, side);
      // Cut the piece at the lens, so parts beside and behind the camera are handled.
      const W = 1;
      if (a.w < W && b.w < W) continue;
      p.copy(a.w < W ? b : a); add();
      if ((a.w < W) !== (b.w < W)) { p.copy(a).lerp(b, (W - a.w) / (b.w - a.w)); add(); }
      else { p.copy(b); add(); }
    }
    const pad = 0.05, L = Math.floor(Math.max(0, x0 - pad) * w), R = Math.ceil(Math.min(1, x1 + pad) * w), B = Math.floor(Math.max(0, y0 - pad) * h), U = Math.ceil(Math.min(1, y1 + pad) * h);
    for (const t of [this.mirrored, this.target]) {
      t.scissorTest = true;
      t.scissor.set(L, B, Math.max(1, R - L), Math.max(1, U - B));
    }
  }

  // Camera reflected in the plane y = 0, with everything well below it clipped away. The
  // strip of bank kept under the surface stops bent rays from seeing sky at the waterline.
  aim(camera, matrix) {
    const c = this.camera, rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(eye);
    c.up.set(0, 1, 0).applyMatrix4(rot); c.up.y *= -1; c.up.negate();
    c.position.set(eye.x, -eye.y, eye.z);
    c.lookAt(ahead.x, -ahead.y, ahead.z);
    c.near = camera.near; c.far = camera.far;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(camera.projectionMatrix);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.8).applyMatrix4(c.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), e = c.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }
}
