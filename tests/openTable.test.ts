import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { OPEN_TABLE_STAGE } from '../src/stages/openTable';
import { OPEN_TABLE_LAYOUT as L, isUnderTray } from '../src/stages/openTable/layout';
import { PADEKLAS_SHAKER } from '../src/stages/openTable/trayStaging';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const stage = OPEN_TABLE_STAGE;

/** Specs for `n` dice cast out of the shaken tray by a hand moving at `velocity`. */
function flickSpecs(n: number, velocity: THREE.Vector3, prefix: string): DieThrowSpec[] {
  const local = new THREE.Vector3();
  const release = { velocity, spin: new THREE.Vector3(-7, 0.5, 0) };
  return Array.from({ length: n }, (_, i) => {
    PADEKLAS_SHAKER.initialDieLocalPositionInto(i, local);
    const pos = local.add(PADEKLAS_SHAKER.restPos).add(new THREE.Vector3(0, PADEKLAS_SHAKER.holdLift, 0));
    const { startPos, preferredVelocity } = PADEKLAS_SHAKER.pourThrow(
      i,
      { pos, lastShakeVel: new THREE.Vector3(0.8, 0.4, -0.6) },
      release
    );
    return {
      id: `${prefix}-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos,
      startVisualQuat: new THREE.Quaternion(),
      preferredVelocity,
      preferredSpin: release.spin,
    };
  });
}

function expectAllSettledOnTable(specs: DieThrowSpec[]) {
  const batch = simulateFairRollBatch(specs, [], stage.physics);
  for (const track of batch.tracks) {
    const p = track.finalPosition;
    const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
    expect(stage.physics.isValidRest(p, hull.alignmentDot)).toBe(true);
    expect(isUnderTray(p.x, p.z)).toBe(false);
    expect(evaluateTopReadingIndex(track.kind, track.finalVisualQuat).topIndex).toBe(track.proof.faceIndex);
  }
  return batch;
}

describe('Open table', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it.each([
    ['a gentle flick', new THREE.Vector3(0, 1.5, -4)],
    ['a hard flick', new THREE.Vector3(0, 2.5, -14)],
    ['the hardest flick', new THREE.Vector3(0, 3, -28)],
    ['a flick aimed left', new THREE.Vector3(-5, 2, -10)],
  ])('settles %s of 6 dice on the table, past the tray', (_label, velocity) => {
    expectAllSettledOnTable(flickSpecs(6, velocity, 'f'));
  });

  it('settles a full tray flung down the table', () => {
    expectAllSettledOnTable(flickSpecs(MAX_PHYSICAL_DICE, new THREE.Vector3(2, 2.5, -12), 'full'));
  }, 60_000);

  it('settles a full tray flung as hard as it can be', () => {
    expectAllSettledOnTable(flickSpecs(MAX_PHYSICAL_DICE, new THREE.Vector3(2, 3, -28), 'fullhard'));
  }, 60_000);

  it('never casts backwards, even when the hand moved towards the thrower', () => {
    const batch = expectAllSettledOnTable(flickSpecs(4, new THREE.Vector3(0, 2, 9), 'back'));
    for (const track of batch.tracks) {
      // z of the second frame vs the first: already moving down the table (-z)
      expect(track.positions[5]!).toBeLessThan(track.positions[2]!);
    }
  });

  it('releases big casts in short waves so the dice do not burst into each other', () => {
    const batch = simulateFairRollBatch(flickSpecs(12, new THREE.Vector3(0, 2, -9), 'w'), [], stage.physics);
    const delays = new Set(batch.tracks.map((t) => t.entryDelaySec.toFixed(3)));
    expect(delays.size).toBeGreaterThan(1);
    for (const t of batch.tracks) expect(t.entryDelaySec).toBeLessThanOrEqual(0.3);
  });

  it('abandons a trial as soon as a die falls off the table instead of simulating it to the end', () => {
    expect(stage.physics.lostBelowY).toBeLessThan(0);
    // Flung hard sideways: early trials fly off the side and are cut short; retries throw straighter
    const spec: DieThrowSpec = {
      id: 'off',
      kind: 'd6',
      startPos: new THREE.Vector3(L.tableHalfWidth - 6, 1.6, -4),
      startVisualQuat: new THREE.Quaternion(),
      preferredVelocity: new THREE.Vector3(30, 1, -0.1),
    };
    const t0 = performance.now();
    const batch = simulateFairRollBatch([spec], [], stage.physics);
    expect(performance.now() - t0).toBeLessThan(5_000);
    const hull = evaluateTopReadingIndex('d6', batch.tracks[0]!.finalHullQuat);
    expect(stage.physics.isValidRest(batch.tracks[0]!.finalPosition, hull.alignmentDot)).toBe(true);
  });
});
