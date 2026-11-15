class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private shardCombo = 0;
  private lastShardAt = 0;

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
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

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume = 0.12,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  jump(isDouble = false) {
    if (isDouble) {
      this.playTone(340, 680, 0.14, 'triangle', 0.12);
    } else {
      this.playTone(230, 480, 0.12, 'triangle', 0.1);
    }
  }

  dash() {
    this.playTone(540, 160, 0.16, 'sawtooth', 0.08);
    this.playTone(720, 320, 0.12, 'sine', 0.07, 0.02);
  }

  spin() {
    this.playTone(280, 560, 0.11, 'triangle', 0.11);
    this.playTone(420, 210, 0.12, 'sine', 0.08, 0.04);
  }

  surge() {
    this.playTone(220, 880, 0.35, 'sawtooth', 0.1);
    this.playTone(440, 1100, 0.38, 'triangle', 0.11, 0.05);
  }

  shard() {
    const now = performance.now();
    if (now - this.lastShardAt < 650) {
      this.shardCombo = Math.min(8, this.shardCombo + 1);
    } else {
      this.shardCombo = 0;
    }
    this.lastShardAt = now;
    const base = 660 * Math.pow(1.06, this.shardCombo);
    this.playTone(base, base * 1.25, 0.1, 'sine', 0.1);
  }

  rareCollectible() {
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.12, 0);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.12, 0.09);
    this.playTone(783.99, 1046.5, 0.24, 'sine', 0.14, 0.18);
  }

  hitEnemy() {
    this.playTone(180, 75, 0.12, 'square', 0.1);
  }

  deflect() {
    this.playTone(740, 1180, 0.12, 'triangle', 0.12);
  }

  hurt() {
    this.playTone(190, 65, 0.22, 'sawtooth', 0.14);
  }

  checkpoint() {
    this.playTone(440, 440, 0.1, 'sine', 0.1, 0);
    this.playTone(660, 880, 0.2, 'sine', 0.12, 0.08);
  }

  bounce() {
    this.playTone(240, 760, 0.18, 'sine', 0.12);
  }

  victory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.18, 'triangle', 0.12, i * 0.09);
    });
  }

  uiClick() {
    this.playTone(480, 520, 0.04, 'sine', 0.06);
  }
}

export const sound = new SoundEngine();
