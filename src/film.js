// The film finish, last thing before the screen: motion blur, bloom, tone curve, colour,
// vignette, lens fringing and grain. Everything before this works in linear light.
import * as THREE from 'three';
import { quad, QUAD_VERTEX } from './waves.js';
import { timed } from './perf.js';

const EXPOSURE = 1.12, SHUTTER = 0.5; // half of each frame, like a 180 degree film shutter
const LEVELS = 6;

const target = (options = {}) => new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false, ...options });
const pass = (uniforms, fragment, extra = {}) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: QUAD_VERTEX, ...extra,
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])),
  fragmentShader: `layout(location = 0) out highp vec4 result; in vec2 vUv;\n${fragment}`,
});

export class Film {
  constructor(jetModel, others = []) {
    this.jet = jetModel;
    for (const m of [jetModel, ...others]) m.traverse(o => o.layers.enable(1)); // so the velocity pass can draw the jets alone; the others keep pace with the first
    this.lit = target();      // finished scene in linear light
    this.sum = target();      // several sub-frames added up, when recording
    this.velocity = target({ depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.blurred = target();
    this.bloom = Array.from({ length: LEVELS }, () => target());
    this.last = null;
    this.frame = 0;

    // Screen movement since the last frame. The world moves only because the camera does...
    this.worldVelocity = pass({ depthMap: null, unproject: new THREE.Matrix4(), before: new THREE.Matrix4() }, `
      uniform sampler2D depthMap; uniform mat4 unproject, before;
      void main() {
        float z = textureLod(depthMap, vUv, 0.).r;
        vec4 p = unproject * vec4(vUv * 2. - 1., min(z, .99999) * 2. - 1., 1.);
        vec4 q = before * vec4(p.xyz / p.w, z >= 1. ? 0. : 1.);
        result = vec4(vUv - (q.xy / q.w * .5 + .5), 1. / (1.0001 - z), 1.);
      }`);
    // ...while the jet flies along with it, so it is drawn again with its own movement.
    this.jetVelocity = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      uniforms: { depthMap: { value: null }, before: { value: new THREE.Matrix4() } },
      vertexShader: `uniform mat4 before; out vec4 now, then;
        void main() { vec4 v = modelViewMatrix * vec4(position, 1.); now = projectionMatrix * v; then = before * v; gl_Position = now; }`,
      fragmentShader: `uniform sampler2D depthMap; in vec4 now, then; layout(location = 0) out highp vec4 result;
        void main() {
          // Hidden parts only. Surfaces seen at a grazing angle change depth a lot within one pixel.
          float z = gl_FragCoord.z;
          if (z > texelFetch(depthMap, ivec2(gl_FragCoord.xy), 0).r + 2e-5 + 2. * fwidth(z)) discard;
          result = vec4((now.xy / now.w - then.xy / then.w) * .5, 1. / (1.0001 - z), 1.);
        }`,
    });
    this.blur = pass({ image: null, velocityMap: null, shutter: SHUTTER }, `
      uniform sampler2D image, velocityMap; uniform float shutter;
      // xy: streak, z: distance measure
      vec3 path(vec2 uv) { vec3 v = textureLod(velocityMap, uv, 0.).xyz; v.xy *= shutter; v.xy *= min(1., .045 / max(length(v.xy), 1e-6)); return v; }
      void main() {
        vec3 own = path(vUv); vec2 v = own.xy, size = vec2(textureSize(image, 0));
        vec3 here = textureLod(image, vUv, 0.).rgb;
        if (length(v * size) < .6) { result = vec4(here, 1.); return; }
        float far = own.z, weight = 1.; vec3 sum = here;
        float jitter = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))) - .5;
        int n = clamp(int(length(v * size) * .8) + 2, 4, 14); // no more samples than the streak has pixels
        for (int i = 0; i < n; i++) {
          float t = (float(i) + .5 + jitter) / float(n) - .5; vec2 uv = vUv + v * t;
          if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) continue;
          // Something nearer that is not itself moving this far must not smear over the background.
          vec3 other = path(uv);
          float w = other.z > far * .7 ? 1. : smoothstep(.5, 1., length(other.xy) / max(length(v) * abs(t) * 2., 1e-6));
          sum += min(textureLod(image, uv, 0.).rgb, 40.) * w; weight += w;
        }
        result = vec4(sum / weight, 1.);
      }`);
    this.add = pass({ image: null, share: 1 }, `uniform sampler2D image; uniform float share; void main() { result = vec4(textureLod(image, vUv, 0.).rgb * share, 1.); }`,
      { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });

    // Bloom: what remains above a high threshold, spread through ever smaller copies.
    this.bright = pass({ image: null }, `uniform sampler2D image;
      void main() {
        vec2 t = 1. / vec2(textureSize(image, 0)); vec3 c = vec3(0.); float total = 0.;
        for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
          vec3 s = min(textureLod(image, vUv + (vec2(i, j) * 2. - 1.) * t, 0.).rgb * ${EXPOSURE}, 160.);
          float peak = max(s.r, max(s.g, s.b)), w = 1. / (1. + peak);
          c += s * smoothstep(20., 50., peak) * w; total += w;
        }
        result = vec4(c / total, 1.);
      }`);
    this.shrink = pass({ image: null }, `uniform sampler2D image;
      void main() {
        vec2 t = 1. / vec2(textureSize(image, 0)); vec3 c = textureLod(image, vUv, 0.).rgb * .25;
        for (int i = 0; i < 4; i++) {
          vec2 s = vec2(i & 1, i >> 1) * 2. - 1.;
          c += textureLod(image, vUv + s * t, 0.).rgb * .125 + textureLod(image, vUv + (i < 2 ? vec2(s.x, 0.) : vec2(0., s.x)) * 2. * t, 0.).rgb * .0625;
        }
        result = vec4(c, 1.);
      }`);
    this.grow = pass({ image: null, share: 1 }, `uniform sampler2D image; uniform float share;
      void main() {
        vec2 t = 1. / vec2(textureSize(image, 0)); vec3 c = vec3(0.);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += textureLod(image, vUv + vec2(i, j) * t, 0.).rgb * float((2 - abs(i)) * (2 - abs(j)));
        result = vec4(c / 16. * share, 1.);
      }`, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });

    this.develop = pass({ image: null, bloomMap: null, frame: 0, gain: 1, hurt: 0 }, `
      uniform sampler2D image, bloomMap; uniform float frame, gain, hurt;
      float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      // Filmic curve: gentle toe, long shoulder that only reaches white at a level of 60.
      float curve(float x) {
        const float a = 1.42, d = .95, top = 60., mid = .18, grey = .17;
        const float pa = pow(mid, a), pad = pow(mid, a * d), ta = pow(top, a), tad = pow(top, a * d);
        const float b = (-pa + ta * grey) / ((tad - pad) * grey), c = (tad * pa - ta * pad * grey) / ((tad - pad) * grey);
        return pow(x, a) / (pow(x, a * d) * b + c);
      }
      // Works on the strongest channel and keeps the colour, so a bright sky stays tinted
      // where a plain per-channel curve would run out to white.
      vec3 filmic(vec3 c) {
        float peak = max(max(c.r, max(c.g, c.b)), 1e-5), out1 = min(curve(peak), 1.);
        vec3 ratio = c / peak;
        ratio = mix(ratio, vec3(1.), .42 * smoothstep(.55, 1., out1));
        vec3 split = vec3(curve(max(c.r, 1e-5)), curve(max(c.g, 1e-5)), curve(max(c.b, 1e-5)));
        return mix(ratio * out1, min(split, 1.), .6);
      }
      vec3 light(vec2 uv) { return textureLod(image, uv, 0.).rgb * ${EXPOSURE} * gain + textureLod(bloomMap, uv, 0.).rgb * .34; }
      void main() {
        vec2 size = vec2(textureSize(image, 0)), q = vUv - .5; float r = dot(q, q) * 2.; // 0 centre, 1 corner
        // Lens fringing: red and blue focus at slightly different sizes, only towards the edges.
        vec2 fringe = q * r * r * .0042;
        vec3 c = vec3(light(vUv - fringe).r, light(vUv).g, light(vUv + fringe).b);
        c *= 1. - .30 * r * r - .06 * r;
        c = mix(c, vec3(.75, .03, .01) * (.3 + dot(c, vec3(.3))), hurt * smoothstep(.15, 1., r) * .75);
        c = filmic(c);
        // Blue shadows, warm highlights, neutral in between.
        float y = dot(c, vec3(.2126, .7152, .0722));
        c *= mix(vec3(1.0, .93, 1.14), vec3(1.), smoothstep(0., .16, y));
        c *= mix(vec3(1.), vec3(1.10, .955, .86), smoothstep(.08, .55, y));
        c = max(mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.12), 0.); // a little richer
        c += vec3(.0004, .0009, .0022); // lifted blue blacks
        // Ease the last few percent, so only the sun itself reaches paper white.
        c = mix(c, .90 + .085 * (1. - exp(-(c - .90) / .085)), step(.90, c));
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
        // Fine grain: new every frame, strongest in the mid-tones. It also hides 8-bit steps.
        float g = hash(vec3(gl_FragCoord.xy, frame)) + hash(vec3(gl_FragCoord.yx + 71., frame + 17.)) - 1.;
        y = dot(c, vec3(.3, .6, .1));
        c += g * (.007 + .030 * y * (1. - y) * 2.);
        result = vec4(c, 1.);
      }`);
  }

  setSize(w, h) {
    if (this.lit.width === w && this.lit.height === h) return;
    for (const t of [this.lit, this.sum, this.velocity, this.blurred]) t.setSize(w, h);
    this.bloom.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.last = null;
  }

  // Play: one sharp frame, blurred along its velocity buffer.
  play(renderer, scene, camera, depth) {
    const source = timed('Motion blur', () => this.smear(renderer, scene, camera, depth));
    this.finish(renderer, source);
  }

  smear(renderer, scene, camera, depth) {
    const now = { view: camera.matrixWorldInverse.clone(), projection: camera.projectionMatrix.clone(), eye: new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), jet: this.jet.matrixWorld.clone() };
    const last = this.last;
    this.last = now;
    // No blur across a cut, such as restarting after a crash.
    if (!last || last.eye.distanceTo(now.eye) > 40) return this.lit;

    const toScreen = last.projection.clone().multiply(last.view);
    const w = this.worldVelocity.uniforms, j = this.jetVelocity.uniforms;
    w.depthMap.value = j.depthMap.value = depth;
    w.unproject.value.copy(camera.projectionMatrixInverse);
    w.before.value.copy(toScreen).multiply(camera.matrixWorld);
    j.before.value.copy(toScreen).multiply(last.jet).multiply(now.jet.clone().invert()).multiply(camera.matrixWorld);
    quad(renderer, this.worldVelocity, this.velocity);

    const layers = camera.layers.mask, shadows = renderer.shadowMap.autoUpdate, clear = renderer.autoClear;
    camera.layers.set(1);
    scene.overrideMaterial = this.jetVelocity;
    renderer.shadowMap.autoUpdate = renderer.autoClear = false;
    renderer.setRenderTarget(this.velocity);
    renderer.clear(false, true, false);
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = shadows; renderer.autoClear = clear;
    scene.overrideMaterial = null;
    camera.layers.mask = layers;

    this.blur.uniforms.image.value = this.lit.texture;
    this.blur.uniforms.velocityMap.value = this.velocity.texture;
    quad(renderer, this.blur, this.blurred);
    return this.blurred;
  }

  // Recording: call once per sub-frame, then finish(renderer, film.sum).
  expose(renderer, index, count) {
    const clear = renderer.autoClear;
    this.add.uniforms.image.value = this.lit.texture;
    this.add.uniforms.share.value = 1 / count;
    if (!index) { renderer.setRenderTarget(this.sum); renderer.clear(); }
    renderer.autoClear = false;
    quad(renderer, this.add, this.sum);
    renderer.autoClear = clear;
    this.last = null;
  }

  finish(renderer, source) {
    timed('Bloom', () => this.glow(renderer, source));
    timed('Tone, colour, lens, grain', () => this.print(renderer, source));
  }

  glow(renderer, source) {
    const b = this.bloom, clear = renderer.autoClear;
    this.bright.uniforms.image.value = source.texture;
    quad(renderer, this.bright, b[0]);
    for (let i = 1; i < LEVELS; i++) {
      this.shrink.uniforms.image.value = b[i - 1].texture;
      quad(renderer, this.shrink, b[i]);
    }
    renderer.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) {
      this.grow.uniforms.image.value = b[i].texture;
      this.grow.uniforms.share.value = 0.85;
      quad(renderer, this.grow, b[i - 1]);
    }
    renderer.autoClear = clear;
  }

  print(renderer, source) {
    const b = this.bloom, u = this.develop.uniforms;
    u.image.value = source.texture; u.bloomMap.value = b[0].texture;
    u.frame.value = this.frame = (this.frame + 1) % 977;
    quad(renderer, this.develop, null);
  }
}
