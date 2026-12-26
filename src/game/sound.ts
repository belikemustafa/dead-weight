export class GothicSound {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastCreakAt = 0;
  private lastStepAt = 0;

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  play(kind: string): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;

    switch (kind) {
      case 'jump': {
        this.sweep(ctx, now, 175, 340, 0.12, 'triangle', 0.11);
        break;
      }
      case 'step': {
        if (now - this.lastStepAt < 0.16) return;
        this.lastStepAt = now;
        this.sweep(ctx, now, 110, 62, 0.045, 'sine', 0.05);
        break;
      }
      case 'splash': {
        if (now - this.lastStepAt < 0.22) return;
        this.lastStepAt = now;
        this.noiseBurst(ctx, now, 0.08, 700, 0.06);
        break;
      }
      case 'creak': {
        if (now - this.lastCreakAt < 0.35) return;
        this.lastCreakAt = now;
        this.sweep(ctx, now, 280, 195, 0.18, 'sawtooth', 0.035);
        break;
      }
      case 'pop': {
        // Comical upward launch when corpse pops out of coffin!
        this.sweep(ctx, now, 220, 620, 0.16, 'triangle', 0.12);
        this.sweep(ctx, now + 0.08, 420, 740, 0.12, 'sine', 0.08);
        break;
      }
      case 'catch': {
        // Celebratory Victorian brass chime!
        this.note(ctx, now, 523.25, 0.14, 'triangle', 0.12);
        this.note(ctx, now + 0.07, 659.25, 0.16, 'triangle', 0.12);
        this.note(ctx, now + 0.14, 783.99, 0.28, 'triangle', 0.13);
        break;
      }
      case 'drop': {
        // Heavy thud + somber minor organ chord!
        this.sweep(ctx, now, 140, 42, 0.24, 'sine', 0.22);
        this.noiseBurst(ctx, now, 0.16, 420, 0.12);
        // D minor organ chord
        this.note(ctx, now + 0.1, 146.83, 0.65, 'sawtooth', 0.05);
        this.note(ctx, now + 0.1, 174.61, 0.65, 'sawtooth', 0.045);
        this.note(ctx, now + 0.1, 220.0, 0.65, 'sawtooth', 0.045);
        break;
      }
      case 'checkpoint': {
        // Lantern bell ding
        this.note(ctx, now, 587.33, 0.22, 'sine', 0.1);
        this.note(ctx, now + 0.1, 880.0, 0.35, 'sine', 0.11);
        break;
      }
      case 'victory': {
        // Gothic harpsichord / organ cadence
        const notes = [293.66, 369.99, 440.0, 587.33, 739.99];
        notes.forEach((freq, i) => {
          this.note(ctx, now + i * 0.09, freq, 0.45, 'triangle', 0.11);
        });
        break;
      }
      case 'emote': {
        this.note(ctx, now, 493.88, 0.09, 'sine', 0.08);
        this.note(ctx, now + 0.07, 659.25, 0.12, 'sine', 0.08);
        break;
      }
    }
  }

  private note(
    ctx: AudioContext,
    start: number,
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private sweep(
    ctx: AudioContext,
    start: number,
    f1: number,
    f2: number,
    dur: number,
    type: OscillatorType,
    vol: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), start + dur);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    start: number,
    dur: number,
    cutoff: number,
    vol: number
  ): void {
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.02);
  }
}

export const soundEngine = new GothicSound();
