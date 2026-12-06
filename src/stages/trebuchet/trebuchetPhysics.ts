import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  FIELD_CENTER_X,
  PIVOT,
  POUCH_FLOOR_REST,
  TREBUCHET_LAYOUT as L,
  armQuatInto,
  isInsideField,
  releaseAngle,
  releaseSpeed,
  shotReleaseSec,
  swingDirectionInto,
} from './layout';

/** Shot fired by Cast: a medium wind, wound back by the winch in half a second. */
export const DEFAULT_SHOT: LaunchShot = { power: 0.4, windUpSec: 0.55 };

/**
 * The heap leaves the pouch spread out by this factor about its centre, so no two dice start
 * closer than the sim's start separation (1.32): the heap's 0.82 grid becomes 1.35 apart.
 */
export const HEAP_SPREAD = 1.65;

/** Packed earth: dice land with a dull thud and do not bounce far. */
const FIELD_FRICTION = 0.3;
const FIELD_RESTITUTION = 0.3;
/** Physical height of the back palisade (dice fly high over it; it stops one rolling back). */
export const BACK_FENCE_H = 1.5;
/** Well above the steepest, hardest throw (a single die climbs about 50 above the field). */
const LID_Y = 100;
/** The side and far walls reach the lid, so no die is ever thrown out of the field. */
const WALL_HALF_H = (LID_Y + 0.2) * 0.5;
/** Thick ground and walls: dice come down from a steep throw at over 40 units/s. */
const GROUND_HALF_T = 3;
const WALL_HALF_T = 1;
/**
 * The ground runs on under the trebuchet to a wall behind it, so a die that falls short or is
 * knocked back lands there (and the throw is tried again) instead of falling forever.
 */
const GROUND_MIN_X = -34;

function box(world: RAPIER.World, hx: number, hy: number, hz: number, x: number, y: number, z: number, friction: number, restitution: number): void {
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(friction).setRestitution(restitution)
  );
}

/**
 * Static colliders: the ground, a low palisade behind the field (between it and the trebuchet),
 * invisible walls round the field and the trebuchet's yard up to a lid high above. The trebuchet
 * itself has none: the dice leave it upwards and never come back.
 */
function buildTrebuchetColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const T = L.fenceT;
  const W = WALL_HALF_T;
  const groundHalfX = (L.fieldMaxX + 2 - GROUND_MIN_X) * 0.5;
  const groundCX = (L.fieldMaxX + 2 + GROUND_MIN_X) * 0.5;
  box(world, groundHalfX, GROUND_HALF_T, L.fieldHalfZ + 3, groundCX, -GROUND_HALF_T, 0, FIELD_FRICTION, FIELD_RESTITUTION);
  // Back palisade
  box(world, T * 0.5, BACK_FENCE_H * 0.5, L.fieldHalfZ + T, L.fieldMinX - T * 0.5, BACK_FENCE_H * 0.5, 0, 0.35, 0.45);
  // Sides (on the fence line, running back past the trebuchet), far end and the wall behind the yard
  const sideHalfX = (L.fieldMaxX - GROUND_MIN_X) * 0.5 + 2 * W;
  const sideCX = (L.fieldMaxX + GROUND_MIN_X) * 0.5;
  for (const side of [-1, 1]) {
    box(world, sideHalfX, WALL_HALF_H, W, sideCX, WALL_HALF_H - 0.2, side * (L.fieldHalfZ + W), 0.35, 0.5);
  }
  box(world, W, WALL_HALF_H, L.fieldHalfZ + 2 * W, L.fieldMaxX + W, WALL_HALF_H - 0.2, 0, 0.35, 0.5);
  box(world, W, WALL_HALF_H, L.fieldHalfZ + 2 * W, GROUND_MIN_X - W, WALL_HALF_H - 0.2, 0, 0.35, 0.5);
  box(world, groundHalfX, 0.5, L.fieldHalfZ + 3, groundCX, LID_Y + 0.5, 0, 0.2, 0.2);

  buildLockedObstacleColliders(world, obstacles);
}

const releaseQuat = new THREE.Quaternion();
const heapCenter = new THREE.Vector3();
const dir = new THREE.Vector3();
const offset = new THREE.Vector3();

/** Centre of the heap when the sling lets go for a shot of `power` (zero allocation). */
export function releaseHeapCenterInto(power: number, out: THREE.Vector3): THREE.Vector3 {
  armQuatInto(releaseAngle(power), releaseQuat);
  out.set(0, L.heapCenterH, 0).add(POUCH_FLOOR_REST).sub(PIVOT).applyQuaternion(releaseQuat).add(PIVOT);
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
 * Every die in the pouch leaves together when the sling lets go. Its start is its place in the
 * heap at that moment, spread out from the heap's centre so no two dice overlap; its velocity is
 * the pouch's, thrown steeper the harder the shot. The heap fans out as it flies (dice ahead a
 * little faster, dice to the side drifting outwards) so the dice do not knock into each other in
 * the air, with crypto jitter in speed, angle and sideways drift (less drift on long, high
 * flights) and the standard random-axis spin.
 */
function trebuchetEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  _batchSize: number,
  attempt: number
): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) return flickEntry(spec, indexInBatch);
  const shot = spec.launch ?? DEFAULT_SHOT;

  releaseHeapCenterInto(shot.power, heapCenter);
  const pos = spec.startPos.clone().sub(heapCenter).multiplyScalar(HEAP_SPREAD).add(heapCenter);
  pos.x += drawCryptoRange(-0.04, 0.04);
  pos.y += drawCryptoRange(-0.04, 0.04);
  pos.z += drawCryptoRange(-0.04, 0.04);

  const rel = releaseAngle(shot.power);
  swingDirectionInto(rel, dir);
  offset.copy(pos).sub(heapCenter);
  const along = offset.x * dir.x + offset.y * dir.y;
  const speed = releaseSpeed(shot.power) * (1 + 0.03 * along) * drawCryptoRange(0.985, 1.015) * (1 + attempt * 0.015);
  const linVel = dir.clone().multiplyScalar(speed);
  // Fan out across the flight (in the plane of the swing) and sideways
  linVel.x += (offset.x - along * dir.x) * 0.3;
  linVel.y += (offset.y - along * dir.y) * 0.3;
  swingDirectionInto(rel + drawCryptoRange(-0.015, 0.015), dir);
  linVel.x += dir.x * 0.01 * speed;
  linVel.y += dir.y * 0.01 * speed;
  const flightSec = (2 * linVel.y) / 25 + 0.6;
  linVel.z = (drawCryptoRange(-0.6, 0.6) + (pos.z - PIVOT.z) * 0.3) * Math.min(1, 2.4 / flightSec);

  return { pos, linVel, angVel: randomSpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const TREBUCHET_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1680, // 14 s ceiling: wind-up and swing (~1.4 s), a high flight (~4 s) and settling
  buildColliders: buildTrebuchetColliders,
  entryKinematics: trebuchetEntryKinematics,

  clampStartPosition(pos) {
    // Launched dice start up at the pouch, outside the field: only keep them off the ground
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
