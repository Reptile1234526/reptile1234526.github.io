// Ties it together: loads Avi's mini F-35A, builds its hinges, runs the flight model at 120 steps a second,
// and draws the jet, the world, the cameras and the heads-up display.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWorld } from './world.js';
import { Jet } from './flight.js';
import { Rig } from './rig.js';
import { Input } from './input.js';
import { isTouch, buildTouch, Tilt } from './touch.js';
import { MouseAim } from './mouseaim.js';
import { makeTex } from './tex.js';
import { Bandits } from './bandits.js';
import { Combat } from './combat.js';
import { Hud } from './hud.js';
import { EngineSound } from './audio.js';
import { Tanker } from './tanker.js';
import { Cables } from './cable.js';

const $ = (id) => document.getElementById(id);
const status = (t) => { const el = $('loadText'); if (el) el.textContent = t; };

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, logarithmicDepthBuffer: true });
const TOUCH = isTouch();
// phones: fewer pixels and a smaller shadow map so it runs smoothly
renderer.setPixelRatio(Math.min(TOUCH ? 1.5 : 2, devicePixelRatio || 1));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 60000);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const world = buildWorld(scene);
if (TOUCH) world.sun.shadow.mapSize.set(1024, 1024);
// soft reflections so the metal and glass parts read well
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

const jet = new Jet();
const CG = new THREE.Vector3(0, 0, -1.45); // centre of gravity, a little ahead of the main wheels
jet.cg.copy(CG);
// tyre bottoms from the model (real size, metres): mains at x ±2.17, z -2.19; nose at z 3.84; all at y -1.984
jet.setGear({ nose: new THREE.Vector3(0, -1.984, 3.84), left: new THREE.Vector3(2.17, -1.984, -2.19), right: new THREE.Vector3(-2.17, -1.984, -2.19) });
const hp = (x, y, z, belly, tail) => Object.assign(new THREE.Vector3(x, y, z), { belly, tail });
jet.setHardPoints([hp(0, -0.2, 7.8), hp(5.3, 0.07, -2.73), hp(-5.3, 0.07, -2.73), hp(0, -0.7, -5.65, false, true), hp(3.4, -0.06, -7.8, false, true), hp(-3.4, -0.06, -7.8, false, true), hp(0, -1.23, -3.56, true), hp(0, -0.9, 3.0, true)]);
jet.reset();

const jetRoot = new THREE.Group(); scene.add(jetRoot);
let rig = null, table = null, head = null;
const tanker = new Tanker(scene);
const cables = new Cables(scene);
const bandits = new Bandits(scene);
const combat = new Combat(scene, bandits);
let recLocal = new THREE.Vector3(0, 1.0, 2.5), hookTipLocal = null; // refuel spot (jet axes) and the hook shoe (hook's own axes)
const GLOW = { day: 1, sunset: 1.7, night: 3 };

// exhaust flame: a soft glowing cone behind the nozzle
function flameTex() {
  // bright white at the nozzle, through orange, fading out at the tail
  const stops = [[0, [255, 255, 255], 1], [0.15, [255, 200, 120], 0.95], [0.5, [255, 110, 40], 0.5], [1, [120, 60, 200], 0]];
  const at = (t) => { let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++; const [t0, c0, a0] = stops[i], [t1, c1, a1] = stops[i + 1]; const f = (t - t0) / (t1 - t0); return [c0.map((c, k) => Math.round(c + (c1[k] - c) * f)), a0 + (a1 - a0) * f]; };
  // bright end at v = 0, as the canvas version had it
  return makeTex(16, 128, (u, v) => at(v)[1], (u, v) => at(v)[0]);
}
const flameMat = new THREE.MeshBasicMaterial({ map: flameTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const flameGeo = new THREE.ConeGeometry(0.5, 1, 24, 1, true); flameGeo.translate(0, 0.5, 0); flameGeo.rotateX(-Math.PI / 2); // wide end at the nozzle, tip toward the tail (-Z)
const flame = new THREE.Mesh(flameGeo, flameMat); flame.position.set(0, -0.06, -5.8); flame.renderOrder = 5; flame.visible = false;
jetRoot.add(flame);

async function loadJet() {
  status('Loading your mini F-35A…');
  const [gltf, tbl] = await Promise.all([
    new Promise((res, rej) => {
      const loader = new GLTFLoader();
      loader.load('f35a.glb', res, (e) => { if (e.total) status(`Loading your mini F-35A… ${Math.round(e.loaded / e.total * 100)}%`); }, rej);
    }),
    fetch('f35a.joints.json').then((r) => r.json()),
  ]);
  status('Smoothing the surfaces…');
  await new Promise((r) => setTimeout(r, 20));
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry = toCreasedNormals(o.geometry, THREE.MathUtils.degToRad(35));
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material; if (m) { m.envMapIntensity = 0.35; if (m.transparent) { m.depthWrite = false; o.castShadow = false; } }
  });
  table = tbl;
  status('Building the hinges…');
  rig = new Rig(gltf.scene, table);
  jetRoot.add(gltf.scene);
  head = rig.joints.head_turn?.pivot;
  // the boom's target: middle of the refuel slipway behind the cockpit, in the jet's own axes
  gltf.scene.updateMatrixWorld(true);
  if (rig.nodes.refuel_slipway) recLocal = new THREE.Box3().setFromObject(rig.nodes.refuel_slipway).getCenter(new THREE.Vector3());
  recLocal.y += 0.1;
  // the hook's shoe: its point farthest from the hinge
  const hook = rig.nodes.tail_hook, hj = rig.joints.hook;
  if (hook && hj) {
    const pivotW = hj.pivot.getWorldPosition(new THREE.Vector3()), p = hook.geometry.attributes.position, v = new THREE.Vector3();
    let best = -1;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(hook.matrixWorld); const d = v.distanceTo(pivotW); if (d > best) { best = d; hookTipLocal = hook.worldToLocal(v.clone()); } }
  }
  resetRig(false);
  const n = Object.keys(rig.joints).length;
  console.log(`Rig: ${n} joints, missing parts:`, rig.missing);
  $('partsInfo').textContent = `${n} hinges${rig.missing.length ? `, ${rig.missing.length} parts not found` : ''}`;
}

function resetRig(inAir) {
  if (!rig) return;
  for (const id in rig.joints) { const d = rig.joints[id].def; rig.values[id] = d.type === 'spin' ? 0 : (d.rest ?? 0); }
  Object.assign(rig.state, { gear: inAir ? 'up' : 'down', ladder: 'in', hook: 'up', canopy: false, refuel: false, belly: false, shoulder: false, visor: false, navLights: inAir, landingLight: false, formationLights: false });
  if (inAir) { rig.set('gear', 121.57); rig.set('gear_doors', 0); rig.set('shorten_left', 4.64); }
  rig.hookMax = 61.5;
  rig.apply();
}

// ---------- controls ----------
let camMode = 'chase', menuOpen = false, paused = false, started = false, msg = '', msgUntil = 0;
const auto = { on: false, target: 0, trim: 0 }; // speed match (autothrottle)
const AUTO_KP = 0.08, AUTO_KI = 0.01; // tuned in test flights behind the tanker
const say = (t, ms = 2600) => { msg = t; msgUntil = performance.now() + ms; };
const sound = new EngineSound();
const input = new Input($('view'), (a) => act(a));
if (TOUCH) buildTouch(input, (a) => act(a));
// computer: mouse aim is on to start with; 8 turns it off and on
const maim = TOUCH ? null : new MouseAim($('view'), (t, ms) => say(t, ms));
const tilt = TOUCH ? new Tilt(input.touch, (t, ms) => say(t, ms)) : null;

function act(a) {
  if (!started && a !== 'pause') return;
  switch (a) {
    case 'start': if (jet.engine.running) { say('The engine is already running'); } else { jet.startEngine(); say('Starting the engine'); } break;
    case 'parking': jet.parkingBrake = !jet.parkingBrake; say(jet.parkingBrake ? 'Parking brake on' : 'Parking brake off'); break;
    case 'flaps': jet.flapsTarget = jet.flapsTarget > 0 ? 0 : 1; say(jet.flapsTarget ? 'Flaps down' : 'Flaps up'); break;
    case 'airbrake': jet.airbrakeOn = !jet.airbrakeOn; say(jet.airbrakeOn ? 'Airbrake out' : 'Airbrake in'); break;
    case 'reset': jet.reset(true); input.c.throttle = 0; resetRig(false); cables.reset(jet); say('Back on the runway'); break;
    case 'air': jet.reset(false); input.c.throttle = 0.6; resetRig(true); cables.reset(jet); say('Flying at 2,000 feet'); break;
    case 'autoThrottle': setAuto(!auto.on); break;
    case 'time': setTime({ day: 'sunset', sunset: 'night', night: 'day' }[world.time]); break;
    case 'tday': setTime('day'); break; case 'tsunset': setTime('sunset'); break; case 'tnight': setTime('night'); break;
    case 'refuelMission':
      jet.reset(false); resetRig(true); cables.reset(jet); tanker.startBehind(jet, CG); input.c.throttle = 0.3; jet.engine.rpm = 0.2 + 0.8 * 0.3; setAuto(true);
      say('Behind the tanker. Speed match is on, so just steer. Press U to open the refuel door'); msgUntil = performance.now() + 6000; break;
    case 'cableMission':
      jet.reset(false); resetRig(false); cables.reset(jet);
      jet.pos.set(0, 270, -6500); jet.vel.set(0, -3.9, 75); jet.prevVhat.copy(jet.vel).normalize(); jet.gearPos = 1; jet.flaps = 1; jet.flapsTarget = 1; jet.engine.rpm = 0.45; input.c.throttle = 0.3;
      say('On final for runway 36. Press H to lower the hook, then land before the yellow markers'); msgUntil = performance.now() + 6000; break;
    case 'dogfightMission':
      jet.reset(false); resetRig(true); cables.reset(jet); input.c.throttle = 0.8; jet.engine.rpm = 0.85; setAuto(false);
      combat.start(jet); document.body.classList.add('fight');
      say(TOUCH ? 'Dogfight! Hold FIRE for the gun, tap MSL for a missile once the box says LOCK' : 'Dogfight! Left mouse fires the gun, right click fires a missile once the box says LOCK'); msgUntil = performance.now() + 6000; break;
    case 'interceptMission':
      jet.reset(false); resetRig(true); cables.reset(jet); input.c.throttle = 0.75; jet.engine.rpm = 0.8; setAuto(false);
      bandits.start(jet, 3);
      say('Three bandits ahead. Get behind each one and keep it in front of your nose for 3 seconds to tag it'); msgUntil = performance.now() + 6000; break;
    case 'cam1': camMode = 'chase'; break; case 'cam2': camMode = 'cockpit'; break; case 'cam3': camMode = 'orbit'; break; case 'cam4': camMode = 'tower'; break;
    case 'pause': togglePause(); break;
    case 'menu': setMenu(!menuOpen); break;
    case 'tilt': tilt?.toggle(); break;
    case 'tiltLevel': tilt?.level(); break;
    case 'mouseAim': if (maim) { maim.set(!maim.on, jet); input.mouseAim = maim.on; say(maim.on ? 'Mouse aim on: point where you want to fly. Click the view to lock the mouse' : 'Mouse aim off: fly with the keys'); } break;
    case 'invertPitch': if (input.touch) { input.touch.setInvert(!input.touch.invert); say(input.touch.invert ? 'Pitch inverted: drag up to lift the nose' : 'Pitch normal: drag down to lift the nose'); } break;
    case 'camCycle': camMode = { chase: 'cockpit', cockpit: 'orbit', orbit: 'tower', tower: 'chase' }[camMode]; say({ chase: 'Chase camera', cockpit: 'Cockpit camera', orbit: 'Orbit camera (drag to look)', tower: 'Tower camera' }[camMode]); break;
    default: if (rig) { const r = rig.toggle(a, jet); if (r) say(r); }
  }
  updateButtons();
  if (maim && ['reset', 'air', 'refuelMission', 'cableMission', 'interceptMission', 'dogfightMission'].includes(a)) maim.reset(jet);
  if (['reset', 'air', 'refuelMission', 'cableMission', 'interceptMission'].includes(a)) { combat.stop(); document.body.classList.remove('fight'); if (a !== 'interceptMission') bandits.clear(); }
}

function setAuto(on) {
  auto.on = on; auto.trim = input.c.throttle; if (!on) jet.airbrakeOn = false; auto.target = jet.ias; input.manualThrottle = false;
  say(on ? (tanker.near ? 'Speed match on: matching the tanker' : `Speed match on: holding ${Math.round(jet.ias * 1.944)} knots`) : 'Speed match off');
}

// speed match: works the throttle to hold a speed, or to close gently on the tanker's refuel spot
function autoThrottle(dt) {
  if (!auto.on) return;
  if (input.manualThrottle || !jet.engine.running || jet.onGround) { auto.on = false; jet.airbrakeOn = false; say('Speed match off'); updateButtons(); return; }
  let err;
  if (tanker.near) {
    const f = tanker.guide.fwd;
    const want = Math.abs(f) < 0.5 ? 0 : Math.sign(f) * THREE.MathUtils.clamp(Math.abs(f) * 0.06, 0.5, f > 0 ? 3 : 2); // close steadily, slow to a stop at the spot
    err = want - tanker.closure;
    jet.airbrakeOn = err < -1.5; // overshooting: crack the airbrake
  } else err = auto.target - jet.ias;
  auto.trim = THREE.MathUtils.clamp(auto.trim + err * AUTO_KI * dt, 0.05, 0.9);
  input.c.throttle = THREE.MathUtils.clamp(auto.trim + err * AUTO_KP, 0, 0.9);
}

function setTime(name) { world.setTime(name); renderer.toneMappingExposure = world.exposure; if (rig) rig.glowScale = GLOW[name]; say({ day: 'Daytime', sunset: 'Sunset', night: 'Night' }[name]); }

// touch screens: the side panel opens as a menu, and the jet waits while it's open
function setMenu(on) { menuOpen = on; document.body.classList.toggle('menu', on); const b = document.querySelector('.tq[data-a="menu"]'); if (b) b.textContent = on ? 'Close' : 'Menu'; }
function togglePause(force) { paused = force ?? !paused; $('help').hidden = !paused; if (!paused) $('view').focus(); }

// on-screen buttons
const BUTTONS = [
  ['start', 'Start engine', 'I'], ['parking', 'Parking brake', 'P'], ['gear', 'Gear', 'G'], ['flaps', 'Flaps', 'F'], ['airbrake', 'Airbrake', 'V'],
  ['canopy', 'Canopy', 'C'], ['ladder', 'Ladder', 'K'], ['hook', 'Hook', 'H'], ['nav', 'Position lights', 'L'], ['formation', 'Formation lights', 'O'],
  ['landing', 'Landing light', 'N'], ['refuel', 'Refuel door', 'U'], ['belly', 'Belly doors', 'J'], ['shoulder', 'Shoulder door', 'Y'], ['visor', 'Visor', 'M'],
];
if (TOUCH) BUTTONS.unshift(['invertPitch', 'Invert pitch', '']);
else BUTTONS.unshift(['mouseAim', 'Mouse aim', '8']);
$('buttons').innerHTML = BUTTONS.map(([a, t, k]) => `<button data-a="${a}"><span>${t}</span><kbd>${k}</kbd></button>`).join('');
$('times').innerHTML = [['tday', 'Day'], ['tsunset', 'Sunset'], ['tnight', 'Night']].map(([a, t]) => `<button data-a="${a}">${t}</button>`).join('');
$('missions').innerHTML = [['refuelMission', 'Refuel from tanker', '5'], ['autoThrottle', 'Speed match', '7'], ['cableMission', 'Cable-catch landing', '6'], ['interceptMission', 'Intercept bandits', '9'], ['dogfightMission', 'Dogfight game', '0'], ['reset', 'Runway start', 'R'], ['air', 'Air start', 'T']].map(([a, t, k]) => `<button data-a="${a}"><span>${t}</span><kbd>${k}</kbd></button>`).join('');
$('cams').innerHTML = [['cam1', 'Chase'], ['cam2', 'Cockpit'], ['cam3', 'Orbit'], ['cam4', 'Tower']].map(([a, t], i) => `<button data-a="${a}">${t}<kbd>${i + 1}</kbd></button>`).join('');
document.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) { act(b.dataset.a); b.blur(); if (menuOpen && b.closest('#missions,#cams,#times') && b.dataset.a !== 'autoThrottle') setMenu(false); } });
function updateButtons() {
  const s = rig?.state || {};
  const on = { start: jet.engine.running, parking: jet.parkingBrake, gear: s.gear === 'down' || s.gear === 'lowering', flaps: jet.flapsTarget > 0, airbrake: jet.airbrakeOn,
    canopy: s.canopy, ladder: s.ladder === 'out' || s.ladder === 'extending', hook: s.hook === 'down' || s.hook === 'lowering', nav: s.navLights, formation: s.formationLights,
    landing: s.landingLight, refuel: s.refuel, belly: s.belly, shoulder: s.shoulder, visor: s.visor,
    autoThrottle: auto.on, mouseAim: !!maim?.on, invertPitch: !!input.touch?.invert, tday: world.time === 'day', tsunset: world.time === 'sunset', tnight: world.time === 'night',
    cam1: camMode === 'chase', cam2: camMode === 'cockpit', cam3: camMode === 'orbit', cam4: camMode === 'tower' };
  document.querySelectorAll('button[data-a]').forEach((b) => b.classList.toggle('on', !!on[b.dataset.a]));
}
$('go').addEventListener('click', () => { started = true; $('intro').hidden = true; input.touch?.showGuide(); if (maim && !maim.on) { maim.set(true, jet); input.mouseAim = true; } sound.start(); togglePause(false); updateButtons(); });
$('resume').addEventListener('click', () => togglePause(false));
$('muteBtn').addEventListener('click', () => { sound.muted = !sound.muted; $('muteBtn').textContent = sound.muted ? 'Sound off' : 'Sound on'; $('muteBtn').blur(); });

// ---------- cameras ----------
const chasePos = new THREE.Vector3(0, 8, -1470), tmp = new THREE.Vector3();
function placeCamera(dt) {
  const { fwd, up } = jet.axes();
  const origin = jet.pos.clone().sub(CG.clone().applyQuaternion(jet.quat));
  const centre = origin.clone().add(new THREE.Vector3(0, 0.3, -1).applyQuaternion(jet.quat));
  if (head) head.visible = camMode !== 'cockpit';
  if (camMode === 'cockpit') {
    const eye = new THREE.Vector3(0, 0.9, 4.62).applyQuaternion(jet.quat).add(origin);
    camera.position.copy(eye);
    if (maim?.on) { camera.up.copy(up); camera.lookAt(eye.clone().add(maim.view)); }
    else {
      const q = jet.quat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(input.look.y * 0.7, Math.PI + input.look.x * 1.7, 0, 'YXZ')));
      camera.quaternion.copy(q);
    }
    camera.fov = 72; camera.near = 0.02;
  } else if (camMode === 'chase' && maim?.on) {
    // mouse aim: the camera sits behind the jet along the aim line and looks where you're aiming
    const v = maim.view;
    const want = centre.clone().addScaledVector(v, -24).add(new THREE.Vector3(0, 5, 0));
    chasePos.lerp(want, 1 - Math.exp(-dt * 12));
    if (chasePos.y < 1) chasePos.y = 1;
    camera.position.copy(chasePos); camera.up.set(0, 1, 0); camera.lookAt(centre.clone().addScaledVector(v, 40).add(new THREE.Vector3(0, 2, 0))); camera.fov = 60; camera.near = 0.1;
  } else if (camMode === 'chase') {
    const flat = fwd.clone(); flat.y *= 0.6; flat.normalize();
    const want = centre.clone().addScaledVector(flat, -24).add(new THREE.Vector3(0, 6, 0)).addScaledVector(up, 1.5);
    chasePos.lerp(want, 1 - Math.exp(-dt * 6));
    if (chasePos.y < 1) chasePos.y = 1;
    camera.position.copy(chasePos); camera.up.set(0, 1, 0); camera.lookAt(centre.clone().addScaledVector(fwd, 6)); camera.fov = 60; camera.near = 0.1;
  } else if (camMode === 'orbit') {
    const o = input.orbit;
    tmp.set(Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist);
    camera.position.copy(centre).add(tmp); if (camera.position.y < 0.5) camera.position.y = 0.5;
    camera.up.set(0, 1, 0); camera.lookAt(centre); camera.fov = 55; camera.near = 0.1;
  } else {
    camera.position.set(-300, 34, 330); camera.up.set(0, 1, 0); camera.lookAt(centre);
    const dist = camera.position.distanceTo(centre); camera.fov = THREE.MathUtils.clamp(2 * Math.atan(30 / dist) * 180 / Math.PI, 2, 60); camera.near = 1;
  }
  camera.updateProjectionMatrix();
  // keep the sun's shadow box on the jet
  world.sun.position.copy(origin).addScaledVector(world.sunDir, 150); world.sun.target.position.copy(origin);
}

// ---------- main loop ----------
const hud = new Hud($('hud'));
hud.touch = TOUCH;
let last = performance.now(), acc = 0; const STEP = 1 / 120;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!started || paused || menuOpen) dt = 0;
  input.update(dt);
  if (dt > 0) autoThrottle(dt);
  const c = input.c;
  // tilt steering: roll the jet until its bank matches the phone's
  const tt = input.touch;
  if (tt?.tilt && !tt.stick) {
    if (jet.onGround) c.roll = 0;
    else { const bank = jet.euler().bank; c.roll = THREE.MathUtils.clamp((tt.tilt.bank - bank) * 1.8, -1, 1); }
  }
  hud.tilt = tt?.tilt && !tt.stick ? tt.tilt.bank : null;
  if (maim?.on && dt > 0) {
    maim.update(dt);
    const k = (...codes) => codes.some((x) => input.down.has(x));
    maim.fly(jet, c, { pitch: k('KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'), roll: k('KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'), yaw: k('KeyQ', 'KeyE') });
  }
  acc += dt;
  let n = 0;
  while (acc >= STEP && n++ < 12) { jet.step(STEP, c); acc -= STEP; }
  if (rig) rig.update(dt, jet, c, camMode === 'cockpit' ? input.look : { x: 0, y: 0 });
  const origin = jet.pos.clone().sub(CG.clone().applyQuaternion(jet.quat));
  jetRoot.position.copy(origin); jetRoot.quaternion.copy(jet.quat);
  jetRoot.updateMatrixWorld(true);
  let event = '';
  if (rig) {
    const doorOpen = rig.get('refuel_doors') > 140;
    event = tanker.update(dt, jet, jetRoot.localToWorld(recLocal.clone()), doorOpen, GLOW[world.time]) || '';
    // connected: hold the jet at the tanker's speed under the boom
    if (tanker.state === 'contact' && !jet.extForceFn) jet.extForceFn = tanker.holdForceFn(recLocal, CG);
    else if (tanker.state !== 'contact' && jet.extForceFn?.isTanker) jet.extForceFn = null;
    if (hookTipLocal) {
      const hookOut = rig.state.hook === 'down' || rig.state.hook === 'lowering';
      let tip = rig.nodes.tail_hook.localToWorld(hookTipLocal.clone());
      // let the hook ride up when it meets the runway
      if (hookOut && tip.y < 0.03) { rig.hookMax = Math.max(20, rig.get('hook') - THREE.MathUtils.radToDeg(Math.asin(Math.min(1, (0.03 - tip.y) / 1.3)))); rig.set('hook', rig.hookMax); rig.apply(); jetRoot.updateMatrixWorld(true); tip = rig.nodes.tail_hook.localToWorld(hookTipLocal.clone()); }
      else if (tip.y > 0.15) rig.hookMax = Math.min(61.5, (rig.hookMax ?? 61.5) + 30 * dt);
      event = cables.update(dt, jet, tip, hookOut && rig.get('hook') > 30) || event;
    }
  }
  event = bandits.update(dt, jet) || event;
  const fight = combat.update(dt, jet, { gun: !!(input.fire || input.down.has('ControlLeft') || input.down.has('ControlRight') || input.touch?.fire), missile: !!input.missileQ });
  input.missileQ = false;
  event = fight || event;
  if (event) say(event, 4000);
  // flame: short and blue at high dry power, long and orange in afterburner
  const e = jet.engine, dry = Math.max(0, (e.rpm - 0.75) / 0.25);
  flame.visible = e.running && (e.ab || dry > 0.05);
  if (flame.visible) { const len = e.ab ? 4 + Math.random() * 0.6 : 1.2 * dry; flame.scale.set(e.ab ? 1 : 0.8, e.ab ? 1 : 0.8, len); flameMat.opacity = e.ab ? 0.95 : 0.35 * dry; }
  placeCamera(dt || 1 / 60);
  sound.update(e.rpm, e.ab, sound.muted || paused || !started, camMode === 'cockpit');
  hud.throttle = c.throttle; hud.auto = auto.on;
  hud.targets = bandits.marks();
  hud.combat = combat.active ? { score: combat.score, wave: combat.wave, hp: combat.hp, ammo: combat.ammo, msl: combat.msl, lock: combat.lock, pipper: combat.pipper(jet), hurt: combat.hurt } : null;
  hud.marks = maim?.on ? { aim: jet.pos.clone().addScaledVector(maim.aim, 3000), nose: jet.pos.clone().addScaledVector(jet.axes().fwd, 3000), ground: maim.ground } : null;
  if (input.touch) {
    const t = input.touch, e = jet.engine;
    t.showThrottle(c.throttle); t.onGround = jet.onGround;
    t.setHint(!e.running && !(e.starting > 0) ? 'start' : jet.onGround && jet.parkingBrake && e.running ? 'parking'
      : !jet.onGround && jet.pos.y > 120 && jet.gearPos > 0.99 && jet.ias > 90 ? 'gear' : null);
  }
  let m = performance.now() < msgUntil ? msg : '';
  if (!m && started && !jet.crashed) m = bandits.guide(jet) || tanker.guideText();
  if (jet.tailStrike && jet.time - jet.tailStrike < 2) m = 'Tail strike! Lower the nose a little';
  if (started && !m && !jet.engine.running && jet.engine.starting <= 0 && !jet.crashed) m = TOUCH ? 'Tap Engine to start it' : 'Press I to start the engine';
  else if (started && !m && jet.engine.running && jet.parkingBrake && jet.onGround) m = 'Press P to let off the parking brake, then hold Shift for throttle';
  hud.draw(jet, camera, camMode, m);
  $('crash').hidden = !jet.crashed; if (jet.crashed) $('crashWhy').textContent = jet.crashReason;
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

loadJet().then(() => { $('loading').hidden = true; $('go').disabled = false; $('go').textContent = 'Fly'; updateButtons(); })
  .catch((err) => { console.error(err); status('The model could not load: ' + err.message); });
