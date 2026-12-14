class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmTimer: any = null;
  private step = 0;
  public sfxMuted = false;
  public bgmPlaying = false;
  public volume = 0.45;

  private ensureCtx(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playTick() {
    if (this.sfxMuted || this.volume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(900, ctx.currentTime);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.type = "sine";
      osc.frequency.setValueAtTime(420, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.28 * this.volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
      osc.start();
      osc.stop(ctx.currentTime + 0.11);
    } catch {}
  }

  public playBoom() {
    if (this.sfxMuted || this.volume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(320, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(45, ctx.currentTime + 0.8);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(110, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(24, ctx.currentTime + 0.85);
      gain.gain.setValueAtTime(0.75 * this.volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.88);
      osc.start();
      osc.stop(ctx.currentTime + 0.9);
    } catch {}
  }

  private playTensionPulse() {
    if (!this.bgmPlaying || this.volume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      // Deep cinematic heartbeat sub-bass (D1 -> D1 -> F1 -> C1)
      const notes = [36.71, 0, 36.71, 0, 43.65, 0, 32.7, 0];
      const freq = notes[this.step % notes.length];
      this.step++;
      if (freq <= 0) return;

      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(140, ctx.currentTime);

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      sub.type = "sine";
      sub.frequency.setValueAtTime(freq, ctx.currentTime);

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.22 * this.volume, ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 0.36);

      osc.start();
      sub.start();
      osc.stop(ctx.currentTime + 0.38);
      sub.stop(ctx.currentTime + 0.38);
    } catch {}
  }

  public toggleBgm(): boolean {
    this.bgmPlaying = !this.bgmPlaying;
    if (this.bgmPlaying) {
      this.ensureCtx();
      if (!this.bgmTimer) {
        this.bgmTimer = setInterval(() => this.playTensionPulse(), 420);
      }
    } else if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    return this.bgmPlaying;
  }
}

export const soundEngine = new SoundEngine();
