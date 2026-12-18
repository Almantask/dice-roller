import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { pendulumBody } from '../dungeonKit/pendulum';
import { ball, box, isFlatRest, randomEntrySpin, tiltedSlab, type ColliderOpts } from '../shared/physicsKit';
import type { EntryKinematics, StageKinematicScript, StagePhysics } from '../stageTypes';
import {
  CHUTE2_CEILING,
  CRAWL_CZ,
  CRAWL_HALF_D,
  CRAWL_HOP_SEC,
  CRAWL_LAYOUT as L,
  CRAWL_RAM,
  CRAWL_ROOM_CX,
  CRAWL_ROOM_HALF_W,
  CRAWL_SCRIPT_END,
  CRAWL_STAGGER_SEC,
  CRAWL_SWING,
  PIT_CX,
  PIT_HALF_W,
  RUBBLE,
  YARD_CX,
  YARD_HALF_W,
  pitFloorYAt,
  PIT_SIDE_SLOPE,
  TREASURE_CZ,
  TREASURE_HALF_D,
  isInsideTreasureRoom,
  slabYAt,
} from './layout';

const STONE: ColliderOpts = { friction: 0.3, restitution: 0.38 };
/** Floors the dice travel along are worn slick: they slide and tumble on, never stop. */
const SLICK: ColliderOpts = { friction: 0.06, restitution: 0.32, slick: true };
/** Worn flagstones: the dice slide on and spread out instead of piling up at the gate. */
const TREASURE_FLOOR: ColliderOpts = { friction: 0.12, restitution: 0.36, slick: true };
/** The rubble ramp has some grip, so the dice tumble down it instead of shooting off the end. */
const RAMP: ColliderOpts = { friction: 0.14, restitution: 0.3, slick: true };
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const rot = new THREE.Quaternion();

/**
 * A slab whose top surface runs from (x1, y1) to (x2, y2), spanning z in [z0, z1]. `under` puts
 * the slab's thickness above the line instead (a ceiling).
 */
export function slab(
  world: RAPIER.World,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z0: number,
  z1: number,
  opts: ColliderOpts,
  under = false
): void {
  // Always run left to right, so "above the line" is the slab's up side
  if (x2 < x1) [x1, y1, x2, y2] = [x2, y2, x1, y1];
  const len = Math.hypot(x2 - x1, y2 - y1);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const t = L.slabThick * 0.5;
  // Offset from the surface line to the slab's centre, along the slab's normal
  const nx = -Math.sin(angle) * (under ? -t : t);
  const ny = Math.cos(angle) * (under ? -t : t);
  rot.setFromAxisAngle(Z_AXIS, angle);
  box(world, len * 0.5 + 0.05, t, (z1 - z0) * 0.5, (x1 + x2) * 0.5 - nx, (y1 + y2) * 0.5 - ny, (z0 + z1) * 0.5, { ...opts, rotation: rot });
}

const ENTRY_HALF_X = CRAWL_ROOM_HALF_W - 0.75;
const ENTRY_Z_MIN = L.zBack + 0.7;
const ENTRY_Z_MAX = L.zFront - 0.7;

function buildCrawlColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const zb = L.zBack;
  const zf = L.zFront;
  const top = L.shaftTopY;
  const wt = 0.2;
  const dungeonHalfD = CRAWL_HALF_D + wt;

  // The dungeon's outer walls: left, right and back, full height
  box(world, wt, top * 0.5, dungeonHalfD, L.leftX - wt, top * 0.5, CRAWL_CZ, STONE);
  box(world, wt, 6.5, dungeonHalfD, L.rightX + wt, 6.5, CRAWL_CZ, STONE);
  box(world, L.rightX + 0.5, top * 0.5, wt, 0, top * 0.5, zb - wt, STONE);
  // Its invisible front: everywhere but the pit's gate
  box(world, L.rightX + 0.5, (top - L.gateTopY) * 0.5, wt, 0, (top + L.gateTopY) * 0.5, zf + wt, STONE);
  box(world, (L.rightX - L.chute2LipX) * 0.5, L.gateTopY * 0.5, wt, (L.rightX + L.chute2LipX) * 0.5, L.gateTopY * 0.5, zf + wt, STONE);

  // The drop room: right wall above the door, the sloping floor, and the hopper on top
  box(world, wt, (top - L.doorTopY) * 0.5, CRAWL_HALF_D, L.roomRightX + wt, (top + L.doorTopY) * 0.5, CRAWL_CZ, STONE);
  slab(world, L.roomLeftX - 0.3, slabYAt(L.roomLeftX, L.roomFloorLeftY, L.roomRightX, L.roomFloorRightY, L.roomLeftX - 0.3), L.roomRightX, L.roomFloorRightY, zb, zf, SLICK);
  const hopperH = L.hopperTopY - top + 0.2;
  const flare = Math.atan2(L.hopperFlare, hopperH);
  const slabHalfH = Math.hypot(hopperH, L.hopperFlare) * 0.5;
  const midY = top - 0.1 + hopperH * 0.5;
  for (const side of [-1, 1]) {
    rot.setFromAxisAngle(Z_AXIS, -side * flare);
    box(world, wt, slabHalfH, CRAWL_HALF_D + wt * 2 + L.hopperFlare, CRAWL_ROOM_CX + side * (CRAWL_ROOM_HALF_W + wt + L.hopperFlare * 0.5), midY, CRAWL_CZ, { ...STONE, rotation: rot });
    rot.setFromAxisAngle(X_AXIS, side * flare);
    const zWall = side < 0 ? zb - wt : zf + wt;
    box(world, CRAWL_ROOM_HALF_W + wt * 2 + L.hopperFlare, slabHalfH, wt, CRAWL_ROOM_CX, midY, zWall + side * L.hopperFlare * 0.5, { ...STONE, rotation: rot });
  }
  box(world, CRAWL_ROOM_HALF_W + 2.5, 0.3, CRAWL_HALF_D + 2.5, CRAWL_ROOM_CX, L.hopperTopY + 2.4, CRAWL_CZ, { friction: 0.2, restitution: 0.2 });

  // Chute 1 starts a hair below the room floor's edge: a die drops onto it, never catches on a lip
  const c1x = L.roomRightX + 0.08;
  slab(world, c1x, slabYAt(L.roomRightX, L.roomFloorRightY, L.chute1EndX, L.chute1EndY, c1x) - 0.04, L.chute1EndX, L.chute1EndY, zb, zf, SLICK);
  const ceilRightY = slabYAt(L.roomRightX, L.roomFloorRightY, L.chute1EndX, L.chute1EndY, L.rightX) + L.chuteHeadroom;
  slab(world, L.roomRightX, L.roomFloorRightY + L.chuteHeadroom, L.rightX, ceilRightY, zb, zf, STONE, true);

  // Chute 2, the rubble ramp back to the left, its rock ceiling, its boulders, and solid rock under it
  slab(world, L.rightX + 0.2, L.chute2RightY, L.chute2LipX, L.chute2LipY, zb, zf, RAMP);
  const c2 = CHUTE2_CEILING;
  slab(world, c2.x1, c2.y1, c2.x2, c2.y2, zb, zf, STONE, true);
  for (const r of RUBBLE) {
    const floorY = slabYAt(L.rightX, L.chute2RightY, L.chute2LipX, L.chute2LipY, r.x);
    ball(world, r.r, r.x, floorY + r.rise - r.r, r.z, { friction: 0.1, restitution: 0.4, slick: true });
  }
  const underTop = L.chute2LipY - L.slabThick;
  box(world, (L.rightX - L.chute2LipX) * 0.5, underTop * 0.5, CRAWL_HALF_D, (L.rightX + L.chute2LipX) * 0.5, underTop * 0.5, CRAWL_CZ, STONE);

  // The pit: its floor tilts down towards the gate, and a little to the right, so the dice that
  // came down the ramp heading left fan out across the whole yard (oversized: its edges run into
  // the walls and the rock under the ramp)
  const pitDzSlope = -(L.pitFloorBackY - L.pitFloorFrontY) / (zf - zb);
  tiltedSlab(world, PIT_CX, pitFloorYAt(PIT_CX, CRAWL_CZ), CRAWL_CZ, PIT_SIDE_SLOPE, pitDzSlope, PIT_HALF_W + 0.1, CRAWL_HALF_D + 0.05, SLICK);
  box(world, PIT_HALF_W, 0.3, CRAWL_HALF_D, PIT_CX, L.pitCeilY + 0.3, CRAWL_CZ, STONE);
  // Its left wall is iron-bound and springy: the dice that come off the ramp heading left bounce
  // back across the pit instead of all spilling out of the gate's left end
  box(world, 0.05, (L.pitCeilY - 0.4) * 0.5, CRAWL_HALF_D, L.leftX + 0.05, (L.pitCeilY + 0.4) * 0.5, CRAWL_CZ, { friction: 0.05, restitution: 0.8, slick: true, bouncy: true });
  // ... and an apron from the gate down onto the yard, across the yard's whole width (no side
  // edges for a die to lean on), with the same sideways tilt so it meets the pit's floor seamlessly
  // (it starts a hair in front of the gate: the pit's floor overhangs it, so there is no lip)
  const apronRun = L.apronFrontZ - zf;
  const apronDz = -L.pitFloorFrontY / apronRun;
  const a0 = zf + 0.02;
  const a1 = L.apronFrontZ + 0.3;
  const apronMidZ = (a0 + a1) * 0.5;
  tiltedSlab(world, YARD_CX, pitFloorYAt(YARD_CX, zf) + apronDz * (apronMidZ - zf), apronMidZ, PIT_SIDE_SLOPE, apronDz, YARD_HALF_W + 0.5, (a1 - a0) * 0.5, SLICK);

  // The treasure yard: slick flagstones (the dice spread out), walls and a lid
  box(world, YARD_HALF_W + 1, 0.5, TREASURE_HALF_D + 1, YARD_CX, -0.5, TREASURE_CZ, TREASURE_FLOOR);
  const yardWallH = 3.4;
  const yardWall: ColliderOpts = { friction: 0.1, restitution: 0.45, slick: true };
  box(world, wt, yardWallH, TREASURE_HALF_D + wt, L.yardLeftX - wt, yardWallH - 0.2, TREASURE_CZ, yardWall);
  box(world, wt, yardWallH, TREASURE_HALF_D + wt, L.rightX + wt, yardWallH - 0.2, TREASURE_CZ, yardWall);
  box(world, YARD_HALF_W + 0.5, yardWallH, wt, YARD_CX, yardWallH - 0.2, L.roomFrontZ + wt, yardWall);
  // The yard's back beside the dungeon's left wall
  box(world, (L.leftX - L.yardLeftX) * 0.5 + wt, yardWallH, wt, (L.leftX + L.yardLeftX) * 0.5, yardWallH - 0.2, zf - wt, yardWall);
  box(world, YARD_HALF_W + 0.5, 0.3, TREASURE_HALF_D, YARD_CX, L.treasureLidY + 0.3, TREASURE_CZ, STONE);


  buildLockedObstacleColliders(world, obstacles);
}

/** Dropped through the hopper into the top room, exactly like the oubliette. */
function crawlEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const lateral = 1 + attempt * 0.12;
  const pos = new THREE.Vector3(
    CRAWL_ROOM_CX + drawCryptoRange(-ENTRY_HALF_X, ENTRY_HALF_X),
    drawCryptoRange(L.hopperTopY - 0.2, L.hopperTopY + 1.0),
    drawCryptoRange(ENTRY_Z_MIN, ENTRY_Z_MAX)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(-1.1, 1.1) * lateral, drawCryptoRange(-6.0, -3.4), drawCryptoRange(-0.6, 0.6) * lateral);
  if (spec.preferredVelocity) {
    linVel.x += THREE.MathUtils.clamp(spec.preferredVelocity.x * 0.05, -0.5, 0.5);
    linVel.z += THREE.MathUtils.clamp(spec.preferredVelocity.z * 0.05, -0.3, 0.3);
  }
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: CRAWL_HOP_SEC + indexInBatch * CRAWL_STAGGER_SEC };
}

export const CRAWL_SCRIPT: StageKinematicScript = {
  bodies: [pendulumBody(CRAWL_RAM, CRAWL_SWING)],
  durationSec: CRAWL_SCRIPT_END,
};

export const CRAWL_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 2400, // 20 s: a 30-die cascade (~7.7 s), the crawl down (~5 s) and settling
  buildColliders: buildCrawlColliders,
  entryKinematics: crawlEntryKinematics,
  kinematicScript: CRAWL_SCRIPT,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, CRAWL_ROOM_CX - ENTRY_HALF_X, CRAWL_ROOM_CX + ENTRY_HALF_X);
    pos.y = THREE.MathUtils.clamp(pos.y, L.shaftTopY + 0.35, L.hopperTopY + 1.2);
    pos.z = THREE.MathUtils.clamp(pos.z, ENTRY_Z_MIN, ENTRY_Z_MAX);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (z < L.zFront || y > L.treasureLidY) {
      const ram = CRAWL_RAM.pivot.y - CRAWL_RAM.length;
      if (Math.abs(y - ram) < 1.0 && Math.abs(x - CRAWL_ROOM_CX) < 2.2) return 'iron';
      return 'stone';
    }
    return y < 0.78 || !isInsideTreasureRoom(x, z, 0.8) ? 'stone' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isInsideTreasureRoom(pos.x, pos.z);
  },
};
