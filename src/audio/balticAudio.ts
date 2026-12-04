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
      event.surface === 'leather'
        ? 420
        : event.surface === 'tower'
          ? 610 // Hollow "tok-tok" inside the wooden shaft
          : event.surface === 'bowl'
            ? 760 // Ringing turned maple
            : event.surface === 'horn'
              ? 520 // Dull rattle inside the drinking horn
              : event.surface === 'iron'
          ? 1850
          : event.surface === 'die'
            ? 1650
            : 880;
    const skinMult =
      skin === 'iron' || skin === 'silver'
        ? 1.36
        : skin === 'jade_stone'
          ? 1.30
          : skin === 'amber' || skin === 'white_amber'
            ? 1.24
            : skin === 'oak'
              ? 0.82
              : 1.05;
    filter.frequency.value = baseFreq * pitchScale * skinMult;
    const isResonant =
      skin === 'amber' || skin === 'white_amber' || skin === 'iron' || skin === 'silver' || skin === 'jade_stone';
    filter.Q.value =
      event.surface === 'leather'
        ? 1.8
        : event.surface === 'tower'
          ? 7.5
          : event.surface === 'bowl'
            ? 9.5
            : event.surface === 'horn'
              ? 4.2
              : isResonant
                ? 5.5
                : 3.2;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(gainVal, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + (event.surface === 'leather' ? 0.045 : 0.065));

    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(panner);
    noiseSrc.start(now);

    // 2. Woody / bone / metallic body knock partial
    const osc = this.ctx.createOscillator();
    osc.type = skin === 'iron' || skin === 'silver' ? 'triangle' : 'sine';
    const knockFreq =
      (event.surface === 'leather'
        ? 145
        : event.surface === 'tower'
          ? 172
          : event.surface === 'bowl'
            ? 196
            : event.surface === 'horn'
              ? 158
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

  /**
   * Plucked Baltic Kanklės zither modal arpeggio for Natural 20 (Perkūno Kirtis).
   */
  public playKanklesCrit20(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    // D Dorian / Baltic folk resonant open chord: D4, A4, C5, D5, F5, A5
    const freqs = [293.66, 440.0, 523.25, 587.33, 698.46, 880.0];
    const now = this.ctx.currentTime;

    freqs.forEach((freq, idx) => {
      const t0 = now + idx * 0.052;
      const osc1 = this.ctx!.createOscillator();
      const osc2 = this.ctx!.createOscillator();
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(freq, t0);
      osc2.frequency.setValueAtTime(freq * 2, t0);

      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.11, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.45);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx!.destination);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + 1.5);
      osc2.stop(t0 + 1.5);
    });
  }

  /**
   * Low wooden Baltic horn (Ragas) drone for Natural 1 (Vėlių Šešėlis).
   */
  public playRagasCrit1(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    for (const freq of [73.42, 109.5]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 1.02, now);
      osc.frequency.linearRampToValueAtTime(freq * 0.97, now + 0.95);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(340, now);
      lp.frequency.exponentialRampToValueAtTime(130, now + 0.95);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.0);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 1.05);
    }
  }
}
