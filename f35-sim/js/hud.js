// Green heads-up display drawn on a 2D canvas over the 3D view: pitch ladder, flight path marker,
// heading tape, speed and altitude boxes, and a status line.
import * as THREE from 'three';

const GREEN = '#5dff8f';

export class Hud {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.resize(); addEventListener('resize', () => this.resize()); }
  resize() {
    const d = Math.min(2, devicePixelRatio || 1); this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; this.d = d;
    // shrink the HUD on small screens like phones
    this.k = Math.max(0.62, Math.min(1, innerWidth / 900, innerHeight / 560));
  }

  draw(jet, camera, mode, msg) {
    const g = this.g, d = this.d, W = this.cv.width, H = this.cv.height;
    g.clearRect(0, 0, W, H);
    const k = this.k || 1;
    g.save(); g.scale(d * k, d * k);
    const w = W / d / k, h = H / d / k, cx = w / 2, cy = h / 2;
    g.strokeStyle = GREEN; g.fillStyle = GREEN; g.lineWidth = 1.6; g.font = '600 14px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3;
    const { pitch, heading, bank } = jet.euler();
    const fovPx = (H / d / k) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const pxPerDeg = fovPx * Math.PI / 180;

    if (mode === 'cockpit') {
      // pitch ladder, rolled with the jet
      g.save(); g.beginPath(); g.rect(cx - 220, cy - 200, 440, 400); g.clip();
      g.translate(cx, cy); g.rotate(-bank);
      const p = THREE.MathUtils.radToDeg(pitch);
      for (let a = -90; a <= 90; a += 5) {
        const y = (p - a) * pxPerDeg; if (Math.abs(y) > 260) continue;
        const wide = a === 0 ? 150 : 70;
        g.setLineDash(a < 0 ? [8, 6] : []);
        g.beginPath(); g.moveTo(-wide, y); g.lineTo(-28, y); g.moveTo(28, y); g.lineTo(wide, y); g.stroke();
        if (a !== 0) { g.textAlign = 'right'; g.fillText(Math.abs(a), -wide - 6, y); g.textAlign = 'left'; g.fillText(Math.abs(a), wide + 6, y); }
      }
      g.setLineDash([]); g.restore();

      // flight path marker: where the jet is actually going
      if (jet.vel.length() > 20) {
        const vb = jet.vel.clone().applyQuaternion(jet.quat.clone().invert()).normalize();
        const fx = Math.atan2(-vb.x, vb.z) * 180 / Math.PI, fy = Math.atan2(vb.y, vb.z) * 180 / Math.PI;
        const mx = cx + fx * pxPerDeg, my = cy - fy * pxPerDeg;
        g.beginPath(); g.arc(mx, my, 8, 0, 7); g.moveTo(mx - 20, my); g.lineTo(mx - 8, my); g.moveTo(mx + 8, my); g.lineTo(mx + 20, my); g.moveTo(mx, my - 8); g.lineTo(mx, my - 16); g.stroke();
      }
      // waterline (where the nose points)
      g.beginPath(); g.moveTo(cx - 24, cy); g.lineTo(cx - 10, cy); g.lineTo(cx - 5, cy + 6); g.lineTo(cx, cy); g.lineTo(cx + 5, cy + 6); g.lineTo(cx + 10, cy); g.lineTo(cx + 24, cy); g.stroke();
    }

    // heading tape
    g.save(); g.beginPath(); g.rect(cx - 160, 18, 320, 40); g.clip();
    for (let a = Math.floor(heading / 5) * 5 - 40; a <= heading + 40; a += 5) {
      const x = cx + (a - heading) * 4; const big = a % 10 === 0;
      g.beginPath(); g.moveTo(x, 40); g.lineTo(x, big ? 30 : 35); g.stroke();
      if (big) { g.textAlign = 'center'; g.fillText(String(((a % 360) + 360) % 360 / 10 | 0).padStart(2, '0'), x, 50); }
    }
    g.restore();
    g.beginPath(); g.moveTo(cx, 22); g.lineTo(cx - 5, 14); g.lineTo(cx + 5, 14); g.closePath(); g.fill();

    // speed and altitude
    const kt = jet.ias * 1.94384, ft = (jet.pos.y - 1.98) * 3.28084;
    const box = (x, val, label, align) => {
      g.strokeRect(x - 46, cy - 16, 92, 32); g.textAlign = 'center'; g.font = '700 18px ui-monospace, Menlo, monospace'; g.fillText(val, x, cy);
      g.font = '600 12px ui-monospace, Menlo, monospace'; g.fillText(label, x, cy + 30);
    };
    box(cx - 280, Math.round(kt), 'KNOTS'); box(cx + 280, Math.round(Math.max(0, ft)), 'FEET');
    g.font = '600 13px ui-monospace, Menlo, monospace'; g.textAlign = 'left';
    const lx = cx - 326;
    g.fillText(`M ${jet.mach.toFixed(2)}`, lx, cy + 62);
    g.fillText(`G ${jet.gLoad.toFixed(1)}`, lx, cy + 80);
    g.fillText(`α ${THREE.MathUtils.radToDeg(jet.alpha).toFixed(0)}°`, lx, cy + 98);
    const vs = jet.vel.y * 196.85;
    g.textAlign = 'right'; g.fillText(`${vs >= 0 ? '+' : ''}${Math.round(vs / 10) * 10} ft/min`, cx + 326, cy + 62);

    // bottom status strip
    g.textAlign = 'center'; g.font = '600 13px ui-monospace, Menlo, monospace';
    const e = jet.engine;
    const eng = e.starting > 0 ? 'ENGINE STARTING' : e.running ? (e.ab ? 'AFTERBURNER' : `THRUST ${Math.round(jet.thrust / 1000)} kN`) : 'ENGINE OFF';
    const gear = jet.gearPos > 0.99 ? 'GEAR DOWN' : jet.gearPos < 0.01 ? 'GEAR UP' : 'GEAR MOVING';
    const parts = [eng, `THROTTLE ${Math.round((this.throttle ?? 0) * 100)}%`, gear, `FLAPS ${Math.round(jet.flaps * 100)}%`, `FUEL ${Math.round(jet.fuel)} kg`];
    if (jet.airbrake > 0.5) parts.push('AIRBRAKE');
    if (jet.parkingBrake) parts.push('PARKING BRAKE');
    if (this.auto) parts.push('SPEED MATCH');
    // on touch screens the controls fill the bottom corners, so the status line goes under the heading tape
    const sy = this.touch ? 80 : h - 26, my = this.touch ? 104 : h - 58;
    g.fillText(parts.join('   ·   '), cx, sy);
    if (jet.stalled && !jet.onGround) { g.fillStyle = '#ffd23f'; g.font = '700 22px ui-monospace, Menlo, monospace'; g.fillText('STALL', cx, cy + 150); }
    if (msg) { g.fillStyle = '#fff'; g.font = '600 16px system-ui, sans-serif'; g.fillText(msg, cx, my); }
    g.restore();
  }
}
