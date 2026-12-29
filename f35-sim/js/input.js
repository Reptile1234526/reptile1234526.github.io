// Keyboard, mouse and gamepad. Stick and rudder ease in and back to centre so a keypress feels like a real control.
export const KEYS = [
  ['W / S or ↑ / ↓', 'Stick forward / back (nose down / up)'],
  ['A / D or ← / →', 'Roll left / right'],
  ['Q / E', 'Rudder and nose-wheel steering'],
  ['Shift / Z', 'Throttle up / down (tap for small changes, hold for big ones; top 8% is afterburner)'],
  ['Mouse', 'Mouse aim (on to start with): point where you want to go and the jet flies there. Click the view to lock the mouse'],
  ['Space (hold)', 'Look around without changing where you aim'],
  ['8', 'Mouse aim on or off'],
  ['7', 'Speed match: holds your speed, or the tanker\'s when you\'re behind it'],
  ['I', 'Start the engine'],
  ['B (hold)', 'Wheel brakes'],
  ['P', 'Parking brake'],
  ['G', 'Landing gear'],
  ['F', 'Flaps'],
  ['V', 'Airbrake (rudders toe in)'],
  ['C', 'Canopy'],
  ['K', 'Boarding ladder'],
  ['H', 'Tail hook'],
  ['L / O / N', 'Position, formation and landing lights'],
  ['U / J / Y', 'Refuel door, belly doors, shoulder door'],
  ['M', 'Visor'],
  ['1 2 3 4', 'Chase, cockpit, orbit and tower cameras'],
  ['5', 'Start behind the tanker to refuel'],
  ['6', 'Start on final for a cable-catch landing'],
  ['9', 'Intercept: chase three red bandits and tag each one from behind'],
  ['0', 'Dogfight: an arcade game with waves of bandits that shoot back'],
  ['Left mouse / Ctrl', 'Dogfight: fire the gun (aim with the lead circle)'],
  ['Right click / Enter', 'Dogfight: fire a missile (it homes in once the box says LOCK)'],
  ['X', 'Day, sunset or night'],
  ['Mouse drag', 'With mouse aim off: look around (turns the pilot\'s head in the cockpit)'],
  ['R', 'Start over on the runway'],
  ['T', 'Start in the air'],
  ['Esc', 'Pause and show this list'],
];

const ACTIONS = { KeyG: 'gear', KeyF: 'flaps', KeyV: 'airbrake', KeyC: 'canopy', KeyK: 'ladder', KeyH: 'hook', KeyL: 'nav', KeyO: 'formation', KeyN: 'landing',
  KeyU: 'refuel', KeyJ: 'belly', KeyY: 'shoulder', KeyM: 'visor', KeyI: 'start', KeyP: 'parking', KeyR: 'reset', KeyT: 'air',
  KeyX: 'time', Digit7: 'autoThrottle', Digit8: 'mouseAim', Digit9: 'interceptMission', Digit0: 'dogfightMission', Digit5: 'refuelMission', Digit6: 'cableMission', Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', Digit4: 'cam4', Escape: 'pause' };

export class Input {
  constructor(el, onAction) {
    this.down = new Set(); this.onAction = onAction;
    this.c = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0 };
    this.look = { x: 0, y: 0 }; this.orbit = { yaw: 0.6, pitch: 0.25, dist: 24 };
    addEventListener('keydown', (e) => {
      if (e.target.closest && e.target.closest('input,textarea,select')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat && ACTIONS[e.code]) onAction(ACTIONS[e.code]);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    // dogfight: left mouse button fires the gun, right click (or Enter) fires a missile
    el.addEventListener('mousedown', (e) => { if (e.button === 0) this.fire = true; if (e.button === 2) this.missileQ = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.fire = false; });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (e.code === 'Enter' && !e.repeat) this.missileQ = true; });
    addEventListener('blur', () => this.down.clear());
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (this.mouseAim) return; drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!drag || this.mouseAim) return;
      const dx = (e.clientX - drag.x) / innerWidth, dy = (e.clientY - drag.y) / innerHeight; drag = { x: e.clientX, y: e.clientY };
      this.orbit.yaw -= dx * 4; this.orbit.pitch = Math.max(-0.2, Math.min(1.4, this.orbit.pitch + dy * 3));
      this.look.x = Math.max(-1, Math.min(1, this.look.x - dx * 3)); this.look.y = Math.max(-1, Math.min(1, this.look.y - dy * 3));
      this.dragging = true;
    });
    const end = () => { drag = null; this.dragging = false; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.orbit.dist = Math.max(8, Math.min(120, this.orbit.dist * (1 + e.deltaY * 0.001))); }, { passive: false });
  }

  update(dt) {
    const k = (...codes) => codes.some((c) => this.down.has(c));
    const axis = (neg, pos) => (pos ? 1 : 0) - (neg ? 1 : 0);
    const ease = (cur, target, rate) => cur + Math.max(-rate * dt, Math.min(rate * dt, target - cur));
    const c = this.c;
    c.pitch = ease(c.pitch, axis(k('KeyW', 'ArrowUp'), k('KeyS', 'ArrowDown')), 2.5);
    c.roll = ease(c.roll, axis(k('KeyA', 'ArrowLeft'), k('KeyD', 'ArrowRight')), 3);
    c.yaw = ease(c.yaw, axis(k('KeyQ'), k('KeyE')), 2.5);
    // slow at first, faster if held, so small changes are easy
    const th = k('ShiftLeft', 'ShiftRight') ? 1 : k('KeyZ') ? -1 : 0;
    this.thHeld = th ? (this.thHeld || 0) + dt : 0;
    if (th) { this.manualThrottle = true; c.throttle = Math.max(0, Math.min(1, c.throttle + th * dt * (this.thHeld < 0.6 ? 0.08 : 0.35))); }
    c.brake = k('KeyB') ? 1 : 0;
    // touch screen: the on-screen stick, throttle slider, rudder and brake buttons
    const t = this.touch;
    if (t) {
      if (t.stick) { c.pitch = t.stick.pitch; c.roll = t.stick.roll; }
      else if (t.tilt) { c.pitch = t.tilt.pitch; if (t.onGround && !t.yaw) c.yaw = Math.max(-1, Math.min(1, t.tilt.rollDeg / 18)); } // roll is set from the bank in main.js
      if (t.yaw) c.yaw = ease(c.yaw, t.yaw, 5);
      // on the ground, moving the stick sideways steers the nose wheel too
      else if (t.onGround && t.stick) c.yaw = t.stick.roll;
      if (t.throttle !== null && t.throttle !== undefined) c.throttle = t.throttle;
      c.brake = Math.max(c.brake, t.brake);
    }
    // gamepad: left stick = stick, right stick X = rudder, triggers = throttle
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
    if (pad) {
      const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
      if (dz(pad.axes[0]) || dz(pad.axes[1])) { c.roll = dz(pad.axes[0]); c.pitch = dz(pad.axes[1]); }
      if (dz(pad.axes[2])) c.yaw = dz(pad.axes[2]);
      const rt = pad.buttons[7]?.value || 0, lt = pad.buttons[6]?.value || 0;
      c.throttle = Math.max(0, Math.min(1, c.throttle + (rt - lt) * dt * 0.5));
      if (pad.buttons[0]?.pressed) c.brake = 1;
    }
    if (!this.dragging) { this.look.x *= Math.exp(-dt * 2); this.look.y *= Math.exp(-dt * 2); }
  }
}
