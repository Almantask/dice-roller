import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, type RecordedRigTrack, sampleRigPoseAtTime, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { type LockedDieObstacle, initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { TOWER_LAYOUT } from '../src/stages/diceTower/layout';
import { DICE_TOWER_STAGE } from '../src/stages/diceTower';
import { ROLLING_BOWL_STAGE } from '../src/stages/rollingBowl';
import { CUPPED_HANDS_STAGE } from '../src/stages/cuppedHands';
import { SLINGSHOT_STAGE } from '../src/stages/slingshot';
import { POUCH_REST as SLING_POUCH_REST } from '../src/stages/slingshot/layout';

import { GARDEN_PATH_STAGE } from '../src/stages/gardenPath';
import { TERRACES as GARDEN_TERRACES, terraceAt as gardenTerraceAt } from '../src/stages/gardenPath/layout';
import { KRAKEN_STAGE } from '../src/stages/kraken';
import { KRAKEN_LAYOUT, funnelY as krakenFunnelY } from '../src/stages/kraken/layout';
import { GRAVITY_SLINGSHOT_STAGE } from '../src/stages/gravitySlingshot';
import { MAX_LOOPS as STAR_MAX_LOOPS, MIN_LOOPS as STAR_MIN_LOOPS, SKY_BODIES, SLED_REST as STAR_SLED_REST, STAR_LAYOUT } from '../src/stages/gravitySlingshot/layout';
import { CATCH_UNTIL_SEC as STAR_CATCH_UNTIL, orbitRecords as starOrbitRecords } from '../src/stages/gravitySlingshot/starPhysics';
import { UNLIT_ROOM_STAGE } from '../src/stages/unlitRoom';
import { CHAIN_REACTION_STAGE } from '../src/stages/chainReaction';
import { CHAIN_LAYOUT, T as CHAIN_T, DOMINO_COUNT, RIG as CHAIN_RIG_BODY, rigRestPoseInto as chainRestPoseInto, zAngleOf } from '../src/stages/chainReaction/layout';
import { CANNON_STAGE } from '../src/stages/cannon';
import { CANNON_LAYOUT, PIVOT as CANNON_PIVOT, muzzleSlotInto as cannonMuzzleSlotInto } from '../src/stages/cannon/layout';
import type { RollingStage } from '../src/stages/stageTypes';
import { DEFAULT_STAGE, STAGES, getStage, stagesFor } from '../src/stages/registry';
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

  it('offers every stage on the web, and every stage but the rolling bowl in the phone app', () => {
    expect(stagesFor(false)).toEqual(STAGES);
    expect(stagesFor(true).map((s) => s.id)).toEqual(['open-table', 'dice-tower', 'trebuchet', 'pinball', 'cupped-hands', 'slingshot', 'garden-path', 'kraken', 'gravity-slingshot', 'unlit-room', 'chain-reaction', 'cannon']);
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

describe('Cupped hands (Iš Saujos)', () => {
  const stage = CUPPED_HANDS_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it.each([
    ['a gentle', new THREE.Vector3(0.2, 1, -3)],
    ['a hard', new THREE.Vector3(-3, 2.5, -19)],
    ['no', null],
  ])('settles a full palm of dice spilled with %s swing', (_label, swing) => {
    const shaker = stage.staging.shaker!;
    const release = swing ? { velocity: swing, spin: new THREE.Vector3(0, 0, 4) } : undefined;
    const specs: DieThrowSpec[] = Array.from({ length: shaker.maxDice! }, (_, i) => {
      const pos = shaker.initialDieLocalPositionInto(i, new THREE.Vector3()).add(shaker.restPos);
      const { startPos, preferredVelocity } = shaker.pourThrow(i, { pos, lastShakeVel: new THREE.Vector3(1, 0, -2) }, release);
      return { id: `h-${i}`, kind: KINDS[i % KINDS.length]!, startPos, startVisualQuat: new THREE.Quaternion(), preferredVelocity, preferredSpin: new THREE.Vector3(2, 1, 0) };
    });
    expectAllSettled(stage, specs);
  });
});

describe('Parts the player takes hold of', () => {
  const rayAt = (x: number, y: number, z: number, stage: RollingStage) => {
    const c = stage.camera.angled.pos;
    const from = new THREE.Vector3(c.x, c.y, c.z);
    return new THREE.Ray(from, new THREE.Vector3(x, y, z).sub(from).normalize());
  };

  it('starts the contraption from its brass ball, not from the hopper or the felt', () => {
    const trigger = CHAIN_REACTION_STAGE.trigger!;
    expect(trigger.isHit(rayAt(-15.2, 12.8, -4.2, CHAIN_REACTION_STAGE))).toBe(true);
    expect(trigger.isHit(rayAt(-7, 7, 0, CHAIN_REACTION_STAGE))).toBe(false);
    expect(trigger.isHit(rayAt(10, 0, 0, CHAIN_REACTION_STAGE))).toBe(false);
  });

  it('takes hold of the cupped hands, not of the table in front of them', () => {
    const shaker = CUPPED_HANDS_STAGE.staging.shaker!;
    expect(shaker.isGrabHit!(rayAt(0, 0.8, 4.6, CUPPED_HANDS_STAGE))).toBe(true);
    expect(shaker.isGrabHit!(rayAt(0, 0, -5, CUPPED_HANDS_STAGE))).toBe(false);
  });
});

describe('Slingshot (Laidynė)', () => {
  const stage = SLINGSHOT_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  const shotSpecs = (n: number, power: number, aimRad: number): DieThrowSpec[] => {
    const l = stage.launcher!;
    const shot = { power, windUpSec: 0, aimRad };
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    l.shotPoseInto(l.releaseSec(shot), shot, pos, quat);
    return Array.from({ length: n }, (_, i) => {
      const slot = stage.staging.slotPositionInto(i, n, new THREE.Vector3());
      const startPos = slot.sub(SLING_POUCH_REST).applyQuaternion(quat).add(pos);
      return { id: `s-${i}`, kind: KINDS[i % KINDS.length]!, startPos, startVisualQuat: new THREE.Quaternion(), launch: shot };
    });
  };

  it.each([
    [0.12, 0],
    [1, 0],
    [1, Math.PI / 2],
    [1, -Math.PI / 2],
    [1, Math.PI],
    [0.6, 2.2],
    [0.5, -1.1],
  ])('lands a 12-die shot at power %f, aim %f inside the yard', (power, aim) => {
    expectAllSettled(stage, shotSpecs(12, power, aim));
  });

  it('lands a full 30-die pouch at full power', () => {
    expectAllSettled(stage, shotSpecs(30, 1, 0));
  }, 60_000);

  it('sends a full draw across the yard and keeps a short draw short', () => {
    const shortBatch = expectAllSettled(stage, shotSpecs(8, 0.12, 0));
    const fullBatch = expectAllSettled(stage, shotSpecs(8, 1, 0));
    const avgDist = (b: ReturnType<typeof expectAllSettled>) =>
      b.tracks.reduce((sum, t) => sum + Math.hypot(t.finalPosition.x, t.finalPosition.z), 0) / b.tracks.length;
    const maxDist = (b: ReturnType<typeof expectAllSettled>) =>
      Math.max(...b.tracks.map((t) => Math.hypot(t.finalPosition.x, t.finalPosition.z)));
    expect(avgDist(shortBatch)).toBeLessThan(15);
    expect(maxDist(fullBatch)).toBeGreaterThan(30);
  });

  it('holds the pouch drawn back at any aim, and back at rest after the shot', () => {
    const l = stage.launcher!;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    // Sideways (+90°): pulled out along +x, firing towards -x
    l.drawnPoseInto(1, p, q, Math.PI / 2);
    expect(p.x).toBeGreaterThan(12);
    expect(Math.abs(p.z)).toBeLessThan(1e-5);
    // Straight forward (π): pulled out along -z, firing towards +z
    l.drawnPoseInto(1, p, q, Math.PI);
    expect(p.z).toBeLessThan(-12);
    expect(Math.abs(p.x)).toBeLessThan(1e-5);
    const shot = { power: 0.8, windUpSec: 0.3, aimRad: 1.4 };
    l.shotPoseInto(l.shotDurationSec(shot) + 0.01, shot, p, q);
    // After the wobble finishes, the pouch is at rest distance (rotated by aimRad until reset)
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(SLING_POUCH_REST.z, 5);
    expect(p.y).toBeCloseTo(SLING_POUCH_REST.y, 5);
    // At aim 0 it is exactly at SLING_POUCH_REST
    const shot0 = { power: 0.8, windUpSec: 0.3, aimRad: 0 };
    l.shotPoseInto(l.shotDurationSec(shot0) + 0.01, shot0, p, q);
    expect(p.distanceTo(SLING_POUCH_REST)).toBeLessThan(1e-6);
  });
});

/** A scripted apparatus replays exactly, and is at the same rest pose before and after a roll. */
function expectScriptRestsAndReplays(stage: RollingStage) {
  const script = stage.physics.kinematicScript!;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  for (const n of [1, 7, MAX_PHYSICAL_DICE]) {
    const end = script.durationSec(n);
    for (const body of script.bodies) {
      body.poseAt(0, n, a, qa);
      for (const t of [end, end + 3]) {
        body.poseAt(t, n, b, qb);
        expect(a.distanceTo(b)).toBeLessThan(1e-9);
        expect(Math.abs(qa.dot(qb))).toBeGreaterThan(1 - 1e-9);
      }
      body.poseAt(end * 0.4, n, a, qa);
      body.poseAt(end * 0.4, n, b, qb);
      expect(a.equals(b) && qa.equals(qb)).toBe(true);
    }
  }
}

describe('Garden path (Daržų Takelis)', () => {
  const stage = GARDEN_PATH_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('carries a full 30-die harvest down all five terraces into the basket and spreads them across it', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `garden-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = expectAllSettled(stage, specs);
    // Every die passes through every terrace from 0 down to TERRACES - 1 before landing in the basket
    for (const track of batch.tracks) {
      const seen = new Set<number>();
      for (let f = 0; f < track.frameCount; f += 4) {
        const k = gardenTerraceAt(track.positions[f * 3 + 2]!);
        if (k >= 0) seen.add(k);
      }
      expect(seen.size).toBe(GARDEN_TERRACES);
    }
    // Dice spread across left, middle, and right thirds of the basket
    const xs = batch.tracks.map((t) => t.finalPosition.x);
    expect(xs.some((x) => x < -2)).toBe(true);
    expect(xs.some((x) => Math.abs(x) <= 2)).toBe(true);
    expect(xs.some((x) => x > 2)).toBe(true);
  }, 90_000);

  it('carries a single die all the way down without it stopping in the creek', () => {
    for (let k = 0; k < 4; k++) {
      const specs: DieThrowSpec[] = [
        { id: `garden-one-${k}`, kind: KINDS[k]!, startPos: stage.castStartPositionInto(0, 1, new THREE.Vector3()), startVisualQuat: new THREE.Quaternion() },
      ];
      expectAllSettled(stage, specs);
    }
  }, 60_000);
});

describe("Kraken's maelstrom (Audros Sūkurys)", () => {
  const stage = KRAKEN_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('slides a full 30-die cargo off the pitching deck, through the whirlpool and onto the chart', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `kraken-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('carries a single die through the whirlpool without it circling for ever', () => {
    for (let k = 0; k < 4; k++) {
      const specs: DieThrowSpec[] = [
        { id: `kraken-one-${k}`, kind: KINDS[k]!, startPos: stage.castStartPositionInto(0, 1, new THREE.Vector3()), startVisualQuat: new THREE.Quaternion() },
      ];
      expectAllSettled(stage, specs);
    }
  }, 60_000);

  it('lays the deck back at its resting tilt once the swell has passed, the same every replay', () => {
    expectScriptRestsAndReplays(stage);
  });

  it('only swirls dice inside the whirlpool', () => {
    const out = new THREE.Vector3();
    const still = new THREE.Vector3();
    const accel = stage.physics.accelerationAt!;
    expect(accel(new THREE.Vector3(3, 4, -5.6), still, 0, out)).toBe(true);
    expect(out.length()).toBeGreaterThan(5);
    expect(accel(new THREE.Vector3(0, 0.4, 5), still, 0, out)).toBe(false);
    expect(accel(new THREE.Vector3(0, 9, -14), still, 0, out)).toBe(false);
  });

  it('shakes the dice touching the water as the whirlpool swirls, never over its eye', () => {
    const out = new THREE.Vector3();
    const still = new THREE.Vector3();
    const accel = stage.physics.accelerationAt!;
    // A die resting on the funnel half way down: over a few seconds the crests lift it past gravity
    // and the eddies push it both ways along x
    const r = (KRAKEN_LAYOUT.eyeR + KRAKEN_LAYOUT.rimR) / 2;
    const onWater = new THREE.Vector3(r, krakenFunnelY(r) + 0.5, KRAKEN_LAYOUT.whirlZ);
    let maxUp = 0;
    let minX = 0;
    let maxX = 0;
    for (let t = 0; t < 4; t += 1 / 120) {
      accel(onWater, still, t, out);
      maxUp = Math.max(maxUp, out.y);
      minX = Math.min(minX, out.x);
      maxX = Math.max(maxX, out.x);
    }
    expect(maxUp).toBeGreaterThan(-stage.physics.gravityY);
    expect(minX).toBeLessThan(-5);
    expect(maxX).toBeGreaterThan(5);
    // Over the eye, or flying clear above the water, it only swirls
    for (const p of [new THREE.Vector3(0.6, KRAKEN_LAYOUT.eyeY + 0.3, KRAKEN_LAYOUT.whirlZ), onWater.clone().setY(krakenFunnelY(r) + 1.6)]) {
      for (let t = 0; t < 2; t += 1 / 30) {
        accel(p, still, t, out);
        expect(out.y).toBe(0);
      }
    }
  });
});

describe('Gravity slingshot (Žvaigždžių Svaidyklė)', () => {
  const stage = GRAVITY_SLINGSHOT_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  const shotSpecs = (n: number, power: number, aimRad: number): DieThrowSpec[] => {
    const l = stage.launcher!;
    const shot = { power, windUpSec: 0, aimRad };
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    l.shotPoseInto(l.releaseSec(shot), shot, pos, quat);
    return Array.from({ length: n }, (_, i) => {
      const slot = stage.staging.slotPositionInto(i, n, new THREE.Vector3());
      const startPos = slot.sub(STAR_SLED_REST).applyQuaternion(quat).add(pos);
      return { id: `g-${i}`, kind: KINDS[i % KINDS.length]!, startPos, startVisualQuat: new THREE.Quaternion(), launch: shot };
    });
  };

  it.each([
    [0.12, 0],
    [1, 0],
    [1, 0.24],
    [1, -0.24],
    [0.12, 0.24],
    [0.5, -0.1],
  ])('lands a 12-die shot at power %f, aim %f on the pad within 5 s', (power, aim) => {
    const batch = expectAllSettled(stage, shotSpecs(12, power, aim));
    expect(batch.durationSec).toBeLessThanOrEqual(5);
  });

  it('lands a full 30-die sled on the pad within 5 s with 2-4 loops per caught die and no backward flings', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `g-cast-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = expectAllSettled(stage, specs);
    expect(batch.durationSec).toBeLessThanOrEqual(5);
    const recs = starOrbitRecords();
    expect(recs.length).toBe(n);
    const caught = recs.filter((r) => r.body >= 0);
    expect(caught.length).toBeGreaterThan(5);
    for (let i = 0; i < n; i++) {
      const r = recs[i]!;
      if (r.body < 0) continue;
      expect(r.loops).toBeGreaterThanOrEqual(STAR_MIN_LOOPS);
      expect(r.loops).toBeLessThanOrEqual(STAR_MAX_LOOPS);
      expect(r.released).toBe(true);
      expect(r.swept).toBeGreaterThan(Math.PI * 1.4);
      expect(r.swept).toBeLessThanOrEqual(Math.PI * 2 * (STAR_MAX_LOOPS + 0.8));
      // After release, the die is slung on towards the pad, never violently backwards up the map
      const tr = batch.tracks[i]!;
      const f0 = Math.min(tr.frameCount - 1, Math.round(r.releasedAtSec * 120));
      const relZ = tr.positions[f0 * 3 + 2]!;
      let maxZAfter = relZ;
      for (let f = f0; f < tr.frameCount; f++) maxZAfter = Math.max(maxZAfter, tr.positions[f * 3 + 2]!);
      expect(maxZAfter - relZ).toBeLessThan(2.5);
    }
  }, 90_000);

  it('spins up a die a planet holds about its own axis, and slows the spin on the pad', () => {
    const accel = stage.physics.accelerationAt!;
    const spin = stage.physics.angularAccelerationAt!;
    const out = new THREE.Vector3();
    const w = new THREE.Vector3(12, 16, 0);
    const saule = SKY_BODIES[0]!;
    stage.physics.resetFieldState!(2);
    expect(spin(w, 0.5, out, 0)).toBe(false);
    accel(new THREE.Vector3(saule.x + 2.2, STAR_LAYOUT.mapY + 0.4, saule.z), new THREE.Vector3(0, 0, -12), 0.8, out, 0);
    expect(spin(w, 0.8, out, 0)).toBe(true);
    expect(out.dot(w)).toBeGreaterThan(0);
    expect(out.clone().cross(w).length()).toBeLessThan(1e-6);
    accel(new THREE.Vector3(0, 0.4, -18), new THREE.Vector3(0, 0, -8), 3, out, 1);
    expect(spin(w, 3, out, 1)).toBe(true);
    expect(out.dot(w)).toBeLessThan(0);
  });

  it('gives each planet its own gravity, holds a die on at most one planet, and brakes over the pad', () => {
    // Distinct gravity strengths per planet
    expect(new Set(SKY_BODIES.map((b) => b.gm)).size).toBe(SKY_BODIES.length);
    expect(new Set(SKY_BODIES.map((b) => b.strength)).size).toBe(SKY_BODIES.length);

    const accel = stage.physics.accelerationAt!;
    const out = new THREE.Vector3();
    stage.physics.resetFieldState!(2);

    // Die 0 enters Saulė's reach early: caught and pulled centripetally towards Saulė
    const saule = SKY_BODIES[0]!;
    const menulis = SKY_BODIES[1]!;
    expect(accel(new THREE.Vector3(saule.x + 2.2, STAR_LAYOUT.mapY + 0.4, saule.z), new THREE.Vector3(0, 0, -12), 0.8, out, 0)).toBe(true);
    expect(starOrbitRecords()[0]!.body).toBe(0);
    expect(out.x).toBeLessThan(-10);

    // Even if moved inside Mėnulis's reach while held by Saulė, it is never captured by a second planet
    accel(new THREE.Vector3(menulis.x + 1.5, STAR_LAYOUT.mapY + 0.4, menulis.z), new THREE.Vector3(0, 0, -12), 0.9, out, 0);
    expect(starOrbitRecords()[0]!.body).toBe(0);

    // Die 1 entering after CATCH_UNTIL_SEC is never caught, and drifts towards the pad (-z)
    accel(new THREE.Vector3(saule.x + 2.0, STAR_LAYOUT.mapY + 0.4, saule.z), new THREE.Vector3(0, 0, 0), STAR_CATCH_UNTIL + 0.2, out, 1);
    expect(starOrbitRecords()[1]!.body).toBe(-1);
    expect(out.z).toBeLessThan(-10);

    // Over the pad, a fast die is braked against its velocity and nothing acts high above the pad
    expect(accel(new THREE.Vector3(0, 0.4, -18), new THREE.Vector3(2, 0, -8), 3, out, 1)).toBe(true);
    expect(out.x).toBeLessThan(0);
    expect(out.z).toBeGreaterThan(0);
    expect(accel(new THREE.Vector3(0, 3.0, -18), new THREE.Vector3(0, 0, -8), 3, out, 1)).toBe(false);
  });
});

describe('The unlit room (Tamsus Kambarys)', () => {
  const stage = UNLIT_ROOM_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('settles a full 30-die drop on the floor once its gravity has wandered', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `room-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('settles a single die on the floor', () => {
    for (let k = 0; k < 4; k++) {
      const specs: DieThrowSpec[] = [
        { id: `room-one-${k}`, kind: KINDS[k]!, startPos: stage.castStartPositionInto(0, 1, new THREE.Vector3()), startVisualQuat: new THREE.Quaternion() },
      ];
      expectAllSettled(stage, specs);
    }
  }, 60_000);

  it('throws the dice against every wall and the ceiling', () => {
    const n = 10;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `room-walls-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = expectAllSettled(stage, specs);
    const r = stage.restRegion;
    const touched = [0, 0, 0, 0];
    for (const t of batch.tracks) {
      let [right, left, back, front] = [false, false, false, false];
      for (let f = 0; f < t.frameCount; f++) {
        const x = t.positions[f * 3]!;
        const z = t.positions[f * 3 + 2]! - r.centerZ;
        right ||= x > r.halfWidth - 0.8;
        left ||= x < -r.halfWidth + 0.8;
        back ||= z < -r.halfDepth + 0.8;
        front ||= z > r.halfDepth - 0.8;
      }
      [right, left, back, front].forEach((hit, k) => (touched[k]! += hit ? 1 : 0));
    }
    for (const count of touched) expect(count).toBeGreaterThanOrEqual(n / 2);
  }, 60_000);

  it('stands the boards back on edge after the drift, the same every replay', () => {
    expectScriptRestsAndReplays(stage);
  });

  it('wanders gravity onto the walls and ceiling, and is plain down again well before the dice settle', () => {
    const accel = stage.physics.accelerationAt!;
    const out = new THREE.Vector3();
    const p = new THREE.Vector3(0, 3, 0);
    const v = new THREE.Vector3();
    // Before the drift and from its end on, nothing is added to plain gravity
    for (const t of [0, 1, 1.2, 7, 7.5, 9]) expect(accel(p, v, t, out)).toBe(false);
    // Round all four walls in turn: the added field cancels down and pulls half as hard again as gravity
    const walls: [number, number, number][] = [
      [1.8, 37.5, 0],
      [2.7, 0, -37.5],
      [3.5, -37.5, 0],
      [4.4, 0, 37.5],
    ];
    for (const [t, x, z] of walls) {
      expect(accel(p, v, t, out)).toBe(true);
      expect(out.x).toBeCloseTo(x, 5);
      expect(out.y).toBeCloseTo(25, 5);
      expect(out.z).toBeCloseTo(z, 5);
    }
    // Up at the ceiling: gravity cancelled and the full pull upwards added
    accel(p, v, 5.2, out);
    expect(out.y).toBeCloseTo(62.5, 5);
    // The same everywhere in the room at once
    const q = new THREE.Vector3();
    accel(new THREE.Vector3(5, 8, -6), new THREE.Vector3(3, 0, 0), 5.2, q);
    expect(q.equals(out)).toBe(true);
  });
});

describe('The chain-reaction contraption (Grandininė Reakcija)', () => {
  const stage = CHAIN_REACTION_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('settles a full 30-die hopper on the landing once the machine has run', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `chain-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('settles a single die on the landing', () => {
    for (let k = 0; k < 4; k++) {
      const specs: DieThrowSpec[] = [
        { id: `chain-one-${k}`, kind: KINDS[k]!, startPos: stage.castStartPositionInto(0, 1, new THREE.Vector3()), startVisualQuat: new THREE.Quaternion() },
      ];
      expectAllSettled(stage, specs);
    }
  }, 60_000);

  /** A 10-die roll's recorded machine: the turn of rig body `i` and its pose, `t` into the roll. */
  function chainRun() {
    const n = 10;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `chain-run-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], stage.physics, 1);
    const rig = batch.rig!;
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const angle = (i: number, t: number) => {
      sampleRigPoseAtTime(rig, i, t, pos, quat);
      return zAngleOf(quat);
    };
    /** First time (to the frame) at which `cond` holds, or Infinity. */
    const firstTime = (cond: (t: number) => boolean) => {
      for (let f = 0; f < rig.frameCount; f++) if (cond(f / 120)) return f / 120;
      return Infinity;
    };
    return { batch, rig, angle, firstTime, pos, quat };
  }

  it('records the machine every frame and leaves it back at rest after the roll', () => {
    const { batch, rig } = chainRun();
    expect(rig.bodyCount).toBe(CHAIN_RIG_BODY.count);
    expect(rig.frameCount).toBe(batch.tracks[0]!.frameCount);
    expect(batch.durationSec).toBeGreaterThanOrEqual(CHAIN_T.resetEnd);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    // The first and last frames are the rest pose the stage is drawn in between rolls
    for (let i = 0; i < rig.bodyCount; i++) {
      chainRestPoseInto(i, a, qa);
      for (const t of [0, batch.durationSec, batch.durationSec + 2]) {
        sampleRigPoseAtTime(rig as RecordedRigTrack, i, t, b, qb);
        expect(a.distanceTo(b)).toBeLessThan(1e-3);
        expect(Math.abs(qa.dot(qb))).toBeGreaterThan(1 - 1e-5);
      }
    }
  });

  it('runs the chain by physics, in order: ball, seesaw, dominoes, lever, trapdoor, then the dice drop', () => {
    const { batch, angle, firstTime, pos, quat } = chainRun();
    // The ball rolls down the rail and lands on the seesaw, which tips (its right end comes down)
    const tipped = firstTime((t) => angle(CHAIN_RIG_BODY.seesaw, t) < 0);
    expect(tipped).toBeGreaterThan(0.8);
    sampleRigPoseAtTime(batch.rig!, CHAIN_RIG_BODY.ball, tipped, pos, quat);
    expect(pos.x).toBeGreaterThan(-11.2);
    // Each domino is knocked over after the one before it
    let prev = tipped;
    for (let k = 0; k < DOMINO_COUNT; k++) {
      const fell = firstTime((t) => angle(CHAIN_RIG_BODY.domino0 + k, t) < -0.3);
      expect(fell).toBeGreaterThan(prev);
      prev = fell;
    }
    // The last one pushes the lever over, which draws the bolt and lets the flaps fall open
    const tripped = firstTime((t) => angle(CHAIN_RIG_BODY.lever, t) < -0.3);
    expect(tripped).toBeGreaterThan(prev - 0.25);
    const opened = firstTime((t) => angle(CHAIN_RIG_BODY.flap0, t) < -0.3 && angle(CHAIN_RIG_BODY.flap0 + 1, t) > 0.3);
    expect(opened).toBeGreaterThan(tripped);
    expect(opened).toBeLessThan(3.2);
    // No die leaves the hopper before the trapdoor has opened, and every die has left it soon after
    for (const track of batch.tracks) {
      let dropped = Infinity;
      for (let f = 0; f < track.frameCount; f++) {
        if (track.positions[f * 3 + 1]! < CHAIN_LAYOUT.hopperFloorY - 0.6) {
          dropped = f / 120;
          break;
        }
      }
      expect(dropped).toBeGreaterThan(opened - 0.15);
      expect(dropped).toBeLessThan(opened + 1.5);
    }
    // The flaps hang open while the dice go, and are shut again before the machine is reset
    expect(angle(CHAIN_RIG_BODY.flap0, CHAIN_T.flapsClose - 0.1)).toBeLessThan(-1.3);
    expect(angle(CHAIN_RIG_BODY.flap0, CHAIN_T.flapsClosed)).toBeCloseTo(0, 3);

    // The belt does nothing until the machine starts it, then drives towards the chute
    const accel = stage.physics.accelerationAt!;
    const out = new THREE.Vector3();
    const onBelt = new THREE.Vector3(-6, CHAIN_LAYOUT.beltTopY + 0.4, 0);
    expect(accel(onBelt, new THREE.Vector3(), CHAIN_T.beltStart - 0.1, out)).toBe(false);
    expect(accel(onBelt, new THREE.Vector3(), CHAIN_T.beltStart + 0.1, out)).toBe(true);
    expect(out.x).toBeGreaterThan(0);
    // A die already at the belt's speed is not pushed further
    accel(onBelt, new THREE.Vector3(CHAIN_LAYOUT.beltSpeed, 0, 0), CHAIN_T.beltStart + 1, out);
    expect(out.x).toBeCloseTo(0, 6);
    // Nothing touches the dice in the hopper, and once the landing has filled nothing touches them at all
    expect(accel(new THREE.Vector3(-7, CHAIN_LAYOUT.hopperFloorY + 0.5, 0), new THREE.Vector3(), 1, out)).toBe(false);
    expect(accel(new THREE.Vector3(8, 0.5, 0), new THREE.Vector3(), 9, out)).toBe(false);
  });
});

describe('Cannon (Patranka)', () => {
  const stage = CANNON_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  const shotSpecs = (n: number, power: number, aimRad: number): DieThrowSpec[] => {
    const l = stage.launcher!;
    const shot = { power, windUpSec: 0, aimRad };
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    l.shotPoseInto(l.releaseSec(shot), shot, pos, quat);
    return Array.from({ length: n }, (_, i) => {
      const slot = cannonMuzzleSlotInto(i, n, new THREE.Vector3());
      const startPos = slot.sub(CANNON_PIVOT).applyQuaternion(quat).add(pos);
      return { id: `c-${i}`, kind: KINDS[i % KINDS.length]!, startPos, startVisualQuat: new THREE.Quaternion(), launch: shot };
    });
  };

  it.each([
    [0.1, 0],
    [1, 0],
    [1, CANNON_LAYOUT.maxAimRad],
    [1, -CANNON_LAYOUT.maxAimRad],
    [0.5, 0.12],
    [0.1, -0.2],
  ])('lands a 12-die barrage at power %f, aim %f inside the palisaded yard', (power, aim) => {
    expectAllSettled(stage, shotSpecs(12, power, aim));
  });

  it('lands a full 30-die barrage at full power inside the yard', () => {
    expectAllSettled(stage, shotSpecs(MAX_PHYSICAL_DICE, 1, 0));
  }, 60_000);

  it('sends a full charge further down the yard than a light charge', () => {
    // The blast scatters each volley widely: compare the average of several
    const volleys = 5;
    const avgX = (power: number) => {
      let sum = 0;
      for (let v = 0; v < volleys; v++) {
        for (const t of expectAllSettled(stage, shotSpecs(8, power, 0)).tracks) sum += t.finalPosition.x;
      }
      return sum / (volleys * 8);
    };
    expect(avgX(1)).toBeGreaterThan(avgX(0.1) + 4);
  }, 30_000);

  it('raises and slews deterministically, recoils on fire, and returns to rest after the shot', () => {
    const l = stage.launcher!;
    const p1 = new THREE.Vector3();
    const q1 = new THREE.Quaternion();
    const p2 = new THREE.Vector3();
    const q2 = new THREE.Quaternion();
    l.drawnPoseInto(1, p1, q1, 0.2);
    l.drawnPoseInto(1, p2, q2, 0.2);
    expect(p1.equals(p2) && q1.equals(q2)).toBe(true);
    expect(Math.abs(q1.w)).toBeLessThan(0.99);

    const shot = { power: 0.8, windUpSec: 0.3, aimRad: 0 };
    // Right after firing the bombard has kicked backwards along -x
    l.shotPoseInto(l.releaseSec(shot) + 0.06, shot, p1, q1);
    expect(p1.x).toBeLessThan(CANNON_PIVOT.x - 0.8);
    // After the shot finishes it is back at rest at the trunnion axle
    l.shotPoseInto(l.shotDurationSec(shot) + 0.01, shot, p1, q1);
    expect(p1.distanceTo(CANNON_PIVOT)).toBeLessThan(1e-6);
    expect(Math.abs(q1.w)).toBeGreaterThan(1 - 1e-6);
  });
});
