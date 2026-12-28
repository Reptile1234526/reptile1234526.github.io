// Mouse aim: the mouse moves an aim point (and the camera) instead of the stick.
// An autopilot then flies the jet toward the aim point: it rolls so the aim point is "above" the cockpit,
// pulls toward it, and levels the wings as the nose arrives. Keys still take over any axis you press.
import * as THREE from 'three';
const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class MouseAim {
  constructor(canvas, say) {
    this.canvas = canvas; this.say = say;
    this.on = false; this.sens = 0.0022; // radians per pixel
    this.aim = new V3(0, 0, 1);  // where you want to fly
    this.view = new V3(0, 0, 1); // where the camera looks (follows the aim, or your free look)
    this.free = false; this.freeDir = new V3(0, 0, 1);
    this.lockFailed = false;
    document.addEventListener('mousemove', (e) => this.move(e));
    canvas.addEventListener('click', () => this.lock());
    document.addEventListener('pointerlockerror', () => {
      if (!this.lockFailed) this.say('This page can\'t lock the mouse, so keep the pointer inside the window', 5000);
      this.lockFailed = true;
    });
    addEventListener('keydown', (e) => { if (e.code === 'Space' && this.on && !e.repeat) { this.free = true; this.freeDir.copy(this.view); } });
    addEventListener('keyup', (e) => { if (e.code === 'Space') this.free = false; });
    addEventListener('blur', () => { this.free = false; });
  }
  get locked() { return document.pointerLockElement === this.canvas; }
  lock() { if (this.on && !this.locked && !this.lockFailed) { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} } }
  unlock() { if (this.locked) document.exitPointerLock(); }
  set(on, jet) {
    this.on = on; document.body.classList.toggle('maim', on);
    if (on) { this.reset(jet); this.lock(); } else this.unlock();
  }
  reset(jet) { const { fwd } = jet.axes(); this.aim.copy(fwd); this.view.copy(fwd); this.free = false; }

  move(e) {
    if (!this.on) return;
    // with the mouse locked every movement counts; without it, only while the pointer is over the view
    if (!this.locked && e.target !== this.canvas) return;
    const d = this.free ? this.freeDir : this.aim;
    rotate(d, -(e.movementX || 0) * this.sens, -(e.movementY || 0) * this.sens);
  }

  // the camera direction, eased toward the aim (or the free look direction)
  update(dt) {
    const target = this.free ? this.freeDir : this.aim;
    this.view.lerp(target, 1 - Math.exp(-dt * (this.free ? 14 : 9))).normalize();
  }

  // turn the aim point into stick, roll and rudder
  fly(jet, c, keys) {
    const { fwd, up, left } = jet.axes();
    const right = left.clone().negate();
    const a = this.aim;
    // steer where the jet is actually going (its flight path), not just the nose, so it doesn't sink below the aim
    const spd = jet.vel.length();
    const ref = !jet.onGround && spd > 40 ? jet.vel.clone().divideScalar(spd) : fwd;
    const asin = (v) => Math.asin(clamp(v, -1, 1));
    const ahead = a.dot(fwd) > 0;
    const yErr = asin(a.dot(up)) - asin(ref.dot(up)), xErr = asin(a.dot(right)) - asin(ref.dot(right));
    const off = Math.acos(clamp(a.dot(ref), -1, 1)); // angle between the flight path and the aim point
    // well behind or to the side: use the full direction so the roll picks the short way round
    const y = ahead ? yErr : a.dot(up), x = ahead ? xErr : a.dot(right);
    const pitchErr = ahead ? yErr : Math.atan2(a.dot(up), 0.05);
    const yawErr = ahead ? xErr : Math.sign(x) * 1;
    let pitch, roll, yaw;
    if (jet.onGround) {
      // on the runway: steer with the nose wheel, lift the nose when you aim above the horizon
      roll = 0; yaw = clamp(yawErr * 4, -1, 1);
      pitch = pitchErr > 0.01 ? clamp(pitchErr * 5, 0, 1) : 0;
    } else {
      const bank = jet.euler().bank; // + = right wing down
      // how far to roll to put the aim point straight "up" from the cockpit; for a point a little below, push instead of rolling over
      const phi = off > 0.6 ? Math.atan2(x, y) : Math.atan2(x, Math.abs(y));
      const w = smooth(off, THREE.MathUtils.degToRad(2), THREE.MathUtils.degToRad(14));
      // close to the aim point: a small bank toward it, so it settles right on it instead of a little to one side
      const fineBank = clamp(xErr * 6, -0.5, 0.5);
      roll = clamp(2.2 * (w * phi + (1 - w) * (fineBank - bank) * 0.8), -1, 1);
      // pull mostly once the wings are lined up; near the aim point, fine pitch corrections
      const lined = w > 0.5 ? Math.max(0.25, Math.cos(phi)) : 1;
      pitch = clamp(pitchErr * 9, -0.55, 1) * lined;
      yaw = clamp(yawErr * 2.5, -0.4, 0.4) * (1 - 0.8 * w);
      // keep it out of a stall
      if (jet.alpha > THREE.MathUtils.degToRad(19) && pitch > 0) pitch *= 0.3;
      // don't fly into the ground with the gear up
      // height needed to pull out of the current descent at about 3.5 g, plus a margin
      const agl = jet.pos.y - 2, sp = jet.vel.length(), gamma = Math.asin(clamp(jet.vel.y / Math.max(sp, 1), -1, 1));
      const need = gamma < 0 ? sp * sp / (3 * 9.81) * (1 - Math.cos(gamma)) + 80 + sp * 1.0 : 0;
      // once it starts pulling up it keeps going until the jet is climbing again
      if (jet.gearPos < 0.5 && (agl < need || (this.ground && gamma < 0.05 && agl < 600))) {
        this.ground = true; roll = clamp(-bank * 2.5, -1, 1); pitch = Math.abs(bank) < 1.2 ? 1 : 0;
      } else this.ground = false;
    }
    if (!keys.pitch) c.pitch = pitch;
    if (!keys.roll) c.roll = roll;
    if (!keys.yaw) c.yaw = yaw;
    return { off };
  }
}

// turn a direction left/right around the world's up, and up/down around its own side axis
function rotate(d, yaw, pitch) {
  d.applyAxisAngle(UP, yaw);
  const side = new V3().crossVectors(d, UP);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const before = d.clone();
  d.applyAxisAngle(side, pitch).normalize();
  if (Math.abs(d.y) > 0.985) d.copy(before); // stop just short of straight up or down
}
