// What stands where along the valley. A bridge every EVERY metres, and a scene between each pair.
export const FIRST = -900, EVERY = 2600, ROAD = 80; // m; roads run this far either side of the river's middle
export const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const KINDS = ['city', 'castle', 'harbour', 'arches', 'wind'];

// Every five scenes use each kind once in a random order; the first one is always the city.
function order(block) {
  const list = [...KINDS];
  for (let i = 4; i > 0; i--) { const j = Math.floor(hash(block * 3.7 + 0.3, i + 2.2) * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  if (!block) { list.splice(list.indexOf('city'), 1); list.unshift('city'); }
  return list;
}
export function sceneOf(k) {
  const block = Math.floor(k / 5), list = order(block);
  if (block !== 0 && list[0] === order(block - 1)[4]) [list[0], list[2]] = [list[2], list[0]]; // never the same twice running
  return list[k - block * 5];
}
export const bridgeZ = k => FIRST - k * EVERY;
export const sceneZ = k => bridgeZ(k) - EVERY / 2;
export const castleSide = k => (hash(k, 4.4) < 0.5 ? -1 : 1);

// May a tree stand here? side = distance from the river's middle, signed.
export function freeForTrees(side, z) {
  const d = Math.abs(side), k = Math.floor((FIRST - z) / EVERY), kind = sceneOf(k), along = Math.abs(z - sceneZ(k));
  if (Math.abs(d - ROAD) < 9) return false;
  if (kind === 'city') return along > 760 || d > 330;
  if (kind === 'harbour') return along > 420 || d > 175;
  if (kind === 'castle') return along > 85 || Math.abs(side - castleSide(k) * 165) > 85;
  return true;
}
