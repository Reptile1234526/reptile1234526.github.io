// Intercept mission: red "bandit" jets (an original low-poly design) fly around, weave, and break away
// when you get behind them. No weapons: you tag a bandit by holding it in front of your nose, from behind,
// close enough, for 3 seconds. Then it rocks its wings and heads home.
import * as THREE from 'three';
const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const clamp = THREE.MathUtils.clamp, deg = THREE.MathUtils.degToRad;

const TAG_RANGE = 700, TAG_CONE = deg(12), TAIL_CONE = deg(60), TAG_TIME = 3;

function banditModel() {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#b3262b', metalness: 0.35, roughness: 0.5 });
  const grey = new THREE.MeshStandardMaterial({ color: '#3c4148', metalness: 0.4, roughness: 0.55 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1d2a33', metalness: 0.8, roughness: 0.15 });
  const add = (geo, mat, pos, rot, scale) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); if (scale) m.scale.set(...scale); m.castShadow = true; g.add(m); return m; };
  // body along +Z (nose forward), about 17 m long
  add(new THREE.CylinderGeometry(0.75, 0.95, 11, 12), grey, [0, 0, -1], [Math.PI / 2, 0, 0]);
  add(new THREE.ConeGeometry(0.75, 5, 12), red, [0, 0, 7], [Math.PI / 2, 0, 0]);
  add(new THREE.SphereGeometry(0.6, 12, 8), glass, [0, 0.55, 4.2], null, [1, 0.7, 2.2]);
  // a wide swept wing, cut from a flat shape
  const wing = new THREE.Shape(); wing.moveTo(0, 3); wing.lineTo(6.5, -3.2); wing.lineTo(6.5, -4.4); wing.lineTo(0, -4.2); wing.closePath();
  const wgeo = new THREE.ExtrudeGeometry(wing, { depth: 0.18, bevelEnabled: false });
  for (const s of [1, -1]) {
    const w = add(wgeo, red, [0, -0.15, -1.4], [-Math.PI / 2, 0, 0], [s, 1, 1]);
    w.position.y += 0.09;
    // tall tails, tilted out
    const tail = new THREE.Shape(); tail.moveTo(0, 0); tail.lineTo(2.4, -1.2); tail.lineTo(2.6, -3); tail.lineTo(0, -2.8); tail.closePath();
    const t = add(new THREE.ExtrudeGeometry(tail, { depth: 0.12, bevelEnabled: false }), grey, [s * 1.1, 0.4, -3.8], [0, -Math.PI / 2, s * 0.35 - Math.PI / 2]);
    t.scale.set(1, 1, 1);
    // engine nozzles
    add(new THREE.CylinderGeometry(0.55, 0.5, 1.4, 12), grey, [s * 0.65, -0.1, -6.8], [Math.PI / 2, 0, 0]);
  }
  // red strobe so you can spot it from far away
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
  strobe.position.set(0, 1.0, -1); g.add(strobe); g.userData.strobe = strobe;
  return g;
}

export class Bandit {
  constructor(scene, pos, heading, name, rnd) {
    this.obj = banditModel(); scene.add(this.obj);
    this.name = name; this.rnd = rnd;
    this.pos = pos.clone(); this.speed = 210 + rnd() * 30;
    this.dir = new V3(Math.sin(heading), 0, Math.cos(heading));
    this.bank = 0; this.turn = 0; this.climb = 0; this.next = 0; this.tag = 0; this.state = 'free'; this.leave = 0;
    this.hp = 5; this.attack = false;
  }
  remove(scene) { scene.remove(this.obj); }

  update(dt, t, jet) {
    // pick a new weave every few seconds
    this.next -= dt;
    const toJet = jet.pos.clone().sub(this.pos), dist = toJet.length();
    const behind = toJet.dot(this.dir) < 0; // you're behind it
    const chased = behind && dist < 1800 && this.state === 'free';
    if (this.next <= 0) {
      this.next = chased ? 2 + this.rnd() * 2 : 4 + this.rnd() * 5;
      const hard = chased ? 0.9 : 0.4;
      this.turnTarget = (this.rnd() < 0.5 ? -1 : 1) * (0.25 + this.rnd() * 0.75) * hard;
      this.climbTarget = (this.rnd() - 0.5) * (chased ? 0.5 : 0.2);
    }
    let turnT = this.turnTarget || 0, climbT = this.climbTarget || 0;
    // dogfight: when you're not on its tail, it turns to come after you
    if (this.attack && !chased && dist < 6000) {
      const to = toJet.clone().divideScalar(Math.max(dist, 1));
      const side = new V3().crossVectors(this.dir, UP).normalize().dot(to); // + = you're to its right
      turnT = -clamp(side * 3 + (to.dot(this.dir) < 0 ? Math.sign(-side || 1) * 0.6 : 0), -1, 1);
      climbT = clamp(to.y * 1.5, -0.4, 0.4);
    }
    if (this.state === 'tagged') { turnT = Math.sin(t * 5) * 0.25; climbT = 0.08; this.leave += dt; }
    // stay over the map and above the hills
    const home = this.pos.clone().setY(0);
    if (home.length() > 14000 || this.pos.y < 500) {
      const want = this.pos.y < 500 ? null : home.clone().negate().normalize();
      if (want) { const side = new V3().crossVectors(this.dir, UP).dot(want); turnT = side > 0 ? -0.8 : 0.8; }
      if (this.pos.y < 500) climbT = 0.35;
    }
    if (this.pos.y > 4500) climbT = Math.min(climbT, -0.1);
    // turn rate in rad/s (about 5 g at full), with a matching bank
    this.turn += (turnT - this.turn) * (1 - Math.exp(-dt * 2));
    this.climb += (climbT - this.climb) * (1 - Math.exp(-dt * 1.5));
    const rate = this.turn * 0.22;
    this.dir.applyAxisAngle(UP, rate * dt);
    const flat = Math.hypot(this.dir.x, this.dir.z);
    let gamma = Math.atan2(this.dir.y, flat); gamma += (this.climb - gamma) * (1 - Math.exp(-dt * 1.2));
    this.dir.set(this.dir.x / flat * Math.cos(gamma), Math.sin(gamma), this.dir.z / flat * Math.cos(gamma)).normalize();
    this.bank = -Math.atan2(rate * this.speed, 9.81); // a left turn (positive rate) drops the left wing
    this.pos.addScaledVector(this.dir, this.speed * dt);
    // place the model: nose along dir, rolled into the turn
    const m = new THREE.Matrix4().lookAt(new V3(), this.dir.clone().negate(), UP);
    this.obj.quaternion.setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), this.bank));
    this.obj.position.copy(this.pos);
    this.obj.userData.strobe.visible = Math.floor(t * 1.5) % 2 === 0;
    return dist;
  }
}

export class Bandits {
  constructor(scene) { this.scene = scene; this.list = []; this.active = false; this.t = 0; }
  start(jet, count = 3, mode = 'tag') {
    this.clear(); this.mode = mode;
    let seed = 1 + Math.floor(Math.random() * 1e6);
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const { fwd } = jet.axes(); const right = new V3().crossVectors(fwd, UP).normalize();
    const names = [];
    for (let i = 0; i < count; i++) {
      const p = jet.pos.clone().addScaledVector(fwd, 3500 + i * 2200 + rnd() * 800).addScaledVector(right, (rnd() - 0.5) * 3000);
      p.y = 900 + rnd() * 900;
      const heading = Math.atan2(fwd.x, fwd.z) + (rnd() - 0.5) * 2.4;
      const b = new Bandit(this.scene, p, heading, names[i] || `Bandit ${i + 1}`, rnd); b.attack = mode === 'fight'; this.list.push(b);
    }
    this.active = true; this.t = 0; this.tagged = 0; this.count = count; this.done = false;
  }
  add(jet, count) {
    const rnd = Math.random, { fwd } = jet.axes();
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(fwd.x, fwd.z) + (rnd() - 0.5) * 2.5, d = 5000 + rnd() * 3000;
      const p = jet.pos.clone().add(new V3(Math.sin(a) * d, 0, Math.cos(a) * d)); p.y = THREE.MathUtils.clamp(jet.pos.y + (rnd() - 0.5) * 800, 800, 3500);
      const b = new Bandit(this.scene, p, a + Math.PI + (rnd() - 0.5), `Bandit ${this.list.length + 1}`, rnd); b.attack = true; this.list.push(b);
    }
    this.active = true;
  }
  clear() { for (const b of this.list) b.remove(this.scene); this.list = []; this.active = false; }

  // returns a message when something happens
  update(dt, jet) {
    if (!this.active || dt === 0) return '';
    this.t += dt;
    const { fwd } = jet.axes();
    let msg = '';
    for (const b of this.list) {
      const dist = b.update(dt, this.t, jet);
      if (b.state === 'free' && this.mode !== 'fight') {
        const to = b.pos.clone().sub(jet.pos), d = to.length(); to.divideScalar(d);
        const inNose = Math.acos(clamp(to.dot(fwd), -1, 1)) < TAG_CONE;
        const onTail = Math.acos(clamp(b.dir.dot(to), -1, 1)) < TAIL_CONE; // you're behind it, looking the way it's going
        const ok = inNose && onTail && d < TAG_RANGE && !jet.crashed;
        b.tag = ok ? b.tag + dt : Math.max(0, b.tag - dt * 0.7);
        b.inRange = ok;
        if (b.tag >= TAG_TIME) { b.state = 'tagged'; b.tag = TAG_TIME; this.tagged++; msg = `${b.name} tagged! ${this.count - this.tagged} to go`; }
      }
      b.dist = dist;
    }
    // tagged bandits fly off and disappear after a while
    for (const b of this.list.filter((x) => x.state === 'tagged' && x.leave > 12)) { b.remove(this.scene); this.list.splice(this.list.indexOf(b), 1); }
    if (this.mode !== 'fight' && !this.done && this.tagged === this.count) {
      this.done = true; const s = Math.round(this.t);
      msg = `All ${this.count} bandits tagged in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Press 9 to go again`;
    }
    return msg;
  }

  // what the HUD shows for each bandit
  marks() {
    if (!this.active) return [];
    return this.list.filter((b) => b.state === 'free').map((b) => ({ pos: b.pos, dist: b.dist, tag: this.mode === 'fight' ? 0 : b.tag / TAG_TIME, hot: b.inRange || b.locked, name: b.name, hp: this.mode === 'fight' ? b.hp / 5 : null }));
  }
  guide(jet) {
    if (!this.active || this.done || this.mode === 'fight') return '';
    const free = this.list.filter((b) => b.state === 'free');
    if (!free.length) return '';
    const near = free.reduce((a, b) => (b.dist < a.dist ? b : a));
    if (near.inRange) return `Hold it... ${near.name}`;
    if (near.dist < 2500) return `${near.name}: ${Math.round(near.dist)} m. Get behind it and within ${TAG_RANGE} m`;
    return `${this.tagged} of ${this.count} tagged. Nearest bandit ${(near.dist / 1000).toFixed(1)} km`;
  }
}
