// Everything drawn over the picture: score, combo, mission, targets, radar, and the panel between runs.
import * as THREE from 'three';
import { JETS } from './hangar.js';
import { rank } from './play.js';

const $ = id => document.getElementById(id), show = n => Math.round(n).toLocaleString('en-US'), ORANGE = '#ff7a2f', RED = '#ff4a3a';

export class Hud {
  constructor(play, touch, again) {
    Object.assign(this, { play, touch, hurt: 0, hit: 0, warn: 0, marked: null, shown: 0 });
    this.canvas = $('marks'); this.g = this.canvas.getContext('2d');
    this.ratio = Math.min(devicePixelRatio, 2);
    const size = () => { this.canvas.width = innerWidth * this.ratio; this.canvas.height = innerHeight * this.ratio; };
    addEventListener('resize', size); size();
    $('go').onclick = () => again();
    $('jets').onclick = e => { const b = e.target.closest('button'); if (b && play.choose(+b.dataset.i)) this.jets(); };
    $('tune').onclick = () => this.music();
  }
  music() { const s = this.play.saved; s.music = !s.music; this.play.save(); this.play.sound.music(s.music); this.label(); }
  label() { $('tune').textContent = this.play.saved.music ? 'Music on' : 'Music off'; }
  reset() { this.hurt = this.hit = this.warn = this.shown = 0; $('feed').replaceChildren(); $('title').className = 'hud'; $('panel').hidden = true; document.body.classList.remove('over'); this.mission(null); }

  say(name, points) {
    const line = document.createElement('div'), b = document.createElement('b');
    b.textContent = `+${show(points)}`; line.append(b, ` ${name}`);
    const feed = $('feed');
    feed.append(line);
    while (feed.children.length > 4) feed.firstChild.remove();
    setTimeout(() => line.remove(), 2400);
    $('score').animate?.([{ transform: 'scale(1.14)' }, { transform: 'none' }], 180);
  }
  title(text, quiet = false) { const t = $('title'); t.textContent = text; t.className = 'hud'; void t.offsetWidth; t.className = `hud run${quiet ? ' quiet' : ''}`; }
  dropped() { $('combo').animate?.([{ opacity: 1 }, { opacity: 0 }], 300); }
  mission(state) {
    const m = $('mission'), M = this.play.missions;
    m.className = `hud ${state ?? ''}`;
    if (state === 'done') $('goal').textContent = `Mission complete: ${M.last.label}`;
    else if (state === 'failed') $('goal').textContent = `Out of time: ${M.last.label}`;
    else $('goal').textContent = M.now?.label ?? '';
    m.style.opacity = state ? 1 : 0;
  }

  update(dt, camera) {
    const { play } = this, { fight, jet } = play, m = play.missions.now;
    this.hurt *= Math.exp(-3 * dt); this.hit -= dt; this.warn -= dt;
    this.shown += (play.score - this.shown) * (1 - Math.exp(-9 * dt));
    $('score').textContent = show(Math.abs(play.score - this.shown) < 6 ? play.score : this.shown);
    $('combo').style.opacity = play.combo >= 2 ? 1 : 0;
    if (play.combo > 1) { $('times').textContent = `×${Math.floor(play.combo)}`; $('hold').style.transform = `scaleX(${Math.max(0, play.hold / 6)})`; }
    if (m) { $('count').textContent = m.secs ? `${m.goal > 1 ? `${Math.floor(m.got)} / ${m.goal}, ` : ''}${Math.ceil(m.left)} s` : `${Math.floor(m.got)} / ${m.goal}`; $('count').style.color = m.secs && m.left < 10 ? RED : ''; } else $('count').textContent = '';
    $('shield').style.transform = `scaleX(${fight.shield / jet.tune.shield})`; $('shield').style.background = fight.shield < jet.tune.shield * 0.35 ? RED : '#fff';
    const pips = $('ammo'); while (pips.children.length < jet.tune.missiles) pips.append(document.createElement('i')); while (pips.children.length > jet.tune.missiles) pips.lastChild.remove();
    [...pips.children].forEach((p, i) => p.classList.toggle('on', i < fight.missiles));
    const danger = !jet.crashed && fight.danger, tail = !jet.crashed && fight.tail;
    const words = danger ? (this.touch ? 'Missile! Roll or loop' : 'Missile! Roll (Q, E) or loop (F)') : tail ? (this.touch ? 'Enemy behind you. Loop or cobra' : 'Enemy behind you. Loop (F) or cobra (X)') : '';
    if ($('warn').textContent !== words) $('warn').textContent = words;
    $('alert').hidden = !words; $('alert').classList.toggle('red', danger);
    play.sound.warning(danger ? Math.min(...fight.rockets.filter(r => r.at === jet).map(r => r.p.distanceTo(jet.position))) : 0);
    this.draw(camera);
  }

  draw(camera) {
    const { g, ratio } = this, { fight, jet } = this.play, w = innerWidth, h = innerHeight, v = new THREE.Vector3();
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    if (jet.crashed) return;
    camera.updateMatrixWorld();
    g.font = '600 14px Barlow Condensed, Arial Narrow, sans-serif'; g.textAlign = 'center'; g.lineJoin = 'round'; g.shadowColor = '#000a'; g.shadowBlur = 4;
    const inset = this.touch ? 34 : 46;
    for (const f of fight.foes) {
      const d = f.p.distanceTo(jet.position); v.copy(f.p).project(camera);
      const behind = v.z > 1, x = (v.x * 0.5 + 0.5) * w, y = (0.5 - v.y * 0.5) * h, aimed = f === fight.target;
      g.strokeStyle = g.fillStyle = aimed && fight.lock === 1 ? '#ffe28a' : '#ff5b4a'; g.lineWidth = aimed ? 3 : 2;
      if (!behind && x > inset && x < w - inset && y > inset && y < h - inset) {
        const s = THREE.MathUtils.clamp(6800 * f.r / 7.5 / d, 17, f.kind === 'airship' ? 120 : 46) * (aimed ? 1 + (1 - fight.lock) * 0.9 : 1), c = s * 0.45;
        g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + a * s, y + b * (s - c)); g.lineTo(x + a * s, y + b * s); g.lineTo(x + a * (s - c), y + b * s); } g.stroke();
        if (aimed) { // where to steer: ahead of a moving target
          g.fillText(f.kind === 'airship' ? 'Airship' : f.kind === 'ace' ? 'Ace' : `${Math.round(d)} m`, x, y + s + 16);
          if (f.hp < f.full || f.kind === 'airship') { g.fillStyle = '#0008'; g.fillRect(x - 24, y - s - 11, 48, 4); g.fillStyle = ORANGE; g.fillRect(x - 24, y - s - 11, 48 * f.hp / f.full, 4); }
        }
        if (this.marked === f && this.hit > 0) { g.strokeStyle = '#fff'; g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + a * 5, y + b * 5); g.lineTo(x + a * 11, y + b * 11); } g.stroke(); }
      } else { // off the screen: an arrow at the edge
        let ax = v.x, ay = v.y; if (behind) { ax = -ax; ay = -ay; }
        const a = Math.atan2(-ay * h, ax * w), k = Math.min((w / 2 - inset) / Math.abs(Math.cos(a) || 1e-6), (h / 2 - inset) / Math.abs(Math.sin(a) || 1e-6)), px = w / 2 + Math.cos(a) * k, py = h / 2 + Math.sin(a) * k;
        g.save(); g.translate(px, py); g.rotate(a); g.beginPath(); g.moveTo(11, 0); g.lineTo(-6, 8); g.lineTo(-6, -8); g.fill(); g.restore();
      }
    }
    for (const r of fight.rockets) if (r.at === jet) { v.copy(r.p).project(camera); if (v.z < 1) { const x = (v.x * 0.5 + 0.5) * w, y = (0.5 - v.y * 0.5) * h; g.strokeStyle = RED; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y); g.lineTo(x, y + 12); g.lineTo(x - 12, y); g.closePath(); g.stroke(); } }
    // Gun sight, a little ahead of the nose
    v.set(0, 0, -330).applyQuaternion(jet.model.quaternion).add(jet.position).project(camera);
    if (v.z < 1 && fight.foes.length) { const x = (v.x * 0.5 + 0.5) * w, y = (0.5 - v.y * 0.5) * h; g.strokeStyle = '#ffffffcc'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 11, 0, 7); g.moveTo(x - 17, y); g.lineTo(x - 7, y); g.moveTo(x + 7, y); g.lineTo(x + 17, y); g.stroke(); g.fillStyle = '#fff'; g.fillRect(x - 1, y - 1, 2, 2); }
    this.radar(g, w, h);
  }
  radar(g, w, h) {
    const { fight, jet } = this.play, R = this.touch ? 36 : 58, x = this.touch ? 24 + R : w - 26 - R, y = this.touch ? 24 + R : h - 26 - R, c = Math.cos(jet.yaw), s = Math.sin(jet.yaw);
    if (!fight.foes.length && !fight.rockets.length) return;
    g.fillStyle = '#0b1c2a66'; g.strokeStyle = '#ffffff66'; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.arc(x, y, R / 2, 0, 7); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 4, y + 5); g.lineTo(x - 4, y + 5); g.fill();
    const dot = (p, size, color) => { const dx = p.x - jet.position.x, dz = p.z - jet.position.z, a = dx * c - dz * s, b = dx * s + dz * c, l = Math.hypot(a, b), k = Math.min(l / 1100, 0.93) * R / (l || 1); g.fillStyle = color; g.beginPath(); g.arc(x + a * k, y + b * k, size, 0, 7); g.fill(); };
    for (const f of fight.foes) dot(f.p, f.kind === 'airship' ? 6 : 3.5, RED);
    for (const r of fight.rockets) dot(r.p, 2, r.mine ? '#fff' : '#ffb52f');
  }

  // Between runs, and when paused.
  panel(kind) {
    const { result: r, saved, score } = this.play, over = kind === 'over', next = JETS.find(j => j.need > saved.total);
    $('panel').hidden = false; document.body.classList.add('over');
    $('how').textContent = over ? r.how : 'Paused';
    $('final').textContent = show(over ? r.score : score);
    $('note').textContent = !over ? `Best ${show(saved.best)}` : r.best && r.was ? `New best, ${show(r.score - r.was)} more than before` : r.best ? 'Your first score to beat' : `${show(r.was - r.score + 10)} more for a new best`;
    $('note').classList.toggle('hot', over && r.best);
    $('facts').replaceChildren(...(over ? [['Shot down', r.kills], ['Best combo', `×${r.top}`], ['Missions', r.missions], ['Wave', r.wave], ['Flown', `${r.km.toFixed(1)} km`]] : []).map(([k, v]) => { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = v; d.append(b, k); return d; }));
    $('rank').textContent = `${over && r.rose ? 'Promoted to ' : ''}${rank(saved.total)}`;
    $('next').textContent = over && r.opened.length ? `${r.opened.join(' and ')} unlocked` : next ? `${next.name} unlocks in ${show(next.need - saved.total)} points` : 'All jets unlocked';
    const from = JETS.findLast(j => j.need <= saved.total).need, share = next ? (saved.total - from) / (next.need - from) : 1;
    $('bar').style.transform = `scaleX(${share})`;
    $('go').textContent = over ? 'Fly again' : 'Keep flying';
    $('keys').textContent = this.touch ? '' : over ? 'Enter: fly again. 1 to 4: choose a jet. M: music' : 'P: keep flying. 1 to 4: choose a jet. M: music';
    this.jets(); this.label();
  }
  hide() { $('panel').hidden = true; document.body.classList.remove('over'); }
  jets() {
    const { saved } = this.play;
    $('jets').replaceChildren(...JETS.map((j, i) => {
      const b = document.createElement('button'), open = this.play.open(i), n = document.createElement('b'), s = document.createElement('span');
      b.dataset.i = i; b.disabled = !open; b.className = i === saved.jet ? 'mine' : ''; b.style.setProperty('--paint', i ? j.paint : '#9aa5ad'); b.style.setProperty('--accent', i === 2 ? '#aeb8c2' : i ? j.accent : '#77828a');
      b.setAttribute('aria-pressed', i === saved.jet);
      b.innerHTML = '<svg viewBox="0 0 60 40" aria-hidden="true"><path d="M30 2l3 11 0 5 20 10v4l-20-4-1 5 8 4v2l-10-2-10 2v-2l8-4-1-5-20 4v-4l20-10 0-5z"/></svg>';
      n.textContent = j.name; s.textContent = open ? j.note : `${show(j.need)} total points`; b.append(n, s);
      return b;
    }));
  }
}
