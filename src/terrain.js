// Endless valley: a height function plus a ring of chunks around the player.
import * as THREE from 'three';
import { terrainMaterial } from './terrain-material.js';
import { maskSun } from './sunmask.js';

const SIZE = 600, SEGS = 40, RADIUS = 4, TREES = 70, BED = SEGS * 12;

const hash = (x, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = t => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), u = fade(x - ix), v = fade(z - iz);
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
function fbm(x, z) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < 5; i++) { sum += amp * noise(x, z); x = x * 2.03 + 17; z = z * 2.03 + 31; amp *= 0.5; }
  return sum;
}
const smooth = (a, b, x) => fade(Math.min(1, Math.max(0, (x - a) / (b - a))));

// x position of the river at a given z. The jet starts and respawns on this line.
export const riverX = z => Math.sin(z * 0.0011) * 260 + Math.sin(z * 0.0027 + 1) * 90;

export function heightAt(x, z) {
  const d = Math.abs(x - riverX(z));
  const walls = smooth(110, 620, d);
  const ridge = 1 - Math.abs(fbm(x * 0.0022, z * 0.0022) * 2 - 1);
  return lerp(-9, 10, smooth(25, 75, d)) + fbm(x * 0.012, z * 0.012) * 14 * smooth(40, 120, d)
    + walls * (90 + ridge * ridge * 430);
}

export class Terrain {
  constructor(scene, anisotropy) {
    this.scene = scene;
    this.chunks = new Map();
    this.mat = terrainMaterial(anisotropy);
    this.treeGeo = new THREE.ConeGeometry(4, 15, 6).translate(0, 7, 0);
    this.treeMat = new THREE.MeshStandardMaterial({ color: '#34523a', roughness: 1, flatShading: true });
    this.treeMat.onBeforeCompile = maskSun;
    // Ground height per mesh vertex, wrapped around the world, for the water shader.
    const data = new Uint16Array(BED * BED).fill(THREE.DataUtils.toHalfFloat(50));
    const texture = new THREE.DataTexture(data, BED, BED, THREE.RedFormat, THREE.HalfFloatType);
    this.bed = { texture, data, res: BED, cell: SIZE / SEGS };
  }

  // Builds at most `budget` missing chunks, nearest first, and drops distant ones.
  update(pos, budget = 1) {
    const cx = Math.floor(pos.x / SIZE), cz = Math.floor(pos.z / SIZE), missing = [];
    for (let i = -RADIUS; i <= RADIUS; i++) for (let j = -RADIUS; j <= RADIUS; j++)
      if (!this.chunks.has(`${cx + i},${cz + j}`)) missing.push([cx + i, cz + j, i * i + j * j]);
    missing.sort((a, b) => a[2] - b[2]).slice(0, budget).forEach(([x, z]) => this.build(x, z));
    for (const [key, c] of this.chunks) if (Math.max(Math.abs(c.cx - cx), Math.abs(c.cz - cz)) > RADIUS + 1) {
      this.scene.remove(c.group);
      c.mesh.geometry.dispose();
      c.trees.dispose();
      this.chunks.delete(key);
    }
  }

  build(cx, cz) {
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGS, SEGS).rotateX(-Math.PI / 2);
    const p = geo.attributes.position, n = geo.attributes.normal;
    const ox = (cx + 0.5) * SIZE, oz = (cz + 0.5) * SIZE, v = new THREE.Vector3();
    // Heights with a one-cell border, so normals match the mesh and join across chunks.
    const cell = SIZE / SEGS, W = SEGS + 3, H = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++)
      H[j * W + i] = heightAt(ox - SIZE / 2 + (i - 1) * cell, oz - SIZE / 2 + (j - 1) * cell);
    for (let k = 0; k < p.count; k++) {
      const i = k % (SEGS + 1) + 1, j = Math.floor(k / (SEGS + 1)) + 1, h = H[j * W + i];
      // World coordinates, so edge points shared by two chunks are identical and leave no gap.
      p.setXYZ(k, p.getX(k) + ox, h, p.getZ(k) + oz);
      v.set(H[j * W + i - 1] - H[j * W + i + 1], 2 * cell, H[(j - 1) * W + i] - H[(j + 1) * W + i]).normalize();
      n.setXYZ(k, v.x, v.y, v.z);
    }
    const half = THREE.DataUtils.toHalfFloat, wrap = v => ((v % BED) + BED) % BED;
    let river = false;
    for (let k = 0; k < p.count; k++) {
      const at = wrap(cz * SEGS + Math.floor(k / (SEGS + 1))) * BED + wrap(cx * SEGS + k % (SEGS + 1));
      this.bed.data[at] = half(p.getY(k));
      river ||= p.getY(k) < 3;
    }
    if (river) this.bed.texture.needsUpdate = true;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.receiveShadow = true;

    const trees = new THREE.InstancedMesh(this.treeGeo, this.treeMat, TREES), o = new THREE.Object3D();
    trees.castShadow = true;
    let count = 0;
    for (let i = 0; i < TREES; i++) {
      const x = hash(cx * 997 + i, cz * 31 + 5) * SIZE - SIZE / 2, z = hash(cx * 61 + 9, cz * 883 + i) * SIZE - SIZE / 2;
      const h = heightAt(x + ox, z + oz);
      if (h < 9 || h > 170) continue;
      o.position.set(x + ox, h - 1, z + oz);
      o.scale.setScalar(0.6 + hash(i, cx + cz * 7) * 0.8);
      o.updateMatrix();
      trees.setMatrixAt(count++, o.matrix);
    }
    trees.count = count;
    const group = new THREE.Group();
    group.add(mesh, trees);
    this.scene.add(group);
    this.chunks.set(`${cx},${cz}`, { cx, cz, group, mesh, trees });
  }
}
