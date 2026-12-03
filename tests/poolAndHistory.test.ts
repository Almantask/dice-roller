import { describe, expect, it } from 'vitest';
import {
  evaluateRollBatch,
  formatPoolFormula,
  parseDiceFormula,
} from '../src/rules/dndEvaluator';
import { RollHistoryStore } from '../src/state/rollHistory';
import type { CsprngDrawProof } from '../src/types';

function makeProof(
  dieId: string,
  kind: CsprngDrawProof['kind'],
  sides: number,
  faceIndex: number,
  faceValue: number
): CsprngDrawProof {
  return {
    dieId,
    kind,
    sides,
    faceIndex,
    faceValue,
    rawUint32Hex: '0x01234567',
    rejectionAttempts: 1,
  };
}

describe('Multi-Dice Pool Formula Parser, Evaluator & Persistent Roll History', () => {
  it('parses mixed die types, quantities, modifiers, and advantage notation cleanly', () => {
    const p1 = parseDiceFormula('2d8 + 3d6 + 1d4 + 5');
    expect(p1).not.toBeNull();
    expect(p1!.counts).toEqual({
      d4: 1,
      d6: 3,
      d8: 2,
      d10: 0,
      d100: 0,
      d12: 0,
      d20: 0,
    });
    expect(p1!.modifier).toBe(5);
    expect(formatPoolFormula(p1!.counts, p1!.modifier, 'normal')).toBe('2d8 + 3d6 + 1d4 + 5');

    const pAdv = parseDiceFormula('2d20kh1 + 1d4 - 2');
    expect(pAdv).not.toBeNull();
    expect(pAdv!.advantageMode).toBe('advantage');
    expect(pAdv!.counts.d20).toBe(1);
    expect(pAdv!.counts.d4).toBe(1);
    expect(pAdv!.modifier).toBe(-2);
  });

  it('evaluates d100 pairs (including 00 + 0 = 100), mixed pools, and Advantage d20 drops', () => {
    const rec100 = evaluateRollBatch({
      rollNumber: 1,
      castMethod: 'cast',
      advantageMode: 'normal',
      modifier: 3,
      timestamp: 1700000000000,
      batchDigestHex: 'abcdef0123456789',
      entries: [
        {
          dieId: 't1',
          kind: 'd10x',
          poolOrigin: 'd100',
          pairId: 'pair-1',
          proof: makeProof('t1', 'd10x', 10, 0, 0), // 00
        },
        {
          dieId: 'u1',
          kind: 'd10u',
          poolOrigin: 'd100',
          pairId: 'pair-1',
          proof: makeProof('u1', 'd10u', 10, 0, 0), // 0 => 00 + 0 = 100!
        },
        {
          dieId: 'd6-1',
          kind: 'd6',
          poolOrigin: 'd6',
          proof: makeProof('d6-1', 'd6', 6, 4, 5),
        },
      ],
    });

    expect(rec100.diceSubtotal).toBe(105);
    expect(rec100.total).toBe(108);

    const recAdv = evaluateRollBatch({
      rollNumber: 2,
      castMethod: 'shaken',
      advantageMode: 'advantage',
      modifier: 4,
      timestamp: 1700000005000,
      batchDigestHex: '1122334455667788',
      entries: [
        {
          dieId: 'a',
          kind: 'd20',
          poolOrigin: 'd20',
          proof: makeProof('a', 'd20', 20, 4, 5),
        },
        {
          dieId: 'b',
          kind: 'd20',
          poolOrigin: 'd20',
          proof: makeProof('b', 'd20', 20, 19, 20),
        },
        {
          dieId: 'c',
          kind: 'd8',
          poolOrigin: 'd8',
          proof: makeProof('c', 'd8', 8, 6, 7),
        },
      ],
    });

    // Keeps 20, drops 5, adds d8 (7) + mod (4) = 31
    expect(recAdv.hasNat20).toBe(true);
    expect(recAdv.total).toBe(31);
    expect(recAdv.diceResults.find((d) => d.dieId === 'a')?.dropped).toBe(true);
  });

  it('persists RollRecord history across reloads, computes stats, and exports Markdown', () => {
    const backing = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };

    const store1 = new RollHistoryStore(mockStorage);
    const r1 = evaluateRollBatch({
      rollNumber: store1.allocateRollNumber(),
      castMethod: 'thrown',
      advantageMode: 'normal',
      modifier: 2,
      timestamp: 1700000010000,
      batchDigestHex: 'feedfacecafebeef',
      entries: [
        {
          dieId: 'x',
          kind: 'd20',
          poolOrigin: 'd20',
          proof: makeProof('x', 'd20', 20, 19, 20),
        },
      ],
    });
    store1.addRecord(r1);

    // Reload from same storage in a fresh instance
    const store2 = new RollHistoryStore(mockStorage);
    expect(store2.getRecords().length).toBe(1);
    expect(store2.getRecords()[0]!.total).toBe(22);
    expect(store2.allocateRollNumber()).toBe(2);

    const stats = store2.getStats();
    expect(stats.totalCasts).toBe(1);
    expect(stats.nat20Count).toBe(1);
    expect(stats.d20Mean).toBe(20);

    const md = store2.exportAsMarkdown();
    expect(md).toContain('Metimų Metraštis');
    expect(md).toContain('1d20 + 2');

    store2.clear();
    expect(store2.getRecords().length).toBe(0);
  });
});
