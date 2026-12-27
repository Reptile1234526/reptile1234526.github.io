// Builds the F-35A's hinges from f35a.joints.json and moves them every frame.
// The joint table is in model millimetres (Z up, nose -Y, pilot's left +X).
// The sim works in real-size metres with Y up and the nose toward +Z, so a model point (x, y, z) becomes (x, z, -y) * 0.072.
import * as THREE from 'three';

export const SCALE = 0.072; // metres of real jet per model millimetre (1:72)
export const toSim = (p) => new THREE.Vector3(p[0], p[2], -p[1]).multiplyScalar(SCALE);
export const axisToSim = (a) => new THREE.Vector3(a[0], a[2], -a[1]).normalize();

// Parts that the design fixes to a moving part but the guide's table leaves out.
const EXTRA_PARTS = {
  canopy_open: ['mirror_glass'],
  gear: ['brake_line_upper_left'],
  gear_right_turn: ['brake_line_upper_right'],
  shorten_left: ['brake_line_lower_left'],
  shorten_right: ['brake_line_lower_right'],
  gear_nose_turn: ['landing_light'],
};

const moveTo = (cur, target, maxStep) => cur + THREE.MathUtils.clamp(target - cur, -maxStep, maxStep);

export class Rig {
  constructor(root, table) {
    this.root = root; this.table = table;
    this.joints = {}; this.values = {}; this.missing = [];
    this.nodes = {};
    root.traverse((o) => { if (o.name && !this.nodes[o.name]) this.nodes[o.name] = o; });
    this.build();
    this.state = {
      gear: 'down', gearPhase: 0, ladder: 'in', hook: 'up', canopy: false, refuel: false, belly: false, shoulder: false,
      visor: false, navLights: false, landingLight: false, formationLights: false,
    };
    this.wheelAngle = { roll_left: 0, roll_right: 0, roll_nose: 0 };
    this.blink = 0;
    this.setupLights();
  }

  build() {
    const byId = {};
    for (const j of this.table.joints) byId[j.id] = j;
    // ladder slides 3-5 move along the same line as ladder_slide
    for (const j of this.table.joints) {
      if (typeof j.axis === 'string' && j.follows && byId[j.follows]) { j.axis = byId[j.follows].axis; j.pivot = byId[j.follows].pivot; }
    }
    this.root.updateMatrixWorld(true);
    const done = new Set(['airframe']);
    let left = this.table.joints.slice(), guard = 0;
    while (left.length && guard++ < 50) {
      left = left.filter((j) => {
        const parent = j.parent || 'airframe';
        if (!done.has(parent)) return true;
        const parentObj = parent === 'airframe' ? this.root : this.joints[parent].pivot;
        const pivot = new THREE.Object3D(); pivot.name = 'pivot_' + j.id;
        const at = j.pivot ? toSim(j.pivot) : new THREE.Vector3();
        pivot.position.copy(at); this.root.add(pivot); this.root.updateMatrixWorld(true);
        parentObj.attach(pivot);
        const base = pivot.position.clone();
        const parts = (j.parts || []).concat(EXTRA_PARTS[j.id] || []);
        for (const name of parts) {
          const node = this.nodes[name];
          if (node) { this.root.updateMatrixWorld(true); pivot.attach(node); } else this.missing.push(name);
        }
        this.joints[j.id] = { def: j, pivot, base, axis: axisToSim(j.axis || [1, 0, 0]) };
        this.values[j.id] = j.type === 'spin' ? 0 : (j.rest ?? 0);
        done.add(j.id);
        return false;
      });
    }
    if (left.length) console.warn('Joints with no parent found:', left.map((j) => j.id));
    if (this.missing.length) console.warn('Parts not found in the model:', this.missing);
  }

  // Set a driving joint, clamped to its range. Followers are worked out in apply().
  set(id, v) {
    const j = this.joints[id]; if (!j) return;
    const r = j.def.range; this.values[id] = r ? THREE.MathUtils.clamp(v, r[0], r[1]) : v;
  }
  ease(id, target, rate, dt) { if (this.joints[id]) this.set(id, moveTo(this.values[id], target, rate * dt)); }
  get(id) { return this.values[id] ?? 0; }

  apply() {
    for (const id in this.joints) {
      const { def, pivot, base, axis } = this.joints[id];
      let v = this.values[id];
      if (def.follows) { v = (def.ratio ?? 1) * this.valueOf(def.follows); this.values[id] = v; }
      const rest = def.type === 'spin' ? 0 : (def.rest ?? 0);
      if (def.type === 'prismatic') pivot.position.copy(base).addScaledVector(axis, (v - rest) * SCALE);
      else pivot.quaternion.setFromAxisAngle(axis, THREE.MathUtils.degToRad(v - rest));
    }
  }
  valueOf(id) { const j = this.joints[id]; if (!j) return 0; return j.def.follows ? (j.def.ratio ?? 1) * this.valueOf(j.def.follows) : this.values[id]; }

  // Glowing lenses for the lights, plus a real spotlight for the landing light.
  setupLights() {
    this.lightMats = {};
    const glow = (name, color) => {
      const n = this.nodes[name]; if (!n) return;
      const mats = [];
      n.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(color); o.material.emissiveIntensity = 0; mats.push(o.material); } });
      this.lightMats[name] = mats;
    };
    glow('light_red', '#ff2a1a'); glow('light_green', '#2bff6a'); glow('light_tail', '#ffffff'); glow('landing_light', '#ffffff'); glow('lights', '#c8ff3c');
    // soft glow sprites at each lens, so the lights show from a distance and at night
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    this.glows = {}; this.glowScale = 1;
    this.root.updateMatrixWorld(true);
    const sprite = (name, color, split) => {
      const n = this.nodes[name]; if (!n || !n.geometry) return;
      const pos = n.geometry.attributes.position, v = new THREE.Vector3(), groups = {};
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld);
        const k = split ? (v.x > 0 ? 'l' : 'r') : 'c';
        (groups[k] ||= { sum: new THREE.Vector3(), n: 0 }).sum.add(v); groups[k].n++;
      }
      const ws = new THREE.Vector3(); n.getWorldScale(ws);
      this.glows[name] = Object.values(groups).map(({ sum, n: count }) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        sp.position.copy(n.worldToLocal(sum.divideScalar(count))); sp.userData.inv = 1 / ws.x; sp.visible = false; sp.renderOrder = 6;
        n.add(sp); return sp;
      });
    };
    sprite('light_red', '#ff3a2a'); sprite('light_green', '#3bff7a'); sprite('light_tail', '#ffffff', true); sprite('landing_light', '#fff4d8');
    const lamp = this.nodes.landing_light || this.joints.gear_nose_turn?.pivot;
    if (lamp) {
      this.spot = new THREE.SpotLight('#fff6e0', 0, 900, 0.35, 0.5, 1.2);
      const box = new THREE.Box3().setFromObject(lamp); const c = box.getCenter(new THREE.Vector3());
      const parent = this.joints.gear_nose_turn?.pivot || this.root;
      this.spot.position.copy(parent.worldToLocal(c.clone()));
      const tgt = new THREE.Object3D(); tgt.position.copy(this.spot.position).add(new THREE.Vector3(0, -0.6, 10)); parent.add(tgt); this.spot.target = tgt;
      parent.add(this.spot);
    }
  }
  setGlow(name, on, strength = 3) {
    for (const m of this.lightMats[name] || []) m.emissiveIntensity = on ? strength : 0;
    for (const sp of this.glows?.[name] || []) { sp.visible = on; const size = (name === 'landing_light' ? 2.2 : 0.9) * this.glowScale; sp.scale.setScalar(size * sp.userData.inv); }
  }

  // Toggles from the keyboard or buttons. Returns a short message for the screen, or null.
  toggle(what, jet) {
    const s = this.state, stopped = jet.onGround && jet.vel.length() < 1;
    switch (what) {
      case 'gear':
        if (s.gear === 'down' || s.gear === 'lowering') { if (jet.onGround) return 'The gear can only come up in the air'; s.gear = 'raising'; jet.gearHandle = false; return 'Gear up'; }
        s.gear = 'lowering'; jet.gearHandle = true; return 'Gear down';
      case 'canopy': if (!stopped) return 'The canopy opens only when stopped on the ground'; s.canopy = !s.canopy; return s.canopy ? 'Canopy opening' : 'Canopy closing';
      case 'ladder': if (!stopped) return 'The ladder comes out only when stopped on the ground'; s.ladder = (s.ladder === 'in' || s.ladder === 'retracting') ? 'extending' : 'retracting'; return s.ladder === 'extending' ? 'Ladder out' : 'Ladder in';
      case 'hook': s.hook = (s.hook === 'up' || s.hook === 'raising') ? 'lowering' : 'raising'; return s.hook === 'lowering' ? 'Hook down' : 'Hook up';
      case 'refuel': s.refuel = !s.refuel; return s.refuel ? 'Refuel door open' : 'Refuel door shut';
      case 'belly': s.belly = !s.belly; return s.belly ? 'Belly doors open' : 'Belly doors shut';
      case 'shoulder': s.shoulder = !s.shoulder; return s.shoulder ? 'Shoulder door open' : 'Shoulder door shut';
      case 'visor': s.visor = !s.visor; return s.visor ? 'Visor up' : 'Visor down';
      case 'nav': s.navLights = !s.navLights; return s.navLights ? 'Position lights on' : 'Position lights off';
      case 'landing': s.landingLight = !s.landingLight; return s.landingLight ? 'Landing light on' : 'Landing light off';
      case 'formation': s.formationLights = !s.formationLights; return s.formationLights ? 'Formation lights on' : 'Formation lights off';
    }
    return null;
  }

  // Called every frame with the jet and the pilot's inputs.
  update(dt, jet, c, look) {
    const s = this.state;
    // stick, pedals, throttle in the cockpit
    this.ease('stick_roll', 8 * c.roll, 80, dt);
    this.ease('stick_pitch', -8 * c.pitch, 80, dt);
    this.ease('pedals', 6 * c.yaw, 60, dt); // positive = right pedal pushed (the joint's own note)
    this.ease('throttle_slide', 1 - c.throttle, 4, dt);

    // control surfaces follow what the flight controls are doing (60 deg/s)
    const flaps = jet.flaps, ab = jet.airbrake;
    const roll = c.roll * (jet.onGround && jet.ias < 20 ? 1 : 1), pitch = c.pitch, yaw = c.yaw;
    this.ease('flap_left', 20 * flaps + 25 * roll, 60, dt);
    this.ease('flap_right', 20 * flaps - 25 * roll, 60, dt);
    this.ease('tail_left', -25 * pitch + 8 * roll, 60, dt);
    this.ease('tail_right', -25 * pitch - 8 * roll, 60, dt);
    this.ease('rudders', -25 * yaw - 20 * ab, 60, dt);
    this.ease('rudder_right_turn', 25 * yaw - 20 * ab, 60, dt);
    this.ease('slats', 25 * flaps, 20, dt);

    // landing gear: doors open before the legs move down; legs fold before the doors shut
    const gearUp = 121.57, doorsOpen = 104.54;
    if (s.gear === 'raising') {
      this.ease('nose_steer', 0, 60, dt);
      this.ease('shorten_left', 4.64, 4.64 / 3, dt);
      if (this.get('gear') < gearUp) this.ease('gear', gearUp, gearUp / 3.5, dt);
      else { this.ease('gear_doors', 0, doorsOpen / 1.2, dt); if (this.get('gear_doors') <= 0) s.gear = 'up'; }
    } else if (s.gear === 'lowering') {
      if (this.get('gear_doors') < doorsOpen) this.ease('gear_doors', doorsOpen, doorsOpen / 1.2, dt);
      else { this.ease('gear', 0, gearUp / 3.5, dt); this.ease('shorten_left', -0.8, 5.44 / 3, dt); if (this.get('gear') <= 0) s.gear = 'down'; }
    }
    jet.gearPos = 1 - this.get('gear') / gearUp;
    if (s.gear === 'down') {
      // shock absorbers follow the springs in the flight model (model mm = metres / 0.072)
      const mainComp = Math.max(jet.wheels[1]?.compress || 0, jet.wheels[2]?.compress || 0);
      const noseComp = jet.wheels[0]?.compress || 0;
      const targetMain = jet.onGround ? Math.min(1.2, -0.8 + mainComp / SCALE * 0.9) : -0.8;
      const targetNose = jet.onGround && noseComp > 0 ? Math.min(0.7, -0.6 + noseComp / SCALE * 0.9) : -0.6;
      this.ease('shorten_left', targetMain, 6, dt);
      this.ease('nose_compress', targetNose, 4, dt);
      this.ease('nose_steer', jet.onGround ? jet.steer : 0, 60, dt);
      // wheels spin at ground speed / radius (forward is a positive turn about +X)
      const v = jet.vel.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(jet.quat));
      for (const id of ['roll_left', 'roll_right', 'roll_nose']) {
        const j = this.joints[id]; if (!j) continue;
        const rad = (j.def.radius || 5) * SCALE;
        const touching = id === 'roll_nose' ? (jet.wheels[0]?.compress > 0) : ((jet.wheels[1]?.compress || jet.wheels[2]?.compress) > 0);
        if (touching) this.values[id] += THREE.MathUtils.radToDeg(v / rad) * dt;
      }
    }

    // ladder: hatch, then swing, then slide (and the reverse)
    if (s.ladder === 'extending') {
      if (this.get('ladder_hatch') < 105) this.ease('ladder_hatch', 105, 105 / 1.2, dt);
      else if (this.get('ladder_swing') < 19.26) this.ease('ladder_swing', 19.26, 19.26 / 1, dt);
      else { this.ease('ladder_slide', 5.03, 5.03 / 1.2, dt); if (this.get('ladder_slide') >= 5.03) s.ladder = 'out'; }
    } else if (s.ladder === 'retracting') {
      if (this.get('ladder_slide') > 0) this.ease('ladder_slide', 0, 5.03 / 1.2, dt);
      else if (this.get('ladder_swing') > 0) this.ease('ladder_swing', 0, 19.26, dt);
      else { this.ease('ladder_hatch', 0, 105 / 1.2, dt); if (this.get('ladder_hatch') <= 0) s.ladder = 'in'; }
    }
    // hook: doors open before the hook drops
    const hookMax = Math.min(61.5, this.hookMax ?? 61.5); // the shoe rides on the runway rather than through it
    if (s.hook === 'lowering' || s.hook === 'down') { if (this.get('hook_doors') < 90) this.ease('hook_doors', 90, 90, dt); else { this.ease('hook', hookMax, 40, dt); if (this.get('hook') >= hookMax - 0.5) s.hook = 'down'; } }
    else if (s.hook === 'raising') { if (this.get('hook') > 0) this.ease('hook', 0, 40, dt); else { this.ease('hook_doors', 0, 90, dt); if (this.get('hook_doors') <= 0) s.hook = 'up'; } }

    this.ease('canopy_open', s.canopy ? 56 : 0, 56 / 4, dt);
    this.ease('refuel_doors', s.refuel ? 150 : 0, 150 / 2, dt);
    this.ease('belly_doors', s.belly ? 95 : 0, 95 / 2, dt);
    this.ease('shoulder_door_open', s.shoulder ? 100 : 0, 100 / 2, dt);
    this.ease('visor', s.visor ? 55 : 0, 110, dt);
    this.ease('head_turn', 60 * (look?.x || 0), 120, dt);
    this.ease('head_tilt', 10 * (look?.y || 0), 40, dt);

    // engine nozzle: idle about 3, full dry power -2, afterburner 6
    const e = jet.engine;
    let noz = 0;
    if (e.rpm > 0.02) { const dry = Math.max(0, (e.rpm - 0.2) / 0.8); noz = e.ab ? 6 : 3 - 5 * dry; if (e.rpm < 0.2) noz = 3 * e.rpm / 0.2; }
    this.ease('nozzle_open', noz, 6, dt);

    // gauges
    this.ease('speed_dial', 270 * Math.min(1, jet.ias / 400), 200, dt);
    const { bank } = jet.euler();
    this.ease('bank_dial', THREE.MathUtils.radToDeg(bank), 200, dt);
    this.ease('thrust_bar', 0.64 * Math.max(0, (e.rpm - 0.2) / 0.8) + (e.rpm > 0 && e.rpm < 0.2 ? 0.12 * e.rpm / 0.2 : 0), 1, dt);
    this.set('fuel_bar', 0.64 * jet.fuel / 8278);

    // lights
    this.blink = (this.blink + dt) % 1;
    const on = s.navLights && this.blink < 0.5;
    this.setGlow('light_red', on); this.setGlow('light_green', on); this.setGlow('light_tail', on);
    if (s.gear !== 'down' && s.gear !== 'lowering') s.landingLight = false;
    this.setGlow('landing_light', s.landingLight, 4);
    this.setGlow('lights', s.formationLights, 2);
    if (this.spot) this.spot.intensity = s.landingLight ? 60000 : 0;

    this.apply();
  }

  // For a quick look at any pose from the table
  pose(name) { const p = this.table.poses[name]; if (!p) return; for (const k in p) this.set(k, p[k]); this.apply(); }
}
