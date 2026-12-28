// Building blocks shared by the bridges and scenes: merged beams and cylinders, solid shapes
// the jet can hit, and the materials.
import * as THREE from 'three';
import { maskSun } from './sunmask.js';

const UP = new THREE.Vector3(0, 1, 0);
export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const col = c => new THREE.Color(c);

// A turned box that can be hit. ax, ay, az: its axes; h: half sizes.
export function solidBox(center, yaw, hx, hy, hz) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { c: center, ax: v3(c, 0, -s), ay: v3(0, 1, 0), az: v3(s, 0, c), h: [hx, hy, hz], r: Math.hypot(hx, hy, hz) };
}

// Collects straight beams and upright round shapes into one mesh, placed relative to `origin`.
export function builder(origin) {
  const pos = [], nor = [], color = [], thick = [], index = [], solids = [];
  const x = v3(), y = v3(), z = v3(), p = v3(), n = v3(), A = v3(), B = v3(), place = v3();
  let yaw = 0;
  const put = q => q.applyAxisAngle(UP, yaw).add(place);
  return {
    solids,
    // Everything added next is measured from this spot, turned by `angle`.
    at(px, py, pz, angle = 0) { place.set(px, py, pz); yaw = angle; return this; },
    add(a, b, w, h, c, { w2 = w, h2 = h, solid = false } = {}) {
      put(A.copy(a)); put(B.copy(b));
      z.subVectors(B, A).normalize();
      x.crossVectors(UP, z); if (x.lengthSq() < 1e-4) x.set(1, 0, 0).applyAxisAngle(UP, yaw); x.normalize();
      y.crossVectors(z, x);
      const quad = (dir, ...four) => {
        const at = pos.length / 3;
        for (const [e, i, j] of four) {
          p.copy(e ? B : A).addScaledVector(x, i * (e ? w2 : w) / 2).addScaledVector(y, j * (e ? h2 : h) / 2);
          pos.push(p.x, p.y, p.z); nor.push(dir.x, dir.y, dir.z); color.push(c.r, c.g, c.b); thick.push(Math.min(w, h) / 2);
        }
        index.push(at, at + 1, at + 2, at, at + 2, at + 3);
      };
      quad(n.copy(x), [0, 1, -1], [0, 1, 1], [1, 1, 1], [1, 1, -1]);
      quad(n.copy(x).negate(), [0, -1, 1], [0, -1, -1], [1, -1, -1], [1, -1, 1]);
      quad(n.copy(y), [0, 1, 1], [0, -1, 1], [1, -1, 1], [1, 1, 1]);
      quad(n.copy(y).negate(), [0, -1, -1], [0, 1, -1], [1, 1, -1], [1, -1, -1]);
      quad(n.copy(z), [1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]);
      quad(n.copy(z).negate(), [0, 1, -1], [0, -1, -1], [0, -1, 1], [0, 1, 1]);
      if (solid) this.solid(a, b, Math.max(w, w2), Math.max(h, h2));
    },
    // The same shape as add(), but only to be hit.
    solid(a, b, w, h) {
      put(A.copy(a)); put(B.copy(b));
      const az = v3().subVectors(B, A), len = az.length(), ax = v3().crossVectors(UP, az.normalize());
      if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0).applyAxisAngle(UP, yaw);
      ax.normalize();
      solids.push({ c: v3().addVectors(A, B).multiplyScalar(0.5).add(origin), ax, ay: v3().crossVectors(az, ax), az, h: [w / 2, h / 2, len / 2], r: Math.hypot(w, h, len) / 2 });
    },
    round(a, r0, r1, h, c, { sides = 14, solid = false, cap = true } = {}) {
      put(A.copy(a));
      const at = pos.length / 3, slope = (r0 - r1) / h, vertex = (px, py, pz, nx, ny, nz) => { n.set(nx, ny, nz).normalize(); pos.push(px, py, pz); nor.push(n.x, n.y, n.z); color.push(c.r, c.g, c.b); thick.push(Math.max(r0, r1)); };
      for (let i = 0; i <= sides; i++) {
        const t = i / sides * Math.PI * 2, s = Math.sin(t), k = Math.cos(t);
        vertex(A.x + s * r0, A.y, A.z + k * r0, s, slope, k); vertex(A.x + s * r1, A.y + h, A.z + k * r1, s, slope, k);
        if (i < sides) index.push(at + i * 2, at + i * 2 + 2, at + i * 2 + 1, at + i * 2 + 1, at + i * 2 + 2, at + i * 2 + 3);
      }
      if (cap && r1 > 0.05) {
        const mid = pos.length / 3; vertex(A.x, A.y + h, A.z, 0, 1, 0);
        for (let i = 0; i <= sides; i++) { const t = i / sides * Math.PI * 2; vertex(A.x + Math.sin(t) * r1, A.y + h, A.z + Math.cos(t) * r1, 0, 1, 0); if (i) index.push(mid, mid + i, mid + i + 1); }
      }
      if (solid) { const r = Math.max(r0, r1) * 0.9; solids.push(solidBox(v3(A.x, A.y + h / 2, A.z).add(origin), yaw, r, h / 2, r)); }
    },
    mesh(material, name) {
      const g = new THREE.BufferGeometry();
      for (const [k, a, size] of [['position', pos, 3], ['normal', nor, 3], ['color', color, 3], ['thick', thick, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, size));
      g.setIndex(index);
      const m = new THREE.Mesh(g, material);
      m.position.copy(origin); m.castShadow = m.receiveShadow = true; m.name = name;
      return m;
    },
  };
}

export const NOISE = /* glsl */`
float h21(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }`;

// Standard material with extra shader lines at the usual places.
function surface(name, options, { pars = '', vertexPars = '', vertex = '', color = '', rough = '', metal = '', glow = '' }) {
  const m = new THREE.MeshStandardMaterial(options);
  m.onBeforeCompile = shader => {
    maskSun(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${pars}\n${vertexPars}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${pars}\n${NOISE}\nfloat m1, m2;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${metal}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  m.customProgramCacheKey = () => name;
  return m;
}

// Thin parts never get narrower than about a pixel, so they do not break into dots far away.
const THIN = 'transformed += normal * clamp(distance((modelMatrix * vec4(position, 1.)).xyz, cameraPosition) * .0014 - thick, 0., 1.1);';
const SIZE = 'vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz))';
const HOME = 'fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 4375.85)';

export function materials() {
  // Painted steel: rain streaks, faded paint, rust and plate seams.
  const steel = surface('steel', { vertexColors: true, roughness: 0.55, metalness: 0.08 }, {
    pars: 'varying vec3 vPlace;', vertexPars: 'attribute float thick;', vertex: `vPlace = position;\n${THIN}`,
    color: `float along = vPlace.x + vPlace.z * 1.7, streak = vn(vec2(along * 2.3, vPlace.y * .16)), patchy = vn(vec2(along * .22, vPlace.y * .3)) * .6 + vn(vec2(along, vPlace.y * 1.1)) * .4;
      m1 = smoothstep(.56, .8, patchy * .65 + streak * .45);
      diffuseColor.rgb *= .74 + .5 * streak;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085, .036, .018), m1 * .75);
      float seam = abs(fract(vPlace.y / 5.) - .5) * 5.; diffuseColor.rgb *= 1. - .45 * smoothstep(.1 + fwidth(vPlace.y), .04, 2.5 - seam) * step(fwidth(vPlace.y), .4);`,
    rough: 'roughnessFactor = mix(roughnessFactor, .95, m1);',
  });
  // Cut stone in courses, for walls and quays.
  const stone = surface('stone', { vertexColors: true, roughness: 0.93 }, {
    pars: 'varying vec3 vPlace; varying vec3 vFace;', vertexPars: 'attribute float thick;', vertex: `vPlace = position; vFace = normal;\n${THIN}`,
    color: `float run = abs(vFace.y) > .7 ? vPlace.x : dot(vPlace.xz, normalize(vec2(-vFace.z, vFace.x) + 1e-4)), rise = abs(vFace.y) > .7 ? vPlace.z : vPlace.y;
      float row = floor(rise / .9); vec2 block = vec2(run / 1.9 + mod(row, 2.) * .5, rise / .9), q = abs(fract(block) - .5), px = fwidth(block);
      float show = 1. - smoothstep(.2, .7, max(px.x, px.y)), joint = max(smoothstep(.46 - px.x, .5, q.x), smoothstep(.44 - px.y, .5, q.y));
      diffuseColor.rgb *= mix(1., (.72 + .5 * h21(floor(block))) * (1. - .55 * joint), show);
      diffuseColor.rgb *= .7 + .5 * vn(vPlace.xz * .35 + vPlace.y * .21) + .16 * vn(vec2(run * 1.4, rise * .3));`,
  });
  // House walls: windows with shutters, a door, plaster above a stone footing.
  const wall = surface('walls', { roughness: 0.92 }, {
    pars: 'varying vec3 vRoom; varying vec3 vFace; flat varying float vHome;',
    vertex: `vRoom = position * ${SIZE}; vFace = normal; vHome = ${HOME};`,
    color: `vec2 w = vec2(abs(vFace.x) > .5 ? vRoom.z : vRoom.x, vRoom.y - 1.9), cell = floor(w / 2.9), q = w - (cell + .5) * 2.9, soft = max(fwidth(w), .02);
      float side = step(abs(vFace.y), .5) * step(0., w.y), fine = step(soft.x, .06), far = smoothstep(.5, 1.6, soft.x);
      vec2 inside = smoothstep(vec2(.44, .66) + soft, vec2(.44, .66) - soft * .2, abs(q)), frame = smoothstep(vec2(.54, .78) + soft, vec2(.54, .78), abs(q));
      m1 = inside.x * inside.y * side; float trim = frame.x * frame.y * side - m1;
      float shutter = smoothstep(.98 + soft.x, .98, abs(q.x)) * frame.y * side * step(.56, abs(q.x));
      m1 *= 1. - .85 * smoothstep(.055, .03, min(abs(q.x), abs(q.y - .12))) * fine;
      diffuseColor.rgb *= .82 + .3 * vn(w * vec2(1.4, .5) + vHome * 40.);
      vec2 rock = vec2(w.x / .9 + mod(floor(w.y / .45), 2.) * .5, w.y / .45);
      vec3 base = vec3(.16, .145, .125) * (.6 + .7 * h21(floor(rock)));
      diffuseColor.rgb = mix(base, diffuseColor.rgb, smoothstep(-.7, -.7 + soft.y, w.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vHome > .66 ? vec3(.05, .11, .09) : vHome > .33 ? vec3(.16, .045, .03) : vec3(.05, .075, .12), shutter * .9 * (1. - .3 * step(.5, fract(q.y * 8.)) * fine));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .46, .4), trim * .8);
      float door = step(abs(w.x + 1.45), .55) * step(w.y, .3) * step(-1.9, w.y) * step(.5, vFace.z);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .045, .022), door);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.02, .025, .03), m1);
      m2 = mix(m1 * step(.66, h21(cell + vHome * 91. + vFace.xz * 7.)) * (.55 + .45 * smoothstep(.5, -.7, q.y)) * (.5 + .5 * h21(cell * 3.1 + vHome)), .05 * side, far);`,
    rough: 'roughnessFactor = mix(roughnessFactor, .12, m1);',
    glow: 'totalEmissiveRadiance += mix(vec3(5.2, 1.9, .42), vec3(4.6, 2.3, .75), vHome) * m2;',
  });
  const roof = surface('roofs', { roughness: 0.8 }, {
    pars: 'varying vec3 vRoom;', vertex: `vRoom = position * ${SIZE};`,
    color: `float row = vRoom.y / .28, line = smoothstep(0., .35, fract(row)), clear = 1. - smoothstep(.25, .8, fwidth(row));
      diffuseColor.rgb *= mix(1., .55 + .5 * line, clear) * (.7 + .55 * h21(vec2(floor(vRoom.x / .35 + floor(row) * .5), floor(row))) * clear + .28 * (1. - clear));`,
  });
  // City towers. Three kinds of front: glass curtain, stone with windows, tall piers. `round` ones are measured round the curve.
  const front = round => surface(`tower ${round}`, { roughness: 0.75, metalness: 0 }, {
    pars: 'varying vec3 vRoom; varying vec3 vFace; flat varying float vHome;',
    vertex: `vec3 size = ${SIZE}; vRoom = position * size; vFace = normal; vHome = ${HOME};
      ${round ? 'vRoom.x = atan(position.z, position.x) * size.x * .5; vFace = abs(normal.y) > .5 ? normal : vec3(0., 0., 1.);' : ''}`,
    color: `vec2 w = vec2(abs(vFace.x) > .5 ? vRoom.z : vRoom.x, vRoom.y); float kind = floor(vHome * 2.999), top = step(.5, abs(vFace.y));
      vec2 step2 = kind < .5 ? vec2(1.9, 3.9) : kind < 1.5 ? vec2(3.4, 3.7) : vec2(2.6, 3.7), g = w / step2, cell = floor(g), q = abs(fract(g) - .5), soft = max(fwidth(g), .004);
      vec2 open = kind < .5 ? vec2(.455, .40) : kind < 1.5 ? vec2(.27, .30) : vec2(.29, .43);
      vec2 a = smoothstep(open + soft, open - soft * .3, q); float far = smoothstep(.35, 1.1, max(soft.x, soft.y));
      m1 = mix(a.x * a.y, open.x * open.y * 4., far) * (1. - top);
      float n = h21(cell + vHome * 57. + vFace.xz * 13.), office = h21(vec2(cell.y, vHome * 31.)); // some whole floors stay lit
      float on = step(kind < .5 ? .93 : .87, n) + step(.965, office) * step(.3, n);
      vec3 glass = mix(vec3(.05, .085, .11), vec3(.11, .08, .055), fract(vHome * 7.)) * (.7 + .6 * n);
      diffuseColor.rgb *= .8 + .35 * vn(w * vec2(.5, .09) + vHome * 9.);
      diffuseColor.rgb = mix(diffuseColor.rgb * (kind < .5 ? .5 : 1.), glass, m1);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .085, .08) * (.7 + .6 * vn(vRoom.xz * .6)), top);
      float street = smoothstep(7., 6.6, w.y) * (1. - top) * step(.15, fract(w.x / 5.)); // shop fronts
      m2 = mix(a.x * a.y * min(on, 1.), open.x * open.y * 4. * .10, far) * (1. - top) * (.35 + .65 * fract(n * 17.)) + street * .28;
      m1 *= 1. - street;`,
    rough: 'roughnessFactor = mix(roughnessFactor, vHome < .34 ? .09 : .2, m1);', metal: 'metalnessFactor = mix(0., .55, m1 * step(vHome, .34));',
    glow: 'totalEmissiveRadiance += mix(vec3(2.9, 1.25, .36), vec3(2.0, 1.75, 1.4), step(.72, fract(vHome * 23. + h21(vec2(floor(vRoom.y / 3.8), vHome)) * .5))) * m2;',
  });
  const road = surface('road', { roughness: 0.88 }, {
    pars: 'varying vec2 vLane;', vertexPars: 'attribute vec2 lane;', vertex: 'vLane = lane;',
    color: `float px = max(fwidth(vLane.x), .01), edge = abs(abs(vLane.x) - 3.5), mid = abs(vLane.x);
      float paint = smoothstep(.09 + px, .07, edge) + smoothstep(.09 + px, .07, mid) * step(fract(vLane.y / 9.), .45);
      diffuseColor.rgb = vec3(.052, .050, .049) * (.7 + .6 * vn(vLane * vec2(2., .25)) * (.8 + .4 * vn(vLane * 3.)));
      diffuseColor.rgb = mix(vec3(.17, .15, .115), diffuseColor.rgb, smoothstep(4.5, 4.1, abs(vLane.x) + .4 * vn(vLane * vec2(1., .8))));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.45, .42, .36), clamp(paint, 0., 1.) * .7 / (1. + px * 4.));`,
  });
  // City ground: pavement blocks with a grid of streets, set out like the towers in scenes.js.
  const paving = surface('paving', { roughness: 0.85 }, {
    pars: 'varying vec2 vLane;', vertexPars: 'attribute vec2 lane;', vertex: 'vLane = lane;',
    color: `vec2 s = vec2(min(min(abs(vLane.x + 56.), abs(vLane.x + 4.)), abs(vLane.x - 50.)), abs(mod(vLane.y, 54.) - 27.)); float px = max(fwidth(vLane.x), .02), near = min(s.x, s.y);
      float street = smoothstep(6. + px, 6. - px, near), kerb = smoothstep(.35 + px, .2, abs(near - 6.2));
      float line = smoothstep(.12 + px, .1, near) * step(.5, fract((s.x < s.y ? vLane.y : vLane.x) / 7.)) * step(8., max(s.x, s.y)), cross2 = step(6.8, max(s.x, s.y)) * step(max(s.x, s.y), 9.6) * step(.5, fract(near / 1.3));
      float slab = h21(floor(vLane / 2.4)), clear = 1. - smoothstep(.3, 1., px);
      vec3 walk = vec3(.20, .185, .165) * (.8 + .3 * vn(vLane * .3) + .18 * (slab - .5) * clear);
      diffuseColor.rgb = mix(walk, vec3(.05, .048, .047) * (.75 + .5 * vn(vLane * vec2(.8, .8))), street);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .40, .36), clamp(line + cross2 * street, 0., 1.) * .75 * street / (1. + px * 2.));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.3, .28, .25), kerb * .6);`,
  });
  const plain = surface('plain', { vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }, {});
  // White water tumbling down a gully.
  const falls = surface('falls', { roughness: 0.35, transparent: true, depthWrite: false, side: THREE.DoubleSide }, {
    pars: 'varying vec2 vLane; uniform float time;', vertexPars: 'attribute vec2 lane;', vertex: 'vLane = lane;',
    color: `float across = abs(vLane.x), run = vLane.y - time * 13.;
      float foam = vn(vec2(vLane.x * 1.1, run * .16)) * .5 + vn(vec2(vLane.x * 2.7 + 4., run * .5)) * .32 + vn(vec2(vLane.x * 6., run * 1.4)) * .18;
      diffuseColor.rgb = mix(vec3(.20, .27, .30), vec3(.9, .93, .95), smoothstep(.3, .62, foam));
      diffuseColor.a = smoothstep(1., .55, across / 5. + (foam - .5) * .9);`,
  });
  const time = { value: 0 }, setUp = falls.onBeforeCompile;
  falls.onBeforeCompile = s => { setUp(s); s.uniforms.time = time; };
  // Lamps: glowing dots that never shrink below a pixel or two. tint.w: size in metres.
  const lamp = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { pixels: { value: 700 } },
    vertexShader: `attribute vec4 tint; varying vec3 vTint; uniform float pixels;
      void main() { vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v;
        float size = tint.w * projectionMatrix[1][1] * .5 * pixels / max(-v.z, 1.); gl_PointSize = clamp(size, 2.6, 90.); vTint = tint.rgb * clamp(size / 2.6, .35, 1.); }`,
    fragmentShader: `varying vec3 vTint; void main() { float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r * r * 22.) + .1 * pow(max(1. - r, 0.), 3.); gl_FragColor = vec4(vTint * a, 1.); }`,
  });
  // Fireworks: every shell climbs, bursts and falls, over and over, each at its own moment.
  const sparks = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { pixels: lamp.uniforms.pixels, time },
    vertexShader: `attribute vec3 fly; attribute vec4 shell; varying vec3 vTint; uniform float pixels, time;
      void main() {
        float t = time / 5.5 + shell.x, round = floor(t), s = fract(t) * 5.5 - 1.6; vec3 r = fract(sin(vec3(1., 2., 3.) * (round * 12.9 + shell.x * 78.2)) * 43758.5);
        vec3 p = position + vec3(r.x - .5, r.y * .7 - .35, r.z - .5) * vec3(70., 80., 110.);
        float burst = step(0., s), slow = (1. - exp(-1.7 * s)) / 1.7;
        p += s < 0. ? vec3(0., s * 85., 0.) + fly * .25 : fly * shell.y * slow * (.8 + .5 * r.x) - vec3(0., 3.2 * s * s, 0.);
        vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v;
        vec3 hue = r.x < .3 ? vec3(1., .22, .08) : r.x < .55 ? vec3(1., .62, .15) : r.x < .78 ? vec3(.25, .6, 1.) : vec3(.95, .25, .7);
        float fade = s < 0. ? .25 : exp(-1.05 * s) * smoothstep(3.7, 2.6, s) * (.7 + .6 * fract(shell.z * 9. + time * 7. * shell.w));
        vTint = mix(hue, vec3(1.), .35 * exp(-6. * max(s, 0.))) * 17. * fade;
        gl_PointSize = clamp(2.2 * projectionMatrix[1][1] * .5 * pixels / max(-v.z, 1.), 2.2, 16.);
      }`,
    fragmentShader: 'varying vec3 vTint; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vTint * exp(-r * r * 6.), 1.); }',
  });
  return { steel, stone, wall, roof, tower: front(false), drum: front(true), road, paving, plain, falls, lamp, sparks, time };
}

export function points(list, origin, material, name = 'Lamps') {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap(([x, y, z]) => [x - origin.x, y - origin.y, z - origin.z]), 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(list.flatMap(l => l.slice(3)), 4));
  const p = new THREE.Points(g, material);
  p.position.copy(origin); p.name = name; p.renderOrder = 4;
  p.onBeforeRender = renderer => { material.uniforms.pixels.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height; };
  return p;
}

// Instanced boxes, cylinders or roofs from { x, y, z, w, h, d, turn, color }.
export function many(geometry, material, items, name) {
  const m = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length)), o = new THREE.Object3D(), c = new THREE.Color();
  items.forEach((q, i) => {
    o.position.set(q.x, q.y, q.z); o.rotation.y = q.turn ?? 0; o.scale.set(q.w, q.h, q.d); o.updateMatrix();
    m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(q.color ?? '#ffffff'));
  });
  m.count = items.length; m.castShadow = m.receiveShadow = true; m.name = name;
  return m;
}
