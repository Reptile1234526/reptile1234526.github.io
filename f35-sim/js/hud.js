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

    // bandits: a red box on each, with its distance and a ring that fills while you're tagging it
    if (this.targets?.length) {
      for (const t of this.targets) {
        const v = t.pos.clone().project(camera);
        g.save(); g.strokeStyle = t.hot ? '#ffd23f' : '#ff5a4f'; g.fillStyle = g.strokeStyle; g.lineWidth = 2;
        g.font = '600 12px ui-monospace, Menlo, monospace'; g.textAlign = 'center';
        if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) {
          const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, r = 14;
          g.strokeRect(x - r, y - r, 2 * r, 2 * r);
          if (t.tag > 0) { g.beginPath(); g.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + t.tag * Math.PI * 2); g.stroke(); }
          if (t.hp != null) { g.fillRect(x - r, y - r - 7, 2 * r * t.hp, 3); }
          g.fillText(t.dist < 10000 ? `${Math.round(t.dist)} m` : `${(t.dist / 1000).toFixed(0)} km`, x, y + r + 14);
        } else {
          // off screen: an arrow at the edge pointing toward it
          let dx = v.x, dy = v.y; if (v.z > 1) { dx = -dx; dy = -dy; }
          const a = Math.atan2(-dy, dx), ex = cx + Math.cos(a) * (Math.min(w, h) * 0.42), ey = cy + Math.sin(a) * (Math.min(w, h) * 0.42);
          g.translate(ex, ey); g.rotate(a); g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -8); g.lineTo(-6, 8); g.closePath(); g.fill();
        }
        g.restore();
      }
    }

    // dogfight: score line, weapons, lock box and gun lead circle
    if (this.combat) {
      const cb = this.combat;
      if (cb.hurt > 0) { const gr = g.createRadialGradient(cx, cy, Math.min(w, h) * 0.3, cx, cy, Math.max(w, h) * 0.7); gr.addColorStop(0, 'rgba(255,0,0,0)'); gr.addColorStop(1, `rgba(255,30,20,${cb.hurt})`); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = GREEN; }
      g.save(); g.textAlign = 'center'; g.font = '700 14px ui-monospace, Menlo, monospace';
      g.fillStyle = cb.hp < 30 ? '#ff5a4f' : GREEN;
      g.fillText(`WAVE ${cb.wave}   SCORE ${cb.score}   HULL ${Math.ceil(cb.hp)}%`, cx, this.touch ? 128 : 82);
      g.fillStyle = GREEN; g.font = '600 13px ui-monospace, Menlo, monospace'; g.textAlign = 'left';
      g.fillText(`GUN ${cb.ammo}`, cx - 326, cy + 116); g.fillText(`MSL ${cb.msl}`, cx - 326, cy + 134);
      const proj = (p) => { const v = p.clone().project(camera); return v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 ? { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h } : null; };
      if (cb.lock) {
        const q = proj(cb.lock.pos);
        if (q) {
          g.strokeStyle = cb.lock.locked ? '#ff5a4f' : '#ffd23f'; g.lineWidth = 2; const r = 26 - 8 * cb.lock.progress;
          g.beginPath(); g.moveTo(q.x, q.y - r); g.lineTo(q.x + r, q.y); g.lineTo(q.x, q.y + r); g.lineTo(q.x - r, q.y); g.closePath(); g.stroke();
          g.fillStyle = g.strokeStyle; g.textAlign = 'center'; g.fillText(cb.lock.locked ? 'LOCK' : 'LOCKING', q.x, q.y - r - 8);
        }
      }
      if (cb.pipper) { const q = proj(cb.pipper); if (q) { g.strokeStyle = GREEN; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 16, 0, 7); g.stroke(); g.beginPath(); g.arc(q.x, q.y, 2, 0, 7); g.fillStyle = GREEN; g.fill(); } }
      g.restore();
    }

    // tilt steering: a small dial with the jet's bank (green) and the bank the phone asks for (white)
    if (this.tilt != null) {
      const bank = jet.euler().bank, dx = cx, dy = h - 70, r = 30;
      g.save(); g.lineWidth = 2; g.globalAlpha = 0.9;
      g.beginPath(); g.arc(dx, dy, r, Math.PI, 2 * Math.PI); g.stroke();
      const tick = (a, len, col) => { g.strokeStyle = col; g.beginPath(); g.moveTo(dx, dy); g.lineTo(dx + Math.sin(a) * len, dy - Math.cos(a) * len); g.stroke(); };
      tick(this.tilt, r + 6, '#fff'); tick(bank, r - 4, GREEN);
      g.restore();
    }

    // mouse aim: a circle where you're aiming and a cross where the nose points
    if (this.marks) {
      const proj = (p) => { const v = p.clone().project(camera); return v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 ? { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h } : null; };
      const a = proj(this.marks.aim), n = proj(this.marks.nose);
      g.save(); g.lineWidth = 2;
      if (n) { g.beginPath(); g.moveTo(n.x - 12, n.y); g.lineTo(n.x - 4, n.y); g.moveTo(n.x + 4, n.y); g.lineTo(n.x + 12, n.y); g.moveTo(n.x, n.y - 12); g.lineTo(n.x, n.y - 4); g.moveTo(n.x, n.y + 4); g.lineTo(n.x, n.y + 12); g.stroke(); }
      if (a) { g.strokeStyle = '#fff'; g.beginPath(); g.arc(a.x, a.y, 11, 0, 7); g.stroke(); g.beginPath(); g.arc(a.x, a.y, 1.5, 0, 7); g.fillStyle = '#fff'; g.fill(); }
      if (a && n && Math.hypot(a.x - n.x, a.y - n.y) > 30) { g.setLineDash([4, 6]); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.moveTo(n.x, n.y); g.lineTo(a.x, a.y); g.stroke(); g.setLineDash([]); }
      g.restore();
      if (this.marks.ground) { g.fillStyle = '#ffd23f'; g.font = '700 18px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText('PULL UP', cx, cy + 120); g.fillStyle = GREEN; }
    }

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
