// The jets to choose from. Each is the same airframe reshaped and repainted, with its own strengths.
import * as THREE from 'three';

export const JETS = [
  { name: 'Falcon', need: 0, note: 'Good at everything', boost: 1, turn: 1, shield: 100, missiles: 4, paint: '#ffffff', accent: '#ffffff', flame: [1, 1, 1], shape: {} },
  { name: 'Viper', need: 15000, note: 'Turns harder, thin shield', boost: 1.12, turn: 1.25, shield: 80, missiles: 4, paint: '#d9392b', accent: '#26282c', flame: [1, 0.8, 0.7],
    shape: { wing: { s: [0.92, 1, -0.95], z: 3.4 }, fin: { s: [1.15, 1, 1.05] }, tail: { s: [0.85, 1, 1] } } }, // wings swept forward
  { name: 'Ghost', need: 75000, note: 'Hard to hit, six missiles', boost: 1.08, turn: 1.05, shield: 90, missiles: 6, sneaky: 0.5, paint: '#33383f', accent: '#272b31', flame: [0.18, 0.5, 2.6],
    shape: { wing: { s: [1.12, 1, 1.35], z: -1 }, fin: { s: [0.9, 1, 1], lean: 0.55 }, tail: { s: [1.2, 1, 1.15], z: -0.6 }, missile: { hide: true } } },
  { name: 'Comet', need: 250000, note: 'Fastest, strongest shield', boost: 1.3, turn: 1.15, shield: 140, missiles: 5, paint: '#fff6df', accent: '#ff8a1f', flame: [0.7, 1.1, 1.9],
    shape: { wing: { s: [0.96, 1, 1.75], z: -2.4 }, fin: { s: [1.3, 1, 1.15] }, tail: { s: [0.7, 1, 0.9] } } },
];

export function wear(jet, models, spec) {
  for (const model of models) for (const m of model.children) {
    const part = m.userData.part;
    if (!part) continue;
    const b = m.userData.base ??= { p: m.position.toArray(), s: m.scale.toArray(), r: m.rotation.z }, f = spec.shape[part === 'pylon' ? 'missile' : part] ?? {}, s = f.s ?? [1, 1, 1];
    m.scale.set(b.s[0] * s[0], b.s[1] * s[1], b.s[2] * s[2]);
    m.position.set(b.p[0], b.p[1], b.p[2] + (f.z ?? 0));
    m.rotation.z = b.r + (f.lean ? Math.sign(b.p[0]) * -f.lean : 0);
    m.visible = !f.hide;
    if (part !== 'missile' && part !== 'glass') m.material.color.set(part === 'fin' || part === 'tail' ? spec.accent : spec.paint);
  }
  for (const m of jet.model.userData.flame.children) m.material.color.setRGB(...spec.flame, THREE.LinearSRGBColorSpace);
  jet.tune = spec;
}
