/* src/audio.js — Procedural Web Audio synthesizer for 暗夜无双 */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.muted = false;
      this.hostMuted = false;
      this.userMuted = false;
      this.active = true;
      this.isDemo = true;
      this.lastCue = Object.create(null);
      this.xpCombo = 0;
      this.xpComboAt = 0;
      this.noiseBuffer = null;
    }

    ensure() {
      if (this.ctx) return this.ctx;
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.effectiveGain();
        this.master.connect(this.ctx.destination);
      } catch (e) {
        this.ctx = null;
      }
      return this.ctx;
    }

    effectiveGain() {
      if (!this.active || this.hostMuted || this.userMuted) return 0;
      return this.isDemo ? 0.24 : 0.42;
    }

    syncGain() {
      this.muted = this.hostMuted || this.userMuted;
      if (!this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const g = this.effectiveGain();
      try {
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(g, now, 0.025);
        if (g === 0 && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        } else if (g > 0 && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      } catch (e) {}
    }

    unlock() {
      const ctx = this.ensure();
      if (!ctx) return;
      if (this.effectiveGain() > 0 && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this.syncGain();
    }

    setActive(on) {
      this.active = !!on;
      if (this.active) this.unlock();
      else this.syncGain();
    }

    setDemo(demo) {
      this.isDemo = !!demo;
      this.syncGain();
    }

    setHostMute(muted) {
      this.hostMuted = !!muted;
      if (!this.hostMuted) this.unlock();
      else this.syncGain();
    }

    toggleUserMute() {
      this.userMuted = !this.userMuted;
      if (!this.userMuted) this.unlock();
      else this.syncGain();
      return this.userMuted;
    }

    canPlay(key, minGapMs) {
      if (!this.active || this.hostMuted || this.userMuted) return false;
      if (!this.ctx || this.ctx.state !== 'running') return false;
      const now = performance.now();
      if (this.lastCue[key] && now - this.lastCue[key] < minGapMs) return false;
      this.lastCue[key] = now;
      return true;
    }

    getNoise() {
      if (this.noiseBuffer || !this.ctx) return this.noiseBuffer;
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, Math.floor(sr * 0.25), sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
      return buf;
    }

    tone(type, f0, f1, dur, vol, delay = 0) {
      const ctx = this.ctx;
      if (!ctx || !this.master) return;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, f0), t);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    noise(freq, q, dur, vol, delay = 0) {
      const ctx = this.ctx;
      const buf = this.getNoise();
      if (!ctx || !this.master || !buf) return;
      const t = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(freq, t);
      filter.Q.setValueAtTime(q, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    playWind() {
      if (!this.canPlay('wind', 95)) return;
      this.tone('triangle', 640, 290, 0.09, 0.14);
      this.noise(1600, 2.2, 0.07, 0.08);
    }

    playFire() {
      if (!this.canPlay('fire', 140)) return;
      this.tone('sawtooth', 190, 58, 0.18, 0.2);
      this.noise(480, 1.0, 0.16, 0.16);
    }

    playLightning() {
      if (!this.canPlay('zap', 110)) return;
      this.tone('sawtooth', 1180, 320, 0.09, 0.15);
      this.tone('square', 820, 1420, 0.06, 0.08, 0.03);
    }

    playFrost() {
      if (!this.canPlay('frost', 160)) return;
      this.tone('sine', 1240, 1780, 0.14, 0.14);
      this.tone('triangle', 880, 620, 0.18, 0.11, 0.04);
    }

    playSlash() {
      if (!this.canPlay('slash', 100)) return;
      this.tone('sawtooth', 240, 95, 0.12, 0.19);
      this.noise(950, 1.4, 0.10, 0.13);
    }

    playSlam() {
      if (!this.canPlay('slam', 180)) return;
      this.tone('sine', 135, 36, 0.26, 0.30);
      this.noise(280, 0.9, 0.22, 0.20);
    }

    playSummonShot() {
      if (!this.canPlay('summon', 115)) return;
      this.tone('sine', 740, 1080, 0.07, 0.09);
    }

    playHit(crit) {
      if (!this.canPlay(crit ? 'crit' : 'hit', crit ? 65 : 55)) return;
      if (crit) {
        this.tone('triangle', 520, 960, 0.08, 0.16);
      } else {
        this.tone('triangle', 260, 140, 0.05, 0.08);
      }
    }

    playKill(big) {
      if (!this.canPlay(big ? 'killBig' : 'kill', big ? 110 : 60)) return;
      if (big) {
        this.tone('sawtooth', 220, 68, 0.24, 0.22);
        this.tone('triangle', 520, 880, 0.20, 0.18, 0.05);
      } else {
        this.tone('sine', 420, 690, 0.08, 0.11);
      }
    }

    playPickup(isGold) {
      if (!this.canPlay(isGold ? 'gold' : 'xp', 45)) return;
      const now = performance.now();
      if (now - this.xpComboAt > 480) this.xpCombo = 0;
      this.xpComboAt = now;
      const scale = [523, 587, 659, 784, 880, 1046, 1175];
      const freq = scale[this.xpCombo % scale.length];
      this.xpCombo++;
      if (isGold) {
        this.tone('sine', 1046, 1568, 0.09, 0.13);
      } else {
        this.tone('sine', freq, freq * 1.18, 0.07, 0.10);
      }
    }

    playWarn() {
      if (!this.canPlay('warn', 240)) return;
      this.tone('square', 440, 560, 0.08, 0.07);
    }

    playHurt() {
      if (!this.canPlay('hurt', 160)) return;
      this.tone('sawtooth', 175, 62, 0.18, 0.25);
      this.noise(340, 1.0, 0.14, 0.18);
    }

    playFreeze() {
      if (!this.canPlay('frozen', 260)) return;
      this.tone('sine', 1520, 680, 0.22, 0.18);
    }

    playWaveClear() {
      if (!this.canPlay('waveClear', 400)) return;
      const notes = [523, 659, 784, 1046];
      notes.forEach((n, i) => this.tone('triangle', n, n * 1.02, 0.18, 0.18, i * 0.075));
    }

    playBossSpawn() {
      if (!this.canPlay('boss', 500)) return;
      this.tone('sawtooth', 120, 54, 0.45, 0.26);
      this.tone('sawtooth', 180, 82, 0.40, 0.18, 0.12);
    }

    playSelect() {
      if (!this.canPlay('select', 70)) return;
      this.tone('triangle', 620, 940, 0.09, 0.16);
    }

    playVictory() {
      if (!this.canPlay('victory', 500)) return;
      [523, 659, 784, 1046, 1318].forEach((n, i) => this.tone('triangle', n, n, 0.22, 0.20, i * 0.09));
    }

    playGameOver() {
      if (!this.canPlay('gameover', 500)) return;
      [392, 330, 262, 196].forEach((n, i) => this.tone('sawtooth', n, n * 0.96, 0.22, 0.16, i * 0.11));
    }
  }

  NR.SoundEngine = SoundEngine;
})(window);
