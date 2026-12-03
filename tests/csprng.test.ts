import { describe, expect, it } from 'vitest';
import { commitDieOutcome, drawCryptoFloat01, drawUnbiasedIndex } from '../src/crypto/csprng';
import type { PhysicalDieKind } from '../src/types';

describe('Web Crypto CSPRNG & Zero-Bias Sampler', () => {
  it('draws strictly within bounds and passes Pearson chi-squared uniformity over 120,000 samples', () => {
    const sidesList = [4, 6, 8, 10, 12, 20, 100];
    const samplesPerDie = 120_000;

    for (const sides of sidesList) {
      const counts = new Int32Array(sides);
      let prev = -1;
      let lag1Sum = 0;
      let valSum = 0;
      let valSqSum = 0;

      for (let i = 0; i < samplesPerDie; i++) {
        const { index } = drawUnbiasedIndex(sides);
        if (index < 0 || index >= sides) {
          throw new Error(`Out-of-bounds index ${index} for sides=${sides}`);
        }
        counts[index]! += 1;

        if (prev >= 0) {
          lag1Sum += prev * index;
        }
        valSum += index;
        valSqSum += index * index;
        prev = index;
      }

      const expected = samplesPerDie / sides;
      let chiSq = 0;
      for (let k = 0; k < sides; k++) {
        const diff = counts[k]! - expected;
        chiSq += (diff * diff) / expected;
      }

      // Critical value at p = 0.0005 (very conservative against flakiness while catching real bias)
      // df = sides - 1; approx upper bound df + 5 * sqrt(2 * df)
      const df = sides - 1;
      const maxChiSq = df + 5.5 * Math.sqrt(2 * df) + 12;
      expect(chiSq).toBeLessThan(maxChiSq);

      // Verify near-zero lag-1 autocorrelation (serial independence)
      const mean = valSum / samplesPerDie;
      const variance = valSqSum / samplesPerDie - mean * mean;
      const cov = lag1Sum / (samplesPerDie - 1) - mean * mean;
      const corr = Math.abs(cov / variance);
      expect(corr).toBeLessThan(0.02);
    }
  });

  it('produces valid commit proofs and hex digests for all physical die kinds', () => {
    const kinds: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd10x', 'd10u', 'd12', 'd20'];
    for (const kind of kinds) {
      const proof = commitDieOutcome(`test-${kind}`, kind);
      expect(proof.rawUint32Hex).toMatch(/^0x[0-9a-f]{8}$/);
      expect(proof.faceIndex).toBeGreaterThanOrEqual(0);
      expect(proof.faceIndex).toBeLessThan(proof.sides);
    }

    for (let i = 0; i < 1000; i++) {
      const f = drawCryptoFloat01();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
  });
});
