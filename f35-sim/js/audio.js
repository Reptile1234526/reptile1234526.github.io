// Engine sound made on the fly: a turbine whine plus a roar that grows with thrust, and a rumble in afterburner.
export class EngineSound {
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try {
      const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0); let last = 0;
      for (let i = 0; i < d.length; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 6; }
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      this.roarF = ctx.createBiquadFilter(); this.roarF.type = 'lowpass'; this.roarF.frequency.value = 400;
      this.roar = ctx.createGain(); this.roar.gain.value = 0;
      src.connect(this.roarF).connect(this.roar).connect(ctx.destination); src.start();
      this.whine = ctx.createOscillator(); this.whine.type = 'sawtooth'; this.whine.frequency.value = 200;
      const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 8; wf.frequency.value = 2000; this.wf = wf;
      this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
      this.whine.connect(wf).connect(this.whineG).connect(ctx.destination); this.whine.start();
    } catch (e) { this.ctx = null; }
  }
  update(rpm, ab, muted, inside) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = muted ? 0 : 1, damp = inside ? 0.5 : 1;
    this.roar.gain.setTargetAtTime(v * damp * (rpm * rpm * 0.5 + (ab ? 0.35 : 0)), t, 0.1);
    this.roarF.frequency.setTargetAtTime(250 + rpm * 900 + (ab ? 600 : 0), t, 0.1);
    this.whine.frequency.setTargetAtTime(120 + rpm * 900, t, 0.1);
    this.wf.frequency.setTargetAtTime(800 + rpm * 3200, t, 0.1);
    this.whineG.gain.setTargetAtTime(v * damp * Math.min(0.06, rpm * 0.08), t, 0.1);
  }
}
