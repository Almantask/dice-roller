import type { CollisionImpactEvent, DiceMaterialSkin, PhysicalDieKind } from '../types';

const DIE_PITCH_SCALE: Record<PhysicalDieKind, number> = {
  d4: 1.36,
  d6: 1.16,
  d8: 1.10,
  d10: 1.02,
  d10x: 1.00,
  d10u: 1.04,
  d12: 0.92,
  d20: 0.84,
};

/** A pinball playfield part a die can strike (its impact surface). */
export type PinballElementSurface = 'bumper' | 'kicker' | 'target' | 'post';

export function isPinballElementSurface(surface: CollisionImpactEvent['surface']): surface is PinballElementSurface {
  return surface === 'bumper' || surface === 'kicker' || surface === 'target' || surface === 'post';
}

/** One tone of a pinball part's hit: frequency (Hz) gliding to `endHz`, peak gain and decay (s). */
interface ElementTone {
  type: OscillatorType;
  hz: number;
  endHz: number;
  gain: number;
  decay: number;
}

/** A pinball part's hit: a filtered noise click plus a few tones. Gains are scaled by impact intensity. */
export interface PinballElementVoice {
  click: { type: BiquadFilterType; hz: number; q: number; gain: number; decay: number };
  tones: ElementTone[];
}

/**
 * Each part of the pinball sounds its own way:
 * - pop bumper: a bright "dong" (an inharmonic bell) over the solenoid's low thunk
 * - slingshot kicker: a snappy, dry "clack"
 * - diamond target: a hollow wooden knock (a wood block)
 * - post: a short, high tick
 */
export const PINBALL_ELEMENT_VOICES: Record<PinballElementSurface, PinballElementVoice> = {
  bumper: {
    click: { type: 'bandpass', hz: 2600, q: 3, gain: 0.5, decay: 0.03 },
    tones: [
      { type: 'sine', hz: 150, endHz: 62, gain: 0.85, decay: 0.12 }, // thunk
      { type: 'sine', hz: 660, endHz: 652, gain: 0.55, decay: 0.42 }, // dong
      { type: 'sine', hz: 660 * 2.76, endHz: 660 * 2.74, gain: 0.22, decay: 0.2 },
      { type: 'triangle', hz: 660 * 5.4, endHz: 660 * 5.38, gain: 0.08, decay: 0.08 },
    ],
  },
  kicker: {
    click: { type: 'highpass', hz: 2400, q: 0.9, gain: 0.75, decay: 0.022 },
    tones: [
      { type: 'square', hz: 460, endHz: 210, gain: 0.22, decay: 0.035 }, // snap
      { type: 'sine', hz: 120, endHz: 70, gain: 0.5, decay: 0.05 },
    ],
  },
  target: {
    click: { type: 'bandpass', hz: 1100, q: 4, gain: 0.45, decay: 0.03 },
    tones: [
      { type: 'sine', hz: 540, endHz: 500, gain: 0.6, decay: 0.09 }, // wood block body
      { type: 'sine', hz: 1290, endHz: 1250, gain: 0.25, decay: 0.045 },
      { type: 'sine', hz: 190, endHz: 150, gain: 0.3, decay: 0.06 },
    ],
  },
  post: {
    click: { type: 'bandpass', hz: 4600, q: 6, gain: 0.5, decay: 0.014 },
    tones: [{ type: 'sine', hz: 2100, endHz: 1900, gain: 0.22, decay: 0.022 }],
  },
};

/**
 * Procedural Web Audio API foley & XIVth-century Baltic acoustic synthesizer:
 * - Bone / Amber / Bog-Iron / Oak collision clatter modulated by Rapier impulse intensity
 * - Plucked Baltic Kanklės modal chord on Natural 20 (Perkūno Kirtis)
 * - Samogitian wooden horn (Ragas) drone on Natural 1 (Vėlių Šešėlis)
 */
export class BalticAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastVoiceTimes: number[] = [];
  /** Pinball part hits have their own polyphony budget, so a die clatter never drowns them. */
  private lastElementVoiceTimes: number[] = [];

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      // Exponentially decaying crisp transient noise
      const env = Math.pow(1 - i / length, 2.6);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    return buf;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlock();
    }
    return this.muted;
  }

  public playImpact(event: CollisionImpactEvent, skin: DiceMaterialSkin): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    if (event.surface === 'cannon') {
      this.playCannonBoom(event.x);
      return;
    }

    if (isPinballElementSurface(event.surface)) {
      this.playPinballElement(event, event.surface);
      return;
    }

    const now = this.ctx.currentTime;
    // Cap polyphony to 28 impacts per 120ms window using in-place compaction (zero array alloc)
    let writeIdx = 0;
    for (let i = 0; i < this.lastVoiceTimes.length; i++) {
      const t = this.lastVoiceTimes[i]!;
      if (now - t < 0.12) {
        this.lastVoiceTimes[writeIdx++] = t;
      }
    }
    this.lastVoiceTimes.length = writeIdx;
    if (writeIdx >= 28) return;
    this.lastVoiceTimes.push(now);

    const pitchScale = DIE_PITCH_SCALE[event.dieKind] * (0.94 + Math.random() * 0.12);
    const gainVal = Math.min(0.32, 0.03 + event.intensity * 0.25);

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, event.x / 6.5));
    panner.connect(this.ctx.destination);

    // 1. Crisp impact transient through resonant bandpass
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq =
      event.surface === 'water'
        ? 640 // A wet slap in the whirlpool
        : event.surface === 'soft'
        ? 300 // Muffled thud on grass and hay
        : event.surface === 'leather'
        ? 420
        : event.surface === 'tower'
          ? 610 // Hollow "tok-tok" inside the wooden shaft
          : event.surface === 'bowl'
            ? 760 // Ringing turned maple
              : event.surface === 'iron'
                ? 1850
                : event.surface === 'stone'
                  ? 1240 // Dull, dry click on flagstones
                  : event.surface === 'die'
                  ? 1650
                  : 880;
    const skinMult =
      skin === 'iron' || skin === 'silver'
        ? 1.36
        : skin === 'jade_stone' || skin === 'jurate_pearl'
          ? 1.30
          : skin === 'perkunas_storm' || skin === 'northern_lights'
            ? 1.42 // Glass and ice
            : skin === 'amber' || skin === 'white_amber'
              ? 1.24
              : skin === 'gabija_ember'
                ? 0.92 // Dull clinker
                : skin === 'oak'
                  ? 0.82
                  : 1.05;
    filter.frequency.value = baseFreq * pitchScale * skinMult;
    const isResonant =
      skin === 'amber' ||
      skin === 'white_amber' ||
      skin === 'iron' ||
      skin === 'silver' ||
      skin === 'jade_stone' ||
      skin === 'jurate_pearl' ||
      skin === 'perkunas_storm' ||
      skin === 'northern_lights';
    filter.Q.value =
      event.surface === 'water'
        ? 0.6
        : event.surface === 'soft'
        ? 1.1
        : event.surface === 'leather'
        ? 1.8
        : event.surface === 'tower'
          ? 7.5
          : event.surface === 'bowl'
            ? 9.5
              : event.surface === 'stone'
                ? 2.2
                : isResonant
                ? 5.5
                : 3.2;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(gainVal, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + (event.surface === 'water' ? 0.12 : event.surface === 'leather' || event.surface === 'soft' ? 0.045 : 0.065));

    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(panner);
    noiseSrc.start(now);

    // 2. Woody / bone / metallic body knock partial
    const osc = this.ctx.createOscillator();
    osc.type = skin === 'iron' || skin === 'silver' ? 'triangle' : 'sine';
    const knockFreq =
      (event.surface === 'water'
        ? 92
        : event.surface === 'soft'
        ? 112
        : event.surface === 'leather'
        ? 145
        : event.surface === 'tower'
          ? 172
          : event.surface === 'bowl'
            ? 196
            : event.surface === 'stone'
              ? 262
              : 230) *
      pitchScale *
      skinMult;
    osc.frequency.setValueAtTime(knockFreq * 1.35, now);
    osc.frequency.exponentialRampToValueAtTime(knockFreq * 0.72, now + 0.045);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(gainVal * 0.65, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);

    osc.connect(oscGain);
    oscGain.connect(panner);
    osc.onended = () => {
      panner.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** A die strikes a pinball part: that part's own sound, panned to where it is. */
  private playPinballElement(event: CollisionImpactEvent, surface: PinballElementSurface): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    let writeIdx = 0;
    for (let i = 0; i < this.lastElementVoiceTimes.length; i++) {
      const t = this.lastElementVoiceTimes[i]!;
      if (now - t < 0.12) this.lastElementVoiceTimes[writeIdx++] = t;
    }
    this.lastElementVoiceTimes.length = writeIdx;
    if (writeIdx >= 10) return;
    this.lastElementVoiceTimes.push(now);

    const voice = PINBALL_ELEMENT_VOICES[surface];
    const level = 0.08 + Math.min(1, event.intensity) * 0.22;
    // Each bumper rings at its own pitch across the playfield; other parts vary a little
    const pitch = (surface === 'bumper' ? 1 + event.x * 0.035 : 1) * (0.97 + Math.random() * 0.06);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, event.x / 6.5));
    panner.connect(ctx.destination);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = voice.click.type;
    filter.frequency.value = voice.click.hz * pitch;
    filter.Q.value = voice.click.q;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(level * voice.click.gain, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + voice.click.decay);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(panner);
    noise.start(now);
    noise.stop(now + voice.click.decay + 0.01);

    let longest = voice.click.decay;
    for (const tone of voice.tones) {
      const osc = ctx.createOscillator();
      osc.type = tone.type;
      osc.frequency.setValueAtTime(tone.hz * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(tone.endHz * pitch, now + tone.decay);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(level * tone.gain, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + tone.decay);
      osc.connect(gain);
      gain.connect(panner);
      osc.start(now);
      osc.stop(now + tone.decay + 0.005);
      longest = Math.max(longest, tone.decay);
    }
    setTimeout(() => panner.disconnect(), (longest + 0.1) * 1000);
  }

  /** Long, decaying noise for the bombard's blast (made once, on the first shot). */
  private boomNoiseBuffer: AudioBuffer | null = null;

  /**
   * The bombard fires: a deep thump that drops in pitch over a sub-bass blow, a low rumbling roar of
   * filtered noise, a sharp crack on top and a second rumble rolling back off the palisade, pushed
   * hard into a limiter so it hits as loud as it can without clipping.
   */
  private playCannonBoom(x: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (!this.boomNoiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 2.8);
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let brown = 0;
      for (let i = 0; i < length; i++) {
        // Brownish noise: a rumble rather than a hiss
        brown = (brown + (Math.random() * 2 - 1) * 0.12) * 0.985;
        data[i] = brown * 3.2;
      }
      this.boomNoiseBuffer = buf;
    }

    const out = ctx.createGain();
    out.gain.value = 1.4;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 4;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.25;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.6, Math.min(0.6, x / 30));
    out.connect(limiter);
    limiter.connect(panner);
    panner.connect(ctx.destination);

    // The sub-bass blow
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(70, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.1);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.exponentialRampToValueAtTime(0.9, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 1.3);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 1.35);

    // 1. The thump: a sine dropping from 120 Hz to 32 Hz
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(160, now);
    thump.frequency.exponentialRampToValueAtTime(32, now + 0.5);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.exponentialRampToValueAtTime(1.3, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.9);
    thump.connect(thumpGain);
    thumpGain.connect(out);
    thump.start(now);
    thump.stop(now + 0.95);

    // 2. The roar: low-passed rumble whose filter closes as it rolls away
    const roar = ctx.createBufferSource();
    roar.buffer = this.boomNoiseBuffer;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(3200, now);
    lowpass.frequency.exponentialRampToValueAtTime(130, now + 2.3);
    lowpass.Q.value = 0.7;
    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.0001, now);
    roarGain.gain.exponentialRampToValueAtTime(1.2, now + 0.012);
    roarGain.gain.exponentialRampToValueAtTime(0.25, now + 0.45);
    // The echo off the palisade
    roarGain.gain.exponentialRampToValueAtTime(0.6, now + 0.55);
    roarGain.gain.exponentialRampToValueAtTime(0.0008, now + 2.6);
    roar.connect(lowpass);
    lowpass.connect(roarGain);
    roarGain.connect(out);
    roar.start(now);
    roar.stop(now + 2.7);

    // 3. The crack: a burst of bright noise at the very start
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 900;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(1.1, now);
    crackGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    crack.connect(highpass);
    highpass.connect(crackGain);
    crackGain.connect(out);
    crack.start(now);

    roar.onended = () => {
      limiter.disconnect();
      panner.disconnect();
    };
  }
}
