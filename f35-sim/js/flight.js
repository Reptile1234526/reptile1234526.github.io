// Flight physics for a real-size F-35A, worked in SI units.
// Body axes (same as the converted model): +Z forward (nose), +Y up (canopy), +X the pilot's left.
// Rotation about +Z rolls right, about -X pitches the nose up, about -Y yaws the nose right.
import * as THREE from 'three';

const G = 9.81;
const V3 = THREE.Vector3;

export const SPEC = {
  emptyMass: 13290,      // kg
  fuelMax: 8278,         // kg internal
  wingArea: 42.7,        // m^2
  span: 10.7,
  thrustDry: 125000,     // N, sea level
  thrustAB: 191000,      // N, with afterburner
  thrustIdle: 7000,
  cl0: 0.06, clAlpha: 4.0, flapCL: 0.45, stallAlpha: 26 * Math.PI / 180, clMax: 1.68,
  cd0: 0.021, k: 0.13, gearCD: 0.022, flapCD: 0.03, brakeCD: 0.05,
  inertia: new V3(130000, 155000, 28000), // pitch (about X), yaw (about Y), roll (about Z), kg m^2
};

export function airDensity(h) { return 1.225 * Math.exp(-Math.max(h, 0) / 8500); }
export function speedOfSound(h) { return Math.max(295, 340.3 - 0.0041 * Math.max(h, 0)); }

export class Jet {
  constructor() {
    this.pos = new V3(); this.vel = new V3(); this.quat = new THREE.Quaternion();
    this.omega = new V3(); // body rates, rad/s
    this.wheels = [];      // set by setGear(): body-frame contact points at full extension
    this.cg = new V3();
    this.reset();
  }

  setGear(points) {
    // points: { nose: V3, left: V3, right: V3 } tyre bottoms, body frame, metres, gear fully down at rest
    this.wheels = [
      { name: 'nose', p: points.nose.clone(), k: 2.0e5, c: 3.0e4, travel: 0.35, compress: 0 },
      { name: 'left', p: points.left.clone(), k: 4.2e5, c: 6.0e4, travel: 0.45, compress: 0 },
      { name: 'right', p: points.right.clone(), k: 4.2e5, c: 6.0e4, travel: 0.45, compress: 0 },
    ];
    // contact points sit at the tyre bottoms with zero compression; the jet settles on its springs
    this.restHeight = -Math.min(points.nose.y, points.left.y);
  }

  setHardPoints(points) { this.hardPoints = points; } // nose tip, tail, wingtips, belly, for crash checks

  reset(onRunway = true) {
    this.fuel = SPEC.fuelMax * 0.6;
    this.engine = { running: false, rpm: 0, starting: 0, ab: false };
    this.throttle = 0; this.thrust = 0;
    this.gearDown = 1;    // 1 = locked down, 0 = up (the rig animates the in-between)
    this.gearHandle = true;
    this.flaps = 0; this.flapsTarget = 0; this.airbrake = 0; this.airbrakeOn = false;
    this.brakes = 0; this.parkingBrake = true; this.steer = 0;
    this.crashed = false; this.crashReason = '';
    this.onGround = true; this.weightOnWheels = [true, true, true];
    this.gLoad = 1; this.alpha = 0; this.beta = 0; this.mach = 0; this.ias = 0;
    this.omega.set(0, 0, 0); this.vel.set(0, 0, 0);
    this.quat.identity();
    this.pos.set(0, (this.restHeight ?? 2.2) - 0.12, -1440);
    this.prevVhat = new V3(0, 0, 1);
    this.time = 0; this.touchdown = 0; this.extForceFn = null; this.tailStrike = 0;
    this.lastTouchRate = 0;
    if (!onRunway) {
      this.pos.set(0, 600, -6000); this.vel.set(0, 0, 160);
      this.gearHandle = false; this.gearDown = 0; this.onGround = false; this.parkingBrake = false;
      this.engine.running = true; this.engine.rpm = 0.6; this.throttle = 0.6;
    }
  }

  get mass() { return SPEC.emptyMass + this.fuel; }

  axes() {
    const q = this.quat;
    return { fwd: new V3(0, 0, 1).applyQuaternion(q), up: new V3(0, 1, 0).applyQuaternion(q), left: new V3(1, 0, 0).applyQuaternion(q) };
  }

  euler() {
    const { fwd, up, left } = this.axes();
    const pitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
    let heading = Math.atan2(fwd.x, fwd.z); // 0 = north (+Z); positive toward +X (west)
    heading = (-heading * 180 / Math.PI + 360) % 360; // compass: east is -X
    const bank = Math.atan2(left.y, up.y); // positive = right wing down (left wing up)
    return { pitch, heading, bank };
  }

  startEngine() { if (!this.engine.running && this.engine.starting <= 0 && this.fuel > 0) this.engine.starting = 3.5; }
  stopEngine() { this.engine.running = false; this.engine.starting = 0; }

  // controls: { pitch -1..1 (+ = stick back), roll -1..1 (+ = right), yaw -1..1 (+ = nose right), throttle 0..1, brake 0..1 }
  step(dt, c) {
    if (this.crashed) return;
    this.time += dt;
    const m = this.mass, q = this.quat;
    const { fwd, up, left } = this.axes();
    const h = this.pos.y;
    const rho = airDensity(h);

    // engine
    const e = this.engine;
    if (e.starting > 0) { e.starting -= dt; e.rpm = Math.min(0.2, e.rpm + dt * 0.07); if (e.starting <= 0) e.running = true; }
    const target = e.running ? 0.2 + 0.8 * c.throttle : 0;
    const spool = target > e.rpm ? 0.35 : 0.5;
    e.rpm += (target - e.rpm) * Math.min(1, dt * spool * (e.running ? 1 : 0.4));
    if (!e.running && e.starting <= 0) e.rpm = Math.max(0, e.rpm - dt * 0.08);
    e.ab = e.running && c.throttle > 0.92 && e.rpm > 0.9;
    const dens = Math.pow(rho / 1.225, 0.75);
    const dryPart = Math.max(0, (e.rpm - 0.2) / 0.8);
    let thrust = e.running ? (SPEC.thrustIdle + (SPEC.thrustDry - SPEC.thrustIdle) * dryPart ** 1.6) * dens : 0;
    if (e.ab) thrust += (SPEC.thrustAB - SPEC.thrustDry) * dens * Math.min(1, (c.throttle - 0.92) / 0.08);
    if (this.fuel <= 0) { thrust = 0; e.running = false; }
    this.thrust = thrust;
    const burn = e.running ? (0.25 + 2.3 * dryPart ** 1.5 + (e.ab ? 7.5 : 0)) : 0;
    this.fuel = Math.max(0, this.fuel - burn * dt);

    // config
    this.flaps += Math.sign(this.flapsTarget - this.flaps) * Math.min(Math.abs(this.flapsTarget - this.flaps), dt * 0.25);
    this.airbrake += ((this.airbrakeOn ? 1 : 0) - this.airbrake) * Math.min(1, dt * 2);

    // airflow
    const vb = this.vel.clone().applyQuaternion(q.clone().invert());
    const V = vb.length();
    const qbar = 0.5 * rho * V * V;
    const alpha = V > 2 ? Math.atan2(-vb.y, vb.z) : 0;
    const beta = V > 2 ? Math.atan2(vb.x, Math.hypot(vb.z, vb.y)) : 0;
    this.alpha = alpha; this.beta = beta;
    const a = speedOfSound(h); const mach = V / a; this.mach = mach;
    this.ias = V * Math.sqrt(rho / 1.225);

    // lift coefficient with a soft stall
    let cl;
    const aAbs = Math.abs(alpha);
    const clLin = SPEC.cl0 + SPEC.clAlpha * alpha + SPEC.flapCL * this.flaps;
    if (aAbs < SPEC.stallAlpha) cl = Math.min(clLin, SPEC.clMax + SPEC.flapCL * this.flaps);
    else {
      const over = aAbs - SPEC.stallAlpha;
      cl = Math.sign(alpha) * Math.max(0.55, (SPEC.clMax + SPEC.flapCL * this.flaps) - over * 2.2) + SPEC.flapCL * this.flaps * 0.3;
    }
    if (aAbs > 1.2) cl *= Math.max(0, (Math.PI / 2 - aAbs) / (Math.PI / 2 - 1.2));
    const wave = mach > 0.85 ? Math.min(0.032, (mach - 0.85) * 0.09) - Math.max(0, mach - 1.3) * 0.02 : 0;
    const gearFrac = this.gearPos ?? this.gearDown;
    let cd = SPEC.cd0 + Math.max(0, wave) + SPEC.k * cl * cl + SPEC.gearCD * gearFrac + SPEC.flapCD * this.flaps + SPEC.brakeCD * this.airbrake;
    if (aAbs > SPEC.stallAlpha) cd += Math.sin(aAbs) * 1.1;
    this.stalled = aAbs > SPEC.stallAlpha && V > 15;

    const F = new V3(0, -G * m, 0);
    if (V > 0.5) {
      const vhat = this.vel.clone().divideScalar(V);
      // lift is perpendicular to the airflow, in the jet's plane of symmetry
      const ld = up.clone().addScaledVector(vhat, -up.dot(vhat)).normalize();
      F.addScaledVector(ld, qbar * SPEC.wingArea * cl);
      F.addScaledVector(vhat, -qbar * SPEC.wingArea * cd);
      F.addScaledVector(left, -qbar * SPEC.wingArea * 0.9 * beta); // side force against sideslip
    }
    F.addScaledVector(fwd, thrust);

    // control effectiveness grows with airspeed
    const eff = THREE.MathUtils.clamp((this.ias - 20) / 70, 0, 1);
    const effHi = THREE.MathUtils.clamp(qbar / 9000, 0, 1);

    // fly-by-wire: the stick commands load factor (pitch), roll rate (roll) and yaw rate (rudder)
    const rate = new V3(); // target body rates: x = about +X, y = about +Y, z = about +Z
    const W = m * G;
    const pitchRateUp = (() => {
      if (this.onGround || this.ias < 60) { this.gammaHold = undefined; return c.pitch * 0.18 * eff; } // direct mode for rotation
      const { bank } = this.euler();
      const gamma = Math.asin(THREE.MathUtils.clamp(this.vel.y / V, -1, 1));
      // with the stick in the middle, hold the flight path: more pull in a bank, plain 1 g past 80 degrees
      const level = Math.abs(bank) < 1.4 ? Math.cos(gamma) / Math.max(0.33, Math.cos(bank)) : 1;
      // stick released: hold the climb or descent angle it was let go at
      let hold = 0;
      if (Math.abs(c.pitch) < 0.04 && Math.abs(bank) < 1.0) {
        if (this.gammaHold === undefined) this.gammaHold = gamma;
        hold = THREE.MathUtils.clamp((this.gammaHold - gamma) * V / G * 1.2, -0.6, 0.6);
      } else this.gammaHold = undefined;
      const p2 = c.pitch * Math.abs(c.pitch); // gentle near the middle, full 7.5 g at the stop
      const nCmd = hold + (p2 >= 0 ? level + p2 * (7.5 - level) : level + p2 * (level + 3));
      const clReq = nCmd * W / Math.max(1, qbar * SPEC.wingArea);
      const alphaMax = SPEC.stallAlpha * 0.95;
      const aReq = THREE.MathUtils.clamp((clReq - SPEC.cl0 - SPEC.flapCL * this.flaps) / SPEC.clAlpha, -0.17, alphaMax);
      // the flight path's own turn rate (from the last step), so the nose keeps pace with it
      const pathUp = -(this.pathTurn ? this.pathTurn.dot(left) : 0);
      return pathUp + (aReq - alpha) * 2.6;
    })();
    rate.x = -pitchRateUp;
    rate.z = c.roll * (this.onGround ? 0 : 3.3) * effHi;           // up to about 190 deg/s
    // with the stick centred the jet holds its bank angle (and levels itself within 6 degrees)
    if (!this.onGround) {
      const bank = this.euler().bank;
      if (Math.abs(c.roll) > 0.05 || this.bankHold === undefined) this.bankHold = bank;
      else {
        if (Math.abs(this.bankHold) < 0.1) this.bankHold = 0;
        let err = this.bankHold - bank; err = Math.atan2(Math.sin(err), Math.cos(err));
        rate.z = THREE.MathUtils.clamp(err * 2.5, -1.2, 1.2) * effHi;
      }
    } else this.bankHold = 0;
    rate.y = -c.yaw * 0.28 * eff + (this.onGround ? 0 : beta * 2.5 * eff); // rudder and sideslip damping
    if (this.stalled) { rate.multiplyScalar(0.5); }
    // the tail keeps the nose pointed into the airflow when the jet is slow or out of its limits
    if (!this.onGround && V > 5) {
      const vane = THREE.MathUtils.clamp(V / 40, 0, 1);
      const over = Math.max(0, Math.abs(alpha) - SPEC.stallAlpha * 0.95);
      rate.x += Math.sign(alpha) * over * 4 * vane;     // nose-down is +X
      rate.y += beta * 1.5 * vane;                       // turn into the sideslip (nose toward the airflow)
    }

    // ground contact: spring-damper struts at each wheel
    const torque = new V3(); let groundHits = 0;
    this.onGround = false;
    const gearLocked = gearFrac > 0.98;
    const brake = Math.max(c.brake, this.parkingBrake ? 1 : 0);
    this.steer = this.ias < 45 ? -c.yaw * 60 : -c.yaw * 10; // degrees, positive turns the nose wheel left
    for (const w of this.wheels) {
      const r = w.p.clone().sub(this.cg).applyQuaternion(q);
      const wp = this.pos.clone().add(r);
      const pen = -wp.y;
      w.compress = 0;
      if (!gearLocked || pen <= 0) continue;
      groundHits++;
      const pv = this.vel.clone().add(new V3().crossVectors(this.omega.clone().applyQuaternion(q), r));
      const comp = Math.min(pen, w.travel + 0.2);
      w.compress = Math.min(pen, w.travel);
      let N = w.k * comp - w.c * pv.y;
      if (pen > w.travel) N += 4e6 * (pen - w.travel); // bottomed out
      N = Math.max(0, N);
      // wheel directions on the ground plane
      let wf = fwd.clone(); wf.y = 0; wf.normalize();
      if (w.name === 'nose') wf.applyAxisAngle(new V3(0, 1, 0), THREE.MathUtils.degToRad(this.steer));
      const wl = new V3(0, 1, 0).cross(wf).normalize();
      const vf = pv.dot(wf), vl = pv.dot(wl);
      const mu = w.name === 'nose' ? 0 : brake * 0.6;
      // rolling resistance, plus the brakes: they grip like static friction, enough to stop the wheel
      // within a step, but never more than the tyre's grip on the runway
      let Ff = -Math.sign(vf) * Math.min(Math.abs(vf) * 4000, 0.015 * N);
      if (mu > 0) Ff += THREE.MathUtils.clamp(-vf * (m * 0.45) / dt * 0.9, -mu * N, mu * N);
      const Fl = -THREE.MathUtils.clamp(vl * 9000, -0.8 * N, 0.8 * N);
      const f = new V3(0, N, 0).addScaledVector(wf, Ff).addScaledVector(wl, Fl);
      F.add(f);
      torque.add(new V3().crossVectors(r, f));
      if (w.name !== 'nose' && pv.y < -0.1) this.lastTouchRate = Math.max(this.lastTouchRate, -pv.y);
    }
    const wasGround = this._wasGround;
    this.onGround = groundHits > 0;
    if (this.onGround && !wasGround) {
      this.touchdown = this.time;
      if (this.lastTouchRate > 5.5) this.crash('Landed too hard');
    }
    if (!this.onGround) this.lastTouchRate = 0;
    this._wasGround = this.onGround;

    // outside pulls, such as a runway arresting cable
    if (this.extForceFn) F.add(this.extForceFn(this));

    // brakes on and almost still: park the jet completely so it doesn't creep
    if (this.onGround && brake > 0.5 && Math.hypot(this.vel.x, this.vel.z) < 0.05 && thrust < 0.5 * 0.6 * m * G) {
      F.x = 0; F.z = 0; this.vel.x = 0; this.vel.z = 0; this.omega.y = 0;
    }

    // integrate translation
    const acc = F.divideScalar(m);
    this.gLoad = acc.clone().add(new V3(0, G, 0)).dot(up) / G;
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    const vNow = this.vel.lengthSq() > 1 ? this.vel.clone().normalize() : fwd.clone();
    this.pathTurn = new V3().crossVectors(this.prevVhat, vNow).divideScalar(dt);
    this.prevVhat.copy(vNow);

    // integrate rotation: the flight controls pull the rates toward their targets, ground forces push on the inertia
    const tb = torque.applyQuaternion(q.clone().invert());
    const I = SPEC.inertia;
    this.omega.x += tb.x / I.x * dt; this.omega.y += tb.y / I.y * dt; this.omega.z += tb.z / I.z * dt;
    const k = 1 - Math.exp(-dt * (this.onGround ? 1.5 + 3 * eff : 2.5 + 5 * effHi));
    const blend = new V3(this.onGround ? 1 : 1, 1, 1);
    this.omega.x += (rate.x - this.omega.x) * k * blend.x * (this.onGround ? eff : 1);
    this.omega.y += (rate.y - this.omega.y) * k * (this.onGround ? 0.15 : 1);
    this.omega.z += (rate.z - this.omega.z) * (1 - Math.exp(-dt * (this.onGround ? 3 : 4 + 10 * effHi)));
    if (this.onGround) { this.omega.multiplyScalar(Math.exp(-dt * 0.8)); }
    const wv = this.omega.clone();
    const ang = wv.length() * dt;
    if (ang > 0) { const dq = new THREE.Quaternion().setFromAxisAngle(wv.normalize(), ang); this.quat.multiply(dq).normalize(); }

    // ground steering: the nose wheel turns the jet when rolling slowly
    // (handled by the wheel side forces above)

    this.checkCrash(acc);
  }

  checkCrash() {
    if (this.pos.y < -2) return this.crash('Hit the ground');
    if (this.hardPoints) {
      for (const hp of this.hardPoints) {
        const wp = this.pos.clone().add(hp.clone().sub(this.cg).applyQuaternion(this.quat));
        if (wp.y < 0.05) {
          if (hp.tail && this.vel.y > -3) { this.tailStrike = this.time; if (wp.y < -0.3) return this.crash('Dragged the tail on the runway'); continue; }
          return this.crash((this.gearPos ?? 1) < 0.98 && hp.belly ? 'Landed with the gear up' : 'Scraped the ground');
        }
      }
    }
    if (this.gLoad > 11 || this.gLoad < -5) this.crash('Overstressed the airframe');
  }

  crash(why) { this.crashed = true; this.crashReason = why; this.vel.set(0, 0, 0); this.omega.set(0, 0, 0); }
}
