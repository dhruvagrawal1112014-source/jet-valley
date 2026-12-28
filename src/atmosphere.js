// The air between the camera and the scene: height fog and haze, marched step by step with a
// sun test at each step, so shadowed air stays dark and lit air forms shafts.
import * as THREE from 'three';
import { quad, QUAD_VERTEX } from './waves.js';
import { SKY_GLSL, skyUniforms } from './sky.js';
import { MASK_GLSL, maskUniforms } from './sunmask.js';
import { CLOUD_GLSL } from './clouds.js';
import { timed } from './perf.js';

const REACH = 2350; // m, where the drawn terrain ends

const AIR = /* glsl */`
uniform sampler2D depthMap; uniform mat4 unproject; uniform mat3 turn; uniform vec3 eye;
const float REACH = ${REACH.toFixed(1)}, FOG_H = 120., FOG = .00068, HAZE = .00006;
const vec3 RAYLEIGH = vec3(.000022, .000052, .000125);

// View ray and distance for a pixel. x: distance, yzw: direction.
vec4 rayTo(vec2 uv) {
  float z = textureLod(depthMap, uv, 0.).r;
  vec4 p = unproject * vec4(uv * 2. - 1., z * 2. - 1., 1.);
  vec3 v = p.xyz / p.w;
  float d = z >= 1. ? 1e6 : length(v);
  return vec4(d, normalize(turn * (z >= 1. ? normalize((unproject * vec4(uv * 2. - 1., .5, 1.)).xyz / (unproject * vec4(uv * 2. - 1., .5, 1.)).w) : v)));
}
// Fog above a point thins exponentially, so its depth along a straight ray has an exact form.
float fogDepth(float y0, float dy, float d) {
  float k = dy / FOG_H * d;
  return mood.x * FOG * exp(-max(y0, 0.) / FOG_H) * d * (abs(k) < 1e-3 ? 1. : (1. - exp(-k)) / k);
}
vec3 through(float y0, float dy, float d) { return exp(-(fogDepth(y0, dy, d) + (HAZE + RAYLEIGH) * d)); }
float hg(float mu, float g) { return (1. - g * g) / (12.566 * pow(1. + g * g - 2. * g * mu, 1.5)); }

vec3 march(vec3 from, vec3 dir, float d, int steps, float jitter) {
  float mu = dot(dir, sunDir);
  vec3 sunR = sunLight * .0597 * (1. + mu * mu), sunM = sunLight * (.72 * hg(mu, .62) + .28 * hg(mu, -.15)) * .45;
  // Air away from the sun still scatters light from the open sky above it.
  vec3 sky = skyLight / 3.1416 * .22;
  vec3 sum = vec3(0.); float dt = d / float(steps);
  for (int i = 0; i < steps; i++) {
    float t = (float(i) + jitter) * dt; vec3 p = from + dir * t;
    float mie = mood.x * FOG * exp(-max(p.y, 0.) / FOG_H) + HAZE, lit = sunlit(p);
    sum += through(from.y, dir.y, t) * (RAYLEIGH * (sunR * lit + sky) + mie * (sunM * lit + sky)) * dt;
  }
  return sum;
}
// 4x4 ordered offsets. The final filter averages exactly one such block, so the pattern cancels.
float offset(vec2 p) {
  ivec2 i = ivec2(p) & 3; int a = i.x ^ i.y;
  return (float(((a & 1) << 3) | ((i.y & 1) << 2) | (a & 2) | (i.y >> 1)) + .5) / 16.;
}

// Surface colour, faded into the sky behind it and seen through the air.
vec3 seen(vec3 surface, vec4 ray, vec3 from, float d) {
  surface = mix(surface, skyColor(ray.yzw), ray.x > 1e5 ? 0. : smoothstep(500., 2250., ray.x));
  return surface * through(from.y, ray.z, d);
}`;

const uniforms = () => ({
  ...skyUniforms(), ...maskUniforms, depthMap: { value: null }, sceneMap: { value: null }, airMap: { value: null }, cloudMap: { value: null },
  unproject: { value: new THREE.Matrix4() }, turn: { value: new THREE.Matrix3() }, eye: { value: new THREE.Vector3() }, texel: { value: new THREE.Vector2() },
});
const pass = (fragment, clouds) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { ...uniforms(), ...clouds?.uniforms }, vertexShader: QUAD_VERTEX,
  fragmentShader: `in vec2 vUv; uniform sampler2D sceneMap, airMap, cloudMap; uniform vec2 texel;\n${SKY_GLSL}\n${MASK_GLSL}\n${AIR}\n${clouds ? CLOUD_GLSL : ''}\n${fragment}`,
});

export function sceneTarget(samples) {
  const t = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples });
  t.depthTexture = new THREE.DepthTexture(16, 16, THREE.FloatType);
  return t;
}

export class Atmosphere {
  constructor(clouds, steps, mirrorSteps, cloudSteps) {
    this.clouds = clouds;
    this.air = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.marchPass = pass(`layout(location = 0) out highp vec4 result;
      void main() {
        vec4 ray = rayTo(vUv);
        float d = min(ray.x, REACH);
        result = vec4(march(eye, ray.yzw, d, ${steps}, offset(gl_FragCoord.xy)), d);
      }`);
    this.cloudMap = this.air.clone();
    this.cloudPass = pass(`layout(location = 0) out highp vec4 result;
      void main() {
        vec4 ray = rayTo(vUv), air = texelFetch(airMap, ivec2(gl_FragCoord.xy), 0);
        // A different offset from the air march, and a new one per pixel, trades banding for a pattern the final filter removes.
        result = clouds(eye, ray.yzw, ray.x, offset(gl_FragCoord.xy + vec2(1., 2.)), air.rgb, air.a, ${cloudSteps}, ${Math.round(cloudSteps * 1.2)});
      }`, clouds);
    // Averages out the 4x4 jitter while still at half size. The weights 1/2 1 1 1 1/2 hold every
    // offset of the pattern equally often. Neighbours count only if they are at the same depth.
    const near = `
      float airWeight(float apart, float d) { return 1. / (1e-4 + exp2(min(apart / (d * .02 + 1.), 40.)) - .999); }
      // Clouds hang well in front of the ground, so only real outlines may split the block.
      float cloudWeight(float apart, float d) { return smoothstep(.45, .3, apart / (d + 4.)) + 1e-4; }`;
    this.smooth = new THREE.WebGLRenderTarget(16, 16, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.smoothPass = pass(`layout(location = 0) out highp vec4 airOut; layout(location = 1) out highp vec4 cloudOut; ${near}
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), most = textureSize(airMap, 0) - 1;
        float d = texelFetch(airMap, at, 0).a, total = 0., cloudTotal = 0.; vec3 light = vec3(0.); vec4 cloud = vec4(0.);
        for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
          ivec2 q = clamp(at + ivec2(i, j), ivec2(0), most);
          vec4 a = texelFetch(airMap, q, 0);
          float box = (abs(i) == 2 ? .5 : 1.) * (abs(j) == 2 ? .5 : 1.), apart = abs(a.a - d);
          float w = box * airWeight(apart, d), cw = box * cloudWeight(apart, d);
          light += a.rgb * w; cloud += texelFetch(cloudMap, q, 0) * cw; total += w; cloudTotal += cw;
        }
        airOut = vec4(light / total, d); cloudOut = cloud / cloudTotal;
      }`);
    this.finalPass = pass(`layout(location = 0) out highp vec4 result; ${near}
      void main() {
        vec4 ray = rayTo(vUv);
        float d = min(ray.x, REACH), total = 0., cloudTotal = 0.; vec3 light = vec3(0.); vec4 cloud = vec4(0.);
        vec2 at = vUv / texel - .5, base = floor(at), f = at - base;
        for (int k = 0; k < 4; k++) {
          ivec2 o = ivec2(k & 1, k >> 1), q = clamp(ivec2(base) + o, ivec2(0), textureSize(airMap, 0) - 1);
          vec4 a = texelFetch(airMap, q, 0);
          vec2 near = mix(1. - f, f, vec2(o)) + .01;
          float box = near.x * near.y, apart = abs(a.a - d), w = box * airWeight(apart, d), cw = box * cloudWeight(apart, d);
          light += a.rgb * w; cloud += texelFetch(cloudMap, q, 0) * cw; total += w; cloudTotal += cw;
        }
        cloud /= cloudTotal;
        result = vec4((seen(textureLod(sceneMap, vUv, 0.).rgb, ray, eye, d) + light / total) * (1. - cloud.a) + cloud.rgb, 1.);
      }`);
    // Same air for the mirrored view, starting where its rays leave the water.
    this.mirrorPass = pass(`layout(location = 0) out highp vec4 result;
      void main() {
        vec4 ray = rayTo(vUv);
        float skip = ray.z > 1e-4 ? max(0., -eye.y / ray.z) : 0.;
        vec3 from = eye + ray.yzw * min(skip, 5000.);
        float d = clamp(ray.x - skip, 0., REACH);
        vec3 air = march(from, ray.yzw, d, ${mirrorSteps}, offset(gl_FragCoord.xy));
        vec4 cloud = clouds(from, ray.yzw, ray.x - skip, offset(gl_FragCoord.xy + vec2(1., 2.)), air, d, ${Math.round(cloudSteps * 0.4)}, ${Math.round(cloudSteps * 0.4)});
        result = vec4((seen(textureLod(sceneMap, vUv, 0.).rgb, ray, from, d) + air) * (1. - cloud.a) + cloud.rgb, 1.);
      }`, clouds);
  }

  aim(material, source, camera) {
    const u = material.uniforms;
    u.sceneMap.value = source.texture; u.depthMap.value = source.depthTexture;
    u.unproject.value.copy(camera.projectionMatrix).invert();
    u.turn.value.setFromMatrix4(camera.matrixWorld);
    u.eye.value.setFromMatrixPosition(camera.matrixWorld);
  }

  mirror(renderer, source, camera, target) {
    this.aim(this.mirrorPass, source, camera);
    this.clouds.prepare(this.mirrorPass.uniforms.eye.value);
    timed('Reflection: air and clouds', () => quad(renderer, this.mirrorPass, target));
  }

  finish(renderer, source, camera, target) {
    const w = Math.ceil(source.width / 2), h = Math.ceil(source.height / 2);
    this.air.setSize(w, h);
    this.aim(this.marchPass, source, camera);
    timed('Fog and light shafts', () => quad(renderer, this.marchPass, this.air));
    this.cloudMap.setSize(w, h);
    this.aim(this.cloudPass, source, camera);
    this.cloudPass.uniforms.airMap.value = this.air.texture;
    this.clouds.prepare(this.cloudPass.uniforms.eye.value);
    timed('Clouds', () => quad(renderer, this.cloudPass, this.cloudMap));
    this.smooth.setSize(w, h);
    this.smoothPass.uniforms.airMap.value = this.air.texture;
    this.smoothPass.uniforms.cloudMap.value = this.cloudMap.texture;
    this.aim(this.finalPass, source, camera);
    [this.finalPass.uniforms.airMap.value, this.finalPass.uniforms.cloudMap.value] = this.smooth.textures;
    this.finalPass.uniforms.texel.value.set(1 / w, 1 / h);
    timed('Blending fog and clouds in', () => { quad(renderer, this.smoothPass, this.smooth); quad(renderer, this.finalPass, target); });
  }
}
