// Dogfight: an arcade game mode. A gun with tracers, homing missiles that lock on, red bandits that come
// after you and shoot back, explosions, waves and a score. Everything here is a simple game effect
// (glowing streaks and sprites); nothing is added to the jet's model.
import * as THREE from 'three';
import { glowTex } from './tex.js';
const V3 = THREE.Vector3, clamp = THREE.MathUtils.clamp, deg = THREE.MathUtils.degToRad;

const GUN_SPEED = 1000, GUN_RATE = 14, GUN_LIFE = 1.6, GUN_AMMO = 400, HIT_R = 9;
const MSL_COUNT = 6, MSL_SPEED = 620, MSL_LIFE = 9, MSL_TURN = deg(55), LOCK_CONE = deg(18), LOCK_RANGE = 5000, LOCK_TIME = 1;
const ENEMY_CONE = deg(7), ENEMY_RANGE = 1000, ENEMY_DPS = 7;

function segDist(p, a, b) { const ab = b.clone().sub(a), t = clamp(p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-6), 0, 1); return p.distanceTo(a.clone().addScaledVector(ab, t)); }

class Tracers {
  constructor(scene, color, max) {
    this.max = max; this.pos = new Float32Array(max * 6);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false; scene.add(this.lines); this.list = [];
  }
  add(p, v) { if (this.list.length < this.max) this.list.push({ p: p.clone(), v: v.clone(), life: GUN_LIFE }); }
  // moves the rounds; calls hit(prev, now) for each and drops the ones that hit or expire
  step(dt, hit) {
    const keep = [];
    for (const b of this.list) {
      const prev = b.p.clone(); b.p.addScaledVector(b.v, dt); b.v.y -= 9.81 * dt; b.life -= dt;
      if (b.life > 0 && b.p.y > 0 && !(hit && hit(prev, b.p))) keep.push(b);
    }
    this.list = keep;
    let i = 0;
    for (const b of this.list) {
      const tail = b.p.clone().addScaledVector(b.v, -0.035);
      this.pos.set([b.p.x, b.p.y, b.p.z, tail.x, tail.y, tail.z], i * 6); i++;
    }
    this.lines.geometry.attributes.position.needsUpdate = true; this.lines.geometry.setDrawRange(0, i * 2);
  }
  clear() { this.list = []; this.lines.geometry.setDrawRange(0, 0); }
}

export class Combat {
  constructor(scene, bandits) {
    this.scene = scene; this.bandits = bandits; this.active = false;
    this.gun = new Tracers(scene, '#ffe38a', 120); this.enemyGun = new Tracers(scene, '#ff6a50', 200);
    this.glow = glowTex(64, 0.3, 0.6);
    this.missiles = []; this.booms = [];
    this.mslGeo = new THREE.CylinderGeometry(0.12, 0.12, 3, 8); this.mslGeo.rotateX(Math.PI / 2);
    this.mslMat = new THREE.MeshStandardMaterial({ color: '#e8ecef', roughness: 0.5 });
  }

  start(jet) {
    this.stop();
    this.active = true; this.score = 0; this.wave = 1; this.hp = 100; this.ammo = GUN_AMMO; this.msl = MSL_COUNT;
    this.cool = 0; this.lockT = 0; this.lock = null; this.nextWave = 0; this.time = 0; this.gameOver = false;
    this.bandits.start(jet, 2, 'fight');
  }
  stop() {
    this.active = false; this.gun.clear(); this.enemyGun.clear();
    for (const m of this.missiles) this.scene.remove(m.obj); this.missiles = [];
    for (const b of this.booms) this.scene.remove(b.s); this.booms = [];
  }

  boom(pos, size = 1) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#ffae4a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.copy(pos); this.scene.add(s); this.booms.push({ s, t: 0, size });
  }

  kill(b, how) {
    b.state = 'dead'; b.remove(this.scene); this.boom(b.pos, 1.4);
    this.score += how === 'missile' ? 150 : 100;
    return `${b.name} down! +${how === 'missile' ? 150 : 100}`;
  }

  // controls: { gun: held, missile: pressed this frame }
  update(dt, jet, ctl) {
    if (!this.active || dt === 0) return '';
    this.time += dt;
    let msg = '';
    const { fwd } = jet.axes();
    const live = this.bandits.list.filter((b) => b.state === 'free');

    // gun: rounds leave the nose a little ahead, at the jet's speed plus muzzle speed
    this.cool -= dt;
    if (ctl.gun && this.ammo > 0 && !jet.crashed && this.cool <= 0) {
      this.cool = 1 / GUN_RATE; this.ammo--;
      const muzzle = jet.pos.clone().addScaledVector(fwd, 8);
      const spread = new V3((Math.random() - 0.5) * 0.004, (Math.random() - 0.5) * 0.004, 0);
      this.gun.add(muzzle, fwd.clone().add(spread).normalize().multiplyScalar(GUN_SPEED).add(jet.vel));
    }
    this.gun.step(dt, (a, b) => {
      for (const t of live) if (t.state === 'free' && segDist(t.pos, a, b) < HIT_R) {
        t.hp--; this.boom(t.pos.clone().add(new V3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4)), 0.25);
        if (t.hp <= 0) msg = this.kill(t, 'gun');
        return true;
      }
      return false;
    });

    // missile lock: the nearest bandit inside the cone, held there for a second
    let best = null, bestD = Infinity;
    for (const b of live) {
      const to = b.pos.clone().sub(jet.pos), d = to.length();
      if (d < LOCK_RANGE && Math.acos(clamp(to.divideScalar(d).dot(fwd), -1, 1)) < LOCK_CONE && d < bestD) { best = b; bestD = d; }
    }
    if (best && best === this.lockTarget) this.lockT += dt; else { this.lockTarget = best; this.lockT = 0; }
    for (const b of live) b.locked = false;
    this.lock = best ? { pos: best.pos, progress: Math.min(1, this.lockT / LOCK_TIME), locked: this.lockT >= LOCK_TIME } : null;
    if (this.lock?.locked) best.locked = true;

    if (ctl.missile && !jet.crashed) {
      if (this.msl <= 0) msg = 'No missiles left. They come back each wave';
      else {
        this.msl--;
        const obj = new THREE.Mesh(this.mslGeo, this.mslMat); const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#ffd27a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        flare.scale.set(2.5, 2.5, 1); flare.position.z = -1.8; obj.add(flare);
        const p = jet.pos.clone().addScaledVector(jet.axes().up, -1.2);
        obj.position.copy(p); this.scene.add(obj);
        this.missiles.push({ obj, p, v: jet.vel.clone().addScaledVector(fwd, 60), target: this.lock?.locked ? best : null, life: MSL_LIFE });
        msg = this.lock?.locked ? 'Missile away' : 'Missile away, no lock';
      }
    }
    for (const m of [...this.missiles]) {
      m.life -= dt;
      const sp = Math.min(MSL_SPEED, m.v.length() + 400 * dt);
      let dir = m.v.clone().normalize();
      if (m.target && m.target.state === 'free') {
        // head for where the bandit will be, turning at a limited rate
        const tgo = m.target.pos.distanceTo(m.p) / Math.max(sp, 1);
        const aim = m.target.pos.clone().addScaledVector(m.target.dir, m.target.speed * tgo).sub(m.p).normalize();
        const ang = Math.acos(clamp(dir.dot(aim), -1, 1)), step = Math.min(ang, MSL_TURN * dt);
        if (ang > 1e-4) { const axis = new V3().crossVectors(dir, aim).normalize(); dir.applyAxisAngle(axis, step); }
      }
      const prev = m.p.clone(); m.v.copy(dir).multiplyScalar(sp); m.p.addScaledVector(m.v, dt);
      m.obj.position.copy(m.p); m.obj.lookAt(m.p.clone().add(dir));
      let done = m.life <= 0 || m.p.y < 0;
      for (const t of live) if (!done && t.state === 'free' && segDist(t.pos, prev, m.p) < 15) { msg = this.kill(t, 'missile'); done = true; }
      if (done) { if (m.p.y > 0) this.boom(m.p, 0.6); this.scene.remove(m.obj); this.missiles.splice(this.missiles.indexOf(m), 1); }
    }

    // bandits shoot back when you're in front of them and close
    for (const b of live) {
      if (b.state !== 'free' || jet.crashed) continue;
      const to = jet.pos.clone().sub(b.pos), d = to.length(); to.divideScalar(d);
      if (d < ENEMY_RANGE * 1.4 && Math.acos(clamp(to.dot(b.dir), -1, 1)) < ENEMY_CONE * 2) {
        b.gunT = (b.gunT || 0) - dt;
        if (b.gunT <= 0) {
          b.gunT = 1 / 10;
          const miss = new V3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(0.03);
          this.enemyGun.add(b.pos.clone().addScaledVector(b.dir, 9), to.clone().add(miss).normalize().multiplyScalar(GUN_SPEED).add(b.dir.clone().multiplyScalar(b.speed)));
        }
        if (d < ENEMY_RANGE && Math.acos(clamp(to.dot(b.dir), -1, 1)) < ENEMY_CONE) {
          this.hp -= ENEMY_DPS * dt * (1 - d / ENEMY_RANGE * 0.5);
          this.hurt = 0.4;
        }
      }
    }
    this.enemyGun.step(dt, null);
    this.hurt = Math.max(0, (this.hurt || 0) - dt);
    if (this.hp <= 0 && !jet.crashed) {
      this.hp = 0; this.gameOver = true; this.boom(jet.pos, 1.2);
      jet.crashed = true; jet.crashReason = `Shot down on wave ${this.wave} with ${this.score} points. Press 0 to fight again`;
    }

    // explosions grow and fade
    for (const e of [...this.booms]) {
      e.t += dt; const k = e.t / (0.6 + e.size * 0.8);
      e.s.scale.setScalar((6 + 40 * e.size) * Math.min(1, k * 2.5)); e.s.material.opacity = Math.max(0, 1 - k);
      e.s.material.color.setHSL(0.08 - k * 0.06, 1, 0.6 - k * 0.3);
      if (k >= 1) { this.scene.remove(e.s); this.booms.splice(this.booms.indexOf(e), 1); }
    }

    // next wave: one more bandit each time, missiles and ammo topped up
    for (const b of this.bandits.list.filter((x) => x.state === 'dead')) this.bandits.list.splice(this.bandits.list.indexOf(b), 1);
    if (!this.bandits.list.some((b) => b.state === 'free') && !this.gameOver) {
      if (!this.nextWave) { this.nextWave = this.time + 4; msg = `Wave ${this.wave} cleared! Next wave coming`; }
      else if (this.time >= this.nextWave) {
        this.wave++; this.nextWave = 0; this.msl = MSL_COUNT; this.ammo = GUN_AMMO; this.hp = Math.min(100, this.hp + 25);
        this.bandits.add(jet, this.wave + 1);
        msg = `Wave ${this.wave}: ${this.wave + 1} bandits`;
      }
    }
    return msg;
  }

  // gun lead circle: where to point the nose to hit the nearest bandit in front
  pipper(jet) {
    if (!this.active) return null;
    const { fwd } = jet.axes(); let best = null, bestD = 2000;
    for (const b of this.bandits.list) {
      if (b.state !== 'free') continue;
      const to = b.pos.clone().sub(jet.pos), d = to.length();
      if (d < bestD && to.divideScalar(d).dot(fwd) > Math.cos(deg(30))) { best = b; bestD = d; }
    }
    if (!best) return null;
    const t = bestD / GUN_SPEED;
    return best.pos.clone().addScaledVector(best.dir, best.speed * t).addScaledVector(jet.vel, -t).add(new V3(0, 0.5 * 9.81 * t * t, 0));
  }
}
