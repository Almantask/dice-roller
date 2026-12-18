import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, ball, box, isFlatRest, ramp, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  MAP_CZ,
  MAP_HALF_Z,
  PULL_FADE_END,
  PULL_FADE_START,
  ROCKS,
  SKY_BODIES,
  SLED_REST,
  STAR_LAYOUT as L,
  bodyCenterY,
  isOnPad,
  shotDirInto,
  shotReleaseSec,
} from './layout';

export const DEFAULT_SHOT: LaunchShot = { power: 0.55, windUpSec: 0.45, aimRad: 0 };

/** Lacquered star map: slick, so the dice skim far and the sky bodies have time to bend them. */
const MAP: ColliderOpts = { friction: 0.08, restitution: 0.3, slick: true };
/** The landing pad's velvet: grips, so the dice stop on it. */
const PAD: ColliderOpts = { friction: 0.24, restitution: 0.26 };
const RAIL: ColliderOpts = { friction: 0.15, restitution: 0.4, slick: true };
/** The pad's padded far wall soaks up a hard landing. */
const CUSHION: ColliderOpts = { friction: 0.8, restitution: 0.06 };
const BRASS: ColliderOpts = { friction: 0.15, restitution: 0.5, slick: true };

function buildStarColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const hx = L.halfX;
  const t = 0.25;
  // The map, the ramp off its far edge, and the pad (reaching back under the ramp)
  box(world, hx + 0.5, 0.5, MAP_HALF_Z, 0, L.mapY - 0.5, MAP_CZ, MAP);
  // Its top tucked just under the map's edge and its foot just above the pad: the dice only ever
  // step down at the seams (a lip even a hair high at either one stops a sliding die dead)
  ramp(world, { x: 0, y: 0.02, z: L.padFrontZ }, { x: 0, y: L.mapY - 0.03, z: L.ledgeZ }, hx + 0.5, MAP, 0.6);
  const padBack = L.padBackZ - 0.5;
  box(world, hx + 0.5, 0.5, (L.ledgeZ - L.glideEndZ) * 0.5, 0, -0.5, (L.ledgeZ + L.glideEndZ) * 0.5, MAP);
  box(world, hx + 0.5, 0.5, (L.glideEndZ - padBack) * 0.5, 0, -0.5, (L.glideEndZ + padBack) * 0.5, PAD);
  // Tall invisible walls all round (the visible brass rails are low), cushioned at the pad's far end
  const wallHalfH = L.lidY * 0.5;
  const allCz = (L.padBackZ + L.mapBackZ) * 0.5;
  const allHalfZ = (L.mapBackZ - L.padBackZ) * 0.5;
  for (const side of [-1, 1]) box(world, t, wallHalfH, allHalfZ + 2 * t, side * (hx + t), wallHalfH, allCz, RAIL);
  box(world, hx + 2 * t, wallHalfH, t, 0, wallHalfH, L.mapBackZ + t, RAIL);
  box(world, hx + 2 * t, wallHalfH, t, 0, wallHalfH, L.padBackZ - t, CUSHION);
  box(world, hx + 1, 0.3, allHalfZ + 1, 0, L.lidY + 0.3, allCz, RAIL);
  // The sky bodies and the rock belt
  for (const b of SKY_BODIES) ball(world, b.r, b.x, bodyCenterY(b.r), b.z, BRASS);
  for (const r of ROCKS) ball(world, r.r, r.x, L.mapY + 0.1, r.z, { friction: 0.3, restitution: 0.45 });
  buildLockedObstacleColliders(world, obstacles);
}

/** Dice faster than this feel the sky bodies' pull; slower ones are drawn towards the pad instead. */
const FAST = 3.5;
/** The pad's drift: pulls slow dice off the map (and away from the drop's foot) towards the pad. */
const DRIFT_ACCEL = 6;
const DRIFT_MAX_SPEED = 4.5;
const MAX_PULL = 16;
/**
 * Slow dice upstream of a sky body or rock are nudged sideways round it (never back up the map,
 * which would hold them against the drift), so none rests leaning on one.
 */
const NUDGE_ACCEL = 5;

/**
 * The star table's fields, all horizontal and deterministic in position, velocity and time:
 * - sky bodies pull fast dice towards them (softened inverse square, capped), fading out by
 *   `PULL_FADE_END`, so a die can swing round one but never orbit for ever;
 * - slow dice on the map drift towards the pad, and are nudged off any body they lean on;
 * - over the pad (past the first stretch below the drop) nothing acts: dice settle on true gravity.
 */
function starAccelerationAt(pos: THREE.Vector3, vel: THREE.Vector3, tSec: number, out: THREE.Vector3): boolean {
  const onMap = pos.z > L.ledgeZ && pos.y < L.mapY + 2.4;
  // The ramp and just past its foot, so no slow die stops on the ramp (any further, and the drift
  // heaps the dice into a pile instead of letting them spread)
  const belowDrop = pos.z <= L.ledgeZ && pos.z > L.padFrontZ - 0.8 && pos.y < 1.8;
  if (!onMap && !belowDrop) return false;
  const speed = Math.hypot(vel.x, vel.z);
  out.set(0, 0, 0);

  // Drift towards the pad when slow
  const drift = THREE.MathUtils.clamp((DRIFT_MAX_SPEED + vel.z) / DRIFT_MAX_SPEED, 0, 1); // vel.z < 0 is towards the pad
  out.z -= DRIFT_ACCEL * drift;
  if (!onMap) return drift > 0;

  const fast = THREE.MathUtils.clamp((speed - FAST) / 2.5, 0, 1);
  const fade = 1 - THREE.MathUtils.smoothstep(tSec, PULL_FADE_START, PULL_FADE_END);
  for (const b of SKY_BODIES) {
    const dx = b.x - pos.x;
    const dz = b.z - pos.z;
    const r2 = dx * dx + dz * dz;
    const r = Math.sqrt(r2);
    if (r < 1e-4) continue;
    if (fast > 0 && fade > 0) {
      const a = Math.min(MAX_PULL, b.g / (r2 + 1.0)) * fast * fade;
      out.x += (dx / r) * a;
      out.z += (dz / r) * a;
    }
    if (fast < 1) nudgeRound(pos, b.x, b.z, b.r + 1.1, 1 - fast, out);
  }
  if (fast < 1) for (const k of ROCKS) nudgeRound(pos, k.x, k.z, k.r + 0.55, 1 - fast, out);
  // Slow dice along a side wall are eased towards the middle, so they don't come down the ramp
  // into the pad's front corners and heap there
  const wallGap = L.halfX - Math.abs(pos.x);
  if (fast < 1 && wallGap < 1.6) out.x -= Math.sign(pos.x) * 3 * (1 - fast) * (1 - wallGap / 1.6);
  return true;
}

/** Sideways push away from an obstacle at (`x`, `z`) for a die within `reach` upstream of it. */
function nudgeRound(pos: THREE.Vector3, x: number, z: number, reach: number, weight: number, out: THREE.Vector3): void {
  const dx = pos.x - x;
  const dz = pos.z - z;
  if (dz < -0.2 || dx * dx + dz * dz > reach * reach) return;
  // Exactly in line: a fixed side, so the nudge is still deterministic
  const side = dx >= 0 ? 1 : -1;
  out.x += side * NUDGE_ACCEL * weight * (1 - Math.min(1, Math.abs(dx) / reach) * 0.5);
}

const dir = new THREE.Vector3();
const side = new THREE.Vector3();

/**
 * Every die in the tray leaves together when the sled hits its stop: from its place in the tray,
 * skimming low along the aimed line at a speed set by the pull, the tray fanning out a little,
 * with crypto jitter in speed, aim and lift and the standard random-axis spin. A die flicked by
 * hand is thrown from where it was let go.
 */
function starEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) {
    const pos = spec.startPos.clone();
    pos.x = THREE.MathUtils.clamp(pos.x, -L.halfX + 1, L.halfX - 1);
    pos.z = THREE.MathUtils.clamp(pos.z, L.padBackZ + 1.5, L.mapBackZ - 1);
    pos.y = Math.max(pos.y, (pos.z > L.ledgeZ ? L.mapY : 0) + 1.3);
    const linVel = spec.preferredVelocity.clone();
    const horiz = Math.hypot(linVel.x, linVel.z);
    if (horiz > 16) linVel.multiplyScalar(16 / horiz);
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
  pos.y = Math.max(pos.y + drawCryptoRange(-0.03, 0.03), L.mapY + 0.5);
  pos.z += drawCryptoRange(-0.04, 0.04);

  shotDirInto(aim + drawCryptoRange(-0.03, 0.03), dir);
  side.set(-dir.z, 0, dir.x);
  const offsetSide = (pos.x - SLED_REST.x) * side.x + (pos.z - SLED_REST.z) * side.z;
  const speed = THREE.MathUtils.lerp(9, 18, power) * drawCryptoRange(0.95, 1.05) * Math.max(0.8, 1 - attempt * 0.02);
  const elevation = 0.1 + drawCryptoRange(-0.03, 0.05);
  const linVel = dir.clone().multiplyScalar(speed * Math.cos(elevation));
  linVel.y = speed * Math.sin(elevation);
  linVel.addScaledVector(side, offsetSide * 0.3 + drawCryptoRange(-0.35, 0.35));

  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: shotReleaseSec(shot) };
}

export const STAR_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1440, // 12 s: release (~0.6 s), a long skim past the sky bodies, the drift and settling
  buildColliders: buildStarColliders,
  entryKinematics: starEntryKinematics,
  accelerationAt: starAccelerationAt,

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, L.mapY + 0.4);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    for (const b of SKY_BODIES) if (Math.hypot(x - b.x, z - b.z) < b.r + 0.7) return 'iron';
    for (const r of ROCKS) if (Math.hypot(x - r.x, z - r.z) < r.r + 0.7) return 'stone';
    if (Math.abs(x) > L.halfX - 0.8 || z > L.mapBackZ - 0.8 || z < L.padBackZ + 0.8) return 'wood';
    if (z < L.padFrontZ) return y < 0.78 ? 'leather' : 'die';
    if (z < L.ledgeZ) return 'wood';
    return y < L.mapY + 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnPad(pos.x, pos.z, 0.2);
  },
};
