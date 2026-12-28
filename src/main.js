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
const input = new Input(renderer.domElement, $('boost'), $('tricks'));
terrain.update(jet.position, Infinity);
landmarks.update(jet.position, Infinity);

document.documentElement.classList.toggle('touch', touch);
$('help').innerHTML = touch ? 'Drag to steer<br>Buttons do the tricks'
  : `${ONLINE ? 'Click once to start<br>' : ''}W / S: climb, dive<br>A / D: turn<br>Shift: boost<br>Space: brake<br><br>Q / E: barrel roll<br>F: loop<br>G: turn back over the top<br>X: cobra<br>V: fly upside down (hold)<br>C: fly on your side (hold)${ONLINE ? '' : '<br><br>R: record video'}`; // ONLINE is set by build.mjs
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

let respawnIn = 0;
const before = new THREE.Vector3();
function step(dt) {
  const wasCrashed = jet.crashed;
  const controls = input.read();
  before.copy(jet.position);
  jet.update(dt, controls);
  const hit = wasCrashed || jet.crashed ? null : landmarks.hit(before, jet);
  if (hit) { jet.position.copy(hit.position); jet.crash(); }
  if (jet.crashed && !wasCrashed) {
    wreck.start(jet, hit, landmarks);
    respawnIn = 1.6;
    $('msg').textContent = 'Crashed';
    $('msg').style.opacity = 1;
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
  water.update(dt, jet);
  clouds.update(dt, jet);
  wreck.update(dt, jet);
  lighting.update(jet);
  sound.update({
    speed: (jet.speed - BRAKE) / (BOOST - BRAKE), throttle: controls.boost ? 1 : controls.brake ? 0.1 : 0.5,
    spray: water.wake.strength, turn: Math.min(1, Math.abs(jet.roll) * 0.6 + Math.abs(jet.pitch) * 0.6 + jet.stunts.strain),
    crashed: jet.crashed, overWater: heightAt(jet.position.x, jet.position.z) < 0,
  });
  $('spd').textContent = Math.round(jet.speed * 1.944);
  $('alt').textContent = Math.max(0, Math.round(jet.position.y * 3.281));
}

updateCamera(0, true);
// Prepare the crash materials now, so the first crash does not stutter.
wreck.group.visible = wreck.puffs.points.visible = true;
renderer.setRenderTarget(frame);
renderer.compile(scene, camera);
renderer.setRenderTarget(null);
wreck.group.visible = wreck.puffs.points.visible = false;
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
      filmFrame();
      recorder.add();
      note(`Recording ${(recorder.frames / FPS).toFixed(1)} s, R to stop`);
    }
    return;
  }
  const late = now - last, dt = Math.min(0.05, Math.max(0, late / 1000));
  last = now;
  step(dt);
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

window.game = { perf, watchScene, scene, camera, renderer, jet, terrain, input, lighting, water, clouds, sunMask, film, sound, wreck, landmarks, wingmen, recorder, step, draw, filmFrame }; // for the console and tests
