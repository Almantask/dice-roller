import { Capacitor, registerPlugin } from '@capacitor/core';
import type { CollisionImpactEvent } from '../types';

/**
 * Knocks felt in the hand. In the Android app they go to the native vibrator through the app's
 * own Knock plugin (android/.../KnockPlugin.java): a WebView blocks `navigator.vibrate` until the
 * screen has been tapped, and motion casting never taps it. In a phone browser,
 * `navigator.vibrate` is used.
 */
interface KnockPlugin {
  knock(options: { strength: number; level: number }): Promise<void>;
}

const LEVEL_STORAGE_KEY = 'zemaiciu_kauliukai_haptics_v1';
/** Vibration strength until the player picks one (0 = off, 1 = strongest). */
export const DEFAULT_HAPTIC_LEVEL = 0.8;

const native = Capacitor.isNativePlatform();
const Knock = registerPlugin<KnockPlugin>('Knock');

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

function readLevel(): number {
  try {
    const saved = window.localStorage.getItem(LEVEL_STORAGE_KEY);
    return saved === null ? DEFAULT_HAPTIC_LEVEL : clamp01(Number(saved));
  } catch {
    return DEFAULT_HAPTIC_LEVEL;
  }
}

let level = typeof window === 'undefined' ? DEFAULT_HAPTIC_LEVEL : readLevel();

/** True where knocks can be felt: the phone app, or a touch device whose browser can vibrate. */
export function canVibrate(): boolean {
  if (native) return true;
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

export function getHapticLevel(): number {
  return level;
}

/** Sets (and remembers) the vibration strength, 0 = off … 1 = strongest. */
export function setHapticLevel(value: number): void {
  level = clamp01(value);
  try {
    window.localStorage.setItem(LEVEL_STORAGE_KEY, String(level));
  } catch {
    // Storage may be unavailable (private mode); the level still applies until reload
  }
}

/** Browser vibration length (ms) for a knock; 0 means too faint to send. */
export function browserKnockMs(strength: number, hapticLevel: number): number {
  const ms = Math.round((15 + clamp01(strength) * 35) * clamp01(hapticLevel));
  return ms < 5 ? 0 : ms;
}

/** How hard a die's impact while falling/rolling on the table is felt; 0 for none. */
export function tableKnockStrength(
  ev: Pick<CollisionImpactEvent, 'surface' | 'intensity'>
): number {
  const intensity = clamp01(ev.intensity);
  if (ev.surface === 'die') {
    return intensity > 0.35 ? intensity * 0.5 : 0;
  }
  if (intensity < 0.12) return 0;
  return Math.min(1, 0.15 + intensity * 0.85);
}

/** One knock; `strength` 0..1 is how hard the hit was, scaled by the player's setting. */
export function knock(strength: number): void {
  if (level <= 0) return;
  const s = clamp01(strength);
  try {
    if (native) {
      void Knock.knock({ strength: s, level }).catch(() => undefined);
      return;
    }
    const ms = browserKnockMs(s, level);
    if (ms > 0 && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch {
    // Never let a failed vibration break the frame that asked for it
  }
}
