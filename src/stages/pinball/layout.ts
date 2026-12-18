/**
 * Geometry and plunger motion of the Pinbolas (Samogitian Pinball / Bagatelle Machine): an 18°
 * inclined oak playfield with a right-hand spring-loaded shooter lane, semicircular top arch, and
 * a multi-tier flipperless obstacle body — upper rollover lane fins, five glowing amber pop
 * bumpers, four wall-mounted deflector wedges, a central diamond splitter island, and lower brass
 * deflector pins — draining onto a flat leather-lined landing tray at the front (+z, y = 0).
 *
 * Playfield coordinates use `(x, s, h)`:
 * - `x`: across the cabinet (`-6.8` left wall .. `+4.6` playfield right .. `+5.0..+6.8` shooter lane)
 * - `s`: distance uphill along the 18° deck (`0` at the drain lip .. `19.3` at the top of the arch)
 * - `h`: perpendicular height above the deck (`0` deck .. `2.45` glass cover)
 */
import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

const DEG = Math.PI / 180;
const SLOPE_RAD = 18 * DEG;
const SIN_SLOPE = Math.sin(SLOPE_RAD);
const COS_SLOPE = Math.cos(SLOPE_RAD);

export interface BumperDef {
  x: number;
  s: number;
  radius: number;
}

export interface PinDef {
  x: number;
  s: number;
  radius: number;
}

/** A straight deflector fin or wall chevron face running from `(x1, s1)` to `(x2, s2)`. */
export interface DeflectorRailDef {
  x1: number;
  s1: number;
  x2: number;
  s2: number;
  halfT: number;
  restitution: number;
  kind: 'rollover' | 'wedge';
}

/** A carved oak-and-brass diamond splitter island centred at `(x, s)` with 4 steep faces. */
export interface DiamondIslandDef {
  x: number;
  s: number;
  halfW: number;
  halfS: number;
  restitution: number;
}

export const PINBALL_LAYOUT = {
  slopeRad: SLOPE_RAD,
  sinSlope: SIN_SLOPE,
  cosSlope: COS_SLOPE,

  /** World position of the playfield surface at `s = 0` (top of the drain apron). */
  boardOriginY: 1.95,
  boardOriginZ: 4.0,

  /** Cabinet inner X limits. */
  leftWallX: -6.8,
  playfieldRightX: 4.6,
  dividerCenterX: 4.8,
  dividerHalfT: 0.2,
  laneLeftX: 5.0,
  laneRightX: 6.8,
  laneCenterX: 5.9,
  outerWallT: 0.55,

  /** Perpendicular clearance from the playfield surface to the invisible glass cover. */
  glassClearH: 2.45,
  /** Visual height of the cabinet's outer wooden walls above the playfield deck. */
  wallVisualH: 1.65,

  /** Semicircular top arch centred at `(0, archStartS)` with radius `archRadius = 6.8`. */
  archStartS: 12.5,
  archRadius: 6.8,
  archSegments: 16,
  /** Concentric inner lip continuing the shooter divider around the right bend of the arch. */
  spoutArcDeg: 16,
  spoutSegments: 3,
  spoutInnerRadius: 4.8,

  /** Shooter lane bottom extent and plunger rest/pull geometry along `s`. */
  laneMinS: -5.2,
  plungerHeadRestS: -0.55,
  plungerRestH: 0.62,
  plungerMaxPull: 3.2,
  plungerRodLen: 4.35,
  /** Die 0 rests right in front of the plunger head in the shooter lane. */
  die0RestS: 0.28,
  die0RestH: 0.66,

  /** Drain apron from `(boardOriginZ, boardOriginY)` down to the flat tray at `y = 0`. */
  trayZBack: 6.5,
  trayZFront: 13.9,
  trayWallH: 1.25,
  trayPhysicsWallH: 6.5,

  /** Multiball feeder shelf on the right flank of the cabinet (holds dice 1..29). */
  rackFloorY: 1.85,
  rackDieOffsetY: 0.52,
  rackStartX: 8.7,
  rackStepX: 1.0,
  rackCols: 3,
  rackStartZ: 3.4,
  rackStepZ: -1.0,
  rackRows: 10,

  /** Five glowing amber-capped brass pop bumpers in a two-tier constellation (3 upper crown + 2 lower-mid). */
  bumpers: [
    { x: -3.5, s: 11.9, radius: 0.88 },
    { x: 1.3, s: 11.9, radius: 0.88 },
    { x: -1.1, s: 8.9, radius: 0.92 },
    { x: -3.7, s: 5.7, radius: 0.72 },
    { x: 1.5, s: 5.7, radius: 0.72 },
  ] as readonly BumperDef[],

  /** Forged brass deflector pins flanking the lower drain apron (all clearances >= 2.04). */
  pins: [
    { x: -3.6, s: 1.4, radius: 0.28 },
    { x: 1.4, s: 1.4, radius: 0.28 },
  ] as readonly PinDef[],

  /**
   * Upper rollover lane dividers and four side-wall chevron deflector wedges (mid and lower flanks).
   * Every face is steeply angled (>= 45° downhill) so dice ricochet vigorously and never stall.
   */
  rails: [
    // Two upper rollover lane dividers forming three top gates inside the semicircular arch
    { x1: -2.6, s1: 16.0, x2: -2.6, s2: 14.9, halfT: 0.14, restitution: 0.65, kind: 'rollover' },
    { x1: 0.4, s1: 16.0, x2: 0.4, s2: 14.9, halfT: 0.14, restitution: 0.65, kind: 'rollover' },
    // Mid-field left & right wall deflector wedges kicking wall-hugging dice back into the bumpers
    { x1: -6.8, s1: 10.4, x2: -5.4, s2: 9.0, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: -5.4, s1: 9.0, x2: -6.8, s2: 7.6, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: 4.6, s1: 10.4, x2: 3.2, s2: 9.0, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: 3.2, s1: 9.0, x2: 4.6, s2: 7.6, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    // Lower-field left & right wall deflector wedges scattering dice toward the center splitter & lower pins
    { x1: -6.8, s1: 4.1, x2: -5.7, s2: 2.9, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: -5.7, s1: 2.9, x2: -6.8, s2: 1.7, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: 4.6, s1: 4.1, x2: 3.5, s2: 2.9, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
    { x1: 3.5, s1: 2.9, x2: 4.6, s2: 1.7, halfT: 0.15, restitution: 0.72, kind: 'wedge' },
  ] as readonly DeflectorRailDef[],

  /** Central carved oak-and-brass diamond splitter islands (no flippers/hands — pure gravity cascade). */
  diamonds: [
    { x: -1.1, s: 3.2, halfW: 0.66, halfS: 0.94, restitution: 0.74 },
  ] as readonly DiamondIslandDef[],
} as const;

const L = PINBALL_LAYOUT;

export const PLAYFIELD_CENTER_X = (L.leftWallX + L.playfieldRightX) * 0.5; // -1.1
export const PLAYFIELD_HALF_W = (L.playfieldRightX - L.leftWallX) * 0.5; // 5.7
export const TRAY_CENTER_Z = (L.trayZBack + L.trayZFront) * 0.5; // 10.2
export const TRAY_HALF_D = (L.trayZFront - L.trayZBack) * 0.5; // 3.7

/** Rotation aligning local +Y with the playfield normal and local -Z uphill along +s. */
export const BOARD_QUAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), SLOPE_RAD);

/** Unit vector pointing uphill along the inclined playfield (+s). */
export const SLOPE_UP = new THREE.Vector3(0, SIN_SLOPE, -COS_SLOPE);

/** Unit vector pointing downhill/back along the inclined playfield (-s). */
export const SLOPE_DOWN = new THREE.Vector3(0, -SIN_SLOPE, COS_SLOPE);

/** Unit vector perpendicular to the inclined playfield (+h). */
export const BOARD_NORMAL = new THREE.Vector3(0, COS_SLOPE, SIN_SLOPE);

/** Converts playfield `(x, s, h)` coordinates to world coordinates (zero allocation). */
export function boardToWorldInto(x: number, s: number, h: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    x,
    L.boardOriginY + s * SIN_SLOPE + h * COS_SLOPE,
    L.boardOriginZ - s * COS_SLOPE + h * SIN_SLOPE
  );
}

/** Converts world `(x, y, z)` to playfield `(s, h)` coordinates. */
export function worldToBoardSH(y: number, z: number): { s: number; h: number } {
  const dy = y - L.boardOriginY;
  const dz = z - L.boardOriginZ;
  return {
    s: dy * SIN_SLOPE - dz * COS_SLOPE,
    h: dy * COS_SLOPE + dz * SIN_SLOPE,
  };
}

/** Whether `(x, z)` lies inside the flat landing tray at the front of the cabinet. */
export function isInsideTray(x: number, z: number): boolean {
  return x >= L.leftWallX && x <= L.playfieldRightX && z >= L.trayZBack && z <= L.trayZFront;
}

/** Rest position of the plunger staging group (at the brass head of the plunger in the shooter lane). */
export const PLUNGER_REST_POS = boardToWorldInto(
  L.laneCenterX,
  L.plungerHeadRestS,
  L.plungerRestH,
  new THREE.Vector3()
);

/** World position of the brass pull knob at rest (protruding from the front-right cabinet face). */
export const PLUNGER_KNOB_REST_POS = boardToWorldInto(
  L.laneCenterX,
  L.plungerHeadRestS - L.plungerRodLen,
  L.plungerRestH,
  new THREE.Vector3()
);

/** World position of Die 0 resting right against the plunger head inside the shooter lane. */
export const DIE0_REST_POS = boardToWorldInto(L.laneCenterX, L.die0RestS, L.die0RestH, new THREE.Vector3());

/** World position of staging slot `i` (0 = on plunger tip; 1..29 = neat rows on the right feeder shelf). */
export function pinballSlotPositionInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  if (i === 0) return out.copy(DIE0_REST_POS);
  const idx = i - 1;
  const col = Math.floor(idx / L.rackRows);
  const row = idx % L.rackRows;
  return out.set(
    L.rackStartX + col * L.rackStepX,
    L.rackFloorY + L.rackDieOffsetY,
    L.rackStartZ + row * L.rackStepZ
  );
}

/** Floor height beneath staging slot `i` (for contact shadows). */
export function pinballSlotFloorY(i: number): number {
  if (i === 0) return L.boardOriginY + L.die0RestS * SIN_SLOPE;
  return L.rackFloorY;
}

// ---- Launch speed & plunger spring kinematics ----

/**
 * Stagger between consecutive dice in a multiball launch (s). Kept strictly > 0.20 s so the fair
 * simulator treats each die's entry into the narrow shooter lane independently (no sideways push-apart).
 */
export const MULTIBALL_STAGGER_SEC = 0.22;

/**
 * Uphill launch speed along the 18° shooter lane for a pull of `power` (0..1):
 * - Weakest shot (`minPower = 0.12`): ~22.2 u/s — gently crests out of the shooter spout onto the upper-right playfield.
 * - Medium shot (`0.55`): ~33.0 u/s — sweeps across the top arch and drops into the glowing pop bumpers.
 * - Full pull (`1.0`): ~48.4 u/s — rockets all the way around the semicircular arch to the far left wall!
 */
export function launchSpeed(power: number): number {
  const p = THREE.MathUtils.clamp(power, 0, 1);
  return 20.6 + 27.8 * Math.pow(p, 1.35);
}

/** Seconds the plunger takes to snap forward from drawn back to the release stop. */
export function snapSec(power: number): number {
  return THREE.MathUtils.lerp(0.11, 0.065, THREE.MathUtils.clamp(power, 0, 1));
}

const REBOUND_SEC = 0.34;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + snapSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + REBOUND_SEC;
}

/**
 * Plunger pullback distance along `SLOPE_DOWN` (0 = rest stop, >0 = pulled back, <0 = tiny forward overshoot)
 * at time `tSec` into `shot`. For multiball (`batchSize > 1`), the plunger pulses swiftly for each
 * extra die fed onto the shooter breech.
 */
export function plungerPullAt(tSec: number, shot: LaunchShot, batchSize = 1): number {
  const maxDraw = THREE.MathUtils.clamp(shot.power, 0, 1) * L.plungerMaxPull;
  const rel = shotReleaseSec(shot);

  if (tSec < shot.windUpSec) {
    return maxDraw * THREE.MathUtils.smoothstep(tSec, 0, shot.windUpSec);
  }
  const snap = snapSec(shot.power);
  const tAfterWind = tSec - shot.windUpSec;
  if (tAfterWind < snap) {
    // Rapid accelerating spring snap forward from maxDraw down to 0
    const u = tAfterWind / snap;
    return maxDraw * (1 - u * u);
  }

  // Multiball rapid-fire auto-kick pulses for dice 1..batchSize-1
  if (batchSize > 1) {
    const lastRelease = rel + (batchSize - 1) * MULTIBALL_STAGGER_SEC;
    if (tSec <= lastRelease) {
      const cycle = (tSec - rel) % MULTIBALL_STAGGER_SEC;
      const u = cycle / MULTIBALL_STAGGER_SEC;
      const pulseDraw = Math.min(L.plungerMaxPull * 0.55, Math.max(0.6, maxDraw * 0.5));
      // Quick draw back over first 70% of cycle, sharp snap forward to 0 on last 30%
      if (u < 0.7) {
        return pulseDraw * THREE.MathUtils.smoothstep(u, 0, 0.7);
      }
      const f = (u - 0.7) / 0.3;
      return pulseDraw * (1 - f * f);
    }
    const tEnd = tSec - lastRelease;
    if (tEnd < REBOUND_SEC) {
      const u = tEnd / REBOUND_SEC;
      return -0.2 * Math.exp(-6 * u) * Math.sin(u * Math.PI * 3);
    }
    return 0;
  }

  const tReb = tSec - rel;
  if (tReb < REBOUND_SEC) {
    const u = tReb / REBOUND_SEC;
    return -0.24 * Math.exp(-5.5 * u) * Math.sin(u * Math.PI * 3);
  }
  return 0;
}

/** Pull distance (world units along +z) that draws the plunger back to 100% power. */
export const FULL_DRAW_DRAG = 4.6;
