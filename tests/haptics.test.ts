import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HAPTIC_LEVEL,
  browserKnockMs,
  getHapticLevel,
  setHapticLevel,
  tableKnockStrength,
} from '../src/input/haptics';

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

describe('table-fall knock strength', () => {
  it('feels solid surface hits and scales with impact intensity', () => {
    const soft = tableKnockStrength({ surface: 'wood', intensity: 0.2 });
    const hard = tableKnockStrength({ surface: 'wood', intensity: 0.9 });
    expect(soft).toBeGreaterThan(0);
    expect(hard).toBeGreaterThan(soft);
    expect(hard).toBeLessThanOrEqual(1);
  });

  it('ignores tiny micro-settle contacts on the table', () => {
    expect(tableKnockStrength({ surface: 'wood', intensity: 0.08 })).toBe(0);
    expect(tableKnockStrength({ surface: 'bowl', intensity: 0.1 })).toBe(0);
  });

  it('feels only sharp die-to-die clicks', () => {
    expect(tableKnockStrength({ surface: 'die', intensity: 0.25 })).toBe(0);
    expect(tableKnockStrength({ surface: 'die', intensity: 0.7 })).toBeGreaterThan(0);
  });
});
