import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { TABLE_LAYOUT } from './layout';

const {
  arenaCenterX: CX,
  arenaCenterZ: CZ,
  arenaHalfWidth: HW,
  arenaHalfDepth: HD,
  arenaWallThickness: WT,
} = TABLE_LAYOUT;

const NEAR_WALL_X = HW - 0.85;
const NEAR_WALL_Z = HD - 0.85;

export interface OakTableColliderOptions {
  /** Top of the right (+X) wall; default is full height. Lowered where a horn pours over it. */
  rightWallTopY?: number;
  /** Underside of the containment ceiling (default 9.1). */
  ceilingY?: number;
}

/** Whether (x, z) lies on the oak table's rolling surface. */
export function isInsideOakArena(x: number, z: number): boolean {
  return Math.abs(x - CX) <= HW && Math.abs(z - CZ) <= HD;
}

/**
 * Populates static arena colliders (bog-oak floor, 4 iron-bound oak walls, high containment ceiling)
 * plus any locked previously settled dice on the table.
 */
export function buildOakTableColliders(
  world: RAPIER.World,
  obstacles: LockedDieObstacle[],
  opts: OakTableColliderOptions = {}
): void {
  // Floor slab (top surface at y = 0)
  const floorHalfY = 0.5;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(HW + WT * 2, floorHalfY, HD + WT * 2)
      .setTranslation(CX, -floorHalfY, CZ)
      .setFriction(0.25) // low enough that a die leaning on a neighbour slides flat
      .setRestitution(0.36)
  );

  // Containment ceiling (invisible safety cap, underside at y = 9.1 by default)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(HW + WT * 2, 0.4, HD + WT * 2)
      .setTranslation(CX, (opts.ceilingY ?? 9.1) + 0.4, CZ)
      .setFriction(0.2)
      .setRestitution(0.2)
  );

  const wallHalfH = 4.8; // Tall physics walls so fast mouse flicks ricochet cleanly back onto the oak mat
  // Left (-X) & Right (+X) walls
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(WT, wallHalfH, HD + WT * 2)
      .setTranslation(CX - HW - WT, wallHalfH - 0.2, CZ)
      .setFriction(0.34)
      .setRestitution(0.54)
  );
  const rightHalfH = opts.rightWallTopY !== undefined ? (opts.rightWallTopY + 0.2) * 0.5 : wallHalfH;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(WT, rightHalfH, HD + WT * 2)
      .setTranslation(CX + HW + WT, rightHalfH - 0.2, CZ)
      .setFriction(0.34)
      .setRestitution(0.54)
  );

  // Back (-Z) & Front (+Z) walls
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(HW + WT * 2, wallHalfH, WT)
      .setTranslation(CX, wallHalfH - 0.2, CZ - HD - WT)
      .setFriction(0.34)
      .setRestitution(0.54)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(HW + WT * 2, wallHalfH, WT)
      .setTranslation(CX, wallHalfH - 0.2, CZ + HD + WT)
      .setFriction(0.34)
      .setRestitution(0.54)
  );

  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Enforces minimum drop height, arena clamping, and chaotic tumble spin so
 * zero-velocity "micro-drops" or deterministic script replays cannot game physics.
 */
function oakTableEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  batchSize: number,
  attempt: number
): EntryKinematics {
  const pos = spec.startPos.clone();
  const minReleaseY = 1.65 + (indexInBatch % 3) * 0.24;
  if (pos.y < minReleaseY) {
    pos.y = minReleaseY;
  }

  const safeMargin = 0.85;
  pos.x = THREE.MathUtils.clamp(pos.x, CX - HW + safeMargin, CX + HW - 0.35);
  pos.z = THREE.MathUtils.clamp(pos.z, CZ - HD + safeMargin, CZ + HD - safeMargin);

  const linVel = new THREE.Vector3();
  if (spec.preferredVelocity && spec.preferredVelocity.lengthSq() > 0.01) {
    linVel.copy(spec.preferredVelocity);
    const horizSpeed = Math.hypot(linVel.x, linVel.z);
    if (horizSpeed < 2.6) {
      const aimX = CX - pos.x + drawCryptoRange(-1.4, 1.4);
      const aimZ = CZ - pos.z + drawCryptoRange(-1.4, 1.4);
      const aimLen = Math.hypot(aimX, aimZ) || 1;
      const targetSpeed = drawCryptoRange(3.2, 5.4);
      linVel.x = (aimX / aimLen) * targetSpeed;
      linVel.z = (aimZ / aimLen) * targetSpeed;
    } else if (horizSpeed > 15.5) {
      const scale = 15.5 / horizSpeed;
      linVel.x *= scale;
      linVel.z *= scale;
    } else {
      linVel.x *= drawCryptoRange(0.96, 1.04);
      linVel.z *= drawCryptoRange(0.96, 1.04);
    }
    linVel.y = THREE.MathUtils.clamp(linVel.y, -2.5, 4.2);
    if (pos.y < 1.9 && linVel.y < 1.2) {
      linVel.y = drawCryptoRange(1.4, 2.6);
    }
  } else {
    // Wider fan for large pools & retry attempts so 15-30 dice spread cleanly and settle on attempt 1
    const fanWidth = (batchSize > 8 ? 1.15 : 0.85) + attempt * 0.1;
    const spreadAngle =
      batchSize > 1
        ? ((indexInBatch / batchSize) - 0.5) * fanWidth + drawCryptoRange(-0.22, 0.22)
        : drawCryptoRange(-0.28, 0.28);
    const baseDir = new THREE.Vector2(CX - pos.x, CZ - pos.z);
    if (baseDir.lengthSq() < 0.25) {
      baseDir.set(-1, 0);
    }
    baseDir.normalize().rotateAround(new THREE.Vector2(0, 0), spreadAngle);
    const speed = drawCryptoRange(4.8, batchSize > 8 ? 9.4 : 8.2);
    linVel.set(baseDir.x * speed, drawCryptoRange(1.2, 2.8), baseDir.y * speed);
  }

  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) {
      angVel.setLength(24.0);
    }
  }

  return { pos, linVel, angVel };
}

export const OAK_TABLE_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 540, // 4.5 s ceiling
  buildColliders: buildOakTableColliders,
  entryKinematics: oakTableEntryKinematics,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, CX - HW + 0.75, CX + HW - 0.55);
    pos.z = THREE.MathUtils.clamp(pos.z, CZ - HD + 0.75, CZ + HD - 0.75);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    const nearWall = Math.abs(x - CX) > NEAR_WALL_X || Math.abs(z - CZ) > NEAR_WALL_Z;
    if (nearWall) return y > 0.9 ? 'iron' : 'wood';
    return y < 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35;
  },
};
