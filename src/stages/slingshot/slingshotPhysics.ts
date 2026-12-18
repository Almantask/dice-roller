import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  FIELD_CENTER_Z,
  FIELD_HALF_Z,
  POUCH_REST,
  SLING_LAYOUT as L,
  isInsideField,
  shotDirInto,
  shotReleaseSec,
} from './layout';

export const DEFAULT_SHOT: LaunchShot = { power: 0.55, windUpSec: 0.45, aimRad: 0 };

const SAND = { friction: 0.42, restitution: 0.28 };
/** The hanging linen soaks up a hard shot: dice drop at its foot instead of bouncing back. */
const BACKSTOP = { friction: 0.9, restitution: 0.06 };

function buildSlingColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const hx = L.fieldHalfX;
  // Sand, reaching back under the fork so a die bounced back over the front fence lands somewhere
  box(world, hx + 1, 0.5, FIELD_HALF_Z + 4, 0, -0.5, FIELD_CENTER_Z + 3, SAND);
  const t = 0.25;
  // Tall enough that the top of the heap never clips the lid's edge as it leaves the pouch
  const wallH = 6.5;
  // The side walls run back past the fork, and an invisible wall closes the space behind it, so a
  // die that drops short of the fence stays on the sand (and the throw is simply retried)
  const backZ = FIELD_CENTER_Z + 3 + FIELD_HALF_Z + 4;
  const sideCz = (L.fieldZBack + backZ) * 0.5;
  const sideHalfZ = (backZ - L.fieldZBack) * 0.5;
  for (const side of [-1, 1]) {
    box(world, t, wallH, sideHalfZ + 2 * t, side * (hx + t), wallH, sideCz, { friction: 0.3, restitution: 0.4 });
  }
  box(world, hx + 2 * t, wallH, t, 0, wallH, backZ + t, { friction: 0.3, restitution: 0.4 });
  // Low front fence (the dice fly over it), the linen backstop at the far end, and a lid
  box(world, hx + 2 * t, L.fenceH * 0.5, t, 0, L.fenceH * 0.5, L.fieldZFront + t, { friction: 0.3, restitution: 0.4 });
  box(world, hx + 2 * t, wallH, t, 0, wallH, L.fieldZBack - t, BACKSTOP);
  box(world, hx + 1, 0.3, sideHalfZ + 1, 0, wallH * 2 + 0.3, sideCz, { friction: 0.2, restitution: 0.2 });
  buildLockedObstacleColliders(world, obstacles);
}

const dir = new THREE.Vector3();
const side = new THREE.Vector3();

/**
 * Every die in the pouch leaves together when the sling lets go: from its place in the heap, at the
 * pouch's speed (harder for a longer pull) along the aimed line, thrown flatter the harder the
 * shot. The heap fans out sideways as it flies, with crypto jitter in speed, aim and lift and the
 * standard random-axis spin. A die flicked by hand is thrown from where it was let go.
 */
function slingEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _batchSize: number, attempt: number): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) {
    const pos = spec.startPos.clone();
    pos.x = THREE.MathUtils.clamp(pos.x, -L.fieldHalfX + 1, L.fieldHalfX - 1);
    pos.z = THREE.MathUtils.clamp(pos.z, L.fieldZBack + 1.5, L.fieldZFront - 1);
    pos.y = Math.max(pos.y, 1.3);
    const linVel = spec.preferredVelocity.clone();
    const horiz = Math.hypot(linVel.x, linVel.z);
    if (horiz > 15) linVel.multiplyScalar(15 / horiz);
    linVel.x *= drawCryptoRange(0.94, 1.06);
    linVel.z *= drawCryptoRange(0.94, 1.06);
    linVel.y = THREE.MathUtils.clamp(linVel.y, -1, 4);
    return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: indexInBatch * 0.04 };
  }
  const shot = spec.launch ?? DEFAULT_SHOT;
  const power = THREE.MathUtils.clamp(shot.power, 0, 1);
  const aim = THREE.MathUtils.clamp(shot.aimRad ?? 0, -L.maxAimRad, L.maxAimRad);

  const pos = spec.startPos.clone();
  pos.x += drawCryptoRange(-0.04, 0.04);
  pos.y = Math.max(pos.y + drawCryptoRange(-0.04, 0.04), 1.6);
  pos.z += drawCryptoRange(-0.04, 0.04);

  shotDirInto(aim + drawCryptoRange(-0.025, 0.025), dir);
  side.set(-dir.z, 0, dir.x);
  const offsetSide = (pos.x - POUCH_REST.x) * side.x + (pos.z - POUCH_REST.z) * side.z;
  const speed = THREE.MathUtils.lerp(8.5, 21.5, power) * drawCryptoRange(0.97, 1.03) * Math.max(0.8, 1 - attempt * 0.02);
  const elevation = THREE.MathUtils.lerp(0.5, 0.32, power) + drawCryptoRange(-0.04, 0.04);
  const linVel = dir.clone().multiplyScalar(speed * Math.cos(elevation));
  linVel.y = speed * Math.sin(elevation) + (pos.y - POUCH_REST.y - 0.42) * 0.6;
  linVel.addScaledVector(side, offsetSide * 0.45 + drawCryptoRange(-0.3, 0.3));

  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const SLING_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 960, // 8 s: draw and snap (~0.6 s), a flat flight (<1 s), rolling and settling
  buildColliders: buildSlingColliders,
  entryKinematics: slingEntryKinematics,

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, 1.0);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (!isInsideField(x, z, 0.8)) return z < L.fieldZBack + 1 ? 'leather' : 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideField(pos.x, pos.z, 0.35);
  },
};
