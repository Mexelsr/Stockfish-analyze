export type SoundKind =
  | 'move'
  | 'capture'
  | 'check'
  | 'castle'
  | 'promote'
  | 'gameOver'
  | 'error';

export interface MoveSoundInput {
  captured?: string;
  flags?: string;
  promotion?: string;
  san?: string;
}

/**
 * Determines the appropriate chess sound effect for any played or replayed move.
 */
export function getSoundKindForMove(
  move: MoveSoundInput | undefined | null,
  inCheck = false
): SoundKind {
  if (!move) return 'move';
  const san = move.san ?? '';
  if (inCheck || san.includes('+') || san.includes('#')) {
    return 'check';
  }
  if (
    Boolean(move.captured) ||
    move.flags?.includes('c') ||
    move.flags?.includes('e') ||
    san.includes('x')
  ) {
    return 'capture';
  }
  if (move.flags?.includes('k') || move.flags?.includes('q') || san.startsWith('O-O')) {
    return 'castle';
  }
  if (Boolean(move.promotion) || san.includes('=')) {
    return 'promote';
  }
  return 'move';
}

class SoundEffectsService {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlockBound = false;
  public playCount = 0;
  public lastPlayedKind: SoundKind | null = null;

  constructor() {
    this.bindFirstInteractionUnlock();
  }

  private bindFirstInteractionUnlock(): void {
    if (typeof window === 'undefined' || this.unlockBound) return;
    this.unlockBound = true;
    const unlock = () => {
      const ctx = this.getContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.025));
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private dispatchAudio(ctx: AudioContext, kind: SoundKind): void {
    const now = ctx.currentTime;

    // Tactile wooden chess piece impact: bandpass-filtered click + damped woody body thud
    const woodTap = (
      delay: number,
      bodyHz: number,
      clickHz: number,
      volume = 0.32,
      decaySec = 0.065
    ) => {
      const t = now + delay;

      // 1. Woody resonance body
      const osc = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyHz, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(45, bodyHz * 0.52), t + decaySec);
      bodyGain.gain.setValueAtTime(0.001, t);
      bodyGain.gain.linearRampToValueAtTime(volume, t + 0.004);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, t + decaySec);
      osc.connect(bodyGain);
      bodyGain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + decaySec + 0.02);

      // 2. Crisp wooden click transient
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(clickHz, t);
      filter.Q.setValueAtTime(2.0, t);

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.001, t);
      clickGain.gain.linearRampToValueAtTime(volume * 0.85, t + 0.002);
      clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.032);

      noise.connect(filter);
      filter.connect(clickGain);
      clickGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.05);
    };

    const tone = (
      freqStart: number,
      freqEnd: number,
      duration: number,
      type: OscillatorType = 'sine',
      gainLevel = 0.12,
      delay = 0
    ) => {
      const t = now + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + duration);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(gainLevel, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    };

    switch (kind) {
      case 'move':
        woodTap(0, 185, 1150, 0.34, 0.065);
        break;
      case 'capture':
        woodTap(0, 235, 1850, 0.44, 0.08);
        woodTap(0.018, 130, 900, 0.25, 0.06);
        break;
      case 'castle':
        woodTap(0, 175, 1080, 0.3, 0.06);
        woodTap(0.095, 205, 1280, 0.34, 0.065);
        break;
      case 'promote':
        woodTap(0, 210, 1350, 0.32, 0.065);
        tone(523.25, 783.99, 0.15, 'sine', 0.13, 0.03);
        tone(783.99, 1046.5, 0.16, 'sine', 0.1, 0.1);
        break;
      case 'check':
        woodTap(0, 220, 1600, 0.36, 0.07);
        tone(820, 620, 0.14, 'triangle', 0.14, 0.015);
        tone(1040, 820, 0.11, 'sine', 0.1, 0.045);
        break;
      case 'gameOver':
        woodTap(0, 190, 1200, 0.28, 0.06);
        tone(392, 392, 0.12, 'sine', 0.11, 0.02);
        tone(523.25, 523.25, 0.16, 'sine', 0.12, 0.12);
        tone(659.25, 659.25, 0.24, 'sine', 0.13, 0.24);
        break;
      case 'error':
        tone(150, 105, 0.11, 'triangle', 0.09, 0);
        break;
    }
  }

  public play(kind: SoundKind, enabled: boolean): void {
    if (!enabled) return;
    this.playCount += 1;
    this.lastPlayedKind = kind;

    const ctx = this.getContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          this.dispatchAudio(ctx, kind);
        })
        .catch(() => {});
      return;
    }

    this.dispatchAudio(ctx, kind);
  }

  public playMove(
    move: MoveSoundInput | undefined | null,
    inCheck: boolean,
    enabled: boolean
  ): void {
    const kind = getSoundKindForMove(move, inCheck);
    this.play(kind, enabled);
  }
}

export const soundFx = new SoundEffectsService();
