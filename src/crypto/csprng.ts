import type { CsprngDrawProof, PhysicalDieKind } from '../types';

const UINT32_SPAN = 0x100000000; // 2^32
const ENTROPY_POOL_SIZE = 256;
const entropyPool = new Uint32Array(ENTROPY_POOL_SIZE);
let entropyCursor = ENTROPY_POOL_SIZE;

function getCryptoObj(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    return globalThis.crypto;
  }
  throw new Error('Cryptographically secure PRNG (Web Crypto API) is unavailable in this environment.');
}

function nextCryptoUint32(): number {
  if (entropyCursor >= ENTROPY_POOL_SIZE) {
    getCryptoObj().getRandomValues(entropyPool);
    entropyCursor = 0;
  }
  const val = entropyPool[entropyCursor]!;
  entropyCursor += 1;
  return val;
}

/**
 * Draws an unbiased integer in [0, upperExclusive - 1] using Web Crypto API
 * with strict rejection sampling to eliminate 2^32 modulo bias.
 */
export function drawUnbiasedIndex(upperExclusive: number): {
  index: number;
  rawUint32: number;
  rejectionAttempts: number;
} {
  if (!Number.isInteger(upperExclusive) || upperExclusive <= 0 || upperExclusive > 0x7fffffff) {
    throw new Error(`Invalid upperExclusive bound: ${upperExclusive}`);
  }

  // Largest multiple of upperExclusive <= 2^32
  const unbiasedLimit = Math.floor(UINT32_SPAN / upperExclusive) * upperExclusive;

  let attempts = 0;
  while (true) {
    attempts += 1;
    const raw = nextCryptoUint32();
    if (raw < unbiasedLimit) {
      return {
        index: raw % upperExclusive,
        rawUint32: raw,
        rejectionAttempts: attempts,
      };
    }
  }
}

/**
 * Draws a uniform float in [0, 1) with 53 bits of cryptographic precision
 * for chaotic physics micro-perturbations (spin axes, release jitter).
 */
export function drawCryptoFloat01(): number {
  const high21 = nextCryptoUint32() >>> 11;
  const low32 = nextCryptoUint32();
  return (high21 * UINT32_SPAN + low32) / 9007199254740992; // 2^53
}

/**
 * Draws a uniform float in [min, max).
 */
export function drawCryptoRange(min: number, max: number): number {
  return min + drawCryptoFloat01() * (max - min);
}

/**
 * Maps a physical die kind and 0-based face index to its face value & display label.
 */
export function faceIndexToValue(kind: PhysicalDieKind, faceIndex: number): { value: number; label: string } {
  switch (kind) {
    case 'd4':
    case 'd6':
    case 'd8':
    case 'd10':
    case 'd12':
    case 'd20': {
      const val = faceIndex + 1;
      return { value: val, label: String(val) };
    }
    case 'd10x': {
      // 00, 10, 20, ..., 90
      const val = faceIndex * 10;
      const label = faceIndex === 0 ? '00' : String(val);
      return { value: val, label };
    }
    case 'd10u': {
      // 0, 1, 2, ..., 9
      return { value: faceIndex, label: String(faceIndex) };
    }
  }
}

export function getSidesForKind(kind: PhysicalDieKind): number {
  switch (kind) {
    case 'd4':
      return 4;
    case 'd6':
      return 6;
    case 'd8':
      return 8;
    case 'd10':
    case 'd10x':
    case 'd10u':
      return 10;
    case 'd12':
      return 12;
    case 'd20':
      return 20;
  }
}

/**
 * Commits an authoritative cryptographically random outcome for a physical die.
 */
export function commitDieOutcome(dieId: string, kind: PhysicalDieKind): CsprngDrawProof {
  const sides = getSidesForKind(kind);
  const { index, rawUint32, rejectionAttempts } = drawUnbiasedIndex(sides);
  const { value } = faceIndexToValue(kind, index);
  return {
    dieId,
    kind,
    sides,
    faceIndex: index,
    faceValue: value,
    rawUint32Hex: '0x' + rawUint32.toString(16).padStart(8, '0'),
    rejectionAttempts,
  };
}

/**
 * Computes a compact deterministic FNV-1a / SHA-like hex fingerprint of all CSPRNG draws in a roll batch.
 */
export function computeBatchProofDigest(proofs: CsprngDrawProof[], timestamp: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const payload = `${timestamp}|` + proofs.map((p) => `${p.dieId}:${p.kind}:${p.rawUint32Hex}->${p.faceValue}`).join('|');
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
