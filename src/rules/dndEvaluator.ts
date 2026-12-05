import type {
  CastMethod,
  CsprngDrawProof,
  DicePoolCounts,
  EvaluatedGroupResult,
  IndividualDieResult,
  PhysicalDieKind,
  PoolDieType,
  RollAdvantageMode,
  RollRecord,
} from '../types';
import { faceIndexToValue } from '../crypto/csprng';

export const POOL_DIE_TYPES: readonly PoolDieType[] = ['d4', 'd6', 'd8', 'd10', 'd100', 'd12', 'd20'];

export const DISPLAY_GROUP_ORDER: readonly PoolDieType[] = ['d20', 'd12', 'd100', 'd10', 'd8', 'd6', 'd4'];

export const MAX_PHYSICAL_DICE = 30;
export const MAX_PER_DIE_TYPE = 20;

export function createEmptyPoolCounts(): DicePoolCounts {
  return {
    d4: 0,
    d6: 0,
    d8: 0,
    d10: 0,
    d100: 0,
    d12: 0,
    d20: 0,
  };
}

export function countPhysicalDiceInPool(counts: DicePoolCounts): number {
  return (
    counts.d4 +
    counts.d6 +
    counts.d8 +
    counts.d10 +
    counts.d100 * 2 +
    counts.d12 +
    counts.d20
  );
}

export function countLogicalDiceInPool(counts: DicePoolCounts): number {
  return counts.d4 + counts.d6 + counts.d8 + counts.d10 + counts.d100 + counts.d12 + counts.d20;
}

/**
 * Formats a canonical D&D dice expression such as "1d20 + 2d8 + 3d6 + 4" or "2d20kh1 + 5".
 */
export function formatPoolFormula(
  counts: DicePoolCounts,
  modifier = 0,
  advantageMode: RollAdvantageMode = 'normal'
): string {
  const parts: string[] = [];
  for (const dt of DISPLAY_GROUP_ORDER) {
    const c = counts[dt];
    if (c <= 0) continue;
    if (dt === 'd20' && advantageMode !== 'normal') {
      const effectiveCount = Math.max(2, c);
      const suffix = advantageMode === 'advantage' ? 'kh1' : 'kl1';
      parts.push(`${effectiveCount}d20${suffix}`);
    } else {
      parts.push(`${c}${dt}`);
    }
  }

  if (parts.length === 0) {
    return modifier !== 0 ? String(modifier) : '0';
  }

  let expr = parts.join(' + ');
  if (modifier > 0) {
    expr += ` + ${modifier}`;
  } else if (modifier < 0) {
    expr += ` - ${Math.abs(modifier)}`;
  }
  return expr;
}

/**
 * Parses user-typed D&D notation such as "2d8 + 3d6 + 1d4 + 3", "8d6", "d20 + d4 - 1", or "2d20kh1 + 5".
 */
export function parseDiceFormula(input: string): {
  counts: DicePoolCounts;
  modifier: number;
  advantageMode?: RollAdvantageMode;
} | null {
  const cleaned = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return null;

  const counts = createEmptyPoolCounts();
  let modifier = 0;
  let advantageMode: RollAdvantageMode | undefined;
  let matchedAnyDie = false;

  // Tokenize by +/- terms
  const tokens = cleaned.match(/[+-]?[^+-]+/g);
  if (!tokens) return null;

  for (const rawToken of tokens) {
    const sign = rawToken.startsWith('-') ? -1 : 1;
    const body = rawToken.replace(/^[+-]/, '');
    if (!body) return null;

    // Match NdS with optional kh1/kl1
    const dieMatch = body.match(/^(\d*)d(4|6|8|100|10|12|20|%)(kh1|kl1)?$/);
    if (dieMatch) {
      if (sign < 0) return null; // Negative dice count invalid in staging pool
      const qty = dieMatch[1] ? parseInt(dieMatch[1], 10) : 1;
      if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_PER_DIE_TYPE) return null;
      const rawSides = dieMatch[2]!;
      const dieType = (rawSides === '%' ? 'd100' : `d${rawSides}`) as PoolDieType;
      counts[dieType] = Math.min(MAX_PER_DIE_TYPE, counts[dieType] + qty);
      matchedAnyDie = true;

      if (dieType === 'd20' && dieMatch[3] === 'kh1') {
        advantageMode = 'advantage';
        counts.d20 = 1; // Advantage mode auto-rolls 2d20 from 1d20 selection
      } else if (dieType === 'd20' && dieMatch[3] === 'kl1') {
        advantageMode = 'disadvantage';
        counts.d20 = 1;
      }
      continue;
    }

    // Flat integer modifier
    const modMatch = body.match(/^\d+$/);
    if (modMatch) {
      modifier += sign * parseInt(body, 10);
      continue;
    }

    return null;
  }

  if (!matchedAnyDie) return null;

  // Clamp total physical dice to MAX_PHYSICAL_DICE
  while (countPhysicalDiceInPool(counts) > MAX_PHYSICAL_DICE) {
    for (const dt of POOL_DIE_TYPES) {
      if (counts[dt] > 1 && countPhysicalDiceInPool(counts) > MAX_PHYSICAL_DICE) {
        counts[dt] -= 1;
      }
    }
    break;
  }

  modifier = Math.max(-99, Math.min(99, modifier));
  return { counts, modifier, advantageMode };
}

export interface EvaluateBatchInput {
  rollNumber: number;
  castMethod: CastMethod;
  advantageMode: RollAdvantageMode;
  modifier: number;
  timestamp: number;
  batchDigestHex: string;
  /** Rolling stage the batch was cast on (display only). */
  stageId?: string;
  entries: {
    dieId: string;
    kind: PhysicalDieKind;
    poolOrigin: PoolDieType;
    pairId?: string;
    proof: CsprngDrawProof;
  }[];
}

/**
 * Evaluates a completed batch of physical dice into D&D totals, pairing d100s (00+0=100),
 * applying Advantage/Disadvantage on d20s, detecting crits, and building a persistent RollRecord.
 */
export function evaluateRollBatch(input: EvaluateBatchInput): RollRecord {
  const { entries, advantageMode, modifier, castMethod, rollNumber, timestamp, batchDigestHex } = input;

  const diceResults: IndividualDieResult[] = entries.map((e) => {
    const { value, label } = faceIndexToValue(e.kind, e.proof.faceIndex);
    const maxVal =
      e.kind === 'd10x' ? 90 : e.kind === 'd10u' ? 9 : e.proof.sides;
    return {
      dieId: e.dieId,
      kind: e.kind,
      poolOrigin: e.poolOrigin,
      pairId: e.pairId,
      faceIndex: e.proof.faceIndex,
      rawValue: value,
      label,
      isCritSuccess: e.kind === 'd20' && value === 20,
      isCritFailure: e.kind === 'd20' && value === 1,
      isMaxFace: value === maxVal && e.kind !== 'd10x' && e.kind !== 'd10u',
    };
  });

  // Pair d10x + d10u into d100 results
  const usedIds = new Set<string>();
  const d100Values: EvaluatedGroupResult['values'] = [];
  const tensDice = diceResults.filter((d) => d.kind === 'd10x');
  const unitsDice = diceResults.filter((d) => d.kind === 'd10u');

  for (const tens of tensDice) {
    let partner = tens.pairId
      ? unitsDice.find((u) => !usedIds.has(u.dieId) && u.pairId === tens.pairId)
      : undefined;
    if (!partner) {
      partner = unitsDice.find((u) => !usedIds.has(u.dieId));
    }
    if (partner) {
      usedIds.add(tens.dieId);
      usedIds.add(partner.dieId);
      const combined = tens.rawValue === 0 && partner.rawValue === 0 ? 100 : tens.rawValue + partner.rawValue;
      d100Values.push({
        value: combined,
        label: String(combined),
        isCritSuccess: combined === 100,
        isCritFailure: combined === 1,
        detail: `(${tens.label} + ${partner.label})`,
      });
    } else {
      // Unpaired tens die thrown individually with mouse
      usedIds.add(tens.dieId);
      d100Values.push({
        value: tens.rawValue,
        label: tens.label,
        note: { kind: 'tensDie' },
      });
    }
  }

  // Any unpaired d10u thrown individually with mouse
  for (const unit of unitsDice) {
    if (!usedIds.has(unit.dieId)) {
      usedIds.add(unit.dieId);
      const standaloneVal = unit.rawValue === 0 ? 10 : unit.rawValue;
      d100Values.push({
        value: standaloneVal,
        label: String(standaloneVal),
        note: { kind: 'unitsFace', face: unit.label },
      });
    }
  }

  // Apply Advantage / Disadvantage on d20s if >= 2 d20s rolled
  const d20Items = diceResults.filter((d) => d.kind === 'd20');
  if (advantageMode !== 'normal' && d20Items.length >= 2) {
    let keepIdx = 0;
    for (let i = 1; i < d20Items.length; i++) {
      if (advantageMode === 'advantage' && d20Items[i]!.rawValue > d20Items[keepIdx]!.rawValue) {
        keepIdx = i;
      } else if (advantageMode === 'disadvantage' && d20Items[i]!.rawValue < d20Items[keepIdx]!.rawValue) {
        keepIdx = i;
      }
    }
    for (let i = 0; i < d20Items.length; i++) {
      if (i !== keepIdx) {
        d20Items[i]!.dropped = true;
      }
    }
  }

  // Build grouped results & poolCounts
  const poolCounts = createEmptyPoolCounts();
  const groups: EvaluatedGroupResult[] = [];

  for (const dt of DISPLAY_GROUP_ORDER) {
    if (dt === 'd100') {
      if (d100Values.length > 0) {
        poolCounts.d100 = d100Values.length;
        const subtotal = d100Values.reduce((s, v) => s + (v.dropped ? 0 : v.value), 0);
        groups.push({ dieType: 'd100', values: d100Values, subtotal });
      }
      continue;
    }

    const matching = diceResults.filter((d) => d.kind === dt);
    if (matching.length === 0) continue;

    poolCounts[dt] = dt === 'd20' && advantageMode !== 'normal' ? 1 : matching.length;
    const vals: EvaluatedGroupResult['values'] = matching.map((m) => ({
      value: m.rawValue,
      label: m.label,
      dropped: m.dropped,
      isCritSuccess: m.isCritSuccess && !m.dropped,
      isCritFailure: m.isCritFailure && !m.dropped,
    }));
    const subtotal = vals.reduce((s, v) => s + (v.dropped ? 0 : v.value), 0);
    groups.push({ dieType: dt, values: vals, subtotal });
  }

  const diceSubtotal = groups.reduce((s, g) => s + g.subtotal, 0);
  const total = diceSubtotal + modifier;
  const hasNat20 = d20Items.some((d) => !d.dropped && d.rawValue === 20);
  const hasNat1 = d20Items.some((d) => !d.dropped && d.rawValue === 1);

  const formula = formatPoolFormula(poolCounts, modifier, d20Items.length >= 2 ? advantageMode : 'normal');

  return {
    id: `roll-${timestamp}-${rollNumber}`,
    rollNumber,
    timestamp,
    formula,
    castMethod,
    advantageMode: d20Items.length >= 2 ? advantageMode : 'normal',
    modifier,
    poolCounts,
    diceResults,
    groups,
    diceSubtotal,
    total,
    hasNat20,
    hasNat1,
    fairnessProofs: entries.map((e) => e.proof),
    batchDigestHex,
    ...(input.stageId ? { stageId: input.stageId } : {}),
  };
}
