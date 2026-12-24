// Procedural Web Audio sound engine (zero external audio files).
// Unlocked cleanly on first user interaction; handles wind, engine, boost, glider, footsteps, chimes, and chords.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.windGain = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.boostGain = null;
    this.stepTimer = 0;
  }

  unlock() {
    if (this.ready || typeof AudioContext === 'undefined') return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this._setupAmbience();
      this._setupEngine();
      this.ready = true;
    } catch {
      this.ready = false;
    }
  }

  _noiseBuffer() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _setupAmbience() {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer();
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.03;
    this.windFilter = filter;

    src.connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.ctx.destination);
    src.start();
  }

  _setupEngine() {
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 210;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(lpf);
    lpf.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();
  }

  update(dt, { inVehicle, speed, boosting, gliding, sprinting, grounded, height }) {
    if (!this.ready || !this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime;

    // Wind scales softly with altitude & gliding
    const altFactor = Math.min(1, Math.max(0, height / 45));
    const windTarget = 0.018 + altFactor * 0.03 + (gliding ? 0.065 : 0) + (boosting ? 0.04 : 0);
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.12);
    this.windFilter.frequency.setTargetAtTime(gliding ? 760 : 310 + altFactor * 220, now, 0.15);

    // Rover hum scales smoothly with speed
    if (inVehicle) {
      const sp = Math.min(1, Math.abs(speed) / 30);
      this.engineOsc.frequency.setTargetAtTime(48 + sp * 95 + (boosting ? 35 : 0), now, 0.08);
      this.engineGain.gain.setTargetAtTime(0.03 + sp * 0.055 + (boosting ? 0.035 : 0), now, 0.1);
    } else {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      if (grounded && speed > 1.5) {
        this.stepTimer -= dt;
        const interval = sprinting ? 0.28 : 0.42;
        if (this.stepTimer <= 0) {
          this.stepTimer = interval;
          this.playFootstep();
        }
      }
    }
  }

  playFootstep() {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110 + Math.random() * 28, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playMountToggle() {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.12);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playRelicPickup() {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playBeaconLit() {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [196.0, 293.66, 392.0, 493.88, 587.33];
    chord.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      const lpf = this.ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 1200;
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
      osc.connect(lpf);
      lpf.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 2.5);
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(this.muted ? 0 : 0.03, this.ctx.currentTime, 0.1);
    }
    if (this.engineGain && this.ctx && this.muted) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
    return this.muted;
  }
}
