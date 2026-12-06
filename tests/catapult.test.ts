import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { CATAPULT_STAGE } from '../src/stages/catapult';
import { CATAPULT_LAYOUT, armAngleAt, bucketSlotRestInto } from '../src/stages/catapult/layout';
import type { LaunchShot } from '../src/stages/stageTypes';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const stage = CATAPULT_STAGE;
const launcher = stage.launcher!;

/** Specs for `n` dice heaped in the bucket, released by `shot` (as the app builds them). */
function shotSpecs(n: number, shot: LaunchShot): DieThrowSpec[] {
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  launcher.shotPoseInto(launcher.releaseSec(shot), shot, pos, quat);
  return Array.from({ length: n }, (_, i) => ({
    id: `cat-${i}`,
    kind: KINDS[i % KINDS.length]!,
    startPos: bucketSlotRestInto(i, n, new THREE.Vector3()).sub(pos).applyQuaternion(quat).add(pos),
    startVisualQuat: quat.clone(),
    launch: shot,
  }));
}

function expectAllSettled(specs: DieThrowSpec[]) {
  const batch = simulateFairRollBatch(specs, [], stage.physics);
  for (const track of batch.tracks) {
    const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
    expect(stage.physics.isValidRest(track.finalPosition, hull.alignmentDot)).toBe(true);
    expect(evaluateTopReadingIndex(track.kind, track.finalVisualQuat).topIndex).toBe(track.proof.faceIndex);
  }
  return batch;
}

describe('Catapult', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('swings from the drawn pose through the release to the crossbar and back to rest', () => {
    const shot: LaunchShot = { power: 1, windUpSec: 0 };
    const L = CATAPULT_LAYOUT;
    expect(armAngleAt(0, shot)).toBeCloseTo(L.restAngle - L.maxPullAngle, 6);
    expect(armAngleAt(launcher.releaseSec(shot), shot)).toBeCloseTo(L.releaseAngle, 6);
    let peak = -Infinity;
    for (let t = 0; t < launcher.shotDurationSec(shot); t += 1 / 120) peak = Math.max(peak, armAngleAt(t, shot));
    expect(peak).toBeLessThanOrEqual(L.stopAngle + 1e-6);
    expect(peak).toBeGreaterThan(L.stopAngle - 0.01);
    expect(armAngleAt(launcher.shotDurationSec(shot) + 0.01, shot)).toBeCloseTo(L.restAngle, 6);
    // A harder pull swings faster
    expect(launcher.releaseSec({ power: 1, windUpSec: 0 })).toBeLessThan(launcher.releaseSec({ power: 0.2, windUpSec: 0 }));
  });

  it('maps a drag away from the field to the draw', () => {
    const start = new THREE.Vector3(-17, 3.5, 0);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(-15, 3.5, 0))).toBe(0);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(-17, 3.5, 2.5))).toBeGreaterThan(0.5);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(-19, 3.5, 1))).toBeGreaterThan(0.4);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(-40, 3.5, 0))).toBe(1);
  });

  it('holds every die in the bucket until the arm lets go, all at once', () => {
    const shot: LaunchShot = { power: 0.6, windUpSec: 0 };
    const batch = simulateFairRollBatch(shotSpecs(8, shot), [], stage.physics);
    for (const track of batch.tracks) {
      expect(track.entryDelaySec).toBeCloseTo(launcher.releaseSec(shot), 1);
      // Thrown forward over the palisade, never straight down
      const f = Math.round(track.entryDelaySec * 120) + 12;
      expect(track.positions[f * 3]!).toBeGreaterThan(track.positions[(f - 10) * 3]!);
    }
  });

  it.each([
    ['the weakest draw', { power: launcher.minPower, windUpSec: 0 }],
    ['a full draw', { power: 1, windUpSec: 0 }],
    ['a Cast', launcher.defaultShot],
  ] as const)('settles 30 dice from %s inside the field', (_name, shot) => {
    expectAllSettled(shotSpecs(MAX_PHYSICAL_DICE, shot));
  }, 60_000);

  it('settles a die flicked across the field (no launch)', () => {
    expectAllSettled([
      {
        id: 'flick',
        kind: 'd20',
        startPos: new THREE.Vector3(2, 1.8, 1),
        startVisualQuat: new THREE.Quaternion(),
        preferredVelocity: new THREE.Vector3(6, 0.5, -2),
      },
    ]);
  });
});
