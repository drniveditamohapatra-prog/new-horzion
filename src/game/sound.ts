import { SpeakerId } from './types';

export type MusicTrack =
  | 'none'
  | 'title'
  | 'cutscene'
  | 'world_1'
  | 'world_2'
  | 'world_3'
  | 'world_4'
  | 'world_5'
  | 'boss'
  | 'victory';

interface TrackConfig {
  bpm: number;
  bassNotes: number[];
  leadNotes: number[];
  padChord: number[];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  percussion: boolean;
  leadGain: number;
}

// Frequencies in Hz for clean pentatonic & modal progressions
const TRACKS: Record<Exclude<MusicTrack, 'none'>, TrackConfig> = {
  title: {
    bpm: 104,
    bassNotes: [130.81, 130.81, 146.83, 164.81, 110.0, 110.0, 123.47, 146.83], // C3-D3-E3-A2-B2-D3
    leadNotes: [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 880.0, 783.99],
    padChord: [261.63, 329.63, 392.0],
    leadWave: 'triangle',
    bassWave: 'sine',
    percussion: false,
    leadGain: 0.055,
  },
  cutscene: {
    bpm: 92,
    bassNotes: [110.0, 110.0, 98.0, 98.0, 87.31, 87.31, 98.0, 123.47], // Am - G - F - G/B
    leadNotes: [440.0, 523.25, 659.25, 587.33, 440.0, 493.88, 523.25, 392.0],
    padChord: [220.0, 261.63, 329.63],
    leadWave: 'sine',
    bassWave: 'triangle',
    percussion: false,
    leadGain: 0.06,
  },
  world_1: {
    bpm: 132,
    bassNotes: [146.83, 146.83, 164.81, 196.0, 130.81, 130.81, 146.83, 164.81], // Uplifting D major pentatonic
    leadNotes: [587.33, 739.99, 880.0, 739.99, 659.25, 783.99, 880.0, 1174.66],
    padChord: [293.66, 369.99, 440.0],
    leadWave: 'triangle',
    bassWave: 'triangle',
    percussion: true,
    leadGain: 0.05,
  },
  world_2: {
    bpm: 120,
    bassNotes: [123.47, 123.47, 146.83, 164.81, 110.0, 110.0, 130.81, 146.83], // Mystical B minor / D
    leadNotes: [493.88, 739.99, 987.77, 739.99, 659.25, 739.99, 880.0, 587.33],
    padChord: [246.94, 293.66, 369.99],
    leadWave: 'sine',
    bassWave: 'sine',
    percussion: true,
    leadGain: 0.055,
  },
  world_3: {
    bpm: 142,
    bassNotes: [130.81, 261.63, 130.81, 261.63, 116.54, 233.08, 146.83, 293.66], // Driving octave pulse
    leadNotes: [523.25, 622.25, 783.99, 1046.5, 783.99, 698.46, 587.33, 622.25],
    padChord: [261.63, 311.13, 392.0],
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    percussion: true,
    leadGain: 0.032,
  },
  world_4: {
    bpm: 138,
    bassNotes: [110.0, 110.0, 116.54, 130.81, 98.0, 98.0, 110.0, 146.83], // Fiery Phrygian energy
    leadNotes: [440.0, 466.16, 587.33, 659.25, 587.33, 466.16, 440.0, 349.23],
    padChord: [220.0, 277.18, 329.63],
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    percussion: true,
    leadGain: 0.05,
  },
  world_5: {
    bpm: 126,
    bassNotes: [98.0, 98.0, 116.54, 130.81, 87.31, 87.31, 110.0, 123.47], // Cosmic Void Citadel
    leadNotes: [392.0, 587.33, 739.99, 783.99, 698.46, 587.33, 523.25, 493.88],
    padChord: [196.0, 246.94, 293.66],
    leadWave: 'sine',
    bassWave: 'triangle',
    percussion: true,
    leadGain: 0.055,
  },
  boss: {
    bpm: 152,
    bassNotes: [110.0, 220.0, 110.0, 220.0, 103.83, 207.65, 130.81, 146.83],
    leadNotes: [440.0, 523.25, 659.25, 587.33, 523.25, 493.88, 440.0, 659.25],
    padChord: [220.0, 261.63, 329.63],
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    percussion: true,
    leadGain: 0.036,
  },
  victory: {
    bpm: 112,
    bassNotes: [130.81, 164.81, 196.0, 261.63, 174.61, 196.0, 220.0, 261.63],
    leadNotes: [523.25, 659.25, 783.99, 1046.5, 880.0, 783.99, 659.25, 783.99],
    padChord: [261.63, 329.63, 392.0],
    leadWave: 'triangle',
    bassWave: 'sine',
    percussion: false,
    leadGain: 0.055,
  },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicMuted = false;
  private shardCombo = 0;
  private lastShardAt = 0;

  private currentTrack: MusicTrack = 'none';
  private stepTimer: number | null = null;
  private stepIndex = 0;

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stopScheduler();
    } else if (!this.musicMuted && this.currentTrack !== 'none') {
      this.startScheduler();
    }
  }

  setMusicMuted(musicMuted: boolean) {
    this.musicMuted = musicMuted;
    if (musicMuted) {
      this.stopScheduler();
    } else if (!this.muted && this.currentTrack !== 'none') {
      this.startScheduler();
    }
  }

  isMusicMuted() {
    return this.musicMuted;
  }

  getCurrentTrack(): MusicTrack {
    return this.currentTrack;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Call on first user click/key to unlock browser Web Audio smoothly
  unlock() {
    const ctx = this.ensureContext();
    if (ctx && !this.muted && !this.musicMuted && this.currentTrack !== 'none' && this.stepTimer === null) {
      this.startScheduler();
    }
  }

  playMusic(track: MusicTrack) {
    if (this.currentTrack === track && this.stepTimer !== null) return;
    this.currentTrack = track;
    this.stepIndex = 0;
    this.stopScheduler();
    if (track !== 'none' && !this.muted && !this.musicMuted) {
      this.startScheduler();
    }
  }

  stopMusic() {
    this.currentTrack = 'none';
    this.stopScheduler();
  }

  private stopScheduler() {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private startScheduler() {
    this.stopScheduler();
    if (this.currentTrack === 'none') return;
    const cfg = TRACKS[this.currentTrack];
    const stepMs = Math.round((60 / cfg.bpm / 2) * 1000); // 8th-note steps

    const tick = () => {
      if (this.muted || this.musicMuted || this.currentTrack === 'none') return;
      const ctx = this.ensureContext();
      if (!ctx || ctx.state === 'suspended') return;

      const trackCfg = TRACKS[this.currentTrack as Exclude<MusicTrack, 'none'>];
      const idx = this.stepIndex % trackCfg.leadNotes.length;
      const now = ctx.currentTime;
      const stepSec = stepMs / 1000;

      // Bass note on every step
      const bassOsc = ctx.createOscillator();
      const bassFilter = ctx.createBiquadFilter();
      const bassGain = ctx.createGain();
      bassOsc.type = trackCfg.bassWave;
      bassOsc.frequency.setValueAtTime(trackCfg.bassNotes[idx], now);
      bassFilter.type = 'lowpass';
      bassFilter.frequency.setValueAtTime(420, now);
      bassGain.gain.setValueAtTime(0.0001, now);
      bassGain.gain.linearRampToValueAtTime(0.045, now + 0.015);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.9);
      bassOsc.connect(bassFilter);
      bassFilter.connect(bassGain);
      bassGain.connect(ctx.destination);
      bassOsc.start(now);
      bassOsc.stop(now + stepSec);

      // Lead arpeggio note
      const leadOsc = ctx.createOscillator();
      const leadFilter = ctx.createBiquadFilter();
      const leadGain = ctx.createGain();
      leadOsc.type = trackCfg.leadWave;
      leadOsc.frequency.setValueAtTime(trackCfg.leadNotes[idx], now);
      leadFilter.type = 'lowpass';
      leadFilter.frequency.setValueAtTime(1600, now);
      leadGain.gain.setValueAtTime(0.0001, now);
      leadGain.gain.linearRampToValueAtTime(trackCfg.leadGain, now + 0.015);
      leadGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.85);
      leadOsc.connect(leadFilter);
      leadFilter.connect(leadGain);
      leadGain.connect(ctx.destination);
      leadOsc.start(now);
      leadOsc.stop(now + stepSec);

      // Warm Pad chord every 8 steps
      if (this.stepIndex % 8 === 0) {
        for (const freq of trackCfg.padChord) {
          const padOsc = ctx.createOscillator();
          const padGain = ctx.createGain();
          padOsc.type = 'sine';
          padOsc.frequency.setValueAtTime(freq, now);
          padGain.gain.setValueAtTime(0.0001, now);
          padGain.gain.linearRampToValueAtTime(0.018, now + 0.15);
          padGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 7.5);
          padOsc.connect(padGain);
          padGain.connect(ctx.destination);
          padOsc.start(now);
          padOsc.stop(now + stepSec * 7.8);
        }
      }

      // Soft percussive pulse for action stages & bosses
      if (trackCfg.percussion && this.stepIndex % 2 === 0) {
        const kickOsc = ctx.createOscillator();
        const kickGain = ctx.createGain();
        kickOsc.type = 'sine';
        const isDownbeat = this.stepIndex % 4 === 0;
        kickOsc.frequency.setValueAtTime(isDownbeat ? 115 : 190, now);
        kickOsc.frequency.exponentialRampToValueAtTime(isDownbeat ? 38 : 95, now + 0.07);
        kickGain.gain.setValueAtTime(isDownbeat ? 0.06 : 0.025, now);
        kickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        kickOsc.connect(kickGain);
        kickGain.connect(ctx.destination);
        kickOsc.start(now);
        kickOsc.stop(now + 0.09);
      }

      this.stepIndex += 1;
    };

    tick();
    this.stepTimer = window.setInterval(tick, stepMs);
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

  voiceBlip(speaker: SpeakerId) {
    const baseMap: Record<SpeakerId, number> = {
      kai: 420,
      mira: 520,
      rook: 310,
      nyx: 360,
      vorax: 170,
    };
    const base = baseMap[speaker] + (Math.random() - 0.5) * 35;
    this.playTone(base, base * 1.04, 0.045, speaker === 'vorax' ? 'sawtooth' : 'triangle', 0.035);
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
