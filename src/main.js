import * as THREE from 'three';
import { Terrain, heightAt } from './terrain.js';
import { Jet, BOOST, BRAKE } from './jet.js';
import { Input } from './input.js';
import { Lighting } from './lighting.js';
import { skyDome } from './sky.js';
import { SunMask } from './sunmask.js';
import { Clouds } from './clouds.js';
import { Atmosphere, sceneTarget } from './atmosphere.js';
import { Water } from './water.js';
import { Landmarks } from './landmarks.js';
import { Wingmen } from './wingmen.js';
import { Wreck } from './wreck.js';
import { Film } from './film.js';
import { Recorder, FPS } from './record.js';
import { Sound } from './sound.js';
import { Weather } from './weather.js';
import { Fight } from './fight.js';
import { Replay } from './replay.js';
import { Play } from './play.js';
import { JETS } from './hangar.js';
import { FIRST, EVERY, bridgeZ, sceneOf } from './layout.js';
import { Pace } from './pace.js';
import { perf, timed, switchTo } from './perf.js';

const $ = id => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: false });
const fullRatio = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(fullRatio);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const dome = skyDome();
scene.add(dome);
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 5000);

const touch = matchMedia('(pointer: coarse)').matches;
const lighting = new Lighting(scene, renderer, touch ? 2048 : 4096);

const clouds = new Clouds(renderer, touch ? 64 : 96);
const atmosphere = new Atmosphere(clouds, touch ? 16 : 24, touch ? 8 : 12, touch ? 28 : 52);
const sunMask = new SunMask();
const frame = sceneTarget(4);

const terrain = new Terrain(scene, touch ? 4 : 8);
const water = new Water(scene, terrain.bed, touch ? 0.35 : 0.5, atmosphere, dome);
const jet = new Jet(scene);
const wreck = new Wreck(scene, jet, water.foamMap);
const landmarks = new Landmarks(scene, terrain.mat);
const wingmen = new Wingmen(scene, jet, landmarks);
const film = new Film(jet.model, wingmen.all.map(w => w.model));
const sound = new Sound();
const input = new Input(renderer.domElement, $('boost'), $('tricks'), $('arms'));
const weather = new Weather(scene, lighting, film);
weather.onThunder = wait => sound.thunder(wait);
const replay = new Replay(jet, wreck, landmarks);
let play;
const fight = new Fight(scene, jet, water.foamMap, landmarks, new Proxy({}, { get: (_, k) => play.events[k] }));
terrain.update(jet.position, Infinity);
landmarks.update(jet.position, Infinity);

document.documentElement.classList.toggle('touch', touch);
$('help').innerHTML = touch ? 'Drag to steer<br>Guns fire by themselves'
  : [ONLINE && 'Click once to start', 'W / S: climb, dive', 'A / D: turn', 'Shift: boost', 'Space: brake', '', 'J: guns (hold)', 'K: missile', 'P: pause, jets, music', !ONLINE && 'R: record video', '', // ONLINE is set by build.mjs
    'Q / E: barrel roll', 'F: loop', 'G: turn back over the top', 'X: cobra', 'V: fly upside down (hold)', 'C: fly on your side (hold)'].filter(l => l !== false)
    .join('<br>').split('<br><br>').map(group => `<div>${group}</div>`).join('');
setTimeout(() => { $('help').style.opacity = 0; }, 15000);

const offset = new THREE.Vector3(), look = new THREE.Vector3(), camPos = new THREE.Vector3();
function updateCamera(dt, snap = false) {
  if (jet.crashed) return;
  // The offset is smoothed, not the position, so speed never leaves the jet behind.
  offset.set(0, 5.5, 23 + (jet.speed - 130) * 0.05).applyEuler(new THREE.Euler(jet.pitch * 0.6, jet.yaw, 0, 'YXZ'));
  // In a loop the view goes round with the jet.
  const round = jet.stunts.guided ? jet.stunts.frame : null, turn = new THREE.Quaternion();
  if (round) offset.set(0, 5.5, 23 + (jet.speed - 130) * 0.05).applyQuaternion(turn.setFromEuler(new THREE.Euler(jet.pitch * 0.6, jet.yaw, 0, 'YXZ')).multiply(round));
  camPos.lerp(offset, snap ? 1 : 1 - Math.exp((round ? -11 : -4) * dt));
  camera.position.copy(jet.position).add(camPos);
  camera.position.y = Math.max(camera.position.y, Math.max(0, heightAt(camera.position.x, camera.position.z)) + 3);
  camera.up.set(0, 1, 0);
  if (round) camera.up.applyQuaternion(turn);
  const facing = new THREE.Euler(jet.pitch, jet.yaw, jet.roll, 'YXZ');
  look.set(0, 2, -40);
  if (round) look.applyQuaternion(turn.setFromEuler(facing).multiply(round)); else look.applyEuler(facing);
  look.add(jet.position);
  camera.lookAt(look);
  camera.rotateZ(jet.roll * 0.25);
  camera.fov += (62 + (jet.speed - 130) * 0.13 - camera.fov) * (1 - Math.exp(-3 * dt));
  camera.updateProjectionMatrix();
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let respawnIn = 0, paused = false;
function explode(hit) { // in the air: shot down or rammed
  if (jet.crashed) return;
  jet.crash();
  lastHit = { point: jet.position.clone(), normal: new THREE.Vector3(0, 1, 0), ...hit };
  broken();
}
let lastHit = null;
function broken() {
  replay.crashed(lastHit);
  wreck.start(jet, lastHit, landmarks);
  respawnIn = 1.6;
  $('msg').textContent = play.on ? '' : 'Crashed';
  $('msg').style.opacity = 1;
}
// Back into the air where the last flight ended.
function again() {
  if (paused) { paused = false; play.hud.hide(); sound.hush(false); return; }
  if (!jet.crashed) return;
  replay.clear();
  wreck.active = wreck.group.visible = false; wreck.puffs.clear();
  jet.respawn(jet.position.z);
  terrain.update(jet.position, 9);
  play.reset(); wingmen.reset(jet); wingmen.gone = false;
  for (const w of wingmen.all) w.model.visible = true;
  updateCamera(0, true);
  $('msg').style.opacity = 0;
}
function pause() { if (jet.crashed) return; if (paused) return again(); paused = true; play.hud.panel('pause'); sound.hush(true); }
play = new Play({ jet, wingmen, fight, sound, camera, landmarks, touch, dead: explode, again });
sound.wantMusic = play.saved.music;
addEventListener('keydown', e => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !play.on) return;
  if (e.code === 'KeyP' || e.code === 'Escape') pause();
  else if (e.code === 'KeyM') play.hud.music();
  else if ((e.code === 'Enter' || e.code === 'Space') && play.over && jet.crashed && e.target.tagName !== 'BUTTON') again();
  else if ((paused || play.over) && /^Digit[1-4]$/.test(e.code)) { if (play.choose(e.code[5] - 1)) play.hud.jets(); }
});
addEventListener('visibilitychange', () => { if (document.hidden && play.on && !paused) pause(); });
const before = new THREE.Vector3();
function step(dt) {
  if (replay.on) return relive(dt);
  const wasCrashed = jet.crashed;
  const controls = input.read();
  before.copy(jet.position);
  jet.update(dt, controls);
  const hit = wasCrashed || jet.crashed ? null : landmarks.hit(before, jet);
  if (hit) { jet.position.copy(hit.position); jet.crash(); }
  if (!jet.crashed) replay.record(dt);
  if (jet.crashed && !wasCrashed) {
    if (play.on) play.how = hit ? (Math.abs(jet.position.z - bridgeZ(Math.round((FIRST - jet.position.z) / EVERY))) < 45 ? 'Hit the bridge' : { city: 'Hit a building', harbour: 'Hit the harbour', castle: 'Hit a building', arches: 'Hit the rocks', wind: 'Hit something' }[sceneOf(Math.floor((FIRST - jet.position.z) / EVERY))]) : heightAt(jet.position.x, jet.position.z) < 0 ? 'Hit the water' : 'Hit the ground';
    lastHit = hit;
    broken();
  } else if (play.on && jet.crashed) {
    // The run is over: the sum, with the crash again behind it.
    if ((respawnIn -= dt) <= 0) { play.finish(); play.hud.panel('over'); for (const w of wingmen.all) w.model.visible = false; wingmen.trails.forEach(t => t.clear()); fight.reset(); if (!replay.start(camera)) respawnIn = 1e9; }
  } else if (jet.crashed && (respawnIn -= dt) <= 0) {
    jet.respawn(jet.position.z);
    terrain.update(jet.position, 9);
    updateCamera(0, true);
    $('msg').style.opacity = 0;
  }
  terrain.update(jet.position);
  landmarks.update(jet.position);
  landmarks.animate(dt, jet.position);
  wingmen.update(dt, jet);
  updateCamera(dt);
  if (play.on) {
    fight.update(dt, controls, camera);
    if (fight.shake > 0.01 && !jet.crashed) { const s = fight.shake * fight.shake; camera.rotateX((Math.random() - 0.5) * 0.035 * s); camera.rotateY((Math.random() - 0.5) * 0.035 * s); }
  }
  weather.update(dt, jet, camera);
  water.update(dt, jet);
  clouds.update(dt, jet);
  wreck.update(dt, jet);
  lighting.update(jet);
  sound.update({
    speed: (jet.speed - BRAKE) / (BOOST - BRAKE), throttle: controls.boost ? 1 : controls.brake ? 0.1 : 0.5,
    spray: water.wake.strength, turn: Math.min(1, Math.abs(jet.roll) * 0.6 + Math.abs(jet.pitch) * 0.6 + jet.stunts.strain),
    crashed: jet.crashed, overWater: heightAt(jet.position.x, jet.position.z) < 0,
  });
  if (play.on) { sound.setRain(weather.now.rain); sound.score(jet.crashed ? 0 : Math.min(1, 0.3 + fight.foes.length * 0.14 + play.combo * 0.04)); }
  $('spd').textContent = Math.round(jet.speed * 1.944);
  $('alt').textContent = Math.max(0, Math.round(jet.position.y * 3.281));
}

// While the crash is shown again, only the world around it moves.
function relive(dt) {
  const slow = replay.step(dt);
  terrain.update(replay.at); landmarks.update(replay.at); landmarks.animate(slow, replay.at);
  weather.update(slow, jet, camera); water.update(slow, jet); clouds.update(slow, { ...jet, position: replay.at, crashed: true }); lighting.update(jet);
}
updateCamera(0, true);
// Prepare the crash materials now, so the first crash does not stutter.
wreck.group.visible = wreck.puffs.points.visible = weather.rain.visible = weather.bolt.visible = true;
fight.warm(true);
renderer.setRenderTarget(frame);
renderer.compile(scene, camera);
renderer.setRenderTarget(null);
wreck.group.visible = wreck.puffs.points.visible = weather.rain.visible = weather.bolt.visible = false;
fight.warm(false);
landmarks.ready();
// The scene in linear light: sun test map, mirrored view, the scene itself, then the air in front.
function expose() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  camera.updateMatrixWorld();
  terrain.trees.update(camera.position, terrain.chunks);
  timed('Mountain shadow map', () => sunMask.update(renderer, jet.position));
  water.prepare(renderer, scene, camera);
  frame.setSize(size.x, size.y);
  film.setSize(size.x, size.y);
  renderer.setRenderTarget(frame);
  timed('Terrain', () => renderer.render(scene, camera));
  atmosphere.finish(renderer, frame, camera, film.lit);
}

function draw() {
  expose();
  film.play(renderer, scene, camera, frame.depthTexture);
}

// One video frame: the game takes a normal step, then the half of it the shutter is open for
// is drawn as several real sub-frames and averaged.
const SUBFRAMES = 8;
const pose = () => ({ at: jet.position.clone(), turn: jet.model.quaternion.clone(), eye: camera.position.clone(), gaze: camera.quaternion.clone(), fov: camera.fov, time: water.time });
function place(a, b, t) {
  jet.position.lerpVectors(a.at, b.at, t);
  jet.model.quaternion.slerpQuaternions(a.turn, b.turn, t);
  camera.position.lerpVectors(a.eye, b.eye, t);
  camera.quaternion.slerpQuaternions(a.gaze, b.gaze, t);
  camera.fov = a.fov + (b.fov - a.fov) * t;
  camera.updateProjectionMatrix();
  water.time = a.time + (b.time - a.time) * t;
  wreck.place(t);
  wingmen.place(t);
}
function filmFrame() {
  const before = pose();
  step(1 / FPS);
  if (play.on && !replay.on) { play.update(1 / FPS, 1 / FPS); play.hud.update(1 / FPS, camera); }
  const after = pose(), turn = jet.model.rotation.clone(), cut = before.eye.distanceTo(after.eye) > 40;
  for (let i = 0; i < SUBFRAMES; i++) {
    place(cut ? after : before, after, 0.5 + (i + 0.5) / SUBFRAMES / 2);
    expose();
    film.expose(renderer, i, SUBFRAMES);
  }
  film.finish(renderer, film.sum);
  // Put everything back exactly, so recording never changes the flight.
  jet.position.copy(after.at); jet.model.rotation.copy(turn);
  camera.position.copy(after.eye); camera.quaternion.copy(after.gaze); camera.fov = after.fov;
  camera.updateProjectionMatrix();
  water.time = after.time;
  wreck.place(1);
  wingmen.place(1);
}

const recorder = new Recorder(renderer.domElement);
let noteTimer;
function note(text, seconds = 0) {
  $('rec').textContent = text;
  clearTimeout(noteTimer);
  if (seconds) noteTimer = setTimeout(() => { $('rec').textContent = ''; }, seconds * 1000);
}
async function toggleRecording() {
  if (!recorder.active) {
    if (!await recorder.start()) note('This browser cannot record video', 5);
    return;
  }
  note('Saving video');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await recorder.stop());
  link.download = 'jet-valley.mp4';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  note('Video saved to your downloads', 5);
}
if (!ONLINE) addEventListener('keydown', e => { if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey && !touch) toggleRecording(); });

// Frame time list, shown with #perf at the end of the address.
const showPerf = location.hash === '#perf';
let report = null;
function showList(ms) {
  if (!report) {
    const exact = perf.start(renderer);
    report = { box: document.createElement('pre'), exact, times: [] };
    report.box.className = 'hud';
    report.box.style.cssText = 'right:24px;top:44px;margin:0;font-size:13px;line-height:1.5;text-align:right';
    document.body.append(report.box);
  }
  perf.frame();
  perf.collect();
  if (report.times.push(ms) < 60) return;
  const typical = report.times.sort((a, b) => a - b)[30], list = perf.list(), total = list.reduce((n, [, v]) => n + v, 0);
  const size = renderer.getDrawingBufferSize(new THREE.Vector2()), row = (name, v) => `${name}  ${v.toFixed(2).padStart(6)} ms`;
  report.box.textContent = [`${(1000 / typical).toFixed(0)} fps at ${size.x} x ${size.y}`, row(report.exact ? 'Graphics total' : 'Total, rough (no graphics timer here)', total), '', ...list.map(([n, v]) => row(n, v))].join('\n');
  report.times.length = 0;
  perf.reset();
}

// Six bars: full sharpness, or fewer when Pace has lowered it to stay smooth.
const showQuality = ratio => [...$('bars').children].forEach((bar, i) => bar.classList.toggle('on', i < Math.round(6 * ratio / fullRatio)));
showQuality(fullRatio);
const pace = new Pace(fullRatio, ratio => { renderer.setPixelRatio(ratio); showQuality(ratio); });
let last = performance.now();
renderer.setAnimationLoop(now => {
  if (recorder.active) {
    last = now;
    if (recorder.resized) toggleRecording();
    else if (!recorder.busy) {
      if (!paused) filmFrame();
      recorder.add();
      note(`Recording ${(recorder.frames / FPS).toFixed(1)} s, R to stop`);
    }
    return;
  }
  const late = now - last, dt = Math.min(0.05, Math.max(0, late / 1000));
  last = now;
  if (!paused) {
    const pace = play.on && play.slow > 0 ? 0.35 : 1; // a moment of slow motion after a dodge or a big kill
    step(dt * pace);
    if (play.on && !replay.on) { play.update(dt * pace, dt); play.hud.update(dt, camera); }
    film.develop.uniforms.hurt.value = play.on && !jet.crashed ? Math.max(play.hud.hurt, fight.shield < jet.tune.shield * 0.3 ? 0.35 : 0) : 0;
  }
  if (showPerf) watchScene();
  draw();
  if (showPerf) showList(late);
  else pace.frame(late);
});

// Splits the main view by what is being drawn, and the shadow map from both.
function watchScene() {
  const inMain = name => () => { if (renderer.getRenderTarget() === frame) switchTo(name); };
  const wrap = (o, name) => { const old = o.onBeforeRender, mark = inMain(name); o.onBeforeRender = (...a) => { mark(); old.apply(o, a); }; };
  scene.traverse(o => {
    if (o.watched || !(o.isMesh || o.isPoints)) return;
    o.watched = true;
    wrap(o, o.name || (o === dome ? 'Sky' : o === water.mesh ? 'Water surface' : o.isPoints ? 'Spray' : o.isInstancedMesh ? 'Trees' : o.material === terrain.mat ? 'Terrain' : 'Jet'));
  });
}
const shadows = renderer.shadowMap.render;
renderer.shadowMap.render = (...a) => timed('Sun shadows', () => shadows.apply(renderer.shadowMap, a));

window.game = { perf, watchScene, scene, camera, renderer, jet, terrain, input, lighting, water, clouds, sunMask, film, sound, wreck, landmarks, wingmen, weather, fight, play, replay, again, pause, JETS, recorder, step, draw, filmFrame }; // for the console and tests
