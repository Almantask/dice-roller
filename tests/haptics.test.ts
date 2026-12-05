import { describe, expect, it } from 'vitest';
import { DEFAULT_HAPTIC_LEVEL, browserKnockMs, getHapticLevel, setHapticLevel } from '../src/input/haptics';

describe('haptics strength setting', () => {
  it('starts at the default strength', () => {
    expect(getHapticLevel()).toBe(DEFAULT_HAPTIC_LEVEL);
  });

  it('keeps the strength between off and strongest', () => {
    setHapticLevel(1.7);
    expect(getHapticLevel()).toBe(1);
    setHapticLevel(-0.3);
    expect(getHapticLevel()).toBe(0);
    setHapticLevel(Number.NaN);
    expect(getHapticLevel()).toBe(0);
    setHapticLevel(0.5);
    expect(getHapticLevel()).toBe(0.5);
  });

  it('makes harder hits and a stronger setting vibrate longer in a browser', () => {
    expect(browserKnockMs(1, 1)).toBeGreaterThan(browserKnockMs(0.2, 1));
    expect(browserKnockMs(0.6, 1)).toBeGreaterThan(browserKnockMs(0.6, 0.4));
  });

  it('sends nothing when vibration is off or too faint to feel', () => {
    expect(browserKnockMs(1, 0)).toBe(0);
    expect(browserKnockMs(0, 0.1)).toBe(0);
  });
});
