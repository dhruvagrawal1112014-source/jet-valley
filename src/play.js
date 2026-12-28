// The game on top of the flight: waves of enemies, points for daring flying, combos, missions,
// and what happens between two runs.
import { riverX, heightAt } from './terrain.js';
import { EVERY, FIRST, bridgeZ, sceneOf, sceneZ } from './layout.js';
import { Missions } from './missions.js';
import { JETS, wear } from './hangar.js';
import { Hud } from './hud.js';

const KEY = 'jet-valley', PLACES = { city: 'City', harbour: 'Harbour', castle: 'Castle', arches: 'Rock arches', wind: 'Wind farm' };
const RANKS = [[0, 'Cadet'], [5000, 'Pilot'], [15000, 'Wingman'], [40000, 'Captain'], [75000, 'Major'], [140000, 'Ace'], [250000, 'Top ace'], [500000, 'Legend']];
const HOLD = 6; // s that a combo waits for the next stunt
export const rank = points => RANKS.findLast(r => points >= r[0])[1];

export class Play {
  constructor({ jet, wingmen, fight, sound, camera, landmarks, touch, dead, again }) {
    Object.assign(this, { jet, wingmen, fight, sound, camera, landmarks, dead, on: true });
    this.missions = new Missions();
    this.saved = { best: 0, total: 0, jet: 0, music: true, flown: false };
    try { Object.assign(this.saved, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* nothing kept here */ }
    this.hud = new Hud(this, touch, again);
    this.choose(this.open(this.saved.jet) ? this.saved.jet : 0);
    this.reset();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch { /* plays on without saving */ } }
  open(i) { return JETS[i] && this.saved.total >= JETS[i].need; }
  choose(i) {
    if (!this.open(i)) return false;
    this.saved.jet = i; this.save();
    wear(this.jet, [this.jet.model, ...this.wingmen.all.map(w => w.model)], JETS[i]);
    this.fight.shield = Math.min(this.fight.shield, JETS[i].shield); this.fight.missiles = Math.min(this.fight.missiles, JETS[i].missiles);
    return true;
  }

  reset() {
    this.score = 0; this.combo = 1; this.hold = 0; this.top = 1; this.kills = 0; this.way = 0; this.time = 0;
    this.wave = 0; this.calm = 9; this.near = null; this.lowFor = this.overFor = 0; this.was = { turn: null, move: null, turns: 0 }; this.seen = null; this.last = this.jet.position.clone();
    this.beat = false; this.slow = 0; this.missions.reset(); this.fight.reset(); this.over = false;
    this.hud.reset();
  }

  // Points are multiplied by the combo, and every stunt makes the combo grow.
  award(name, points, grow = 1) {
    const got = Math.round(points * Math.floor(this.combo) / 10) * 10;
    this.score += got;
    if (grow) { this.steps = (this.steps ?? 0) + 1; this.combo = Math.min(10, this.combo + grow * 0.5); this.hold = HOLD; this.top = Math.max(this.top, Math.floor(this.combo)); this.missions.count('combo', Math.floor(this.combo)); this.sound.good(Math.floor(this.combo * 2 - 1)); }
    this.hud.say(name, got);
    if (!this.beat && this.saved.best > 0 && this.score > this.saved.best) { this.beat = true; this.hud.title('New best score'); this.sound.fanfare(); }
  }

  update(dt, real) {
    const { jet, fight, missions } = this, p = jet.position;
    this.time += dt;
    this.slow = Math.max(0, this.slow - real);
    if (jet.crashed) return;
    this.way += jet.speed * dt;
    if (this.combo > 1 && (this.hold -= dt) <= 0) { this.combo = 1; this.hud.dropped(); }
    this.stunts(dt); this.daring(dt); this.places();
    this.waves(dt);
    const now = missions.update(dt, jet);
    if (now === 'done') { this.award('Mission complete', missions.last.pay, 2); this.sound.fanfare(); fight.shield = jet.tune.shield; fight.missiles = jet.tune.missiles; }
    if (now === 'failed') this.sound.sad();
    if (now) this.hud.mission(now);
    this.last.copy(p);
  }

  stunts(dt) {
    const s = this.jet.stunts, w = this.was, m = this.missions;
    if (s.turn === 'roll') { const n = Math.floor(s.done / (2 * Math.PI) + 0.02); if (w.turn !== 'roll') w.turns = 0; if (n > w.turns) { w.turns = n; w.paid = true; this.award(n > 1 ? `${n} rolls in a row` : 'Barrel roll', 100 + n * 50); m.count('roll', 1); } }
    else if (w.turn === 'roll' && !w.turns) { this.award('Barrel roll', 150); m.count('roll', 1); }
    if (w.move === 'loop' && s.move !== 'loop') { this.award('Loop', 400, 2); m.count('loop', 1); }
    if (w.move === 'back' && s.move !== 'back') this.award('Turn back', 400, 2);
    if (w.move === 'cobra' && s.move !== 'cobra') this.award('Cobra', 250);
    w.turn = s.turn; w.move = s.move;
    if (s.turn === 'flip' && s.done > 2.6 && s.done < 3.7) { m.count('inverted', dt); if ((this.overFor += dt) > 1.5) { this.overFor = 0; this.award('Upside down', 150); } } else if (s.turn === 'side' && s.done > 1.3) { if ((this.overFor += dt) > 1.5) { this.overFor = 0; this.award('On its side', 150); } } else this.overFor = 0;
  }

  // Flying close to things, low, under bridges and between their cables.
  daring(dt) {
    const { jet, last, missions: m } = this, p = jet.position, c = this.landmarks.solid && this.landmarks.contact(p, 15, this.landmarks.around(p, 16));
    if (c) this.near = { most: Math.max(this.near?.most ?? 0, c.depth), for: 0 };
    else if (this.near && (this.near.for += dt) > 0.25) { const n = this.near.most; this.near = null; if (n > 2) { this.award(n > 9 ? 'Very close call' : 'Close call', 100 + Math.round(n) * 25); m.count('close', 1); } }
    const low = p.y - Math.max(0, heightAt(p.x, p.z)) < 13;
    if (low) { m.count('low', dt); if ((this.lowFor += dt) > 2) { this.lowFor = 0.8; this.award('Low flying', 120); } } else this.lowFor = 0;
    const k = Math.round((FIRST - p.z) / EVERY), z = bridgeZ(k);
    if ((last.z - z) * (p.z - z) < 0) {
      const side = Math.abs(p.x - riverX(z)), up = jet.stunts.turn === 'flip';
      if (side < 118 && p.y < 60) { m.count('under', 1); if (up) m.count('underInverted', 1); this.award(up ? 'Under the bridge, upside down' : 'Under the bridge', up ? 900 : 400, 2); }
      else if (side < 118 && p.y > 68 && p.y < 79 + 94 * (side / 125) ** 2) { m.count('cables', 1); this.award('Between the cables', 1200, 3); }
    }
  }
  places() {
    const k = Math.round((FIRST - EVERY / 2 - this.jet.position.z) / EVERY);
    if (k === this.seen || Math.abs(this.jet.position.z - sceneZ(k)) > 750) return;
    this.seen = k; this.score += 200; this.hud.title(PLACES[sceneOf(k)], true);
  }

  waves(dt) {
    const { fight } = this;
    if (fight.foes.length) { this.calm = 6; this.fighting = true; return; }
    if (this.fighting) { this.fighting = false; this.award(`Wave ${this.wave} cleared`, 300 + this.wave * 100); if (!this.jet.crashed) this.slow = 0.7; }
    if ((this.calm -= dt) > 0) return;
    const n = ++this.wave, boss = n % 4 === 0;
    this.hud.title(boss ? 'Airship ahead' : `Wave ${n}`); this.sound.alarm();
    if (boss) { fight.spawn('airship'); for (let i = 0; i < n / 4; i++) fight.spawn('hunter'); return; }
    const jets = Math.min(5, 1 + Math.floor(n * 0.7)), tails = n < 2 ? 0 : Math.min(2, Math.floor((n + 1) / 3));
    for (let i = 0; i < jets; i++) fight.spawn(n > 4 && i === 0 ? 'ace' : 'raider', i);
    for (let i = 0; i < tails; i++) { const f = fight.spawn('hunter'); if (f) { f.delay += i * 1.6; f.next += i; } }
  }

  // What the fight reports.
  get events() {
    return this.reports ??= {
      locked: () => this.sound.locked(), shot: () => this.sound.gun(), launched: () => this.sound.launch(), empty: () => this.sound.empty(),
      incoming: () => { this.sound.alarm(); this.hud.warn = 2; }, foeShot: p => this.sound.foeGun(p.distanceTo(this.camera.position)),
      hit: f => { this.hud.hit = 0.12; this.hud.marked = f; }, hurt: n => { this.hud.hurt = Math.min(1, this.hud.hurt + n / 30); this.sound.struck(); },
      shaken: () => this.award('Shook them off', 350, 2), dodged: () => { this.award('Missile dodged', 400, 2); this.missions.count('dodge', 1); this.slow = 0.45; },
      boom: (d, size) => this.sound.boom(d, size), dead: how => { this.how = how; this.dead(); },
      killed: (f, how) => {
        this.kills++; this.missions.count('kill', 1);
        if (how === 'gun') this.missions.count('gun', 1);
        if (how === 'ram') return;
        const far = f.p.distanceTo(this.jet.position);
        this.award(f.kind === 'airship' ? 'Airship destroyed' : f.kind === 'ace' ? 'Ace shot down' : how === 'gun' ? 'Gun kill' : far > 700 ? 'Long shot' : 'Shot down', f.kind === 'airship' ? 3000 : f.kind === 'ace' ? 900 : how === 'gun' ? 400 : 300, f.kind === 'airship' ? 4 : 2);
        if (f.kind === 'airship') { this.slow = 1.2; this.sound.fanfare(); }
      },
    };
  }

  // The run is over: add it up, keep it, see what it opened.
  finish() {
    if (this.over) return;
    const { saved } = this, before = saved.total;
    this.over = true;
    this.result = { score: this.score, best: this.score > saved.best, was: saved.best, how: this.how ?? 'Crashed', kills: this.kills, top: this.top, km: this.way / 1000, missions: this.missions.done, wave: this.wave, before };
    this.how = null;
    saved.best = Math.max(saved.best, this.score); saved.total += this.score; saved.flown = true;
    this.result.opened = JETS.filter(j => j.need > before && j.need <= saved.total).map(j => j.name);
    this.result.rose = rank(before) !== rank(saved.total) ? rank(saved.total) : null;
    this.save();
  }
}
