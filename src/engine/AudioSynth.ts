/**
 * Zero-asset Procedural Web Audio Synthesizer for tactile UI and combat SFX.
 */
class AudioSynth {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) this.playUiClick();
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noise(duration: number, volume: number, filterFreq = 1200): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public playUiHover(): void {
    this.tone('sine', 520, 680, 0.05, 0.035);
  }

  public playUiClick(): void {
    this.tone('triangle', 420, 760, 0.08, 0.07);
  }

  public playLaunch(): void {
    this.tone('triangle', 330, 660, 0.16, 0.09, 0);
    this.tone('sine', 495, 990, 0.22, 0.08, 0.06);
  }

  public playJump(): void {
    this.tone('sine', 220, 520, 0.12, 0.07);
  }

  public playDash(): void {
    this.noise(0.14, 0.09, 1800);
    this.tone('sine', 580, 190, 0.14, 0.06);
  }

  public playFlintlock(): void {
    this.noise(0.22, 0.18, 950);
    this.tone('sawtooth', 170, 42, 0.18, 0.14);
  }

  public playRapier(): void {
    this.noise(0.09, 0.09, 3200);
    this.tone('triangle', 920, 320, 0.1, 0.07);
  }

  public playSpell(element: string): void {
    if (element === 'FIRE') {
      this.noise(0.12, 0.08, 1200);
      this.tone('sawtooth', 320, 140, 0.12, 0.06);
    } else if (element === 'FROST') {
      this.tone('sine', 960, 540, 0.13, 0.06);
    } else if (element === 'ARC') {
      this.tone('square', 840, 1420, 0.09, 0.05);
    } else {
      this.tone('triangle', 160, 75, 0.15, 0.09);
    }
  }

  public playBowShot(): void {
    this.tone('triangle', 480, 180, 0.11, 0.09);
    this.noise(0.08, 0.07, 2200);
  }

  public playBoltYank(): void {
    this.tone('sine', 260, 880, 0.16, 0.09);
  }

  public playShieldClang(): void {
    this.tone('square', 640, 480, 0.09, 0.07);
    this.tone('triangle', 1280, 960, 0.11, 0.05);
  }

  public playHit(): void {
    this.tone('sawtooth', 210, 85, 0.08, 0.08);
  }

  public playPlayerHurt(): void {
    this.tone('sawtooth', 160, 55, 0.2, 0.13);
    this.noise(0.15, 0.1, 600);
  }

  public playExplosion(): void {
    this.noise(0.36, 0.22, 540);
    this.tone('sawtooth', 110, 28, 0.34, 0.16);
  }

  public playPickup(): void {
    this.tone('sine', 523, 659, 0.12, 0.08, 0);
    this.tone('sine', 659, 784, 0.14, 0.08, 0.08);
    this.tone('sine', 784, 1046, 0.22, 0.09, 0.16);
  }

  public playVictory(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => this.tone('triangle', n, n * 1.01, 0.28, 0.09, i * 0.09));
  }

  public playDefeat(): void {
    const notes = [392, 349, 294, 220];
    notes.forEach((n, i) => this.tone('sawtooth', n, n * 0.96, 0.24, 0.07, i * 0.11));
  }
}

export const audio = new AudioSynth();
