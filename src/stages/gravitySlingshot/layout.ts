import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

/**
 * Geometry of Žvaigždžių Svaidyklė, the gravity slingshot: an astronomer's star table. A sprung
 * brass sled at the near end (+z) flings the dice across a lacquered star map, through a belt of
 * rocks, past three sky bodies — Saulė, Mėnulis and Aušrinė — each with its own gravity: a die that
 * comes within a body's reach is caught, swung round it two to four times and slung on, off the
 * map's far edge and down onto a sunken landing pad (-z). Private to the stage.
 */
export const STAR_LAYOUT = {
  /** The star map's surface; the landing pad below its far edge is at y = 0. */
  mapY: 0.9,
  halfX: 7.0,
  /** Behind the sled, where the map ends in an invisible wall. */
  mapBackZ: 10.5,
  /** The map's far edge: the dice drop off it straight onto the pad, which starts below it. */
  ledgeZ: -12.0,
  padBackZ: -21.0,
  lidY: 6.5,

  // The sled: a tray of dice that slides back along two rails and snaps forward
  sledRestZ: 5.4,
  trayCols: 6,
  trayRows: 5,
  trayStep: 0.82,
  maxPull: 2.4,
  overshoot: 0.45,
  maxAimRad: THREE.MathUtils.degToRad(14),
} as const;

const L = STAR_LAYOUT;

/**
 * A sky body on the map: a sphere sunk into it, with its own gravity. A die whose centre comes
 * within `reach` of the body's centre is caught (if no other body holds it and none has held it
 * before), swung round it on a circular orbit, and let go after its loops, heading for `exitX` on
 * the pad. A bigger body is a stronger one: a wider reach, a faster orbit and more loops.
 */
export interface SkyBody {
  id: 'saule' | 'menulis' | 'ausrine';
  x: number;
  z: number;
  /** Radius of the sphere. */
  r: number;
  /** Gravity (GM): a die on an orbit of radius R round it travels at sqrt(gm / R). */
  gm: number;
  /** Distance from the centre within which the body catches a die. */
  reach: number;
  /** Orbit radii, for the closest approach and for one at the edge of the reach. */
  orbitMin: number;
  orbitMax: number;
  /** 0..1: scales the loops a body swings a die round (2 to 4, more for a closer, slower approach). */
  strength: number;
  /** Orbit spin direction (+1 CCW, -1 CW seen from above), so dice round the same body never collide head-on. */
  spin: 1 | -1;
  /** Where on the pad (x) the dice it lets go head for, clear of the other bodies. */
  exitX: number;
}

export const SKY_BODIES: readonly SkyBody[] = [
  { id: 'saule', x: -3.0, z: -3.9, r: 1.1, gm: 2900, reach: 3.4, orbitMin: 2.05, orbitMax: 2.45, strength: 1.0, spin: 1, exitX: -4.8 },
  { id: 'menulis', x: 3.2, z: -3.3, r: 0.8, gm: 2050, reach: 2.9, orbitMin: 1.65, orbitMax: 2.0, strength: 0.75, spin: -1, exitX: 4.8 },
  { id: 'ausrine', x: 0.3, z: -8.2, r: 0.55, gm: 1400, reach: 2.4, orbitMin: 1.4, orbitMax: 1.7, strength: 0.55, spin: 1, exitX: 0.0 },
];

/** Most and fewest full loops a sky body swings a die round. */
export const MIN_LOOPS = 2;
export const MAX_LOOPS = 4;

/** Centre height of a sky body's sphere: sunk so a third of it is below the map. */
export function bodyCenterY(r: number): number {
  return L.mapY + 0.3 * r;
}

/**
 * The rock belt just past the sled, where every die is still flying fast: the shot scatters off
 * it before it reaches the sky bodies.
 */
export const ROCKS: readonly { x: number; z: number; r: number }[] = Array.from({ length: 4 }, (_, k) => ({
  // Gaps wide enough for two dice abreast, and kept in from the walls, so no die wedges in one
  x: -4.5 + k * 3.0,
  z: 0.9 - (k % 2) * 0.7,
  r: 0.34,
}));

export const SLED_REST = new THREE.Vector3(0, L.mapY, L.sledRestZ);
export const PAD_CZ = (L.ledgeZ + L.padBackZ) * 0.5;
export const PAD_HALF_Z = (L.ledgeZ - L.padBackZ) * 0.5;
export const MAP_CZ = (L.ledgeZ + L.mapBackZ) * 0.5;
export const MAP_HALF_Z = (L.mapBackZ - L.ledgeZ) * 0.5;
/** Pull (world units on the drag plane) that draws the sled fully. */
export const FULL_DRAW_DRAG = 3.4;
export const STAR_CAPACITY = L.trayCols * L.trayRows;

export function isOnPad(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.halfX - margin && z >= L.padBackZ + margin && z <= L.ledgeZ - margin;
}

/** Slot `i` in the sled's tray at rest: one layer, front row first, filled from the middle out. */
export function traySlotInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const cols = L.trayCols;
  const rowsUsed = Math.max(1, Math.ceil(Math.min(n, STAR_CAPACITY) / cols));
  const row = Math.floor(i / cols) % L.trayRows;
  const inRow = Math.min(cols, Math.min(n, STAR_CAPACITY) - row * cols);
  const col = i % cols;
  return out.set(
    (col - (Math.max(1, inRow) - 1) * 0.5) * L.trayStep,
    L.mapY + 0.5,
    L.sledRestZ + (row - (rowsUsed - 1) * 0.5) * L.trayStep
  );
}

// ---- The shot: pull the sled back, snap it forward against its stop, let go, settle back ----

export function snapSec(power: number): number {
  return THREE.MathUtils.lerp(0.18, 0.1, THREE.MathUtils.clamp(power, 0, 1));
}
const SETTLE_SEC = 1.2;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + snapSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + SETTLE_SEC;
}

/** How far the sled is pulled back (negative: past its rest, against the stop) `tSec` into a shot. */
export function pullAt(tSec: number, shot: LaunchShot): number {
  const p = THREE.MathUtils.clamp(shot.power, 0, 1) * L.maxPull;
  if (tSec < shot.windUpSec) return p * THREE.MathUtils.smoothstep(tSec, 0, shot.windUpSec);
  const snap = snapSec(shot.power);
  const t = tSec - shot.windUpSec;
  if (t < snap) {
    const u = t / snap;
    return p - (p + L.overshoot) * u * u;
  }
  const w = t - snap;
  if (w >= SETTLE_SEC) return 0;
  return -L.overshoot * Math.exp(-5 * w) * Math.cos(7 * w);
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** The sled's pose pulled back by `pull` along the rails, which swing to `aimRad`. */
export function sledPoseInto(pull: number, aimRad: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outPos.set(Math.sin(aimRad) * pull, L.mapY, L.sledRestZ + Math.cos(aimRad) * pull);
  outQuat.setFromAxisAngle(Y_AXIS, aimRad);
}

/** Unit direction a shot aimed by `aimRad` flies in (horizontal; +aim is to the left). */
export function shotDirInto(aimRad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(aimRad), 0, -Math.cos(aimRad));
}
