// Touch controls for phones and tablets: a stick (left thumb), a throttle slider, rudder and brake buttons (right thumb),
// and a few quick buttons. They show only on touch screens.
export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export function buildTouch(input, act) {
  document.body.classList.add('touch');
  const el = (tag, cls, html, parent = document.body) => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
  const t = input.touch = { stick: null, yaw: 0, brake: 0, throttle: null };

  // stick: drag the knob; down is stick back (nose up), like a real stick
  const pad = el('div', 'tpad', '<div class="tknob"></div>'), knob = pad.firstChild;
  const R = 56;
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); pad.dataset.id = e.pointerId; move(e); e.preventDefault(); });
  const move = (e) => {
    if (String(e.pointerId) !== pad.dataset.id) return;
    const r = pad.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / R, y = (e.clientY - (r.top + r.height / 2)) / R;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
    const ex = (v) => Math.sign(v) * Math.abs(v) ** 1.5; // finer near the centre
    t.stick = { roll: ex(x), pitch: ex(y) };
  };
  const release = (e) => { if (String(e.pointerId) !== pad.dataset.id) return; pad.dataset.id = ''; t.stick = { roll: 0, pitch: 0 }; knob.style.transform = ''; setTimeout(() => { if (!pad.dataset.id) t.stick = null; }, 50); };
  pad.addEventListener('pointermove', move); pad.addEventListener('pointerup', release); pad.addEventListener('pointercancel', release);

  // throttle: slide the handle up for more power; the top band is afterburner
  const thr = el('div', 'tthr', '<div class="tab">AB</div><div class="tfill"></div><div class="thandle"></div><span>THR</span>');
  const fill = thr.querySelector('.tfill'), handle = thr.querySelector('.thandle');
  const setThr = (e) => {
    if (String(e.pointerId) !== thr.dataset.id) return;
    const r = thr.getBoundingClientRect();
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 14) / (r.height - 28)));
    t.throttle = v; input.manualThrottle = true;
  };
  thr.addEventListener('pointerdown', (e) => { thr.setPointerCapture(e.pointerId); thr.dataset.id = e.pointerId; setThr(e); e.preventDefault(); });
  thr.addEventListener('pointermove', setThr);
  const thrUp = (e) => { if (String(e.pointerId) === thr.dataset.id) { thr.dataset.id = ''; t.throttle = null; } };
  thr.addEventListener('pointerup', thrUp); thr.addEventListener('pointercancel', thrUp);
  t.showThrottle = (v) => { const b = `calc((100% - 28px) * ${v.toFixed(3)})`; handle.style.bottom = b; fill.style.height = `calc((100% - 28px) * ${v.toFixed(3)} + 14px)`; };

  // hold buttons: rudder left/right and wheel brakes
  const hold = (cls, label, on, off) => {
    const b = el('button', 'thold ' + cls, label);
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); b.classList.add('on'); on(); e.preventDefault(); });
    const up = () => { b.classList.remove('on'); off(); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  };
  hold('trl', '◀', () => { t.yaw = -1; }, () => { if (t.yaw < 0) t.yaw = 0; });
  hold('trr', '▶', () => { t.yaw = 1; }, () => { if (t.yaw > 0) t.yaw = 0; });
  hold('tbrk', 'BRAKE', () => { t.brake = 1; }, () => { t.brake = 0; });

  // quick buttons in the top corners, clear of the heading tape
  const quick = (cls, list) => {
    const bar = el('div', 'tbar ' + cls);
    for (const [a, label] of list) {
      const b = el('button', 'tq', label, bar); b.dataset.a = a;
    }
  };
  quick('tbl', [['menu', 'Menu'], ['gear', 'Gear'], ['camCycle', 'Camera'], ['tilt', 'Tilt']]);
  t.tiltBtn = document.querySelector('.tq[data-a="tilt"]');
  quick('tbr', [['flaps', 'Flaps'], ['parking', 'Park brake'], ['start', 'Engine']]);
}

// Tilt steering: the phone's tilt sensor becomes the stick. Tilt like a steering wheel to roll,
// tip the top toward you to lift the nose. "Level" is however the phone was held when Tilt was turned on.
export function upInScreen(alpha, beta, gamma, screenAngle) {
  const r = Math.PI / 180, b = beta * r, g = gamma * r, a = screenAngle * r;
  // world "up" seen from the phone (W3C device axes: x right, y top, z out of the screen)
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g);
  // turn it into the screen's axes, which turn with the phone in landscape
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a), z };
}
export function tiltAngles(u) {
  return { roll: Math.atan2(-u.x, Math.hypot(u.y, u.z)) * 180 / Math.PI, back: Math.atan2(u.z, u.y) * 180 / Math.PI };
}
export class Tilt {
  constructor(t, say) { this.t = t; this.say = say; this.on = false; this.zero = null; this.last = 0; this.onEv = (e) => this.read(e); }
  screenAngle() { return (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0); }
  read(e) {
    if (e.beta == null || e.gamma == null) return;
    this.last = performance.now();
    const a = tiltAngles(upInScreen(e.alpha || 0, e.beta, e.gamma, this.screenAngle()));
    if (!this.zero) this.zero = a;
    const dz = (v, dead, full) => { const s = Math.sign(v), m = Math.max(0, Math.abs(v) - dead) / (full - dead); return s * Math.min(1, m) ** 1.4; };
    let back = a.back - this.zero.back; if (back > 180) back -= 360; if (back < -180) back += 360;
    this.t.tilt = { roll: dz(a.roll - this.zero.roll, 2, 22), pitch: dz(-back, 2, 25) };
  }
  async toggle() {
    if (this.on) { this.stop(); this.say('Tilt steering off'); return; }
    const D = window.DeviceOrientationEvent;
    if (!D) { this.say("This device doesn't have a tilt sensor the page can read"); return; }
    if (typeof D.requestPermission === 'function') {
      // both requests start inside the tap, which iPhone needs before it shows its "Allow" box
      const asks = [D.requestPermission()];
      if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') asks.push(DeviceMotionEvent.requestPermission());
      const res = await Promise.allSettled(asks);
      const r = res[0];
      if (r.status === 'rejected') { this.say("The app showing this page blocks the tilt sensor, so iPhone can't ask you (" + (r.reason?.name || 'blocked') + ')', 7000); return; }
      if (r.value !== 'granted') { this.say("Tilt was turned down without asking you. The app showing this page doesn't allow the tilt sensor", 7000); return; }
    }
    this.on = true; this.zero = null; this.last = 0; this.t.tilt = null;
    addEventListener('deviceorientation', this.onEv);
    this.t.tiltBtn?.classList.add('on'); if (this.t.tiltBtn) this.t.tiltBtn.textContent = 'Tilt on';
    this.say("Tilt steering on. Hold the phone how you like, and that's level");
    setTimeout(() => { if (this.on && !this.last) { this.stop(); this.say("No tilt readings came through, so tilt steering is off", 7000); } }, 2000);
  }
  stop() {
    this.on = false; this.t.tilt = null; removeEventListener('deviceorientation', this.onEv);
    this.t.tiltBtn?.classList.remove('on'); if (this.t.tiltBtn) this.t.tiltBtn.textContent = 'Tilt';
  }
}
