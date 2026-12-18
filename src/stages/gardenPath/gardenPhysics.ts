import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, ball, box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import {
  BASKET_CZ,
  BASKET_HALF_Z,
  CREEK_STONES,
  GARDEN_HOP_SEC,
  GARDEN_LANES,
  GARDEN_LANE_STEP,
  GARDEN_LAYOUT as L,
  GARDEN_SLOPE_RAD,
  GARDEN_STAGGER_SEC,
  creekX,
  isInsideBasket,
  slopeY,
} from './layout';

/** Wet grass and creek pebbles: low grip, so a die always slides and tumbles on down the slope. */
const CREEK_BED: ColliderOpts = { friction: 0.1, restitution: 0.24, slick: true };
const BANK: ColliderOpts = { friction: 0.1, restitution: 0.32, slick: true };
/** The basket's hay mat stops the dice softly; its wicker sides give a little. */
const HAY: ColliderOpts = { friction: 0.2, restitution: 0.25, slick: true };
const WICKER: ColliderOpts = { friction: 0.12, restitution: 0.3, slick: true };

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const rot = new THREE.Quaternion();

/** Bank segments are this long along z. */
const BANK_STEP = 0.5;
/** Invisible bank walls reach this high above the bed (the stone banks seen are lower). */
const BANK_HEIGHT = 3.0;

/** A bank's line at `z`: the creek's centreline plus `side` × its half-width. */
export function bankX(z: number, side: number): number {
  return creekX(z) + side * L.creekHalfX;
}

/** A box `thick` deep lying along the slope's plane from `z0` to `z1`, `lift` above it. */
function slopeSlab(world: RAPIER.World, z0: number, z1: number, halfX: number, thick: number, lift: number, opts: ColliderOpts): void {
  const y0 = slopeY(z0);
  const y1 = slopeY(z1);
  const halfLen = Math.hypot(z1 - z0, y1 - y0) * 0.5;
  const c = Math.cos(GARDEN_SLOPE_RAD);
  const s = Math.sin(GARDEN_SLOPE_RAD);
  const off = lift - thick * 0.5;
  rot.setFromAxisAngle(X_AXIS, GARDEN_SLOPE_RAD);
  box(world, halfX, thick * 0.5, halfLen, 0, (y0 + y1) * 0.5 + off * c, (z0 + z1) * 0.5 + off * s, { ...opts, rotation: rot });
}

function buildGardenColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  // The slope, one plane from behind the creek's head to the ledge at its mouth (no seams)
  slopeSlab(world, L.zTop - 0.6, L.zMouth, L.lawnHalfX, 0.8, 0, CREEK_BED);
  // An invisible lid over the creek, parallel to the slope: no die is thrown out over the banks
  slopeSlab(world, L.zTop + 0.2, L.zMouth, L.lawnHalfX, 0.6, BANK_HEIGHT + 0.8, { friction: 0.1, restitution: 0.2, slick: true });

  // The winding banks: short vertical walls whose inner faces follow each bank line
  const half = 0.15;
  for (const side of [-1, 1]) {
    for (let z0 = L.zTop - 0.2; z0 < L.zMouth - 0.01; z0 += BANK_STEP) {
      const z1 = Math.min(L.zMouth, z0 + BANK_STEP);
      const x0 = bankX(z0, side);
      const x1 = bankX(z1, side);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      rot.setFromAxisAngle(Y_AXIS, yaw);
      // Push the wall outwards so its inner face lies on the bank line
      const nx = Math.cos(yaw) * side * half;
      const nz = -Math.sin(yaw) * side * half;
      const midY = (slopeY(z0) + slopeY(z1)) * 0.5;
      box(world, half, BANK_HEIGHT * 0.5 + 0.3, len * 0.5 + 0.04, (x0 + x1) * 0.5 + nx, midY + BANK_HEIGHT * 0.5 - 0.3, (z0 + z1) * 0.5 + nz, { ...BANK, rotation: rot });
    }
  }
  // The creek's head: a stone back wall
  box(world, L.creekHalfX + 0.6, 2.0, 0.2, creekX(L.zTop), L.topY + 1.4, L.zTop - 0.25, BANK);
  // Mossy stones in the bed
  for (const s of CREEK_STONES) {
    ball(world, s.r, creekX(s.z) + s.dx, slopeY(s.z) + s.rise - s.r, s.z, { friction: 0.1, restitution: 0.3, slick: true });
  }

  // The harvest basket on the ground below the ledge: the ledge's stone wall is its back
  box(world, L.basketHalfX + 1, 0.5, BASKET_HALF_Z + 1, 0, -0.5, BASKET_CZ + 0.5, HAY);
  const wallH = 3.0;
  box(world, L.basketHalfX + 0.4, L.mouthY * 0.5, 0.2, 0, L.mouthY * 0.5, L.zMouth - 0.2, WICKER);
  for (const side of [-1, 1]) {
    box(world, 0.2, wallH, BASKET_HALF_Z + 0.4, side * (L.basketHalfX + 0.2), wallH - 0.3, BASKET_CZ, WICKER);
    // Behind the banks' ends, never poking into the creek where the banks curve in
    const inner = L.creekHalfX + 0.45;
    const backHalf = (L.basketHalfX + 0.4 - inner) * 0.5;
    box(world, backHalf, wallH, 0.2, side * (inner + backHalf), wallH, L.zMouth - 0.2, WICKER);
  }
  box(world, L.basketHalfX + 0.4, wallH, 0.2, 0, wallH - 0.3, L.basketFrontZ + 0.2, WICKER);
  box(world, L.basketHalfX + 0.4, 0.3, BASKET_HALF_Z + 0.4, 0, 5.2, BASKET_CZ, { friction: 0.2, restitution: 0.2 });

  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Every die is dropped into the creek's head (it hops there from the seed tray, or tumbles out of
 * the watering can's spout), with a crypto-jittered start, a nudge downhill, the standard random
 * spin and a short stagger, so the dice follow each other down the creek.
 */
function gardenEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const lane = (indexInBatch % GARDEN_LANES) - (GARDEN_LANES - 1) * 0.5;
  const pos = new THREE.Vector3(
    creekX(L.zTop + 0.9) + lane * GARDEN_LANE_STEP + drawCryptoRange(-0.25, 0.25),
    L.topY + drawCryptoRange(1.0, 1.6),
    L.zTop + drawCryptoRange(0.8, 1.3)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(-0.5, 0.5), drawCryptoRange(-1.2, 0.4), drawCryptoRange(2.0, 3.4) + attempt * 0.1);
  if (spec.preferredVelocity) {
    // A pour from the can carries its swing a little
    linVel.x += THREE.MathUtils.clamp(spec.preferredVelocity.x * 0.08, -0.6, 0.6);
    linVel.z += THREE.MathUtils.clamp(spec.preferredVelocity.z * 0.08, -0.4, 1.2);
  }
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: GARDEN_HOP_SEC + indexInBatch * GARDEN_STAGGER_SEC };
}

export const GARDEN_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1800, // 15 s: 30 dice go in over 3 s, run down the creek (~3 s) and settle in the basket
  buildColliders: buildGardenColliders,
  entryKinematics: gardenEntryKinematics,

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, L.topY + 0.8);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (z < L.zMouth) return y > slopeY(z) + 0.6 ? 'stone' : 'soft';
    if (!isInsideBasket(x, z, 0.7)) return 'soft';
    return y < 0.78 ? 'soft' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideBasket(pos.x, pos.z);
  },
};
