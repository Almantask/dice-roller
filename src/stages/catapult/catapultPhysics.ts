import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  BUCKET_FLOOR_REST,
  CATAPULT_LAYOUT as L,
  FIELD_CENTER_X,
  FIELD_HALF_X,
  PIVOT,
  armQuatInto,
  isInsideField,
  releaseSpeed,
  shotReleaseSec,
  swingDirectionInto,
} from './layout';

/** Shot fired by Cast: three-quarters drawn, wound back by the engine in half a second. */
export const DEFAULT_SHOT: LaunchShot = { power: 0.75, windUpSec: 0.55 };

/**
 * The heap leaves the bucket spread out by this factor about its centre, so no two dice start
 * closer than the sim's start separation (1.32): the heap's 0.82 grid becomes 1.35 apart.
 */
export const HEAP_SPREAD = 1.65;
/** Height of the heap's centre above the bucket floor. */
const HEAP_CENTER_H = 0.9;

/** Packed earth: dice land with a dull thud and do not bounce far. */
const FIELD_FRICTION = 0.3;
const FIELD_RESTITUTION = 0.3;
/** Physical height of the back palisade (dice fly high over it; it stops one rolling back). */
export const BACK_FENCE_H = 1.5;
const LID_Y = 15;
/** The side and far walls reach the lid, so no die is ever thrown out of the field. */
const WALL_HALF_H = (LID_Y + 0.2) * 0.5;
/** The ground runs on under the catapult, so a die that falls short lands (and is re-thrown). */
const GROUND_MIN_X = -24;

function box(world: RAPIER.World, hx: number, hy: number, hz: number, x: number, y: number, z: number, friction: number, restitution: number): void {
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(friction).setRestitution(restitution)
  );
}

/**
 * Static colliders: the ground, a low palisade behind the field (between it and the catapult),
 * invisible walls along its sides and far end up to a lid high above. The catapult itself
 * has none: the dice leave it upwards and never come back.
 */
function buildCatapultColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const T = L.fenceT;
  const groundHalfX = (L.fieldMaxX + 1 - GROUND_MIN_X) * 0.5;
  const groundCX = (L.fieldMaxX + 1 + GROUND_MIN_X) * 0.5;
  box(world, groundHalfX, 0.5, L.fieldHalfZ + 2, groundCX, -0.5, 0, FIELD_FRICTION, FIELD_RESTITUTION);
  // Back palisade
  box(world, T * 0.5, BACK_FENCE_H * 0.5, L.fieldHalfZ + T, L.fieldMinX - T * 0.5, BACK_FENCE_H * 0.5, 0, 0.35, 0.45);
  // Sides and far end
  for (const side of [-1, 1]) {
    box(world, FIELD_HALF_X + T, WALL_HALF_H, T * 0.5, FIELD_CENTER_X, WALL_HALF_H - 0.2, side * (L.fieldHalfZ + T * 0.5), 0.35, 0.5);
  }
  box(world, T * 0.5, WALL_HALF_H, L.fieldHalfZ + T, L.fieldMaxX + T * 0.5, WALL_HALF_H - 0.2, 0, 0.35, 0.5);
  box(world, groundHalfX, 0.3, L.fieldHalfZ + 2, groundCX, LID_Y + 0.3, 0, 0.2, 0.2);

  buildLockedObstacleColliders(world, obstacles);
}

const releaseQuat = new THREE.Quaternion();
const heapCenter = new THREE.Vector3();
const dir = new THREE.Vector3();

/** Centre of the heap with the arm at its release angle (zero allocation). */
export function releaseHeapCenterInto(out: THREE.Vector3): THREE.Vector3 {
  armQuatInto(L.releaseAngle, releaseQuat);
  out.set(Math.sin(L.restAngle), Math.cos(L.restAngle), 0).multiplyScalar(HEAP_CENTER_H);
  out.add(BUCKET_FLOOR_REST).sub(PIVOT).applyQuaternion(releaseQuat).add(PIVOT);
  return out;
}

function randomSpin(spec: DieThrowSpec): THREE.Vector3 {
  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }
  return angVel;
}

/**
 * A die grabbed off the field and flicked: released where it was let go (kept over the field, high
 * enough to tumble), at the flick's speed within limits, or lobbed down the field if barely moved.
 */
function flickEntry(spec: DieThrowSpec, indexInBatch: number): EntryKinematics {
  const pos = spec.startPos.clone();
  pos.x = THREE.MathUtils.clamp(pos.x, L.fieldMinX + 0.85, L.fieldMaxX - 0.85);
  pos.z = THREE.MathUtils.clamp(pos.z, -L.fieldHalfZ + 0.85, L.fieldHalfZ - 0.85);
  pos.y = Math.max(pos.y, 1.65 + (indexInBatch % 3) * 0.24);

  const linVel = spec.preferredVelocity!.clone();
  const horiz = Math.hypot(linVel.x, linVel.z);
  if (horiz < 2.6) {
    const ang = drawCryptoRange(-0.5, 0.5);
    const speed = drawCryptoRange(3.2, 5.4);
    linVel.x = Math.cos(ang) * speed * (pos.x > FIELD_CENTER_X ? -1 : 1);
    linVel.z = Math.sin(ang) * speed;
  } else if (horiz > 15.5) {
    linVel.x *= 15.5 / horiz;
    linVel.z *= 15.5 / horiz;
  } else {
    linVel.x *= drawCryptoRange(0.96, 1.04);
    linVel.z *= drawCryptoRange(0.96, 1.04);
  }
  linVel.y = THREE.MathUtils.clamp(linVel.y, -2.5, 4.2);
  if (linVel.y < 1.2) linVel.y = drawCryptoRange(1.4, 2.6);

  return { pos, linVel, angVel: randomSpin(spec) };
}

/**
 * Every die in the bucket leaves together when the swinging arm reaches its release angle. Its
 * start is its place in the heap at that moment, spread out from the heap's centre so no two
 * dice overlap; its speed is the bucket's (dice further out along the arm fly a little faster),
 * with crypto jitter in speed, angle and sideways drift, and the standard random-axis spin.
 */
function catapultEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  _batchSize: number,
  attempt: number
): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) return flickEntry(spec, indexInBatch);
  const shot = spec.launch ?? DEFAULT_SHOT;

  releaseHeapCenterInto(heapCenter);
  const pos = spec.startPos.clone().sub(heapCenter).multiplyScalar(HEAP_SPREAD).add(heapCenter);
  pos.x += drawCryptoRange(-0.04, 0.04);
  pos.y += drawCryptoRange(-0.04, 0.04);
  pos.z += drawCryptoRange(-0.04, 0.04);

  const r = Math.hypot(spec.startPos.x - PIVOT.x, spec.startPos.y - PIVOT.y);
  const speed =
    releaseSpeed(shot.power) * (1 + 0.3 * (r / L.armLength - 1)) * drawCryptoRange(0.93, 1.07) * (1 + attempt * 0.03);
  swingDirectionInto(L.releaseAngle + drawCryptoRange(-0.06, 0.06), dir);
  const linVel = dir.clone().multiplyScalar(speed);
  linVel.z = drawCryptoRange(-1.0, 1.0) + (pos.z - PIVOT.z) * 0.15;

  return { pos, linVel, angVel: randomSpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const CATAPULT_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1080, // 9 s ceiling: wind-up and swing (~1.1 s), flight (~1.4 s) and settling
  buildColliders: buildCatapultColliders,
  entryKinematics: catapultEntryKinematics,

  clampStartPosition(pos) {
    // Launched dice start up at the bucket, outside the field: only keep them off the ground
    pos.y = Math.max(pos.y, 0.8);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (!isInsideField(x, z)) return 'wood';
    const nearFence = x < L.fieldMinX + 0.8 || x > L.fieldMaxX - 0.8 || Math.abs(z) > L.fieldHalfZ - 0.8;
    if (nearFence) return 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35 && isInsideField(pos.x, pos.z);
  },
};
