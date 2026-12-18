import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CollisionImpactEvent } from '../../types';
import { box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { HANDS_LAYOUT as L, RELEASE_MAX_Z, TABLE_FAR_Z, isOnTable, isUnderHandsOrCloth } from './layout';

/** Fastest horizontal launch: a hard swing of the hands, still stopped by the rail. */
const MAX_LAUNCH_SPEED = 20.0;
/** Slower swings than this are a gentle spill, aimed down the table. */
const MIN_AIMED_SPEED = 2.5;
const MAX_AIM = THREE.MathUtils.degToRad(40);
/** No spill is slower than this, so dice never roll back under the hands. */
const MIN_SPILL_SPEED = 5.5;
/** Dice leave the fingertips in a short stream. */
const SPILL_GAP_SEC = 0.04;

/** Soft linen over oak: dice roll rather than skid, and lose speed quickly. */
const LINEN_FRICTION = 0.32;
const LINEN_RESTITUTION = 0.28;

function buildHandsColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  box(world, L.tableHalfW, 0.45, L.tableHalfD, L.tableCenterX, -0.45, L.tableCenterZ, {
    friction: LINEN_FRICTION,
    restitution: LINEN_RESTITUTION,
  });
  // Low rail round the edge
  const rh = L.railH * 0.5;
  const rt = L.railT * 0.5;
  const rail = { friction: 0.3, restitution: 0.4 };
  for (const side of [-1, 1]) {
    box(world, rt, rh, L.tableHalfD, L.tableCenterX + side * (L.tableHalfW - rt), rh, L.tableCenterZ, rail);
    box(world, L.tableHalfW, rh, rt, L.tableCenterX, rh, L.tableCenterZ + side * (L.tableHalfD - rt), rail);
  }
  // The resting hands: a low rounded block dice rolling back bump into
  box(world, L.cupRX, 0.55, L.cupRZ, L.handsX, 0.55, L.handsZ, { friction: 0.5, restitution: 0.3 });
  // Room floor under the table
  box(world, 60, 0.5, 60, L.tableCenterX, L.floorY - 0.5, L.tableCenterZ, { friction: 0.5, restitution: 0.3 });
  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Keeps the swing the player made (a phone swing, a mouse pour or a plain Cast) within a forward
 * cone, with ±4 % crypto speed jitter, a crypto aim jitter and the standard random-axis spin.
 * Retries throw softer and straighter so a die that hopped the rail is not thrown that way again.
 */
function handsEntryKinematics(spec: DieThrowSpec, indexInBatch: number, batchSize: number, attempt: number): EntryKinematics {
  const pos = spec.startPos.clone();
  const minY = 1.3 + (indexInBatch % 3) * 0.18;
  if (pos.y < minY) pos.y = minY;
  pos.x = THREE.MathUtils.clamp(pos.x, L.tableCenterX - L.tableHalfW + 1.0, L.tableCenterX + L.tableHalfW - 1.0);
  pos.z = THREE.MathUtils.clamp(pos.z, TABLE_FAR_Z + 2.0, RELEASE_MAX_Z);

  const maxSpeed = Math.max(5.0, (batchSize > 12 ? 17.0 : MAX_LAUNCH_SPEED) - attempt * 0.7);
  const narrowing = Math.max(0.35, 1 - attempt * 0.08) * (batchSize > 12 ? 0.7 : 1);
  const linVel = new THREE.Vector3();
  const pv = spec.preferredVelocity;
  if (pv && pv.lengthSq() > 0.01) {
    let speed = Math.hypot(pv.x, pv.z);
    let aim = speed > 1e-3 ? Math.atan2(pv.x, -pv.z) : 0;
    if (speed < MIN_AIMED_SPEED) {
      speed = drawCryptoRange(4.5, 6.5);
      aim = THREE.MathUtils.clamp(aim, -0.25, 0.25);
    } else {
      speed = Math.min(speed, maxSpeed) * drawCryptoRange(0.96, 1.04);
    }
    // Even a soft spill carries the dice clear of the fingertips (more so on each retry)
    speed = Math.max(speed, MIN_SPILL_SPEED + attempt * 0.5);
    aim = THREE.MathUtils.clamp(aim, -MAX_AIM * narrowing, MAX_AIM * narrowing) + drawCryptoRange(-0.07, 0.07);
    linVel.set(Math.sin(aim) * speed, THREE.MathUtils.clamp(pv.y, -1.0, 4.0), -Math.cos(aim) * speed);
    if (linVel.y < 1.0) linVel.y = drawCryptoRange(1.0, 2.2);
  } else {
    const fan = (batchSize > 8 ? 0.8 : 0.5) * narrowing;
    const aim =
      batchSize > 1 ? (indexInBatch / (batchSize - 1) - 0.5) * fan + drawCryptoRange(-0.15, 0.15) : drawCryptoRange(-0.2, 0.2);
    const speed = Math.min(maxSpeed, drawCryptoRange(9.0, 13.0));
    linVel.set(Math.sin(aim) * speed, drawCryptoRange(1.2, 2.6), -Math.cos(aim) * speed);
  }

  const waves = batchSize > 12 ? 6 : batchSize > 4 ? 4 : 1;
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: (indexInBatch % waves) * SPILL_GAP_SEC };
}

export const HANDS_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 720,
  lostBelowY: -1.0,
  buildColliders: buildHandsColliders,
  entryKinematics: handsEntryKinematics,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, L.tableCenterX - L.tableHalfW + 0.8, L.tableCenterX + L.tableHalfW - 0.8);
    pos.z = THREE.MathUtils.clamp(pos.z, TABLE_FAR_Z + 1.5, RELEASE_MAX_Z + 0.3);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (Math.abs(x) > L.tableHalfW - 0.7 || z < TABLE_FAR_Z + 0.7) return 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnTable(pos.x, pos.z, 0.45) && !isUnderHandsOrCloth(pos.x, pos.z, 0.2);
  },
};
