import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { type LockedDieObstacle, initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { TOWER_LAYOUT } from '../src/stages/diceTower/layout';
import { DICE_TOWER_STAGE } from '../src/stages/diceTower';
import { ROLLING_BOWL_STAGE } from '../src/stages/rollingBowl';
import { HORN_CUP_STAGE } from '../src/stages/hornCup';
import { CUP_REST_POS, VOLLEY_PERIOD_SEC, VOLLEY_SIZE, cupPoseAt, hornScriptDurationSec } from '../src/stages/hornCup/layout';
import type { RollingStage } from '../src/stages/stageTypes';
import { DEFAULT_STAGE, STAGES, getStage } from '../src/stages/registry';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const TOWER_LATTICE_TOP_Y = TOWER_LAYOUT.latticeTopY;

describe('Stage registry', () => {
  it('has unique ids and falls back to the default stage for unknown ids', () => {
    expect(new Set(STAGES.map((s) => s.id)).size).toBe(STAGES.length);
    expect(STAGES).toContain(DEFAULT_STAGE);
    for (const s of STAGES) expect(getStage(s.id)).toBe(s);
    expect(getStage('no-such-stage')).toBe(DEFAULT_STAGE);
    expect(getStage(null)).toBe(DEFAULT_STAGE);
  });
});

describe.each(STAGES.map((s) => [s.id, s] as const))('Rolling stage contract: %s', (_id, stage) => {
  beforeAll(async () => {
    await initRapier();
  });

  it('has picker metadata', () => {
    expect(stage.name.length).toBeGreaterThan(0);
    expect(stage.balticName.length).toBeGreaterThan(0);
    expect(stage.description.length).toBeGreaterThan(0);
    expect(stage.iconSvg).toMatch(/^<\w+/);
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

  it.each([1, 6, 20])('settles a %i-die cast flat inside the rest region with the committed faces on top', (n) => {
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
      expect(stage.physics.isValidRest(p, hull.alignmentDot)).toBe(true);

      const visual = evaluateTopReadingIndex(track.kind, track.finalVisualQuat);
      expect(visual.topIndex).toBe(track.proof.faceIndex);
    }
    expect(batch.durationSec).toBeLessThanOrEqual(stage.physics.maxSimSteps / 120);
  });
});

describe('Dice tower', () => {
  beforeAll(async () => {
    await initRapier();
  });

  // Jam test: a full 30-die pool must cascade through the shaft and settle in the yard, never
  // staying stuck on a baffle or the chute (dice still in the tower fail isValidRest).
  it('passes a full 30-die pool through the shaft without jamming', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `jam-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: DICE_TOWER_STAGE.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], DICE_TOWER_STAGE.physics);
    for (const track of batch.tracks) {
      const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
      expect(DICE_TOWER_STAGE.physics.isValidRest(track.finalPosition, hull.alignmentDot)).toBe(true);
      expect(evaluateTopReadingIndex(track.kind, track.finalVisualQuat).topIndex).toBe(track.proof.faceIndex);
    }
  }, 60_000);

  it('staggers entries and keeps each symmetry blend after its own entry', () => {
    const n = 4;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `st-${i}`,
      kind: KINDS[i]!,
      startPos: DICE_TOWER_STAGE.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], DICE_TOWER_STAGE.physics);
    const delays = batch.tracks.map((t) => t.entryDelaySec);
    for (let i = 1; i < n; i++) expect(delays[i]! - delays[i - 1]!).toBeCloseTo(0.3, 2);
    for (const track of batch.tracks) {
      // Held still before entry, and the blend ends while still in the solid upper shaft
      const p0 = track.positions;
      const f = Math.floor(track.entryDelaySec * 120) - 1;
      expect(p0[f * 3 + 1]).toBeCloseTo(p0[1]!, 5);
      const blendEndFrame = Math.ceil((track.entryDelaySec + track.blendDurationSec) * 120);
      expect(p0[blendEndFrame * 3 + 1]!).toBeGreaterThan(TOWER_LATTICE_TOP_Y);
    }
  });
});

/** Every die settled validly with its committed face on top. */
function expectAllSettled(stage: RollingStage, specs: DieThrowSpec[], obstacles: LockedDieObstacle[] = []) {
  const batch = simulateFairRollBatch(specs, obstacles, stage.physics);
  for (const track of batch.tracks) {
    const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
    expect(stage.physics.isValidRest(track.finalPosition, hull.alignmentDot)).toBe(true);
    expect(evaluateTopReadingIndex(track.kind, track.finalVisualQuat).topIndex).toBe(track.proof.faceIndex);
  }
  return batch;
}

describe('Rolling bowl', () => {
  const stage = ROLLING_BOWL_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('settles a full 12-die tošinė pour flung round the rim', () => {
    const shaker = stage.staging.shaker!;
    const specs: DieThrowSpec[] = Array.from({ length: shaker.maxDice! }, (_, i) => {
      const { startPos, preferredVelocity } = shaker.pourThrow(i, {
        pos: new THREE.Vector3(),
        lastShakeVel: new THREE.Vector3(2, 0, -1),
      });
      return {
        id: `pour-${i}`,
        kind: KINDS[i % KINDS.length]!,
        startPos,
        startVisualQuat: new THREE.Quaternion(),
        preferredVelocity,
        preferredSpin: new THREE.Vector3(3, 1, -2),
      };
    });
    expectAllSettled(stage, specs);
  });

  it('settles a flick from outside the bowl, starting at once (no hop)', () => {
    const spec: DieThrowSpec = {
      id: 'flick',
      kind: 'd20',
      startPos: new THREE.Vector3(9, 2.6, 0.5),
      startVisualQuat: new THREE.Quaternion(),
      preferredVelocity: new THREE.Vector3(-9, 0.5, 0.4),
    };
    const batch = expectAllSettled(stage, [spec]);
    expect(batch.tracks[0]!.entryDelaySec).toBe(0);
  });

  it('settles a second cast among dice already resting in the bowl', () => {
    const first = expectAllSettled(
      stage,
      Array.from({ length: 10 }, (_, i) => ({
        id: `a-${i}`,
        kind: KINDS[i % KINDS.length]!,
        startPos: stage.castStartPositionInto(i, 10, new THREE.Vector3()),
        startVisualQuat: new THREE.Quaternion(),
      }))
    );
    const obstacles: LockedDieObstacle[] = first.tracks.map((t) => ({
      kind: t.kind,
      position: { x: t.finalPosition.x, y: t.finalPosition.y, z: t.finalPosition.z },
      hullQuat: { x: t.finalHullQuat.x, y: t.finalHullQuat.y, z: t.finalHullQuat.z, w: t.finalHullQuat.w },
    }));
    expectAllSettled(
      stage,
      Array.from({ length: 8 }, (_, i) => ({
        id: `b-${i}`,
        kind: KINDS[i % KINDS.length]!,
        startPos: stage.castStartPositionInto(i, 8, new THREE.Vector3()),
        startVisualQuat: new THREE.Quaternion(),
      })),
      obstacles
    );
  });
});

describe('Horn cup', () => {
  const stage = HORN_CUP_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('rests upright, tips 120° about its lip to pour, and is back at rest when the script ends', () => {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const up = new THREE.Vector3();
    cupPoseAt(0, 8, pos, quat);
    expect(pos.distanceTo(CUP_REST_POS)).toBeLessThan(1e-6);
    // Held fully tipped between the tip and the return (2.6-3.2 s into the volley)
    cupPoseAt(2.9, 8, pos, quat);
    up.set(0, 1, 0).applyQuaternion(quat);
    expect(THREE.MathUtils.radToDeg(Math.acos(up.y))).toBeCloseTo(120, 0);
    expect(up.x).toBeLessThan(0); // the mouth faces the table (-x)
    cupPoseAt(hornScriptDurationSec(20), 20, pos, quat);
    expect(pos.distanceTo(CUP_REST_POS)).toBeLessThan(1e-6);
    expect(Math.abs(quat.w)).toBeCloseTo(1, 6);
  });

  it('loads large casts in volleys and pours a full 30-die pool onto the table', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `horn-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = expectAllSettled(stage, specs);
    // Each volley of VOLLEY_SIZE dice enters one script period after the previous one
    const d = batch.tracks.map((t) => t.entryDelaySec);
    expect(d[VOLLEY_SIZE]! - d[0]!).toBeCloseTo(VOLLEY_PERIOD_SEC, 2);
    expect(batch.durationSec).toBeGreaterThanOrEqual(hornScriptDurationSec(n));
  }, 60_000);
});
