// A generic refueling tanker (my own simple design) flying a racetrack over the airfield,
// with a boom that reaches down to the jet's open refuel door and pumps fuel.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const R = 6000, L = 20000, ALT = 2200, SPEED = 150; // racetrack: 6 km turns, 40 km straight legs (about 4.5 minutes each), about 7,200 ft and 290 knots
const PERIM = 4 * L + 2 * Math.PI * R;
const BOOM_PIVOT = new V3(0, -2.3, -19.5);
const IDEAL = { pitch: THREE.MathUtils.degToRad(30), len: 12 };

function routeAt(s) {
  s = ((s % PERIM) + PERIM) % PERIM;
  const a = 2 * L, b = a + Math.PI * R, c = b + 2 * L;
  if (s < a) return { p: new V3(R, ALT, -L + s), f: new V3(0, 0, 1), turn: 0 };
  if (s < b) { const t = (s - a) / R; return { p: new V3(R * Math.cos(t), ALT, L + R * Math.sin(t)), f: new V3(-Math.sin(t), 0, Math.cos(t)), turn: 1 }; }
  if (s < c) return { p: new V3(-R, ALT, L - (s - b)), f: new V3(0, 0, -1), turn: 0 };
  const t = (s - c) / R; return { p: new V3(-R * Math.cos(t), ALT, -L - R * Math.sin(t)), f: new V3(Math.sin(t), 0, -Math.cos(t)), turn: 1 };
}

// shortest distance between segments p1-q1 and p2-q2
function segDist(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s = 0, t = 0;
  if (a < 1e-9 && e < 1e-9) return r.length();
  if (a < 1e-9) t = THREE.MathUtils.clamp(f / e, 0, 1);
  else {
    const c = d1.dot(r);
    if (e < 1e-9) s = THREE.MathUtils.clamp(-c / a, 0, 1);
    else { const b = d1.dot(d2), den = a * e - b * b; s = den > 1e-9 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e;
      if (t < 0) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = THREE.MathUtils.clamp((b - c) / a, 0, 1); } }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

export class Tanker {
  constructor(scene) {
    this.s = 0; this.group = new THREE.Group(); scene.add(this.group);
    this.state = 'ready'; this.contactTime = 0; this.cool = 0; this.offloaded = 0;
    const grey = new THREE.MeshStandardMaterial({ color: '#9aa3a8', roughness: 0.6, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: '#4c5357', roughness: 0.5, metalness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: '#1b2630', roughness: 0.2, metalness: 0.5 });
    const add = (geo, mat, pos, rot) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); m.castShadow = true; this.group.add(m); return m; };
    // fuselage: a long tube with a rounded nose and a tapered tail
    const body = new THREE.LatheGeometry([[0, 23.5], [1.2, 23.2], [2.2, 22], [2.7, 19.5], [2.75, 10], [2.75, -12], [2.4, -18], [1.3, -22.5], [0.4, -23.5]].map(([r, z]) => new THREE.Vector2(r, z)), 28);
    body.rotateX(Math.PI / 2);
    add(body, grey);
    add(new THREE.BoxGeometry(3.2, 0.9, 1.6), glass, [0, 1.3, 21]);
    // swept low wing
    const wingShape = (side) => {
      const sh = new THREE.Shape(); sh.moveTo(0, 4); sh.lineTo(23 * side, -8); sh.lineTo(23 * side, -10.5); sh.lineTo(0, -4); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: false }); g.rotateX(Math.PI / 2); return g;
    };
    add(wingShape(1), grey, [0, -1.1, 0]); add(wingShape(-1), grey, [0, -1.1, 0]);
    // two engines under the wings
    for (const x of [-8.5, 8.5]) {
      add(new THREE.BoxGeometry(0.4, 1.4, 3.5), grey, [x, -2.1, -2.5 + Math.abs(x) * -0.35]);
      const n = add(new THREE.CylinderGeometry(1.35, 1.15, 5.5, 20, 1, true), dark, [x, -3.2, -1 + Math.abs(x) * -0.35], [Math.PI / 2, 0, 0]);
      n.material = dark;
    }
    // tail: fin and tailplanes
    const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.lineTo(-6, 0); fin.lineTo(-8.5, 8); fin.lineTo(-6, 8); fin.closePath();
    const finG = new THREE.ExtrudeGeometry(fin, { depth: 0.4, bevelEnabled: false }); finG.rotateY(-Math.PI / 2); finG.translate(0.2, 0, 0);
    add(finG, grey, [0, 2.2, -15.5]);
    for (const side of [-1, 1]) {
      const tp = new THREE.Shape(); tp.moveTo(0, 0); tp.lineTo(8 * side, -3); tp.lineTo(8 * side, -4.5); tp.lineTo(0, -4); tp.closePath();
      const g = new THREE.ExtrudeGeometry(tp, { depth: 0.3, bevelEnabled: false }); g.rotateX(Math.PI / 2);
      add(g, grey, [0, 0.8, -17.5]);
    }
    // refueling boom: an outer tube, a sliding inner tube and two small control fins
    this.boom = new THREE.Group(); this.boom.position.copy(BOOM_PIVOT); this.group.add(this.boom);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 7, 12), dark); outer.rotation.x = Math.PI / 2; outer.position.z = -3.5; outer.castShadow = true; this.boom.add(outer);
    for (const side of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.9), grey); f.position.set(side * 1.2, 0, -5.5); f.rotation.z = side * 0.6; this.boom.add(f); }
    this.inner = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 10), new THREE.MeshStandardMaterial({ color: '#c9ced1', metalness: 0.7, roughness: 0.3 }));
    this.inner.rotation.x = Math.PI / 2; this.boom.add(this.inner);
    this.nozzle = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), dark); this.boom.add(this.nozzle);
    // lights
    const tex = glowTex();
    const light = (color, pos, size) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sp.position.set(...pos); sp.scale.setScalar(size); sp.userData.size = size; this.group.add(sp); return sp; };
    this.lights = [light('#ff3a2a', [23, -1.1, -9.5], 1.2), light('#3bff7a', [-23, -1.1, -9.5], 1.2), light('#ffffff', [0, 10.5, -24], 1), light('#fff2c8', [0, -2.8, -17], 2.5)];
    this.boomPitch = 0.35; this.boomYaw = 0; this.boomLen = 8;
    this.place(0);
  }

  place(dt) {
    this.s += SPEED * dt;
    const { p, f, turn } = routeAt(this.s);
    const bank = turn ? Math.atan(SPEED * SPEED / (R * 9.81)) : 0; // right wing down round the turns
    const m = new THREE.Matrix4().makeBasis(new V3(0, 1, 0).cross(f).normalize(), new V3(0, 1, 0), f);
    const q = new THREE.Quaternion().setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), -0.03));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), bank));
    this.group.position.copy(p); this.group.quaternion.copy(q);
    this.vel = f.clone().multiplyScalar(SPEED);
    this.group.updateMatrixWorld(true);
  }

  // Put the jet in the pre-contact spot behind and below the tanker, matching its speed.
  startBehind(jet, cg) {
    this.s = 2000; this.place(0);
    const spot = new V3(0, -14, -62).applyQuaternion(this.group.quaternion).add(this.group.position);
    jet.quat.copy(this.group.quaternion);
    jet.pos.copy(spot).add(cg.clone().applyQuaternion(jet.quat));
    jet.vel.copy(this.vel); jet.omega.set(0, 0, 0); jet.prevVhat.copy(this.vel).normalize();
    this.state = 'ready'; this.offloaded = 0;
  }

  // receptacle: the jet's refuel spot in world space; doorOpen: is the refuel door open?
  update(dt, jet, receptacle, doorOpen, lightsScale) {
    this.place(dt); this.stamp = jet.time;
    const inv = this.group.matrixWorld.clone().invert();
    const rel = receptacle.clone().applyMatrix4(inv).sub(BOOM_PIVOT);
    const pitch = Math.atan2(-rel.y, -rel.z), yaw = Math.atan2(rel.x, -rel.z), len = rel.length();
    const inside = (m) => pitch > THREE.MathUtils.degToRad(12 - m) && pitch < THREE.MathUtils.degToRad(48 + m) && Math.abs(yaw) < THREE.MathUtils.degToRad(18 + m) && len > 5 - m * 0.3 && len < 20 + m * 0.5;
    this.cool = Math.max(0, this.cool - dt);
    this.doorOpen = doorOpen;
    // where the boom is now, and how close it comes to the jet's body and wings
    const bodyOrigin = jet.pos.clone().sub(jet.cg.clone().applyQuaternion(jet.quat));
    const jp = (x, y, z) => new V3(x, y, z).applyQuaternion(jet.quat).add(bodyOrigin);
    const shapes = [[jp(0, -0.1, 7.4), jp(0, -0.1, -6.6), 1.0], [jp(0, 0.6, 5.6), jp(0, 0.6, 3.0), 0.6], [jp(5.2, 0, -2.7), jp(-5.2, 0, -2.7), 0.45], [jp(1.9, 2.1, -6.4), jp(1.9, 0.6, -5), 0.4], [jp(-1.9, 2.1, -6.4), jp(-1.9, 0.6, -5), 0.4]];
    const boomHits = (keepClearOfTip) => {
      const p0 = BOOM_PIVOT.clone().applyMatrix4(this.group.matrixWorld);
      const dir = new V3(Math.sin(this.boomYaw) * Math.cos(this.boomPitch), -Math.sin(this.boomPitch), -Math.cos(this.boomYaw) * Math.cos(this.boomPitch));
      const reach = Math.max(0.5, this.boomLen - keepClearOfTip);
      const p1 = BOOM_PIVOT.clone().addScaledVector(dir, reach).applyMatrix4(this.group.matrixWorld);
      return shapes.some(([a, b, r]) => segDist(p0, p1, a, b) < r + 0.25);
    };
    let tp = IDEAL.pitch, ty = 0, tl = 9;
    if (!doorOpen || jet.crashed) { tp = THREE.MathUtils.degToRad(14); tl = 7; } // door shut: boom held up out of the way
    let msg = '';
    if (this.state === 'contact') {
      if (!doorOpen || !inside(3) || jet.crashed || boomHits(2.0)) { this.state = 'ready'; this.cool = 2; msg = 'Disconnected'; this.disconnectAt = performance.now(); }
      else { tp = pitch; ty = yaw; tl = len; this.boomPitch = pitch; this.boomYaw = yaw; this.boomLen = len;
        // the spot to hold the jet at: where it connected, easing toward the ideal spot
        const idealRel = new V3(0, -Math.sin(IDEAL.pitch) * IDEAL.len, -Math.cos(IDEAL.pitch) * IDEAL.len);
        this.holdRel.lerp(idealRel, 1 - Math.exp(-dt * 0.3));
        const add = Math.min(45 * dt, 8278 - jet.fuel); jet.fuel += add; this.offloaded += add; this.full = jet.fuel >= 8277; }
    } else if (doorOpen && inside(0) && this.cool <= 0 && !(this.blocked > 0) && !jet.crashed) {
      this.state = 'tracking'; tp = pitch; ty = yaw; tl = len;
      if (Math.abs(this.boomLen - len) < 0.35 && Math.abs(this.boomPitch - pitch) < 0.02 && Math.abs(this.boomYaw - yaw) < 0.02) { this.state = 'contact'; this.contactAt = performance.now(); this.holdRel = rel.clone(); msg = 'Contact! Speed locked to the tanker'; }
    } else {
      this.state = 'ready';
      if (doorOpen && len < 40 && rel.z < 0 && !(this.blocked > 0)) { tp = THREE.MathUtils.clamp(pitch, 0.2, 0.8); ty = THREE.MathUtils.clamp(yaw, -0.3, 0.3); } // point at the jet while it comes in
    }
    if (this.state !== 'contact') {
      // never let the boom swing into the jet: if it would touch the body or wings, lift and shorten it instead
      if (boomHits(this.state === 'tracking' ? 2.0 : 0)) { this.blocked = 1.5; this.state = 'ready'; }
      if (this.blocked > 0) { this.blocked -= dt; tp = THREE.MathUtils.degToRad(2); ty = 0; tl = 5.5; } // tucked up under the tail
      const k = 1 - Math.exp(-dt * (this.blocked > 0 ? 6 : 2.5));
      this.boomPitch += (tp - this.boomPitch) * k; this.boomYaw += (ty - this.boomYaw) * k;
      this.boomLen += THREE.MathUtils.clamp(tl - this.boomLen, -(this.blocked > 0 ? 10 : 4) * dt, 4 * dt);
    }
    const dir = new V3(Math.sin(this.boomYaw) * Math.cos(this.boomPitch), -Math.sin(this.boomPitch), -Math.cos(this.boomYaw) * Math.cos(this.boomPitch));
    this.boom.quaternion.setFromUnitVectors(new V3(0, 0, -1), dir);
    const innerLen = Math.max(0.5, this.boomLen - 6);
    this.inner.scale.set(1, innerLen, 1); this.inner.position.z = -6 - innerLen / 2; this.nozzle.position.z = -this.boomLen;
    for (const l of this.lights) l.scale.setScalar(l.userData.size * lightsScale);
    this.lights[2].visible = (performance.now() % 1500) < 120; // white strobe on the fin

    // guidance for the receiver: how far to move to reach the ideal spot (tanker's axes, metres)
    const ideal = new V3(0, -Math.sin(IDEAL.pitch) * IDEAL.len, -Math.cos(IDEAL.pitch) * IDEAL.len);
    const d = rel.clone().sub(ideal); // receptacle is this far from ideal
    this.guide = { up: -d.y, fwd: -d.z, right: d.x, dist: rel.length() + 0 };
    // closing speed: how fast the jet is gaining on the tanker (m/s, positive = catching up)
    const tf = new V3(0, 0, 1).applyQuaternion(this.group.quaternion);
    this.closure = jet.vel.clone().sub(this.vel).dot(tf);
    const jetLocal = jet.pos.clone().applyMatrix4(inv);
    this.near = jetLocal.length() < 400;
    // collision with the tanker's body or wings
    if (Math.abs(jetLocal.x) < 4 && Math.abs(jetLocal.y) < 4.5 && Math.abs(jetLocal.z) < 27) jet.crash('Hit the tanker');
    if (Math.abs(jetLocal.x) < 27 && Math.abs(jetLocal.y + 1) < 3 && Math.abs(jetLocal.z) < 9) jet.crash('Hit the tanker');
    return msg;
  }

  // While connected: a pull that keeps the jet at the tanker's speed and gently holds its refuel spot
  // under the boom. The pilot can still steer away; going outside the boom's reach disconnects.
  holdForceFn(recLocal, cg) {
    const fn = (j) => {
      if (this.state !== 'contact' || !this.holdRel) return new V3();
      const q = this.group.quaternion, dt = j.time - this.stamp;
      const target = this.holdRel.clone().add(BOOM_PIVOT).applyMatrix4(this.group.matrixWorld).addScaledVector(this.vel, dt);
      const rec = recLocal.clone().sub(cg).applyQuaternion(j.quat).add(j.pos);
      const err = target.sub(rec), rv = j.vel.clone().sub(this.vel);
      const ax = [new V3(1, 0, 0), new V3(0, 1, 0), new V3(0, 0, 1)].map((a) => a.applyQuaternion(q));
      const k = [1.0, 1.0, 2.5], c = [2.2, 2.2, 3.5]; // side, up, forward
      const a = new V3();
      ax.forEach((u, i) => a.addScaledVector(u, THREE.MathUtils.clamp(k[i] * err.dot(u) - c[i] * rv.dot(u), -6, 6)));
      return a.multiplyScalar(j.mass);
    };
    fn.isTanker = true; return fn;
  }

  guideText() {
    if (!this.near) return '';
    const cl = `CLOSING ${this.closure >= 0 ? '+' : ''}${(this.closure * 1.944).toFixed(0)} kt`;
    if (this.state === 'contact') return this.full ? `TANKS FULL · ${Math.round(this.offloaded)} kg taken · press U to close the door and disconnect` : `CONTACT · fuel flowing · ${Math.round(this.offloaded)} kg taken`;
    const g = this.guide, parts = [];
    const say = (v, pos, neg) => { if (Math.abs(v) > 1) parts.push(`${v > 0 ? pos : neg} ${Math.abs(v).toFixed(0)} m`); };
    say(g.up, 'UP', 'DOWN'); say(g.fwd, 'FORWARD', 'BACK'); say(g.right, 'RIGHT', 'LEFT');
    if (!this.doorOpen && this.guide.dist < 80) return `TANKER · press U to open the refuel door · ${cl}`;
    if (this.blocked > 0) return 'BOOM CLEAR · back off and come up from behind and below';
    return (this.state === 'tracking' ? 'BOOM TRACKING · ' : 'TANKER · ') + (parts.join(' · ') || 'HOLD STEADY') + ' · ' + cl;
  }
}
