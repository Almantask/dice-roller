import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  CANNON_LAYOUT as L,
  FIELD_CENTER_X,
  GRAVITY,
  PIVOT,
  barrelDirInto,
  elevationFor,
  isInsideField,
  loadMidDepth,
  muzzleSpeed,
  shotReleaseSec,
} from './layout';

/** Shot fired by Cast: a medium charge straight down the yard, the bombard raised in half a second. */
export const DEFAULT_SHOT: LaunchShot = { power: 0.5, windUpSec: 0.5, aimRad: 0 };

/**
 * The loaded dice leave the bore spread out by this factor about the middle of the load (along the
 * bore and across it), so no two start closer than the sim's start separation (1.32).
 */
export const LOAD_SPREAD = 1.75;

/** Trodden courtyard earth: dice land with a thud, bounce and skitter on. */
const EARTH = { friction: 0.4, restitution: 0.38 };
/** How hard the blast throws the load apart: fan half-width, speed spread and outward kick. */
const BLAST_CONE = 0.34;
const BLAST_SPEED_SPREAD = 0.42;
const BLAST_RADIAL = 2.6;

/** Log palisade round the yard. */
const PALISADE = { friction: 0.35, restitution: 0.3 };
/** Well above the highest arc (a full charge climbs to about 11). */
const LID_Y = 18;
const WALL_HALF_H = LID_Y * 0.5 + 0.2;
/** Thick ground and walls: dice come down at over 20 units/s. */
const GROUND_HALF_T = 2;
const WALL_T = 1;

/**
 * Static colliders: the ground from behind the bombard to the far palisade, the low palisade in
 * front of the gun, and palisade walls round the yard and the gun's emplacement up to a lid. The
 * bombard itself has none: the dice leave it forwards and never come back.
 */
function buildCannonColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const hz = L.fieldHalfZ;
  const groundHalfX = (L.fieldMaxX - L.yardBackX) * 0.5 + WALL_T;
  const groundCX = (L.fieldMaxX + L.yardBackX) * 0.5;
  box(world, groundHalfX, GROUND_HALF_T, hz + 2 * WALL_T, groundCX, -GROUND_HALF_T, 0, EARTH);
  // Low palisade between the gun and the yard
  box(world, 0.2, L.nearFenceH * 0.5, hz, L.fieldMinX - 0.2, L.nearFenceH * 0.5, 0, PALISADE);
  for (const side of [-1, 1]) {
    box(world, groundHalfX, WALL_HALF_H, WALL_T, groundCX, WALL_HALF_H - 0.2, side * (hz + WALL_T), PALISADE);
  }
  box(world, WALL_T, WALL_HALF_H, hz + 2 * WALL_T, L.fieldMaxX + WALL_T, WALL_HALF_H - 0.2, 0, PALISADE);
  box(world, WALL_T, WALL_HALF_H, hz + 2 * WALL_T, L.yardBackX - WALL_T, WALL_HALF_H - 0.2, 0, PALISADE);
  box(world, groundHalfX, 0.5, hz + 2 * WALL_T, groundCX, LID_Y + 0.5, 0, { friction: 0.2, restitution: 0.2 });
  buildLockedObstacleColliders(world, obstacles);
}

/**
 * A die grabbed off the yard and flicked: released where it was let go (kept over the yard, high
 * enough to tumble), at the flick's speed within limits, or lobbed along the yard if barely moved.
 */
function flickEntry(spec: DieThrowSpec, indexInBatch: number): EntryKinematics {
  const pos = spec.startPos.clone();
  pos.x = THREE.MathUtils.clamp(pos.x, L.fieldMinX + 1, L.fieldMaxX - 1);
  pos.z = THREE.MathUtils.clamp(pos.z, -L.fieldHalfZ + 1, L.fieldHalfZ - 1);
  pos.y = Math.max(pos.y, 1.5 + (indexInBatch % 3) * 0.24);
  const linVel = spec.preferredVelocity!.clone();
  const horiz = Math.hypot(linVel.x, linVel.z);
  if (horiz < 2.6) {
    const ang = drawCryptoRange(-0.5, 0.5);
    const speed = drawCryptoRange(3.2, 5.4);
    linVel.x = Math.cos(ang) * speed * (pos.x > FIELD_CENTER_X ? -1 : 1);
    linVel.z = Math.sin(ang) * speed;
  } else if (horiz > 15) {
    linVel.x *= 15 / horiz;
    linVel.z *= 15 / horiz;
  } else {
    linVel.x *= drawCryptoRange(0.96, 1.04);
    linVel.z *= drawCryptoRange(0.96, 1.04);
  }
  linVel.y = THREE.MathUtils.clamp(linVel.y, -2.5, 4.2);
  if (linVel.y < 1.2) linVel.y = drawCryptoRange(1.4, 2.6);
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: indexInBatch * 0.03 };
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const axis = new THREE.Vector3();
const side = new THREE.Vector3();
const up = new THREE.Vector3();
const offset = new THREE.Vector3();
const radial = new THREE.Vector3();

/**
 * Every loaded die leaves the muzzle together when the bombard fires. It starts from its place in
 * the bore at that moment, the load spread out about its middle so no two dice overlap, and flies
 * out of the barrel at the charge's muzzle speed. The blast throws the load apart: each die gets a
 * fixed share of a wide spread from its place in the load (a sunflower fan across the bore, wider
 * sideways than up and down, some dice much faster than others, dice off the axis flung outwards)
 * so the shot scatters all over the yard, plus crypto jitter in speed and angle and the standard
 * random-axis spin.
 */
function cannonEntryKinematics(spec: DieThrowSpec, indexInBatch: number, batchSize: number, attempt: number): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) return flickEntry(spec, indexInBatch);
  const shot = spec.launch ?? DEFAULT_SHOT;
  const power = THREE.MathUtils.clamp(shot.power, 0, 1);
  const aim = THREE.MathUtils.clamp(shot.aimRad ?? 0, -L.maxAimRad, L.maxAimRad);
  const elevation = elevationFor(power);

  barrelDirInto(elevation, aim, axis);
  side.set(Math.sin(aim), 0, Math.cos(aim));
  up.crossVectors(side, axis).normalize();

  // Spread the load out about its middle, along the bore and across it
  const mid = L.muzzle - loadMidDepth(batchSize);
  offset.copy(spec.startPos).sub(PIVOT);
  const along = offset.dot(axis);
  radial.copy(offset).addScaledVector(axis, -along);
  const pos = PIVOT.clone()
    .addScaledVector(axis, mid + (along - mid) * LOAD_SPREAD)
    .addScaledVector(radial, LOAD_SPREAD);
  pos.x += drawCryptoRange(-0.04, 0.04);
  pos.y += drawCryptoRange(-0.04, 0.04);
  pos.z += drawCryptoRange(-0.04, 0.04);

  // A fixed fan from the die's place in the batch: an even sunflower across a ~19° half cone
  const n = Math.max(1, batchSize);
  const fanR = BLAST_CONE * Math.sqrt((indexInBatch + 0.5) / n);
  const fanA = indexInBatch * GOLDEN_ANGLE;
  const dir = axis
    .clone()
    .addScaledVector(side, Math.cos(fanA) * fanR + drawCryptoRange(-0.045, 0.045))
    .addScaledVector(up, Math.sin(fanA) * fanR * 0.55 + drawCryptoRange(-0.03, 0.03))
    .normalize();
  const stagger = ((indexInBatch * 0.618034) % 1) - 0.5;
  const speed =
    muzzleSpeed(power) *
    (1 + BLAST_SPEED_SPREAD * stagger + 0.012 * (along - mid)) *
    drawCryptoRange(0.96, 1.04) *
    Math.max(0.85, 1 - attempt * 0.015);
  const linVel = dir.multiplyScalar(speed).addScaledVector(radial, BLAST_RADIAL);

  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const CANNON_PHYSICS: StagePhysics = {
  gravityY: -GRAVITY,
  maxSimSteps: 1080, // 9 s ceiling: raise and fuse (~1.2 s), a 1.5 s flight and settling
  buildColliders: buildCannonColliders,
  entryKinematics: cannonEntryKinematics,

  clampStartPosition(pos) {
    // Fired dice start up in the bore, outside the yard: only keep them off the ground
    pos.y = Math.max(pos.y, 0.8);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (!isInsideField(x, z, 0.8)) return 'wood';
    return y < 0.78 ? 'soft' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideField(pos.x, pos.z, 0.35);
  },
};
