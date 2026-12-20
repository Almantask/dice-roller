import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, box, isFlatRest, randomEntrySpin, tiltedSlab } from '../shared/physicsKit';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import {
  BASKET_CZ,
  BASKET_HALF_Z,
  BEND_OUTER_R,
  COURSE_HALF_X,
  GARDEN_HOP_SEC,
  GARDEN_LANES,
  GARDEN_LANE_STEP,
  GARDEN_LAYOUT as L,
  GARDEN_STAGGER_SEC,
  HEAD_Y,
  LAST_BANK_Z,
  LEDGE_FRONT_Z,
  NOSE_R,
  WEIR_X0,
  WEIR_X1,
  TERRACES,
  bedY,
  bendCX,
  flowAt,
  isInsideBasket,
  lipZ,
  rowZ,
  terraceAt,
  terraceDir,
} from './layout';

/** Wet stones and pebbles: low grip, so the current slides and tumbles a die along. */
const CREEK_BED: ColliderOpts = { friction: 0.1, restitution: 0.24, slick: true };
const BANK: ColliderOpts = { friction: 0.1, restitution: 0.3, slick: true };
/** The basket's hay mat stops the dice softly without catching them cocked against each other. */
const HAY: ColliderOpts = { friction: 0.18, restitution: 0.22, slick: true };
const WICKER: ColliderOpts = { friction: 0.12, restitution: 0.3, slick: true };

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const rot = new THREE.Quaternion();

/** Invisible bank walls reach this high above the upper bed (the stone banks seen are lower). */
const WALL_ABOVE = 4.2;
/** The current only takes hold of a die this close above the bed (in the water). */
const WATER_REACH = 1.15;
/** Half thickness of the bank walls. */
const WALL_HALF = 0.2;
/** Lowest bed anywhere, minus a margin: every wall reaches down to here. */
const FLOOR_Y = L.mouthY - 1.0;

/** A vertical wall box between y0 and y1 whose inner face runs from (x0, z0) to (x1, z1), `side` the outward normal's sign. */
function wallSeg(world: RAPIER.World, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, outX: number, outZ: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  rot.setFromAxisAngle(Y_AXIS, yaw);
  box(world, WALL_HALF, (y1 - y0) * 0.5, len * 0.5 + 0.05, (x0 + x1) * 0.5 + outX * WALL_HALF, (y0 + y1) * 0.5, (z0 + z1) * 0.5 + outZ * WALL_HALF, {
    ...BANK,
    rotation: rot,
  });
}

/** An axis-aligned solid block (x0..x1, y0..y1, z0..z1). */
function block(world: RAPIER.World, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, opts: ColliderOpts = BANK): void {
  box(world, (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, opts);
}

/** Highest bed of terrace `k` over the course. */
function bedTop(k: number): number {
  return Math.max(bedY(k, -COURSE_HALF_X), bedY(k, COURSE_HALF_X));
}

function buildGardenColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const halfW = L.streamW * 0.5;
  const farX = COURSE_HALF_X + 1.5;
  for (let k = 0; k < TERRACES; k++) {
    // The terrace's bed: one tilted plane from the waterfall above it to the one below it
    const z0 = k === 0 ? rowZ(0) - halfW - 1.0 : lipZ(k - 1);
    const z1 = k === TERRACES - 1 ? LEDGE_FRONT_Z : lipZ(k);
    const thick = 3.0;
    tiltedSlab(world, 0, bedY(k, 0), (z0 + z1) * 0.5, -L.bedSlope * terraceDir(k), 0, farX, (z1 - z0) * 0.5, CREEK_BED, thick);
  }

  // Behind the spring: the hilltop's bank, and the spring's end wall
  const top0 = bedTop(0) + WALL_ABOVE;
  block(world, -farX, farX, FLOOR_Y, top0, rowZ(0) - halfW - 1.2, rowZ(0) - halfW);
  block(world, -farX, L.headEndX, FLOOR_Y, top0, rowZ(0) - halfW - 0.1, rowZ(0) + halfW + 0.1);

  for (let k = 0; k < TERRACES - 1; k++) {
    const dir = terraceDir(k);
    const cx = bendCX(k);
    const cz = lipZ(k);
    const top = bedTop(k) + WALL_ABOVE;
    // The strip of garden between terrace k's stream and the next one's, ending in a rounded nose
    const sx0 = dir > 0 ? -farX : cx;
    const sx1 = dir > 0 ? cx : farX;
    block(world, sx0, sx1, FLOOR_Y, top, cz - NOSE_R, cz + NOSE_R);
    world.createCollider(
      RAPIER.ColliderDesc.cylinder((top - FLOOR_Y) * 0.5, NOSE_R)
        .setTranslation(cx, (top + FLOOR_Y) * 0.5, cz)
        .setFriction(BANK.friction!)
        .setRestitution(BANK.restitution!)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    );
    // The bend's outer bank: a half circle round the nose
    const segs = 14;
    for (let s = 0; s < segs; s++) {
      const a0 = -Math.PI / 2 + (Math.PI * s) / segs;
      const a1 = -Math.PI / 2 + (Math.PI * (s + 1)) / segs;
      const am = (a0 + a1) * 0.5;
      const x0 = cx + dir * Math.cos(a0) * BEND_OUTER_R;
      const x1 = cx + dir * Math.cos(a1) * BEND_OUTER_R;
      const z0 = cz + Math.sin(a0) * BEND_OUTER_R;
      const z1 = cz + Math.sin(a1) * BEND_OUTER_R;
      wallSeg(world, x0, z0, x1, z1, FLOOR_Y, top, dir * Math.cos(am), Math.sin(am));
    }
    // Fill behind the outer bank out to the lawn's edge, so nothing can get round it
    const ox0 = dir > 0 ? cx + BEND_OUTER_R + 2 * WALL_HALF : -farX - 1;
    const ox1 = dir > 0 ? farX + 1 : cx - BEND_OUTER_R - 2 * WALL_HALF;
    block(world, ox0, ox1, FLOOR_Y, top, cz - BEND_OUTER_R, cz + BEND_OUTER_R);
  }

  // The last terrace: the ledge in front of it, open along the weir, and the weir's end wall
  const k4 = TERRACES - 1;
  const top4 = bedTop(k4) + WALL_ABOVE;
  block(world, -farX, WEIR_X0, -0.5, top4, LAST_BANK_Z, LEDGE_FRONT_Z);
  block(world, WEIR_X1, farX, -0.5, top4, rowZ(k4) - halfW, LEDGE_FRONT_Z);

  // The harvest basket on the ground below the ledge: the ledge's face is its back
  box(world, L.basketHalfX + 1, 0.5, BASKET_HALF_Z + 1, 0, -0.5, BASKET_CZ, HAY);
  const wallH = 5.0;
  for (const side of [-1, 1]) {
    box(world, 0.2, wallH, BASKET_HALF_Z + 0.6, side * (L.basketHalfX + 0.2), wallH - 0.3, BASKET_CZ, WICKER);
  }
  box(world, L.basketHalfX + 0.4, wallH, 0.2, 0, wallH - 0.3, L.basketFrontZ + 0.2, WICKER);
  box(world, L.basketHalfX + 0.4, 0.3, BASKET_HALF_Z + 0.4, 0, 9.5, BASKET_CZ, { friction: 0.2, restitution: 0.2 });

  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Every die is dropped into the spring at the stream's head (it hops there from the seed tray, or
 * tumbles out of the watering can's spout), with a crypto-jittered start, a nudge downstream, the
 * standard random spin and a short stagger, so the dice follow each other down the stream.
 */
function gardenEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const lane = (indexInBatch % GARDEN_LANES) - (GARDEN_LANES - 1) * 0.5;
  const pos = new THREE.Vector3(
    L.headX + 0.35 + lane * GARDEN_LANE_STEP + drawCryptoRange(-0.15, 0.15),
    HEAD_Y + drawCryptoRange(1.0, 1.5),
    rowZ(0) + drawCryptoRange(-0.35, 0.35)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(2.0, 3.4) + attempt * 0.1, drawCryptoRange(-1.2, 0.4), drawCryptoRange(-0.5, 0.5));
  if (spec.preferredVelocity) {
    // A pour from the can carries its swing a little
    linVel.x += THREE.MathUtils.clamp(spec.preferredVelocity.x * 0.08, -0.4, 1.2);
    linVel.z += THREE.MathUtils.clamp(spec.preferredVelocity.z * 0.08, -0.6, 0.6);
  }
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: GARDEN_HOP_SEC + indexInBatch * GARDEN_STAGGER_SEC };
}

const flow = { dx: 0, dz: 0, k: 0, speed: 1, grip: 1 };

export const GARDEN_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1560, // 13 s: 30 dice go in over 1.7 s, ride the stream down five terraces (~4 s) and settle
  buildColliders: buildGardenColliders,
  entryKinematics: gardenEntryKinematics,

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, HEAD_Y + 0.8);
  },

  /** The stream's current: carries dice along the five terraces, and fans them cleanly across the basket. */
  accelerationAt(pos, vel, tSec, out, dieIndex) {
    if (!flowAt(pos.x, pos.z, flow)) {
      // Inside the basket: fill from the front back toward the weir (like a gentle pool eddy),
      // fanning dice across left/middle/right as they drop off the waterfall, then leaving them to settle
      if (pos.z >= LEDGE_FRONT_Z && pos.z < L.basketFrontZ && pos.y < 1.5 && tSec < 6.4) {
        const fromLedge = pos.z - LEDGE_FRONT_Z;
        const u = THREE.MathUtils.clamp((tSec - 3.0) / 2.6, 0, 1);
        const mark = THREE.MathUtils.lerp(L.basketFrontZ - 1.3, LEDGE_FRONT_Z + 1.3, u);
        let az = 0;
        if (pos.z < mark) {
          az = 6.5 * THREE.MathUtils.clamp((mark - pos.z) / 1.3, 0.3, 1) * THREE.MathUtils.clamp((2.8 - vel.z) / 2.8, 0, 1);
        } else if (vel.z > 0) {
          az = -Math.min(8, 3.8 * vel.z);
        }
        // Keep dice off the wicker side walls, and fan them across the full width while near the waterfall
        let ax = 0;
        const edge = Math.abs(pos.x) - (L.basketHalfX - 1.1);
        if (edge > 0) {
          ax = -Math.sign(pos.x) * Math.min(6, 6 * edge);
        } else if (fromLedge < 2.2 && dieIndex !== undefined) {
          const laneX = ((dieIndex % 6) - 2.5) * 1.95;
          const dx = laneX - pos.x;
          ax = THREE.MathUtils.clamp(dx * 2.5 - vel.x * 1.2, -9, 9) * (1 - fromLedge / 2.4);
        }
        if (ax === 0 && az === 0) return false;
        out.set(ax, 0, az);
        return true;
      }
      return false;
    }
    if (pos.y > bedY(flow.k, pos.x) + WATER_REACH) return false;
    const v = L.currentSpeed * flow.speed;
    const g = L.currentGrip * flow.grip;
    out.set(g * (flow.dx * v - vel.x), 0, g * (flow.dz * v - vel.z));
    return true;
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    const k = terraceAt(z);
    if (k >= 0) return y > bedY(k, x) + 0.7 ? 'stone' : 'soft';
    if (!isInsideBasket(x, z, 0.7)) return 'soft';
    return y < 0.78 ? 'soft' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideBasket(pos.x, pos.z);
  },
};
