import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { addWallRing, box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  SLING_LAYOUT as L,
  BANK_START,
  isOnSand,
  sandHeightAt,
  launchElevation,
  launchSpeed,
  pouchPoseInto,
  shotDirInto,
  shotReleaseSec,
} from './layout';

export const DEFAULT_SHOT: LaunchShot = { power: 0.55, windUpSec: 0.7, aimRad: 0 };

const SAND = { friction: 0.42, restitution: 0.28 };
/** The hanging linen soaks up a hard shot: dice drop at its foot instead of bouncing back. */
const CURTAIN = { friction: 0.05, restitution: 0.3, slick: true, bouncy: true };
const WALL_SEGMENTS = 48;
/** Tall enough that the top of the heap never clips a lid as it leaves the pouch. */
const WALL_HALF_H = 9;

function buildSlingColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const r = L.yardRadius;
  box(world, r + 2, 0.5, r + 2, 0, -0.5, 0, SAND);
  // The curtain ring: a wall of boxes round the yard (invisible above the linen), and a lid over all
  const t = 0.25;
  const halfLen = (r + 2 * t) * Math.tan(Math.PI / WALL_SEGMENTS) + 0.05;
  const q = new THREE.Quaternion();
  for (let k = 0; k < WALL_SEGMENTS; k++) {
    const phi = ((k + 0.5) / WALL_SEGMENTS) * Math.PI * 2;
    q.setFromAxisAngle(Y_AXIS, phi);
    // Box local x runs along the wall, local z out from the centre
    box(world, halfLen, WALL_HALF_H, t, Math.sin(phi) * (r + t), WALL_HALF_H, Math.cos(phi) * (r + t), { ...CURTAIN, rotation: q });
  }
  box(world, r + 2, 0.3, r + 2, 0, WALL_HALF_H * 2 + 0.3, 0, { friction: 0.2, restitution: 0.2 });
  // The sand banking up to the curtains
  addWallRing(world, 0, 0, BANK_START, 0, r + 0.4, sandHeightAt(r + 0.4), { segments: WALL_SEGMENTS * 2, thick: 0.4, ...SAND });
  // The swivel's stone footing and the oak stem (its arms are high above any die on the sand)
  cylinder(world, L.stoneH * 0.5, L.stoneRadius, 0, L.stoneH * 0.5, 0, { friction: 0.5, restitution: 0.3 });
  cylinder(world, (L.forkJointY + 0.2) * 0.5, L.stemRadius, 0, (L.forkJointY + 0.2) * 0.5, 0, { friction: 0.4, restitution: 0.35 });
  buildLockedObstacleColliders(world, obstacles);
}

/** A static upright cylinder. */
function cylinder(world: RAPIER.World, halfH: number, radius: number, x: number, y: number, z: number, opts: { friction: number; restitution: number }): void {
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(halfH, radius).setTranslation(x, y, z).setFriction(opts.friction).setRestitution(opts.restitution)
  );
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const dir = new THREE.Vector3();
const side = new THREE.Vector3();
const releasePos = new THREE.Vector3();
const releaseQuat = new THREE.Quaternion();

/**
 * Every die in the pouch leaves together when the sling lets go: from its place in the heap, at the
 * pouch's speed (harder for a longer pull) along the aimed line, whichever way round the yard it
 * points, thrown flatter the harder the shot. The heap fans out sideways as it flies, with crypto
 * jitter in speed, aim and lift and the standard random-axis spin. A die flicked by hand is thrown from where it was let go.
 */
function slingEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _batchSize: number, attempt: number): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) {
    const pos = spec.startPos.clone();
    const r = Math.hypot(pos.x, pos.z);
    const maxR = L.yardRadius - 1.2;
    const minR = L.stoneRadius + 0.8;
    if (r > maxR || r < minR) {
      const k = r < 1e-6 ? 0 : THREE.MathUtils.clamp(r, minR, maxR) / r;
      pos.x = r < 1e-6 ? 0 : pos.x * k;
      pos.z = r < 1e-6 ? -minR : pos.z * k;
    }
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
  const aim = shot.aimRad ?? 0;
  // The heap fans out from the pouch's centre as it lets go
  pouchPoseInto(-L.overshoot, aim, releasePos, releaseQuat);

  const pos = spec.startPos.clone();
  pos.x += drawCryptoRange(-0.04, 0.04);
  pos.y = Math.max(pos.y + drawCryptoRange(-0.04, 0.04), 1.6);
  pos.z += drawCryptoRange(-0.04, 0.04);

  shotDirInto(aim + drawCryptoRange(-0.025, 0.025), dir);
  side.set(-dir.z, 0, dir.x);
  const offsetSide = (pos.x - releasePos.x) * side.x + (pos.z - releasePos.z) * side.z;
  // Dice at the front of the heap leave a little faster than those behind, so none runs into another
  const offsetAlong = (pos.x - releasePos.x) * dir.x + (pos.z - releasePos.z) * dir.z;
  // The heap spreads out along the line too (more for a hard shot), so a full pouch does not pile up at the curtain
  const spread = 0.03 + 0.07 * power;
  const speed = launchSpeed(power) * drawCryptoRange(1 - spread, 1 + spread * 0.5) * Math.max(0.8, 1 - attempt * 0.03);
  const elevation = launchElevation(power) + drawCryptoRange(-0.04, 0.04);
  const linVel = dir.clone().multiplyScalar(speed * Math.cos(elevation));
  linVel.y = speed * Math.sin(elevation) + (pos.y - releasePos.y - 0.42) * 0.6;
  linVel.addScaledVector(dir, offsetAlong * (0.5 + power));
  linVel.addScaledVector(side, offsetSide * 0.6 + drawCryptoRange(-0.3, 0.3) * (1 + 2 * power));

  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const SLING_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1200, // 10 s: draw and snap (~1 s), a long flight (~1.2 s), rolling and settling
  buildColliders: buildSlingColliders,
  entryKinematics: slingEntryKinematics,

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, 1.0);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    const r = Math.hypot(x, z);
    if (r > L.yardRadius - 0.8) return 'leather';
    if (r < L.stemRadius + 0.8 || (r < L.stoneRadius + 0.6 && y < L.stoneH + 0.6)) return 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot, sandHeightAt(Math.hypot(pos.x, pos.z))) && isOnSand(pos.x, pos.z, 0.15);
  },
};
