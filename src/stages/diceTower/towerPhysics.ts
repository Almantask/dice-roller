import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { TOWER_LAYOUT as L, TOWER_YARD_CENTER_Z, TOWER_YARD_HALF_D, baffleLength, baffleTransform } from './layout';

const SHAFT_CZ = L.shaftCenterZ;
/** Smooth-planed yard boards: dice slide on and spread out instead of piling up at the exit. */
const YARD_FLOOR_FRICTION = 0.2;
const SHAFT_HD = L.shaftHalfD;
const HALF_T = L.wallT * 0.5;

/** Seconds every die spends hopping from its staging slot up into the hopper before it enters. */
export const TOWER_HOP_SEC = 0.4;
/**
 * Gap between consecutive dice entering the hopper, so a batch cascades instead of jamming.
 * Shorter gaps jam a 30-die batch on the baffles and at the exit.
 */
const STAGGER_SEC = 0.3;

/** Hopper area dice are released over: inside the shaft footprint with room for a die. */
const ENTRY_HALF_X = L.shaftHalfW - 0.75;
const ENTRY_Z_MIN = L.shaftZBack + 0.7;
const ENTRY_Z_MAX = L.shaftZFront - 0.7;
const ENTRY_Y_MIN = L.shaftTopY + 0.35;
/** Dice may enter just over the rim (the lid sits at hopperTopY + 2.1) and fall in at speed. */
const ENTRY_Y_MAX = L.hopperTopY + 1.2;
/** Where the hop delivers them: around the rim, so they slam in from above. */
const ENTRY_DRAW_Y_MIN = L.hopperTopY - 0.2;
const ENTRY_DRAW_Y_MAX = L.hopperTopY + 1.0;

const rotZ = new THREE.Quaternion();
const rotX = new THREE.Quaternion();
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);

function box(
  world: RAPIER.World,
  hx: number,
  hy: number,
  hz: number,
  x: number,
  y: number,
  z: number,
  friction: number,
  restitution: number,
  rotation?: THREE.Quaternion,
  slick = false
): void {
  const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
    .setTranslation(x, y, z)
    .setFriction(friction)
    .setRestitution(restitution);
  if (rotation) desc.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
  // Slick boards use their own (low) friction instead of averaging with the dice's grip
  if (slick) desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
  world.createCollider(desc);
}

/**
 * Static colliders of the tower: hopper funnel, square shaft, sloped baffles, the ramp to the gate,
 * and the walled landing yard. The lattice front is one solid cuboid: the slats are visual only.
 * All pieces are convex cuboids (no trimeshes) to keep contacts stable.
 */
function buildTowerColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const W = L.shaftHalfW;
  const top = L.hopperTopY;
  const outerHalfZ = SHAFT_HD + L.wallT;

  // Shaft side walls, full height
  for (const side of [-1, 1]) {
    box(world, HALF_T, top * 0.5, outerHalfZ, side * (W + HALF_T), top * 0.5, SHAFT_CZ, 0.3, 0.4);
  }
  // Back wall, full height
  box(world, W + L.wallT, top * 0.5, HALF_T, 0, top * 0.5, L.shaftZBack - HALF_T, 0.3, 0.4);
  // Front wall above the gate: opaque planks + lattice share one solid collider
  const frontH = L.shaftTopY - L.gateTopY;
  box(world, W + L.wallT, frontH * 0.5, HALF_T, 0, L.gateTopY + frontH * 0.5, L.shaftZFront + HALF_T, 0.3, 0.4);

  // Hopper funnel: four boards flaring outwards above the shaft
  const hopperH = top - L.shaftTopY + 0.2;
  const flareAngle = Math.atan2(L.hopperFlare, hopperH);
  const boardHalfH = Math.hypot(hopperH, L.hopperFlare) * 0.5;
  const midY = L.shaftTopY - 0.1 + hopperH * 0.5;
  for (const side of [-1, 1]) {
    rotZ.setFromAxisAngle(Z_AXIS, side * flareAngle * -1);
    box(world, HALF_T, boardHalfH, outerHalfZ + L.hopperFlare, side * (W + HALF_T + L.hopperFlare * 0.5), midY, SHAFT_CZ, 0.25, 0.35, rotZ);
    rotX.setFromAxisAngle(X_AXIS, side * flareAngle);
    const zWall = side < 0 ? L.shaftZBack - HALF_T : L.shaftZFront + HALF_T;
    box(world, W + L.wallT + L.hopperFlare, boardHalfH, HALF_T, 0, midY, zWall + side * L.hopperFlare * 0.5, 0.25, 0.35, rotX);
  }
  // Lid high above the hopper so nothing escapes upwards
  box(world, W + 2.5, 0.3, outerHalfZ + 2.5, 0, top + 2.4, SHAFT_CZ, 0.2, 0.2);

  // Baffles: slick oak boards so dice slide and tumble instead of resting on them
  const halfLen = baffleLength() * 0.5;
  for (const b of L.baffles) {
    const t = baffleTransform(b);
    rotZ.setFromAxisAngle(Z_AXIS, t.rotZ);
    box(world, halfLen, L.baffleThick * 0.5, SHAFT_HD, t.x, t.y, SHAFT_CZ, 0.1, 0.38, rotZ, true);
  }

  // Exit chute from the back of the shaft, out through the gate onto the yard floor
  const rampRun = L.rampFrontZ - L.shaftZBack;
  const rampAngle = Math.atan2(L.rampBackY - L.rampFrontY, rampRun);
  const rampHalfLen = Math.hypot(rampRun, L.rampBackY - L.rampFrontY) * 0.5;
  rotX.setFromAxisAngle(X_AXIS, rampAngle);
  box(
    world,
    W,
    0.25,
    rampHalfLen,
    0,
    (L.rampBackY + L.rampFrontY) * 0.5 - 0.25 / Math.cos(rampAngle),
    L.shaftZBack + rampRun * 0.5,
    0.05,
    0.3,
    rotX,
    true
  );

  // Gentle apron from the chute's foot down to the yard floor
  const apronRun = L.apronFrontZ - L.rampFrontZ;
  const apronAngle = Math.atan2(L.rampFrontY, apronRun);
  rotX.setFromAxisAngle(X_AXIS, apronAngle);
  box(
    world,
    W,
    0.25,
    Math.hypot(apronRun, L.rampFrontY) * 0.5 + 0.02,
    0,
    L.rampFrontY * 0.5 - 0.25 / Math.cos(apronAngle),
    L.rampFrontZ + apronRun * 0.5,
    0.05,
    0.3,
    rotX,
    true
  );

  // Yard floor (top at y = 0), extended under the tower
  const yzMid = TOWER_YARD_CENTER_Z;
  box(world, L.yardHalfW + 1, 0.5, TOWER_YARD_HALF_D + 3, L.yardCenterX, -0.5, yzMid - 2.5, YARD_FLOOR_FRICTION, 0.36, undefined, true);
  // Yard walls: tall invisible physics walls like the oak table's, plus a lid
  const wallHalfH = 3.2;
  const wt = L.yardWallT * 0.5;
  for (const side of [-1, 1]) {
    box(world, wt, wallHalfH, TOWER_YARD_HALF_D + L.yardWallT, side * (L.yardHalfW + wt), wallHalfH - 0.2, yzMid, 0.34, 0.5);
  }
  box(world, L.yardHalfW + L.yardWallT, wallHalfH, wt, 0, wallHalfH - 0.2, L.yardZFront + wt, 0.34, 0.5);
  // Back of the yard beside the tower (the tower's own front closes the middle)
  const backHalfW = (L.yardHalfW - W - L.wallT) * 0.5;
  for (const side of [-1, 1]) {
    box(world, backHalfW + wt, wallHalfH, wt, side * (W + L.wallT + backHalfW), wallHalfH - 0.2, L.yardZBack - wt, 0.34, 0.5);
  }
  box(world, L.yardHalfW + L.yardWallT, 0.3, TOWER_YARD_HALF_D, 0, 6.2, yzMid, 0.2, 0.2);

  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Every die (cast, poured or grabbed) is dropped into the hopper: crypto-jittered position,
 * small random lateral velocity, the standard random-axis spin, and a staggered entry time.
 */
function towerEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  _batchSize: number,
  attempt: number
): EntryKinematics {
  const entryDelaySec = TOWER_HOP_SEC + indexInBatch * STAGGER_SEC;

  const lateral = 1 + attempt * 0.12;
  const pos = new THREE.Vector3(
    drawCryptoRange(-ENTRY_HALF_X, ENTRY_HALF_X),
    drawCryptoRange(ENTRY_DRAW_Y_MIN, ENTRY_DRAW_Y_MAX),
    drawCryptoRange(ENTRY_Z_MIN, ENTRY_Z_MAX)
  );
  // Thrown in hard, but slow enough that every symmetry blend ends behind the opaque planks
  const linVel = new THREE.Vector3(
    drawCryptoRange(-1.1, 1.1) * lateral,
    drawCryptoRange(-6.0, -3.4),
    drawCryptoRange(-0.6, 0.6) * lateral
  );
  if (spec.preferredVelocity) {
    // A flick or pour only nudges the drop: the hopper takes every die the same way
    linVel.x += THREE.MathUtils.clamp(spec.preferredVelocity.x * 0.05, -0.5, 0.5);
    linVel.z += THREE.MathUtils.clamp(spec.preferredVelocity.z * 0.05, -0.3, 0.3);
  }

  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }

  return { pos, linVel, angVel, entryDelaySec };
}

function isInsideYard(x: number, z: number): boolean {
  return Math.abs(x - L.yardCenterX) <= L.yardHalfW && z >= L.yardZBack && z <= L.yardZFront;
}

export const TOWER_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1920, // 16 s ceiling: a 30-die cascade (~9 s) + descent + settling in the yard
  buildColliders: buildTowerColliders,
  entryKinematics: towerEntryKinematics,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, -ENTRY_HALF_X, ENTRY_HALF_X);
    pos.y = THREE.MathUtils.clamp(pos.y, ENTRY_Y_MIN, ENTRY_Y_MAX);
    pos.z = THREE.MathUtils.clamp(pos.z, ENTRY_Z_MIN, ENTRY_Z_MAX);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (!isInsideYard(x, z) || y > L.gateTopY + 0.4) return 'tower';
    const nearWall =
      Math.abs(x - L.yardCenterX) > L.yardHalfW - 0.8 || z > L.yardZFront - 0.8 || z < L.yardZBack + 0.5;
    if (nearWall) return 'wood';
    return y < 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35 && isInsideYard(pos.x, pos.z);
  },
};
