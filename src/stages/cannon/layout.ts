/**
 * Geometry and motion of Patranka, an early bombard: a short, fat, hoop-bound iron barrel on a
 * heavy oak sledge at the back (-x) of a palisaded courtyard. The dice wait loaded in its wide
 * muzzle; the player drags the bombard back to raise it and charge it harder, and sideways to slew
 * it. Let go, the fuse burns down to the touch-hole and the bombard fires the dice in an arc into
 * the walled landing yard (+x). Private to the cannon stage. +Z faces the camera.
 */
import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

const DEG = Math.PI / 180;

export const CANNON_LAYOUT = {
  /** The trunnion axle the barrel tilts on (the staging group's origin). */
  pivotX: -14,
  pivotY: 3.2,
  /** Along the barrel from the axle: the muzzle, the breech end and where the wide flight meets the chamber. */
  muzzle: 3.0,
  breech: -2.4,
  chamberJoint: -0.6,
  /** Radii of the bore, the flight's outside and the narrower powder chamber. */
  boreR: 1.55,
  outerR: 1.95,
  chamberR: 1.3,

  /** Barrel elevation at rest (no pull) and at a full pull. */
  restElevation: 27 * DEG,
  fullElevation: 43 * DEG,
  /** How far the bombard can be slewed either side of straight down the yard. */
  maxAimRad: 14 * DEG,

  /** Dice loaded in the muzzle: up to 8 a layer (one in the middle, seven round it), layers 0.8 apart. */
  layerStep: 0.8,
  firstLayerDepth: 0.55,
  ringR: 0.9,

  /** The walled landing yard (floor y = 0). */
  fieldMinX: -5,
  fieldMaxX: 26,
  fieldHalfZ: 11,
  /** The low palisade between the gun and the yard (the dice fly over it) and the tall one round the yard. */
  nearFenceH: 1.2,
  fenceH: 2.4,
  /** The ground runs back under the bombard to a wall here. */
  yardBackX: -24,
} as const;

const L = CANNON_LAYOUT;
export const GRAVITY = 25;

export const PIVOT = new THREE.Vector3(L.pivotX, L.pivotY, 0);
export const FIELD_CENTER_X = (L.fieldMinX + L.fieldMaxX) * 0.5;
export const FIELD_HALF_X = (L.fieldMaxX - L.fieldMinX) * 0.5;

/** Seconds the lit fuse burns before the bombard fires. */
export const FUSE_SEC = 0.7;
/** The recoil: how far the bombard jumps back, and how long until it has crept back to its aim. */
export const RECOIL_DIST = 1.1;
const RECOIL_SEC = 1.0;
const HOLD_SEC = 0.25;
const RETURN_SEC = 0.9;
/** Pull (world units on the drag plane) that charges the bombard fully. */
export const FULL_DRAW_DRAG = 6;

export function isInsideField(x: number, z: number, margin = 0): boolean {
  return x >= L.fieldMinX + margin && x <= L.fieldMaxX - margin && Math.abs(z) <= L.fieldHalfZ - margin;
}

/** Barrel elevation for a pull of `power`: the harder the charge, the higher it is raised. */
export function elevationFor(power: number): number {
  return THREE.MathUtils.lerp(L.restElevation, L.fullElevation, THREE.MathUtils.clamp(power, 0, 1));
}

/** Muzzle speed of the dice for a charge of `power` (before the per-die spread and crypto jitter). */
export function muzzleSpeed(power: number): number {
  return THREE.MathUtils.lerp(17.5, 23.5, THREE.MathUtils.clamp(power, 0, 1));
}

/** Unit direction of the barrel at `elevation`, slewed by `aimRad` (positive: to the left, -z). */
export function barrelDirInto(elevation: number, aimRad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.cos(elevation) * Math.cos(aimRad), Math.sin(elevation), -Math.cos(elevation) * Math.sin(aimRad));
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const qYaw = new THREE.Quaternion();
const qPitch = new THREE.Quaternion();

/** The bombard's turn (relative to rest) raised to `elevation` and slewed by `aimRad`. */
export function barrelQuatInto(elevation: number, aimRad: number, out: THREE.Quaternion): THREE.Quaternion {
  qYaw.setFromAxisAngle(Y_AXIS, aimRad);
  qPitch.setFromAxisAngle(Z_AXIS, elevation - L.restElevation);
  return out.multiplyQuaternions(qYaw, qPitch);
}

// ---- Loading: where each die waits in the muzzle ----

/** Layers of dice in the muzzle for `n` dice. */
export function layerCount(n: number): number {
  return Math.max(1, Math.ceil(n / 8));
}

/** Depth (from the muzzle) of the middle of the loaded dice. */
export function loadMidDepth(n: number): number {
  return L.firstLayerDepth + (layerCount(n) - 1) * L.layerStep * 0.5;
}

/**
 * Die `i` of `n` in the barrel's own frame (x along the bore from the axle, y up across it, z to
 * its side). The front layer, just inside the mouth, is always full; the remainder sits deepest.
 */
export function muzzleSlotLocal(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const layer = Math.floor(i / 8);
  const inLayer = Math.min(8, n - layer * 8);
  const k = i - layer * 8;
  const x = L.muzzle - L.firstLayerDepth - layer * L.layerStep;
  const twist = layer % 2 === 1 ? Math.PI / 7 : 0;
  if (inLayer === 1) return out.set(x, 0, 0);
  let r: number;
  let count: number;
  let j: number;
  if (inLayer === 8) {
    if (k === 0) return out.set(x, 0, 0);
    r = L.ringR;
    count = 7;
    j = k - 1;
  } else {
    count = inLayer;
    j = k;
    r = Math.min(L.ringR, Math.max(0.45, 0.41 / Math.sin(Math.PI / count)));
  }
  const a = twist + (j / count) * Math.PI * 2 + Math.PI / 2;
  return out.set(x, Math.sin(a) * r, Math.cos(a) * r);
}

const restQuat = new THREE.Quaternion().setFromAxisAngle(Z_AXIS, L.restElevation);

/** World position of muzzle slot `i` of `n` with the bombard at rest (zero allocation). */
export function muzzleSlotInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  return muzzleSlotLocal(i, n, out).applyQuaternion(restQuat).add(PIVOT);
}

/** A point given in the barrel's own frame, with the bombard at rest (zero allocation). */
export function barrelPointRestInto(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(local).applyQuaternion(restQuat).add(PIVOT);
}

// ---- The shot: raise and slew, fuse, fire, recoil, run back to rest ----

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + FUSE_SEC;
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + RECOIL_SEC + HOLD_SEC + RETURN_SEC;
}

/** How far back the bombard has jumped `w` seconds after firing: a hard kick, then a slow creep back. */
export function recoilAt(w: number): number {
  if (w <= 0 || w >= RECOIL_SEC) return 0;
  const kick = 0.06;
  if (w < kick) {
    const u = w / kick;
    return RECOIL_DIST * u * (2 - u);
  }
  return RECOIL_DIST * (1 - THREE.MathUtils.smoothstep(w, kick, RECOIL_SEC));
}

/** Power and aim the bombard is held at `tSec` into a shot (it is raised to them, then lowered back). */
export function aimStateAt(tSec: number, shot: LaunchShot): { power: number; aim: number; recoil: number; kick: number } {
  const power = THREE.MathUtils.clamp(shot.power, 0, 1);
  const aim = THREE.MathUtils.clamp(shot.aimRad ?? 0, -L.maxAimRad, L.maxAimRad);
  if (tSec < shot.windUpSec) {
    const s = THREE.MathUtils.smoothstep(tSec, 0, shot.windUpSec);
    return { power: power * s, aim: aim * s, recoil: 0, kick: 0 };
  }
  const w = tSec - shotReleaseSec(shot);
  if (w < RECOIL_SEC + HOLD_SEC) {
    // The muzzle jumps up a little as it fires and settles back as the bombard creeps forward
    const kick = w > 0 ? 3 * DEG * Math.exp(-w / 0.18) * Math.min(1, w / 0.04) : 0;
    return { power, aim, recoil: recoilAt(w), kick };
  }
  const s = 1 - THREE.MathUtils.smoothstep(w, RECOIL_SEC + HOLD_SEC, RECOIL_SEC + HOLD_SEC + RETURN_SEC);
  return { power: power * s, aim: aim * s, recoil: 0, kick: 0 };
}

/** The bombard's pose (its group relative to rest at the axle) for a pull, aim, recoil and muzzle kick. */
export function cannonPoseInto(
  power: number,
  aimRad: number,
  recoil: number,
  kick: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion
): void {
  barrelQuatInto(elevationFor(power) + kick, aimRad, outQuat);
  outPos.set(PIVOT.x - Math.cos(aimRad) * recoil, PIVOT.y, Math.sin(aimRad) * recoil);
}
