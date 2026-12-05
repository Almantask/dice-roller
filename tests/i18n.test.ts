import { describe, expect, it } from 'vitest';
import { EN, type MessageKey } from '../src/i18n/en';
import { LT, LT_STAGE_DESCRIPTIONS } from '../src/i18n/lt';
import { t } from '../src/i18n';
import { STAGES } from '../src/stages/registry';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('UI translations', () => {
  it('Lithuanian has a non-empty string for every English key', () => {
    for (const key of Object.keys(EN) as MessageKey[]) {
      expect(LT[key], key).toBeTruthy();
    }
  });

  it('keeps the same placeholders in both languages', () => {
    for (const key of Object.keys(EN) as MessageKey[]) {
      // The Lithuanian stage and skin titles drop the redundant "({baltic})" name.
      const en = placeholders(EN[key]).filter((p) => p !== 'baltic');
      expect(placeholders(LT[key]).filter((p) => p !== 'baltic'), key).toEqual(en);
    }
  });

  it('fills placeholders', () => {
    expect(t('cast.pour', { formula: '8d6' }, 'en')).toBe('Pour 8d6');
    expect(t('cast.pour', { formula: '8d6' }, 'lt')).toBe('Berti 8d6');
  });

  it('gives every Shake Mode container an English name', () => {
    for (const stage of STAGES) {
      const shaker = stage.staging.shaker;
      if (!shaker) continue;
      expect(shaker.name, stage.id).toBeTruthy();
      expect(shaker.name, stage.id).not.toBe(shaker.balticName);
    }
  });

  it('describes every stage in Lithuanian', () => {
    for (const stage of STAGES) {
      expect(LT_STAGE_DESCRIPTIONS[stage.id], stage.id).toBeTruthy();
    }
  });
});
