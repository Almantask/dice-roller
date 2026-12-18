import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { CLEARING_CENTER_Z, CLEARING_HALF_D, OAK_LAYOUT as L, boughGeometry, isInsideClearing } from './layout';

/** Seconds every die spends hopping from its altar stone up into the crown before it enters. */
export const OAK_HOP_SEC = 0.4;
/** Gap between consecutive dice dropping out of the crown, so a batch rains down rather than clumps. */
const STAGGER_SEC = 0.14;

/** Slick, rain-polished bark: dice skid off the boughs instead of balancing on them. */
const BOUGH_FRICTION = 0.12;
/** Springy moss over packed earth. */
const MOSS_FRICTION = 0.32;

const X_AXIS = new THREE.Vector3(1, 0, 0);
const rot = new THREE.Quaternion();

function cuboid(world: RAPIER.World, hx: number, hy: number, hz: number, x: number, y: number, z: number): void {
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.3).setRestitution(0.45)
  );
}

/**
 * Static colliders of the oak: the trunk, eight round boughs (capsules, staggered like pegs), the
 * mossy clearing floor, and tall invisible walls plus a lid round the clearing.
 */
function buildOakColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  // Clearing floor (top at y = 0), reaching under the trunk
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(L.clearingHalfW + 1, 0.5, CLEARING_HALF_D + 2)
      .setTranslation(0, -0.5, CLEARING_CENTER_Z - 1)
      .setFriction(MOSS_FRICTION)
      .setRestitution(0.3)
  );

  // Trunk
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(L.lidY * 0.5, L.trunkRadius)
      .setTranslation(L.trunkX, L.lidY * 0.5, L.trunkZ)
      .setFriction(0.3)
      .setRestitution(0.35)
  );

  // Boughs: capsules whose axis runs from the trunk towards the camera, tip dipping down
  const { length, dipRad, centerZ } = boughGeometry();
  rot.setFromAxisAngle(X_AXIS, Math.PI / 2 + dipRad);
  for (const b of L.boughs) {
    world.createCollider(
      RAPIER.ColliderDesc.capsule(length * 0.5, L.boughRadius)
        .setTranslation(b.x, b.y - L.boughDip * 0.5, centerZ)
        .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
        .setFriction(BOUGH_FRICTION)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.42)
    );
  }

  // Invisible walls round the clearing, as tall as the crown, plus a lid
  const wallHalfH = L.lidY * 0.5;
  const t = 0.25;
  for (const side of [-1, 1]) {
    cuboid(world, t, wallHalfH, CLEARING_HALF_D + 2 * t, side * (L.clearingHalfW + t), wallHalfH, CLEARING_CENTER_Z);
  }
  cuboid(world, L.clearingHalfW + 2 * t, wallHalfH, t, 0, wallHalfH, L.clearingZFront + t);
  cuboid(world, L.clearingHalfW + 2 * t, wallHalfH, t, 0, wallHalfH, L.clearingZBack - t);
  cuboid(world, L.clearingHalfW + 1, 0.3, CLEARING_HALF_D + 1, 0, L.lidY + 0.3, CLEARING_CENTER_Z);

  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Every die (cast, poured or grabbed) drops out of the crown: crypto-jittered position, a small
 * random lateral push, the standard random-axis spin, and a staggered entry time.
 */
function oakEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  _batchSize: number,
  attempt: number
): EntryKinematics {
  const entryDelaySec = OAK_HOP_SEC + indexInBatch * STAGGER_SEC;
  const lateral = 1 + attempt * 0.12;
  const pos = new THREE.Vector3(
    drawCryptoRange(-L.entryHalfX, L.entryHalfX),
    drawCryptoRange(L.entryYMin, L.entryYMax),
    drawCryptoRange(L.entryZMin, L.entryZMax)
  );
  // Slow enough that the symmetry blend ends inside the crown, above the first bough
  const linVel = new THREE.Vector3(
    drawCryptoRange(-1.6, 1.6) * lateral,
    drawCryptoRange(-3.2, -1.2),
    drawCryptoRange(-0.4, 1.4) * lateral
  );
  if (spec.preferredVelocity) {
    // A flick only nudges the drop: the crown takes every die the same way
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

export const OAK_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1920, // 16 s ceiling: a 30-die cascade (~4 s of entries) + the fall + settling
  buildColliders: buildOakColliders,
  entryKinematics: oakEntryKinematics,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, -L.entryHalfX, L.entryHalfX);
    pos.y = THREE.MathUtils.clamp(pos.y, L.entryYMin, L.entryYMax);
    pos.z = THREE.MathUtils.clamp(pos.z, L.entryZMin, L.entryZMax);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (y > 2.4) return 'tower'; // hollow knock of a bough
    if (!isInsideClearing(x, z)) return 'wood';
    const nearRing = Math.abs(x) > L.clearingHalfW - 0.8 || z > L.clearingZFront - 0.8;
    if (nearRing) return 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35 && isInsideClearing(pos.x, pos.z);
  },
};
