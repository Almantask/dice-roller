import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import type { LockedDieObstacle } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { OAK_TABLE_PHYSICS, buildOakTableColliders, isInsideOakArena } from '../oakTable/oakTablePhysics';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import {
  CUP_REST_POS,
  HORN_LAYOUT as L,
  VOLLEY_SIZE,
  cupPoseAt,
  cupSlotLocalInto,
  hornEntryDelaySec,
  hornScriptDurationSec,
  lidPoseAt,
} from './layout';

/** Cup floor and four walls in the cup's local frame (origin at the inner floor centre). */
export function buildCupColliders(world: RAPIER.World, body: RAPIER.RigidBody): void {
  const h = L.cupInnerHalf;
  const w = L.cupWall;
  const H = L.cupInnerH;
  const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc.setFriction(0.3).setRestitution(0.4), body);
  add(RAPIER.ColliderDesc.cuboid(h + w, 0.1, h + w).setTranslation(0, -0.1, 0));
  for (const side of [-1, 1]) {
    add(RAPIER.ColliderDesc.cuboid(w * 0.5, H * 0.5, h + w).setTranslation(side * (h + w * 0.5), H * 0.5, 0));
    add(RAPIER.ColliderDesc.cuboid(h, H * 0.5, w * 0.5).setTranslation(0, H * 0.5, side * (h + w * 0.5)));
  }
}

/** The lid slab, covering the cup's mouth and walls. */
export function buildLidColliders(world: RAPIER.World, body: RAPIER.RigidBody): void {
  const half = L.cupInnerHalf + L.cupWall;
  world.createCollider(RAPIER.ColliderDesc.cuboid(half, 0.12, half).setFriction(0.25).setRestitution(0.4), body);
}

function buildHornColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  buildOakTableColliders(world, obstacles, { rightWallTopY: L.rightWallTopY, ceilingY: L.ceilingY });
}

const slot = new THREE.Vector3();

/**
 * Every die (cast, poured or released from a grab) goes into the horn: it is placed in one of the
 * cup's slots with crypto jitter, a small random velocity and the standard random-axis spin, then
 * rattled by the scripted shake and tipped out onto the table.
 */
function hornEntryKinematics(spec: DieThrowSpec, indexInBatch: number): EntryKinematics {
  cupSlotLocalInto(indexInBatch % VOLLEY_SIZE, slot);
  const pos = new THREE.Vector3(
    CUP_REST_POS.x + slot.x + drawCryptoRange(-0.03, 0.03),
    CUP_REST_POS.y + slot.y + drawCryptoRange(-0.02, 0.04),
    CUP_REST_POS.z + slot.z + drawCryptoRange(-0.03, 0.03)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(-0.8, 0.8), drawCryptoRange(-0.4, 0.4), drawCryptoRange(-0.8, 0.8));

  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }

  return { pos, linVel, angVel, entryDelaySec: hornEntryDelaySec(indexInBatch) };
}

export const HORN_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  // 30 dice = 4 volleys (15.2 s) plus settling
  maxSimSteps: 2280,
  buildColliders: buildHornColliders,
  entryKinematics: hornEntryKinematics,

  clampStartPosition() {
    // Slots are already inside the cup and spaced apart
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (y > L.rightWallTopY && x > L.pivotX - 0.4) return 'horn';
    return OAK_TABLE_PHYSICS.classifySurface(x, y, z);
  },

  isValidRest(pos, alignmentDot) {
    return OAK_TABLE_PHYSICS.isValidRest(pos, alignmentDot) && isInsideOakArena(pos.x, pos.z);
  },

  kinematicScript: {
    bodies: [
      { buildColliders: buildCupColliders, poseAt: cupPoseAt },
      { buildColliders: buildLidColliders, poseAt: lidPoseAt },
    ],
    durationSec: hornScriptDurationSec,
    stagingBodyIndex: 0,
  },
};
