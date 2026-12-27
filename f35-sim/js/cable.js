// Runway arresting cables: a wire stretched across the runway on rubber discs, with an energy absorber on each side.
// If the jet rolls over it with the tail hook down, the hook snags the wire and the jet is pulled to a stop.
import * as THREE from 'three';
import { RUNWAY } from './world.js';

const V3 = THREE.Vector3;
const HALF = RUNWAY.width / 2 + 6; // anchors sit just off the runway edges
const RUNOUT = 290;                 // metres of wire the absorbers let out

function rod(mat) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), mat); m.castShadow = true; return m; }
function stretch(m, a, b) { const d = b.clone().sub(a); m.position.copy(a).addScaledVector(d, 0.5); m.scale.set(1, d.length(), 1); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); }

export class Cables {
  constructor(scene, zs = [-800, 800]) {
    const wire = new THREE.MeshStandardMaterial({ color: '#2b2d2f', metalness: 0.6, roughness: 0.4 });
    const yellow = new THREE.MeshLambertMaterial({ color: '#f2c21b' });
    const rubber = new THREE.MeshLambertMaterial({ color: '#151515' });
    this.list = zs.map((z) => {
      const g = new THREE.Group(); scene.add(g);
      const left = new V3(HALF, 0.12, z), right = new V3(-HALF, 0.12, z);
      for (const a of [left, right]) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 4), yellow); box.position.set(a.x + Math.sign(a.x) * 3, 0.7, z); box.castShadow = true; g.add(box);
        // marker board so the cable is easy to spot from the air
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.6, 2.6), yellow); board.position.set(a.x + Math.sign(a.x) * 9, 1.4, z); g.add(board);
      }
      for (let x = -RUNWAY.width / 2 + 2; x < RUNWAY.width / 2; x += 4) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), rubber); disc.rotation.z = Math.PI / 2; disc.position.set(x, 0.1, z); g.add(disc);
      }
      const a = rod(wire), b = rod(wire); g.add(a, b);
      const c = { z, left, right, a, b, engaged: false, hold: null, runout: 0 };
      this.rest(c); return c;
    });
    this.prevTip = null;
  }

  rest(c) { const mid = new V3(0, 0.12, c.z); stretch(c.a, c.left, mid); stretch(c.b, mid, c.right); }

  // hookTip: world position of the hook's shoe; hookDown: the hook is fully lowered
  update(dt, jet, hookTip, hookDown) {
    let msg = '';
    for (const c of this.list) {
      if (!c.engaged && hookDown && this.prevTip && Math.abs(hookTip.x) < RUNWAY.width / 2 && hookTip.y < 0.5) {
        const crossed = (this.prevTip.z - c.z) * (hookTip.z - c.z) <= 0 && this.prevTip.z !== hookTip.z;
        const speed = Math.hypot(jet.vel.x, jet.vel.z);
        if (crossed && speed > 1 && speed < 95 && jet.pos.y < 4) {
          c.engaged = true; c.start = jet.pos.clone(); c.speed0 = speed; c.dir = new V3(jet.vel.x, 0, jet.vel.z).normalize();
          msg = `Cable caught at ${Math.round(speed * 1.944)} knots!`;
          // the cable slows the jet: just enough pull to stop it within the wire's runout, up to about 3 g
          jet.extForceFn = (j) => {
            const v = new V3(j.vel.x, 0, j.vel.z), sp = v.length();
            const used = j.pos.clone().sub(c.start).dot(c.dir); c.runout = used;
            const left = Math.max(4, RUNOUT - used);
            if (sp < 0.2) { j.vel.x = 0; j.vel.z = 0; return new V3(); }
            const a = Math.min(3 * 9.81, (sp * sp) / (2 * left) + 1.5);
            return v.normalize().multiplyScalar(-a * j.mass);
          };
        }
      }
      if (c.engaged) {
        stretch(c.a, c.left, hookTip); stretch(c.b, hookTip, c.right);
        if (!hookDown) { c.engaged = false; jet.extForceFn = null; this.rest(c); msg = 'Hook up: cable released'; }
        else if (Math.hypot(jet.vel.x, jet.vel.z) < 0.2 && !c.stoppedSaid) { c.stoppedSaid = true; msg = `Stopped by the cable in ${Math.round(c.runout)} m. Press H to raise the hook`; }
      } else c.stoppedSaid = false;
    }
    this.prevTip = hookTip.clone();
    return msg;
  }

  reset(jet) { for (const c of this.list) { c.engaged = false; c.stoppedSaid = false; this.rest(c); } if (jet) jet.extForceFn = null; this.prevTip = null; }
}
