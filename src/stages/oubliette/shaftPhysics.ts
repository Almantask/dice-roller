import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { pendulumBody } from '../dungeonKit/pendulum';
import { box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, StageKinematicScript, StagePhysics } from '../stageTypes';
import {
  OUB_HOP_SEC,
  OUB_LAYOUT as L,
  OUB_PENDULUMS,
  OUB_STAGGER_SEC,
  OUB_SWING,
  OUB_SWING_END,
  OUB_YARD_CENTER_Z,
  OUB_YARD_HALF_D,
  grateLength,
  grateTransform,
  isInsideYard,
} from './layout';

const HALF_T = L.wallT * 0.5;
const STONE = { friction: 0.3, restitution: 0.38 };
/** Wet iron grates: dice skid down them instead of stopping. */
const GRATE = { friction: 0.08, restitution: 0.36, slick: true };
/** Flagstones worn smooth: dice spread out instead of piling up at the gate. */
const FLAGSTONE = { friction: 0.22, restitution: 0.34, slick: true };

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const rot = new THREE.Quaternion();

/** Hopper area dice are dropped over: inside the shaft footprint with room for a die. */
const ENTRY_HALF_X = L.shaftHalfW - 0.75;
const ENTRY_Z_MIN = L.shaftZBack + 0.7;
const ENTRY_Z_MAX = L.shaftZFront - 0.7;
const ENTRY_Y_MIN = L.shaftTopY + 0.35;
const ENTRY_Y_MAX = L.hopperTopY + 1.2;
const ENTRY_DRAW_Y_MIN = L.hopperTopY - 0.2;
const ENTRY_DRAW_Y_MAX = L.hopperTopY + 1.0;

/**
 * The shaft from the hopper down to the gate: walls, hopper funnel, lid, solid front (stone above
 * the bars, one cuboid for the bars), the two grates and the exit chute. All convex cuboids.
 */
export function buildShaftColliders(world: RAPIER.World): void {
  const W = L.shaftHalfW;
  const cz = L.shaftCenterZ;
  const top = L.hopperTopY;
  const outerHalfZ = L.shaftHalfD + L.wallT;

  for (const side of [-1, 1]) {
    box(world, HALF_T, top * 0.5, outerHalfZ, side * (W + HALF_T), top * 0.5, cz, STONE);
  }
  box(world, W + L.wallT, top * 0.5, HALF_T, 0, top * 0.5, L.shaftZBack - HALF_T, STONE);
  const frontH = L.shaftTopY - L.gateTopY;
  box(world, W + L.wallT, frontH * 0.5, HALF_T, 0, L.gateTopY + frontH * 0.5, L.shaftZFront + HALF_T, STONE);

  // Hopper: four stone slabs flaring out above the shaft
  const hopperH = top - L.shaftTopY + 0.2;
  const flare = Math.atan2(L.hopperFlare, hopperH);
  const slabHalfH = Math.hypot(hopperH, L.hopperFlare) * 0.5;
  const midY = L.shaftTopY - 0.1 + hopperH * 0.5;
  for (const side of [-1, 1]) {
    rot.setFromAxisAngle(Z_AXIS, -side * flare);
    box(world, HALF_T, slabHalfH, outerHalfZ + L.hopperFlare, side * (W + HALF_T + L.hopperFlare * 0.5), midY, cz, { ...STONE, rotation: rot });
    rot.setFromAxisAngle(X_AXIS, side * flare);
    const zWall = side < 0 ? L.shaftZBack - HALF_T : L.shaftZFront + HALF_T;
    box(world, W + L.wallT + L.hopperFlare, slabHalfH, HALF_T, 0, midY, zWall + side * L.hopperFlare * 0.5, { ...STONE, rotation: rot });
  }
  box(world, W + 2.5, 0.3, outerHalfZ + 2.5, 0, top + 2.4, cz, { friction: 0.2, restitution: 0.2 });

  const halfLen = grateLength() * 0.5;
  for (const g of L.grates) {
    const t = grateTransform(g);
    rot.setFromAxisAngle(Z_AXIS, t.rotZ);
    box(world, halfLen, L.grateThick * 0.5, L.shaftHalfD, t.x, t.y, cz, { ...GRATE, rotation: rot });
  }

  // Exit chute from the back of the shaft out through the gate, then an apron onto the flagstones
  const rampRun = L.rampFrontZ - L.shaftZBack;
  const rampAngle = Math.atan2(L.rampBackY - L.rampFrontY, rampRun);
  rot.setFromAxisAngle(X_AXIS, rampAngle);
  box(
    world,
    W,
    0.25,
    Math.hypot(rampRun, L.rampBackY - L.rampFrontY) * 0.5,
    0,
    (L.rampBackY + L.rampFrontY) * 0.5 - 0.25 / Math.cos(rampAngle),
    L.shaftZBack + rampRun * 0.5,
    { friction: 0.05, restitution: 0.3, slick: true, rotation: rot }
  );
  const apronRun = L.apronFrontZ - L.rampFrontZ;
  const apronAngle = Math.atan2(L.rampFrontY, apronRun);
  rot.setFromAxisAngle(X_AXIS, apronAngle);
  box(
    world,
    W,
    0.25,
    Math.hypot(apronRun, L.rampFrontY) * 0.5 + 0.02,
    0,
    L.rampFrontY * 0.5 - 0.25 / Math.cos(apronAngle),
    L.rampFrontZ + apronRun * 0.5,
    { friction: 0.05, restitution: 0.3, slick: true, rotation: rot }
  );
}

/** The flagstone yard in front of the shaft: floor (top at y = 0), tall invisible walls and a lid. */
function buildYardColliders(world: RAPIER.World): void {
  const W = L.shaftHalfW;
  const zMid = OUB_YARD_CENTER_Z;
  box(world, L.yardHalfW + 1, 0.5, OUB_YARD_HALF_D + 3, 0, -0.5, zMid - 2.5, FLAGSTONE);
  const wallHalfH = 3.2;
  const wt = L.yardWallT * 0.5;
  for (const side of [-1, 1]) {
    box(world, wt, wallHalfH, OUB_YARD_HALF_D + L.yardWallT, side * (L.yardHalfW + wt), wallHalfH - 0.2, zMid, STONE);
  }
  box(world, L.yardHalfW + L.yardWallT, wallHalfH, wt, 0, wallHalfH - 0.2, L.yardZFront + wt, STONE);
  const backHalfW = (L.yardHalfW - W - L.wallT) * 0.5;
  for (const side of [-1, 1]) {
    box(world, backHalfW + wt, wallHalfH, wt, side * (W + L.wallT + backHalfW), wallHalfH - 0.2, L.yardZBack - wt, STONE);
  }
  box(world, L.yardHalfW + L.yardWallT, 0.3, OUB_YARD_HALF_D, 0, 6.2, zMid, { friction: 0.2, restitution: 0.2 });
}

/**
 * Every die is dropped through the trapdoor: crypto-jittered position over the hopper, a small
 * random lateral velocity, the standard random-axis spin, and a staggered entry time.
 */
function shaftEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const lateral = 1 + attempt * 0.12;
  const pos = new THREE.Vector3(
    drawCryptoRange(-ENTRY_HALF_X, ENTRY_HALF_X),
    drawCryptoRange(ENTRY_DRAW_Y_MIN, ENTRY_DRAW_Y_MAX),
    drawCryptoRange(ENTRY_Z_MIN, ENTRY_Z_MAX)
  );
  // Thrown in hard, but slow enough that every symmetry blend ends behind the solid stone
  const linVel = new THREE.Vector3(drawCryptoRange(-1.1, 1.1) * lateral, drawCryptoRange(-6.0, -3.4), drawCryptoRange(-0.6, 0.6) * lateral);
  if (spec.preferredVelocity) {
    linVel.x += THREE.MathUtils.clamp(spec.preferredVelocity.x * 0.05, -0.5, 0.5);
    linVel.z += THREE.MathUtils.clamp(spec.preferredVelocity.z * 0.05, -0.3, 0.3);
  }
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: OUB_HOP_SEC + indexInBatch * OUB_STAGGER_SEC };
}

export const OUB_SCRIPT: StageKinematicScript = {
  bodies: OUB_PENDULUMS.map((p) => pendulumBody(p, OUB_SWING)),
  durationSec: OUB_SWING_END,
};

function isNearGrate(x: number, y: number): boolean {
  for (const g of L.grates) {
    const reach = g.side * x;
    if (reach < L.shaftHalfW - L.grateRun - 0.4) continue;
    const surfaceY = g.highY - Math.tan(L.grateSlopeRad) * (L.shaftHalfW - reach);
    if (Math.abs(y - surfaceY) < 0.85) return true;
  }
  return false;
}

export function classifyShaftSurface(x: number, y: number): CollisionImpactEvent['surface'] {
  if (isNearGrate(x, y)) return 'iron';
  for (const p of OUB_PENDULUMS) {
    if (Math.abs(y - (p.pivot.y - p.length)) < 1.0 && Math.abs(x) < 2.2) return 'iron';
  }
  return 'stone';
}

export const OUB_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1920, // 16 s: a 30-die cascade (~7.7 s) + descent + settling in the yard
  buildColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]) {
    buildShaftColliders(world);
    buildYardColliders(world);
    buildLockedObstacleColliders(world, obstacles);
  },
  entryKinematics: shaftEntryKinematics,
  kinematicScript: OUB_SCRIPT,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, -ENTRY_HALF_X, ENTRY_HALF_X);
    pos.y = THREE.MathUtils.clamp(pos.y, ENTRY_Y_MIN, ENTRY_Y_MAX);
    pos.z = THREE.MathUtils.clamp(pos.z, ENTRY_Z_MIN, ENTRY_Z_MAX);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (!isInsideYard(x, z) || y > L.gateTopY + 0.4) return classifyShaftSurface(x, y);
    return y < 0.78 || isInsideYard(x, z, 0.8) === false ? 'stone' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideYard(pos.x, pos.z);
  },
};
