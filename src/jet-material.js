// Painted aircraft skin. Each part gets matching colour, roughness, metalness and bump
// maps, all composed from the same masks: panel lines, rivets, bare edges and soot.
import * as THREE from 'three';
import { maskSun } from './sunmask.js';

const PAINT = [150, 159, 166];

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function layer(w, h, fill = '#000') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = fill; g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = '#fff'; g.lineJoin = 'round';
  return g;
}

// Smooth random field used to chip the paint and break up the soot.
function grime(w, h) {
  const g = layer(w, h, '#808080');
  g.imageSmoothingQuality = 'high';
  for (const [cells, alpha] of [[10, 0.6], [34, 0.45], [120, 0.4], [360, 0.3]]) {
    const cw = cells, ch = Math.max(2, Math.round(cells * h / w)), n = layer(cw, ch), d = n.getImageData(0, 0, cw, ch);
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = rand() * 255;
    n.putImageData(d, 0, 0);
    g.globalAlpha = alpha; g.drawImage(n.canvas, 0, 0, w, h);
  }
  return g;
}

// draw(tools) paints the masks in metres; `scale` is pixels per metre.
function skin(w, h, scale, draw, base = {}) {
  const { paint = PAINT, metal = [172, 168, 162], bare = 0 } = base;
  const lines = layer(w, h), rivets = layer(w, h), wear = layer(w, h), soot = layer(w, h), tones = layer(w, h, '#808080');
  const path = (g, pts, width, close) => {
    g.lineWidth = width * scale; g.beginPath();
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * scale, y * scale));
    if (close) g.closePath();
    g.stroke();
  };
  draw({
    soot, tones, scale,
    line(pts, close = false, rivet = true) {
      path(lines, pts, 0.024, close);
      if (!rivet) return;
      const all = close ? [...pts, pts[0]] : pts;
      for (let i = 1; i < all.length; i++) {
        const [ax, ay] = all[i - 1], [bx, by] = all[i], len = Math.hypot(bx - ax, by - ay), n = Math.floor(len / 0.16);
        const nx = -(by - ay) / len * 0.075, ny = (bx - ax) / len * 0.075;
        for (let k = 1; k < n; k++) for (const s of [-1, 1]) {
          rivets.beginPath();
          rivets.arc((mix(ax, bx, k / n) + nx * s) * scale, (mix(ay, by, k / n) + ny * s) * scale, 0.017 * scale, 0, 7);
          rivets.fill();
        }
      }
    },
    edge(pts, width, close = false) { // bare metal, fading inward
      wear.globalCompositeOperation = 'lighten';
      for (let i = 6; i >= 1; i--) {
        const v = Math.round(255 * (1 - (i - 1) / 6));
        wear.strokeStyle = `rgb(${v},${v},${v})`;
        path(wear, pts, width * 2 * i / 6, close);
      }
    },
    tone(pts) { // one panel, a slightly different shade from its neighbours
      const v = Math.round(128 + (rand() - 0.5) * 44);
      tones.fillStyle = `rgb(${v},${v},${v})`;
      tones.beginPath();
      pts.forEach(([x, y]) => tones.lineTo(x * scale, y * scale));
      tones.fill();
    },
  });

  const get = g => g.getImageData(0, 0, w, h).data;
  const L = get(lines), R = get(rivets), W = get(wear), S = get(soot), T = get(tones), G = get(grime(w, h));
  const color = layer(w, h), rm = layer(w, h), bump = layer(w, h);
  const c = color.getImageData(0, 0, w, h), r = rm.getImageData(0, 0, w, h), b = bump.getImageData(0, 0, w, h);
  for (let i = 0; i < c.data.length; i += 4) {
    const line = L[i] / 255, rivet = R[i] / 255, g = G[i] / 255, tone = T[i] / 128;
    const metalMask = Math.max(bare, step(0.42, 0.58, W[i] / 255 + (g - 0.5) * 0.9 - 0.02), rivet * step(0.52, 0.62, g));
    const sootMask = Math.min(1, step(0.04, 0.9, S[i] / 255 * (0.65 + g * 0.8)) * 1.05);
    for (let k = 0; k < 3; k++) {
      let v = mix(paint[k] * tone * (0.88 + g * 0.24), metal[k] * (0.85 + g * 0.3), metalMask);
      v *= (1 - line * 0.6) * (1 - rivet * 0.16);
      c.data[i + k] = mix(v, [24, 22, 21][k], sootMask * 0.93);
    }
    const rough = mix(mix(0.4 + (g - 0.5) * 0.3, 0.27 + (g - 0.5) * 0.25, metalMask), 0.8, line * 0.8);
    r.data[i] = 0;
    r.data[i + 1] = mix(rough, 0.94, sootMask) * 255;
    r.data[i + 2] = metalMask * (1 - line) * (1 - sootMask * 0.95) * 255;
    b.data[i] = b.data[i + 1] = b.data[i + 2] = (0.6 - line * 0.55 + rivet * 0.35 - metalMask * (1 - bare) * 0.05 + (g - 0.5) * 0.03) * 255;
  }
  color.putImageData(c, 0, 0); rm.putImageData(r, 0, 0); bump.putImageData(b, 0, 0);

  const tex = (g, srgb) => {
    const t = new THREE.CanvasTexture(g.canvas);
    t.flipY = false; // v runs from nose to tail, like z
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const packed = tex(rm);
  return lit(new THREE.MeshStandardMaterial({
    map: tex(color, true), roughnessMap: packed, metalnessMap: packed, bumpMap: tex(bump),
    roughness: 1, metalness: 1, bumpScale: 1.6, side: THREE.DoubleSide,
  }));
}

function lit(mat) {
  mat.onBeforeCompile = maskSun;
  return mat;
}

// Darkens the soot mask with a gradient from z0 (clean) to z1 (black).
function sootBand({ soot, scale }, z0, z1, amount = 1) {
  const g = soot.createLinearGradient(0, z0 * scale, 0, z1 * scale), v = Math.round(255 * amount);
  g.addColorStop(0, '#000'); g.addColorStop(1, `rgb(${v},${v},${v})`);
  soot.globalCompositeOperation = 'lighten';
  soot.fillStyle = g;
  soot.fillRect(0, 0, soot.canvas.width, soot.canvas.height);
}

const setUV = (geo, f) => {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, ...f(p.getX(i), p.getY(i), p.getZ(i), uv.getX(i), uv.getY(i)));
};

// Fuselage: u runs round the body, v from nose (z -8.5) to tail (z 6.6).
export function fuselageSkin(geo) {
  const Z0 = -8.5, LEN = 15.1, AROUND = 6.8, scale = 2048 / LEN;
  setUV(geo, (x, y, z, u) => [u, (z - Z0) / LEN]);
  return skin(1024, 2048, scale, t => {
    const W = 1024 / scale, rings = [1.1, 2.6, 4.3, 6.2, 8, 9.8, 11.4, 12.9, 14.2], cols = 8;
    for (let i = 0; i < rings.length - 1; i++) for (let c = 0; c < cols; c++)
    {
      const a = (c + 0.02) * W / cols, b = a + W / cols;
      t.tone([[a, rings[i]], [b, rings[i]], [b, rings[i + 1]], [a, rings[i + 1]]]);
    }
    for (const z of rings) t.line([[0, z], [W, z]]);
    for (let c = 0; c < cols; c++) t.line([[(c + 0.02) * W / cols, rings[1]], [(c + 0.02) * W / cols, 14.2]]);
    for (let c = 0; c < cols; c += 2) for (const z of [5, 8.6, 12]) { // access hatches
      const x = (c + 0.3) * W / cols, a = W / cols * 0.45;
      t.line([[x, z], [x + a, z], [x + a, z + 0.6], [x, z + 0.6]], true, false);
    }
    t.edge([[0, 0], [W, 0]], 0.75);
    t.edge([[0, LEN], [W, LEN]], 0.3);
    for (const z of [2.6, 8, 12.9]) t.edge([[0, z], [W, z]], 0.055);
    sootBand(t, 11.6, 15.1);
    for (let i = 0; i < 70; i++) { // streaks running forward from the nozzle
      const x = rand() * W, len = 0.8 + rand() * 3.2;
      const g = t.soot.createLinearGradient(0, (LEN - len) * scale, 0, LEN * scale);
      g.addColorStop(0, '#000'); g.addColorStop(1, '#bbb');
      t.soot.fillStyle = g;
      t.soot.fillRect(x * scale, (LEN - len) * scale, (0.03 + rand() * 0.09) * scale, len * scale);
    }
  });
}

// Wing, tailplane or fin. `outline` is the panel's own [x, z] polygon; both sides share it.
export function panelSkin(geos, outline, { sooty = 0 } = {}) {
  const pts = outline.map(([x, z]) => [Math.abs(x), z]);
  const x0 = Math.min(...pts.map(p => p[0])) - 0.1, z0 = Math.min(...pts.map(p => p[1])) - 0.1;
  const size = Math.max(...pts.map(p => p[0] - x0), ...pts.map(p => p[1] - z0)) + 0.1;
  for (const geo of geos) setUV(geo, (x, y, z) => [(Math.abs(x) - x0) / size, (z - z0) / size]);
  const px = size > 4 ? 1024 : 512, scale = px / size;
  // Corners in order: root front, tip front, tip back, root back.
  const [rf, tf, tb, rb] = pts.map(([x, z]) => [x - x0, z - z0]);
  const at = (s, c) => [mix(mix(rf[0], tf[0], s), mix(rb[0], tb[0], s), c), mix(mix(rf[1], tf[1], s), mix(rb[1], tb[1], s), c)];
  return skin(px, px, scale, t => {
    const ribs = size > 4 ? [0.2, 0.42, 0.64, 0.84] : [0.35, 0.7], chords = size > 4 ? [0.14, 0.45, 0.76] : [0.2, 0.7];
    const S = [0, ...ribs, 1], C = [...chords, 1];
    for (let i = 1; i < S.length; i++) for (let j = 1; j < C.length; j++)
      t.tone([at(S[i - 1], C[j - 1]), at(S[i], C[j - 1]), at(S[i], C[j]), at(S[i - 1], C[j])]);
    for (const c of chords) t.line([at(0, c), at(1, c)]);
    for (const s of ribs) t.line([at(s, chords[0]), at(s, 1)]);
    t.edge([rf, tf], size > 4 ? 0.3 : 0.18);
    t.edge([tf, tb], 0.16);
    t.edge([tb, rb], 0.07);
    if (sooty) { // exhaust staining at the root, by the engine
      const g = t.soot.createRadialGradient(rb[0] * scale, rb[1] * scale, 0, rb[0] * scale, rb[1] * scale, size * sooty * scale);
      g.addColorStop(0, '#fff'); g.addColorStop(1, '#000');
      t.soot.fillStyle = g; t.soot.fillRect(0, 0, px, px);
    }
  });
}

// Intake boxes: u/v per face, 4.5 m long.
export function intakeSkin(geo) {
  const nrm = geo.attributes.normal;
  let i = 0;
  setUV(geo, (x, y, z) => {
    const end = nrm.getZ(i++); // front and back faces are mapped flat, not smeared
    return end ? [(x + 0.8) / 4.6, (end < 0 ? 0.75 : 4.05) / 4.6 + y / 4.6] : [(x + y + 0.8) / 4.6, (z + 2.3) / 4.6];
  });
  return skin(512, 512, 512 / 4.6, t => {
    for (const z of [0.5, 1.7, 3, 4.1]) t.line([[0, z], [4.6, z]]);
    t.edge([[0, 0.05], [4.6, 0.05]], 0.16);
    sootBand(t, 2.6, 4.9, 0.8);
  }, { paint: [92, 99, 105] });
}

// Nozzle: heat-stained bare metal petals under soot.
export function nozzleSkin() {
  return skin(1024, 256, 256, t => {
    for (let i = 0; i < 18; i++) t.line([[i * 4 / 18 + 0.02, 0], [i * 4 / 18 + 0.02, 1]], false, false);
    t.line([[0, 0.5], [4, 0.5]]);
    sootBand(t, -0.9, 1.1, 0.8);
    sootBand(t, 0.95, 0.35); // solid black at the front, where it meets the sooted fuselage
  }, { metal: [138, 120, 106], bare: 1 });
}

export const canopyGlass = () => lit(new THREE.MeshPhysicalMaterial({
  color: '#0d1a22', roughness: 0.06, metalness: 0, ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide,
}));

export const missileSkin = () => lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, side: THREE.DoubleSide }));
