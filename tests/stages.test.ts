import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { STAGES } from '../src/stages/registry';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

describe.each(STAGES.map((s) => [s.id, s] as const))('Rolling stage contract: %s', (_id, stage) => {
  beforeAll(async () => {
    await initRapier();
  });

  // Minimum centre-to-centre slot spacing. The Gelda packs 30 dice ~0.72 apart (its pre-existing layout),
  // which is tighter than a die's ~1.3 bounding diameter; new stages should aim for more room.
  it('stages up to MAX_PHYSICAL_DICE dice in distinct, minimally spaced slots', () => {
    expect(stage.staging.capacity).toBeGreaterThanOrEqual(MAX_PHYSICAL_DICE);
    for (const n of [1, 5, 12, 30]) {
      const slots = Array.from({ length: n }, (_, i) => stage.staging.slotPositionInto(i, n, new THREE.Vector3()));
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          expect(slots[a]!.distanceTo(slots[b]!)).toBeGreaterThan(0.7);
        }
      }
    }
  });

  it('settles a cast batch flat inside the rest region with the committed faces on top', () => {
    const n = 6;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `${stage.id}-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));

    const batch = simulateFairRollBatch(specs, [], stage.physics);
    const { centerX, centerZ, halfWidth, halfDepth } = stage.restRegion;

    for (const track of batch.tracks) {
      const p = track.finalPosition;
      expect(Math.abs(p.x - centerX)).toBeLessThanOrEqual(halfWidth);
      expect(Math.abs(p.z - centerZ)).toBeLessThanOrEqual(halfDepth);

      const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
      expect(stage.physics.isValidRest(p.y, hull.alignmentDot)).toBe(true);

      const visual = evaluateTopReadingIndex(track.kind, track.finalVisualQuat);
      expect(visual.topIndex).toBe(track.proof.faceIndex);
    }
    expect(batch.durationSec).toBeLessThanOrEqual(stage.physics.maxSimSteps / 120);
  });
});
