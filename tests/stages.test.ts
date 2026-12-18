import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { type LockedDieObstacle, initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { TOWER_LAYOUT } from '../src/stages/diceTower/layout';
import { DICE_TOWER_STAGE } from '../src/stages/diceTower';
import { ROLLING_BOWL_STAGE } from '../src/stages/rollingBowl';
import { THUNDER_OAK_STAGE } from '../src/stages/thunderOak';
import { CUPPED_HANDS_STAGE } from '../src/stages/cuppedHands';
import { SLINGSHOT_STAGE } from '../src/stages/slingshot';
import { OUBLIETTE_STAGE } from '../src/stages/oubliette';
import { DUNGEON_CRAWL_STAGE } from '../src/stages/dungeonCrawl';
import { OUB_LAYOUT } from '../src/stages/oubliette/layout';
import { CRAWL_LAYOUT } from '../src/stages/dungeonCrawl/layout';
import { POUCH_REST as SLING_POUCH_REST } from '../src/stages/slingshot/layout';
import { OAK_LAYOUT } from '../src/stages/thunderOak/layout';

import { GARDEN_PATH_STAGE } from '../src/stages/gardenPath';
import { KRAKEN_STAGE } from '../src/stages/kraken';
import { GRAVITY_SLINGSHOT_STAGE } from '../src/stages/gravitySlingshot';
import { SLED_REST as STAR_SLED_REST } from '../src/stages/gravitySlingshot/layout';
import { UNLIT_ROOM_STAGE } from '../src/stages/unlitRoom';
import { CHAIN_REACTION_STAGE } from '../src/stages/chainReaction';
import { CHAIN_LAYOUT, T as CHAIN_T, ballPosInto, dominoAngleAt, flapAngleAt, leverAngleAt } from '../src/stages/chainReaction/layout';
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
    expect(stagesFor(true).map((s) => s.id)).toEqual(['open-table', 'dice-tower', 'trebuchet', 'pinball', 'thunder-oak', 'cupped-hands', 'slingshot', 'oubliette', 'dungeon-crawl', 'garden-path', 'kraken', 'gravity-slingshot', 'unlit-room', 'chain-reaction']);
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

describe('Thunder oak', () => {
  const stage = THUNDER_OAK_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  // Jam test: a full pool must rain down through the boughs, none left balanced on a branch
  it('passes a full 30-die pool through the boughs into the clearing', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `oak-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 60_000);

  // Fairness invariant 3: the symmetry blend happens inside the crown, out of sight
  it('finishes every symmetry blend above the bottom of the crown', () => {
    const n = 6;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `blend-${i}`,
      kind: KINDS[i]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], stage.physics);
    for (const track of batch.tracks) {
      const f = Math.ceil((track.entryDelaySec + track.blendDurationSec) * 120);
      expect(track.positions[f * 3 + 1]!).toBeGreaterThan(OAK_LAYOUT.canopyBottomY);
    }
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
    [1, 0.21],
    [1, -0.21],
    [0.5, 0.1],
  ])('lands a 12-die shot at power %f, aim %f inside the field', (power, aim) => {
    expectAllSettled(stage, shotSpecs(12, power, aim));
  });

  it('lands a full 30-die pouch at full power', () => {
    expectAllSettled(stage, shotSpecs(30, 1, 0));
  }, 60_000);

  it('holds the pouch drawn back and aimed, and back at rest after the shot', () => {
    const l = stage.launcher!;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    l.drawnPoseInto(1, p, q, 0.2);
    expect(p.z).toBeGreaterThan(SLING_POUCH_REST.z + 2.5);
    expect(p.x).toBeGreaterThan(0.3);
    const shot = { power: 0.8, windUpSec: 0.3, aimRad: 0 };
    l.shotPoseInto(l.shotDurationSec(shot) + 0.01, shot, p, q);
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

describe('Oubliette (Požemio Šulinys)', () => {
  const stage = OUBLIETTE_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('drops a full 30-die pool past the rams and grates onto the flagstones', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `oub-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('finishes every symmetry blend behind the solid stone above the bars', () => {
    const n = 6;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `blend-${i}`,
      kind: KINDS[i]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], stage.physics);
    for (const track of batch.tracks) {
      const f = Math.ceil((track.entryDelaySec + track.blendDurationSec) * 120);
      expect(track.positions[f * 3 + 1]!).toBeGreaterThan(OUB_LAYOUT.latticeTopY);
    }
  });

  it('swings its rams from rest and back to rest, the same every time', () => {
    expectScriptRestsAndReplays(stage);
  });
});

describe('Dungeon crawl (Požemių Žygis)', () => {
  const stage = DUNGEON_CRAWL_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('crawls a full 30-die party down through every room into the treasure room', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `crawl-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('finishes every symmetry blend behind the solid stone at the top', () => {
    const n = 6;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `blend-${i}`,
      kind: KINDS[i]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    const batch = simulateFairRollBatch(specs, [], stage.physics);
    for (const track of batch.tracks) {
      const f = Math.ceil((track.entryDelaySec + track.blendDurationSec) * 120);
      expect(track.positions[f * 3 + 1]!).toBeGreaterThan(CRAWL_LAYOUT.solidFrontY);
    }
  });

  it('swings its ram from rest and back to rest, the same every time', () => {
    expectScriptRestsAndReplays(stage);
  });
});

describe('Garden path (Daržų Takelis)', () => {
  const stage = GARDEN_PATH_STAGE;
  beforeAll(async () => {
    await initRapier();
  });

  it('carries a full 30-die harvest down the creek into the basket', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `garden-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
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
  ])('lands a 12-die shot at power %f, aim %f on the pad', (power, aim) => {
    expectAllSettled(stage, shotSpecs(12, power, aim));
  });

  it('lands a full 30-die sled on the pad', () => {
    const n = MAX_PHYSICAL_DICE;
    const specs: DieThrowSpec[] = Array.from({ length: n }, (_, i) => ({
      id: `g-cast-${i}`,
      kind: KINDS[i % KINDS.length]!,
      startPos: stage.castStartPositionInto(i, n, new THREE.Vector3()),
      startVisualQuat: new THREE.Quaternion(),
    }));
    expectAllSettled(stage, specs);
  }, 90_000);

  it('only bends paths on the map: nothing acts over the pad, and the pull fades before the end', () => {
    const accel = stage.physics.accelerationAt!;
    const out = new THREE.Vector3();
    const fast = new THREE.Vector3(0, 0, -8);
    // Over the pad (past the ramp's foot) nothing acts, fast or still
    expect(accel(new THREE.Vector3(0, 0.4, -20), fast, 1, out)).toBe(false);
    expect(accel(new THREE.Vector3(3, 0.4, -19), new THREE.Vector3(), 1, out)).toBe(false);
    // A fast die beside Saulė is pulled towards it early on, and not at all once the pull has faded
    accel(new THREE.Vector3(0.5, 1.3, -3), fast, 1, out);
    expect(out.x).toBeLessThan(-3);
    accel(new THREE.Vector3(0.5, 1.3, -3), fast, 7, out);
    expect(Math.abs(out.x)).toBeLessThan(1e-9);
    // A still die anywhere on the map drifts towards the pad
    accel(new THREE.Vector3(5, 1.3, 8), new THREE.Vector3(), 9, out);
    expect(out.z).toBeLessThan(-4);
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

  it('stands the boards back on edge after the drift, the same every replay', () => {
    expectScriptRestsAndReplays(stage);
  });

  it('wanders gravity onto the walls and ceiling, and is plain down again well before the dice settle', () => {
    const accel = stage.physics.accelerationAt!;
    const out = new THREE.Vector3();
    const p = new THREE.Vector3(0, 3, 0);
    const v = new THREE.Vector3();
    // Before the drift and from its end on, nothing is added to plain gravity
    for (const t of [0, 1, 1.4, 5.6, 6, 9]) expect(accel(p, v, t, out)).toBe(false);
    // On the right wall: the added field cancels down and pulls right at full strength
    expect(accel(p, v, 2.25, out)).toBe(true);
    expect(out.x).toBeCloseTo(25, 5);
    expect(out.y).toBeCloseTo(25, 5);
    // Up at the ceiling: twice gravity upwards added
    accel(p, v, 3.25, out);
    expect(out.y).toBeCloseTo(50, 5);
    // The same everywhere in the room at once
    const q = new THREE.Vector3();
    accel(new THREE.Vector3(5, 8, -6), new THREE.Vector3(3, 0, 0), 3.25, q);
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

  it('shuts the trapdoor again after the roll, the same every replay', () => {
    expectScriptRestsAndReplays(stage);
  });

  it('runs the chain in order: ball, dominoes, lever, trapdoor, then the belt', () => {
    // The ball is in its cup before the last domino has fallen, and the lever has swung before the trapdoor opens
    const ball = new THREE.Vector3();
    const last = 5;
    const lastFallen = CHAIN_T.firstDomino + last * CHAIN_T.dominoStep + CHAIN_T.dominoFall;
    expect(CHAIN_T.ballInCup).toBeLessThanOrEqual(lastFallen);
    expect(lastFallen).toBeLessThanOrEqual(CHAIN_T.leverEnd);
    expect(CHAIN_T.leverEnd).toBeLessThanOrEqual(CHAIN_T.flapsOpen);
    // Each domino starts to fall only once the one before it is on its way
    for (let i = 1; i <= last; i++) {
      const t = CHAIN_T.firstDomino + i * CHAIN_T.dominoStep;
      expect(dominoAngleAt(i, t)).toBeCloseTo(0, 6);
      expect(dominoAngleAt(i - 1, t)).toBeLessThan(0);
    }
    // At rest (before and long after) everything is back where it started
    for (const t of [0, CHAIN_T.resetEnd + 0.1, 12]) {
      expect(flapAngleAt(t)).toBe(0);
      expect(leverAngleAt(t)).toBeCloseTo(0, 6);
      expect(ballPosInto(t, ball).distanceTo(ballPosInto(0, new THREE.Vector3()))).toBeCloseTo(0, 6);
    }
    expect(flapAngleAt(CHAIN_T.flapsOpened + 0.5)).toBeGreaterThan(1.4);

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
