import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, ball, box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  MAP_CZ,
  MAP_HALF_Z,
  MAX_LOOPS,
  MIN_LOOPS,
  PAD_CZ,
  ROCKS,
  SKY_BODIES,
  SLED_REST,
  type SkyBody,
  STAR_LAYOUT as L,
  bodyCenterY,
  isOnPad,
  shotDirInto,
  shotReleaseSec,
} from './layout';

export const DEFAULT_SHOT: LaunchShot = { power: 0.55, windUpSec: 0.32, aimRad: 0 };

/** Lacquered star map: slick, so the dice skim far and the sky bodies have time to bend them. */
const MAP: ColliderOpts = { friction: 0.08, restitution: 0.3, slick: true };
/** The landing pad's velvet: grips gently without catching a die cocked against a neighbour. */
const PAD: ColliderOpts = { friction: 0.16, restitution: 0.24, slick: true };
const RAIL: ColliderOpts = { friction: 0.15, restitution: 0.4, slick: true };
/** The pad's padded far wall soaks up a hard landing. */
const CUSHION: ColliderOpts = { friction: 0.8, restitution: 0.06 };
const BRASS: ColliderOpts = { friction: 0.15, restitution: 0.5, slick: true };

function buildStarColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const hx = L.halfX;
  const t = 0.25;
  // The map, ending in a plain drop at its far edge, and the pad below it (reaching back under it)
  box(world, hx + 0.5, 0.5, MAP_HALF_Z, 0, L.mapY - 0.5, MAP_CZ, MAP);
  const padBack = L.padBackZ - 0.5;
  const padFront = L.ledgeZ + 1;
  box(world, hx + 0.5, 0.5, (padFront - padBack) * 0.5, 0, -0.5, (padFront + padBack) * 0.5, PAD);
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

// ---- The sky bodies' gravity: catch, swing round 2 to 4 times, sling on ----

/** No body catches a die after this (seconds into the roll), so a late one isn't still looping at the end. */
export const CATCH_UNTIL_SEC = 1.75;
/**
 * From this time a held die is let go the next time it faces its exit, whatever loops it has left;
 * so is one held longer than its loops should take (in a crowded orbit, knocked about by others).
 */
export const HOLD_UNTIL_SEC = 2.4;
/**
 * Before any body has caught it a die already falls towards all of them: this share of each one's
 * gravity, softened close in and capped, so its path visibly bends in from across the map.
 */
const FAR_PULL = 0.16;
const FAR_SOFTEN_SQ = 6;
const FAR_MAX_ACCEL = 45;
/** Extra spin off the sled, and the spin (rad/s) a body's tide works a die it holds up to, about the die's own axis. */
const ENTRY_SPIN_SCALE = 1.35;
const TIDE_SPIN = 52;
const TIDE_RATE = 9;
const TIDE_MAX_ACCEL = 420;
/** The velvet also brakes the spin (per second), so a die that comes down whirling still settles. */
const PAD_SPIN_BRAKE = 4;
const HOLD_SLACK = 1.3;
const HOLD_DOWN = 30;
const AIR_DOWN = 20;
/** Radial spring and damping holding a die on its orbit, and how fast its speed is brought to the orbit's. */
const ORBIT_SPRING = 160;
const ORBIT_DAMP = 24;
const ORBIT_SPIN_UP = 14;
/** A die is let go once its velocity is within this angle of the line to its exit on the pad. */
const EXIT_ALIGN_COS = Math.cos(0.32);
/**
 * A die slung off a body climbs out of its well and runs down the slingshot's line to its exit on
 * the pad: its velocity is drawn (at this rate per second) to the cruise speed along that line, so
 * a die knocked off it by another still finds its way down. Dice no body caught do the same once
 * the bodies have stopped catching.
 */
const LINE_RATE = 6.5;
const LINE_MAX_ACCEL = 65;
const CRUISE_SPEED = 14.5;
/** The pad's velvet brakes a sliding die (per second of its speed), so the dice stop spread out on it. */
const PAD_BRAKE = 2.6;
/**
 * Slow dice upstream of a sky body or rock are nudged sideways round it (never back up the map,
 * which would hold them against the drift), so none rests leaning on one.
 */
const NUDGE_ACCEL = 5;
const SLOW = 3.5;

/** What a sky body did with one die in the current attempt (state of the field, and a record of it). */
export interface OrbitRecord {
  /** Index into SKY_BODIES of the body holding (or that held) the die; -1 if none has caught it. */
  body: number;
  /** Whether its body has let it go (then no body catches it again). */
  released: boolean;
  /** Loops its body will swing it round (fixed when caught). */
  loops: number;
  /** Radius and speed of its orbit, and which way round it goes (+1 counter-clockwise seen from above). */
  radius: number;
  speed: number;
  dir: number;
  /** Angle swept round its body since it was caught (radians, in its own direction). */
  swept: number;
  lastAngle: number;
  caughtAtSec: number;
  releasedAtSec: number;
  /** Whether it is down on the landing pad. */
  landed: boolean;
}

function freshRecord(): OrbitRecord {
  return { body: -1, released: false, loops: 0, radius: 0, speed: 0, dir: 1, swept: 0, lastAngle: 0, caughtAtSec: -1, releasedAtSec: -1, landed: false };
}

let records: OrbitRecord[] = [];
/** A throwaway record for calls without a die index (no state carries over between such calls). */
const scratch = freshRecord();

/** The orbit records of the last simulation attempt, one per die (the accepted one after a batch). */
export function orbitRecords(): readonly OrbitRecord[] {
  return records;
}

/**
 * Loops a body swings a die round, from how it came in: a closer pass (small `missDist`, the
 * distance by which its straight path would miss the body's centre), a slower die and a stronger
 * body all give more. Deterministic in the approach: no randomness.
 */
export function loopsFor(b: SkyBody, missDist: number, speed: number): number {
  const closeness = THREE.MathUtils.clamp(1 - missDist / b.reach, 0, 1);
  const slowness = THREE.MathUtils.clamp(Math.sqrt(13 / Math.max(speed, 1)), 0.75, 1.3);
  return THREE.MathUtils.clamp(MIN_LOOPS + Math.floor(b.strength * closeness * slowness * MAX_LOOPS), MIN_LOOPS, MAX_LOOPS);
}

/**
 * The heading a body slings its dice off on: from its centre towards its exit on the pad. Each die
 * leaves along it from wherever on its orbit it faces that way, so a body's dice run down parallel
 * lanes and spread over the pad instead of all making for one spot.
 */
export function exitHeading(b: SkyBody): [number, number] {
  const dx = b.exitX - b.x;
  const dz = PAD_CZ - b.z;
  const d = Math.hypot(dx, dz);
  return [dx / d, dz / d];
}

function catchDie(rec: OrbitRecord, k: number, pos: THREE.Vector3, vel: THREE.Vector3, tSec: number): void {
  const b = SKY_BODIES[k]!;
  const rx = pos.x - b.x;
  const rz = pos.z - b.z;
  const speed = Math.hypot(vel.x, vel.z);
  // Each body swings all its caught dice the same way round (its own spin), so dice on the same
  // orbit flow together instead of colliding head-on
  const turn = rz * vel.x - rx * vel.z;
  const dir = b.spin;
  const missDist = speed > 0.5 ? Math.abs(turn) / speed : Math.hypot(rx, rz);
  const u = THREE.MathUtils.clamp(missDist / b.reach, 0, 1);
  rec.body = k;
  rec.loops = loopsFor(b, missDist, speed);
  rec.radius = THREE.MathUtils.lerp(b.orbitMin, b.orbitMax, u);
  rec.speed = Math.sqrt(b.gm / rec.radius);
  rec.dir = dir;
  rec.swept = 0;
  rec.lastAngle = Math.atan2(-rz, rx);
  rec.caughtAtSec = tSec;
}

/**
 * Holds a caught die on its orbit: the centripetal pull for its speed round the body, a spring to
 * the orbit's radius, and a push up to the orbit's speed. Counts the angle swept, and lets the die
 * go once it has made its loops and faces its exit. Returns false once it has been let go.
 */
function holdDie(rec: OrbitRecord, pos: THREE.Vector3, vel: THREE.Vector3, tSec: number, out: THREE.Vector3): boolean {
  const b = SKY_BODIES[rec.body]!;
  const rx = pos.x - b.x;
  const rz = pos.z - b.z;
  const r = Math.max(1e-4, Math.hypot(rx, rz));
  // Angles counter-clockwise seen from above (+y): x right, -z up the screen
  const ang = Math.atan2(-rz, rx);
  let d = ang - rec.lastAngle;
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  rec.lastAngle = ang;
  rec.swept += d * rec.dir;

  const ux = rx / r;
  const uz = rz / r;
  // Direction of travel round the body: the outward direction turned a quarter in its own direction
  const tx = uz * rec.dir;
  const tz = -ux * rec.dir;
  const vr = vel.x * ux + vel.z * uz;
  const vt = vel.x * tx + vel.z * tz;

  const loopsDone = rec.swept >= Math.PI * 2 * rec.loops - 0.55;
  const loopSec = (Math.PI * 2 * rec.radius) / rec.speed;
  const overdue = tSec - rec.caughtAtSec > rec.loops * loopSec * HOLD_SLACK + 0.25;
  const readyToExit = loopsDone || overdue || tSec >= HOLD_UNTIL_SEC;
  if (readyToExit) {
    const [hx, hz] = exitHeading(b);
    const speed = Math.hypot(vel.x, vel.z);
    const aligned = speed > 1 && (vel.x * hx + vel.z * hz) / speed >= EXIT_ALIGN_COS;
    // Wait for alignment whenever possible; only force-release past the deadline if heading down-map
    // or at the absolute cutoff so a die never flings backwards up the table
    const headingDown = vel.z < -2;
    if (aligned || (tSec >= HOLD_UNTIL_SEC + 0.3 && headingDown) || tSec >= HOLD_UNTIL_SEC + 0.65) {
      rec.released = true;
      rec.releasedAtSec = tSec;
      return false;
    }
  }
  // Over the final half-loop, widen the orbit to the outer edge of the ring so the exiting die
  // peels off outside the still-orbiting dice instead of getting boxed in and dragged round.
  const peelingOut = readyToExit || rec.swept >= Math.PI * 2 * rec.loops - Math.PI;
  const targetRadius = peelingOut ? b.orbitMax + 0.4 : rec.radius;
  const vtClamped = THREE.MathUtils.clamp(vt, 0, rec.speed * 1.25);
  const ar = THREE.MathUtils.clamp(-(vtClamped * vtClamped) / Math.max(r, 0.8) - ORBIT_SPRING * (r - targetRadius) - ORBIT_DAMP * vr, -550, 320);
  const at = THREE.MathUtils.clamp(ORBIT_SPIN_UP * (rec.speed - vt), -260, 260);
  out.x = ar * ux + at * tx;
  out.z = ar * uz + at * tz;
  // A held die is held down to the map too, so a knock doesn't lift it off its orbit
  if (pos.y > L.mapY + 0.75) out.y = -HOLD_DOWN;
  return true;
}

/**
 * The star table's fields, all horizontal and deterministic in position, velocity, time and the
 * die's own orbit record (reset at the start of every attempt):
 * - every sky body pulls a free die from afar, bending its path in;
 * - a die that comes within a sky body's reach is caught by it, held on a fast orbit round it for
 *   its loops, then let go towards the pad; while a body holds a die the others have no effect on
 *   it, and once let go no body catches it again;
 * - a slung die slows to a cruise as it climbs out of the well and runs down the line to its exit
 *   on the pad (as does, late on, any die no body caught); slow dice are nudged off any body or
 *   rock they lean on;
 * - over the pad the velvet brakes the dice, so they stop spread out over it.
 */
function starAccelerationAt(pos: THREE.Vector3, vel: THREE.Vector3, tSec: number, out: THREE.Vector3, dieIndex?: number): boolean {
  out.set(0, 0, 0);
  if (pos.z <= L.ledgeZ) {
    if (pos.y > 1.8) return false;
    const landing = dieIndex === undefined ? undefined : records[dieIndex];
    if (landing) landing.landed = true;
    // Past the drop's foot the velvet brakes; slow dice at its foot are eased away from the drop's
    // face first, so none rests leaning on it and the later dice have room to land
    const fromLedge = L.ledgeZ - pos.z;
    // Gentle braking near the ledge so early dice reach the far half of the pad, firmer deeper in
    const brake = 1.2 + PAD_BRAKE * THREE.MathUtils.smoothstep(fromLedge, 2.6, 5.6);
    out.x = -brake * vel.x;
    out.z = -brake * vel.z;
    if (fromLedge < 2.0 && vel.z > -4.5 && tSec < 3.8) out.z -= 11 * (1 - fromLedge / 2.0);
    // Keep dice slightly off the pad's side and back walls while still moving so none leans on a rail
    const wallGap = L.halfX - Math.abs(pos.x);
    if (wallGap < 1.0 && tSec < 3.5) out.x -= Math.sign(pos.x) * 4 * (1 - wallGap / 1.0);
    const backGap = pos.z - L.padBackZ;
    if (backGap < 1.0 && tSec < 3.5) out.z += 4 * (1 - backGap / 1.0);
    return true;
  }
  // Over the map a die knocked into the air is drawn back down to it, so none sails off its line
  if (pos.y > L.mapY + 1.1) out.y = -AIR_DOWN;

  let rec = scratch;
  if (dieIndex !== undefined) {
    rec = records[dieIndex] ??= freshRecord();
  } else {
    Object.assign(scratch, freshRecord());
  }

  if (rec.body < 0 && !rec.released && tSec < CATCH_UNTIL_SEC) {
    // Caught by the body whose reach it is deepest inside
    let best = -1;
    let bestDepth = 1;
    for (let k = 0; k < SKY_BODIES.length; k++) {
      const b = SKY_BODIES[k]!;
      const depth = Math.hypot(pos.x - b.x, pos.z - b.z) / b.reach;
      if (depth < bestDepth) {
        bestDepth = depth;
        best = k;
      }
    }
    if (best >= 0) catchDie(rec, best, pos, vel, tSec);
  }
  if (rec.body >= 0 && !rec.released && holdDie(rec, pos, vel, tSec, out)) return true;

  if (rec.body < 0 && tSec < CATCH_UNTIL_SEC) {
    let gx = 0;
    let gz = 0;
    for (const b of SKY_BODIES) {
      const dx = b.x - pos.x;
      const dz = b.z - pos.z;
      const d = Math.max(1e-4, Math.hypot(dx, dz));
      const g = (b.gm * FAR_PULL) / (d * d + FAR_SOFTEN_SQ);
      gx += (dx / d) * g;
      gz += (dz / d) * g;
    }
    const k = Math.min(1, FAR_MAX_ACCEL / Math.max(1e-4, Math.hypot(gx, gz)));
    out.x += gx * k;
    out.z += gz * k;
  }

  const speed = Math.hypot(vel.x, vel.z);
  // Down the line to the pad: fully once slung off a body or once the bodies stop catching; before
  // that, a free die only once it is slow or heading the wrong way (knocked off a rock or a wall)
  const lineWeight = rec.released || tSec >= CATCH_UNTIL_SEC ? 1 : THREE.MathUtils.clamp((vel.z + 7) / 5, 0, 1);
  if (lineWeight > 0) {
    let hx: number;
    let hz: number;
    let targetSpeed = CRUISE_SPEED;
    let fightingBack = rec.released && vel.z > 0.5;
    if (rec.released) {
      const b = SKY_BODIES[rec.body]!;
      const dx = pos.x - b.x;
      const dz = pos.z - b.z;
      const clearingBody = pos.z > b.z - b.orbitMax - 0.6 && Math.hypot(dx, dz) < b.reach + 0.8;
      if (clearingBody) {
        // Exit cleanly past the orbiting ring on the release side (b.spin) without braking inside
        // the ring or cutting back across the planet's top towards the backward-moving side.
        const sideOut = b.spin * 0.25;
        const d = Math.hypot(sideOut, -1);
        hx = sideOut / d;
        hz = -1 / d;
        targetSpeed = Math.max(CRUISE_SPEED, Math.min(24, -vel.z));
        if (vel.x * b.spin < -2) fightingBack = true;
        // If held dice are actively pinning/sweeping the released die back across the planet's top,
        // pop it briefly above the flat orbiting ring so it breaks free instead of being dragged round.
        if ((vel.x * b.spin < -4 || vel.z > 0) && pos.y < L.mapY + 1.8 && vel.y < 9) {
          out.y = Math.max(out.y, Math.min(220, (9 - vel.y) * 50));
        }
      } else {
        [hx, hz] = exitHeading(b);
        if (vel.z > 2 && pos.y < L.mapY + 1.8 && vel.y < 9) {
          out.y = Math.max(out.y, Math.min(220, (9 - vel.y) * 50));
        }
      }
    } else {
      // Uncaught dice keep their own lane down to the pad instead of crowding the centre
      hx = Math.abs(pos.x) > L.halfX - 2.0 ? -Math.sign(pos.x) * 0.25 : 0;
      hz = -1;
      const d = Math.hypot(hx, hz);
      hx /= d;
      hz /= d;
    }
    let ax = LINE_RATE * (hx * targetSpeed - vel.x);
    let az = LINE_RATE * (hz * targetSpeed - vel.z);
    const a = Math.hypot(ax, az);
    const cap = (fightingBack ? LINE_MAX_ACCEL * 2.5 : LINE_MAX_ACCEL) * lineWeight;
    if (a > cap) {
      ax *= cap / a;
      az *= cap / a;
    }
    out.x += ax;
    out.z += az;
  }
  const slow = 1 - THREE.MathUtils.clamp((speed - SLOW) / 2.5, 0, 1);
  if (slow > 0) {
    for (const b of SKY_BODIES) nudgeRound(pos, b.x, b.z, b.r + 1.1, slow, out);
    for (const k of ROCKS) nudgeRound(pos, k.x, k.z, k.r + 0.55, slow, out);
    // Slow dice along a side wall are eased towards the middle, so they don't heap in the pad's corners
    const wallGap = L.halfX - Math.abs(pos.x);
    if (wallGap < 1.6) out.x -= Math.sign(pos.x) * 3 * slow * (1 - wallGap / 1.6);
  }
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
    return { pos, linVel, angVel: randomEntrySpin(spec).multiplyScalar(ENTRY_SPIN_SCALE), entryDelaySec: indexInBatch * 0.04 };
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

  return { pos, linVel, angVel: randomEntrySpin(spec).multiplyScalar(ENTRY_SPIN_SCALE), entryDelaySec: shotReleaseSec(shot) };
}

export const STAR_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 600, // 5 s at most: release (~0.45 s), the swing round a sky body, the drop and settling
  buildColliders: buildStarColliders,
  entryKinematics: starEntryKinematics,
  accelerationAt: starAccelerationAt,
  /** A sky body's tide spins a die it holds up about whatever axis it already turns on; the pad's velvet slows it. */
  angularAccelerationAt(angVel, _tSec, out, dieIndex) {
    const rec = records[dieIndex];
    if (rec?.landed) {
      out.copy(angVel).multiplyScalar(-PAD_SPIN_BRAKE);
      return true;
    }
    if (!rec || rec.body < 0 || rec.released) return false;
    const w = angVel.length();
    if (w < 1 || w >= TIDE_SPIN) return false;
    out.copy(angVel).multiplyScalar(Math.min(TIDE_MAX_ACCEL, TIDE_RATE * (TIDE_SPIN - w)) / w);
    return true;
  },
  resetFieldState(dieCount) {
    records = Array.from({ length: dieCount }, freshRecord);
  },

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, L.mapY + 0.4);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    for (const b of SKY_BODIES) if (Math.hypot(x - b.x, z - b.z) < b.r + 0.7) return 'iron';
    for (const r of ROCKS) if (Math.hypot(x - r.x, z - r.z) < r.r + 0.7) return 'stone';
    if (Math.abs(x) > L.halfX - 0.8 || z > L.mapBackZ - 0.8 || z < L.padBackZ + 0.8) return 'wood';
    if (z < L.ledgeZ) return y < 0.78 ? 'leather' : 'die';
    return y < L.mapY + 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnPad(pos.x, pos.z, 0.2);
  },
};
