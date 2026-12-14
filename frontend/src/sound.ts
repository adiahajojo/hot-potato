class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmTimer: any = null;
  private step = 0;
  public sfxMuted = false;
  public bgmPlaying = false;
  public volume = 0.5;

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
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "triangle";
      osc.frequency.setValueAtTime(640, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.32 * this.volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } catch {}
  }

  public playBoom() {
    if (this.sfxMuted || this.volume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(145, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(28, ctx.currentTime + 0.75);
      gain.gain.setValueAtTime(0.65 * this.volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.78);
      osc.start();
      osc.stop(ctx.currentTime + 0.8);
    } catch {}
  }

  private playTacticalBeat() {
    if (!this.bgmPlaying || this.volume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      // Tactical military snare/tom cadence + radar ping
      const pattern = [110, 0, 110, 130.8, 98, 0, 110, 146.8];
      const freq = pattern[this.step % pattern.length];
      const isRadar = this.step % 8 === 0;
      this.step++;

      if (freq > 0) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(42, ctx.currentTime + 0.16);
        gain.gain.setValueAtTime(0.16 * this.volume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
        osc.start();
        osc.stop(ctx.currentTime + 0.19);
      }

      if (isRadar) {
        const ping = ctx.createOscillator();
        const pGain = ctx.createGain();
        ping.connect(pGain);
        pGain.connect(ctx.destination);
        ping.type = "sine";
        ping.frequency.setValueAtTime(880, ctx.currentTime);
        pGain.gain.setValueAtTime(0.06 * this.volume, ctx.currentTime);
        pGain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 0.25);
        ping.start();
        ping.stop(ctx.currentTime + 0.26);
      }
    } catch {}
  }

  public toggleBgm(): boolean {
    this.bgmPlaying = !this.bgmPlaying;
    if (this.bgmPlaying) {
      this.ensureCtx();
      if (!this.bgmTimer) {
        this.bgmTimer = setInterval(() => this.playTacticalBeat(), 340);
      }
    } else if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    return this.bgmPlaying;
  }
}

export const soundEngine = new SoundEngine();
