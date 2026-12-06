/**
 * Geometry and the motion of the Katapulta: a timber throwing engine at the back (-x) end of a
 * fenced field. Its arm swings up about an axle; the dice wait heaped in the bucket at the arm's
 * end and fly down the field (+x) when the arm strikes its padded crossbar. Private to the
 * catapult stage. +Z faces the camera.
 */
import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

const DEG = Math.PI / 180;

export const CATAPULT_LAYOUT = {
  /** The axle the arm turns about. The staging group's origin sits here. */
  pivotX: -13,
  pivotY: 2.3,
  pivotZ: 0,
  /** Axle to the centre of the bucket's floor. */
  armLength: 4.4,
  /** Elevation of the arm (pointing back, -x) at rest, drawn back fully, at release and at the crossbar. */
  restAngle: 8 * DEG,
  maxPullAngle: 22 * DEG,
  releaseAngle: 48 * DEG,
  stopAngle: 76 * DEG,

  /** Inner half-size of the square bucket, its wall height and thickness. */
  bucketHalf: 1.8,
  bucketWallH: 0.75,
  bucketWallT: 0.16,
  bucketFloorT: 0.22,
  /** Dice heap in the bucket: grid step, first layer height above the floor, layer step. */
  heapStep: 0.82,
  heapFloorH: 0.42,
  heapLayerH: 0.6,

  /** The fenced field the dice land in (floor y = 0). */
  fieldMinX: -10.5,
  fieldMaxX: 12,
  fieldHalfZ: 5.5,
  fenceH: 1.0,
  fenceT: 0.3,
} as const;

const L = CATAPULT_LAYOUT;

export const FIELD_CENTER_X = (L.fieldMinX + L.fieldMaxX) * 0.5;
export const FIELD_HALF_X = (L.fieldMaxX - L.fieldMinX) * 0.5;

/** The axle: the arm (staging group) turns about it and never moves off it. */
export const PIVOT = new THREE.Vector3(L.pivotX, L.pivotY, L.pivotZ);

/** Whether (x, z) lies on the field inside the fence. */
export function isInsideField(x: number, z: number): boolean {
  return x >= L.fieldMinX && x <= L.fieldMaxX && Math.abs(z) <= L.fieldHalfZ;
}

// ---- The bucket's frame at rest: `along` points out along the arm, `up` out of the bucket ----

const ALONG_REST = new THREE.Vector3(-Math.cos(L.restAngle), Math.sin(L.restAngle), 0);
const UP_REST = new THREE.Vector3(Math.sin(L.restAngle), Math.cos(L.restAngle), 0);
/** Centre of the bucket's inner floor at rest. */
export const BUCKET_FLOOR_REST = PIVOT.clone().addScaledVector(ALONG_REST, L.armLength);

/** Dice heaped this many layers deep: 4 × 4, 3 × 3, 2 × 2, 1 (30 in all). */
const HEAP_LAYERS = [16, 9, 4, 1];

/**
 * Where die `i` of `n` waits in the bucket, in the bucket's own frame: `a` along the arm, `c`
 * across it (z) and `h` above the floor. Up to 16 dice lie in one centred layer; more are heaped
 * into a pyramid, each layer resting in the hollows of the one below.
 */
export function heapSlotLocal(i: number, n: number): { a: number; c: number; h: number } {
  const s = L.heapStep;
  if (n <= 16) {
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(n))));
    const rows = Math.max(1, Math.ceil(n / cols));
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { a: (col - (cols - 1) * 0.5) * s, c: (row - (rows - 1) * 0.5) * s, h: L.heapFloorH };
  }
  let k = 0;
  let j = i;
  while (k < HEAP_LAYERS.length - 1 && j >= HEAP_LAYERS[k]!) {
    j -= HEAP_LAYERS[k]!;
    k += 1;
  }
  const m = 4 - k;
  const col = j % m;
  const row = Math.floor(j / m) % m;
  return { a: (col - (m - 1) * 0.5) * s, c: (row - (m - 1) * 0.5) * s, h: L.heapFloorH + k * L.heapLayerH };
}

/** World position of bucket slot `i` of `n` with the arm at rest (zero allocation). */
export function bucketSlotRestInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const { a, c, h } = heapSlotLocal(i, n);
  return out.copy(BUCKET_FLOOR_REST).addScaledVector(ALONG_REST, a).addScaledVector(UP_REST, h).setZ(L.pivotZ + c);
}

// ---- The shot: wind back, swing, strike the crossbar, return ----

/** Speed of the bucket's floor centre when the dice leave it, for a shot of `power`. */
export function releaseSpeed(power: number): number {
  return 10.5 + 7 * THREE.MathUtils.clamp(power, 0, 1);
}

/** Arm elevation drawn back by `power`. */
export function drawnAngle(power: number): number {
  return L.restAngle - THREE.MathUtils.clamp(power, 0, 1) * L.maxPullAngle;
}

/** Seconds from the start of the swing (arm fully drawn) to the release, at constant angular acceleration. */
export function swingSec(power: number): number {
  return (2 * (L.releaseAngle - drawnAngle(power)) * L.armLength) / releaseSpeed(power);
}

/** Seconds the arm takes to brake from the release to the crossbar. */
function brakeSec(power: number): number {
  return (2 * (L.stopAngle - L.releaseAngle) * L.armLength) / releaseSpeed(power);
}

const HOLD_SEC = 0.3;
const RETURN_SEC = 1.3;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + swingSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + brakeSec(shot.power) + HOLD_SEC + RETURN_SEC;
}

/** Arm elevation `tSec` after a shot starts. */
export function armAngleAt(tSec: number, shot: LaunchShot): number {
  const drawn = drawnAngle(shot.power);
  let t = tSec;
  if (t < shot.windUpSec) {
    return L.restAngle + (drawn - L.restAngle) * THREE.MathUtils.smoothstep(t, 0, shot.windUpSec);
  }
  t -= shot.windUpSec;
  const swing = swingSec(shot.power);
  if (t < swing) {
    const u = t / swing;
    return drawn + (L.releaseAngle - drawn) * u * u;
  }
  t -= swing;
  const brake = brakeSec(shot.power);
  if (t < brake) {
    const omega = releaseSpeed(shot.power) / L.armLength;
    return L.releaseAngle + omega * t - (omega / (2 * brake)) * t * t;
  }
  t -= brake + HOLD_SEC;
  if (t < 0) return L.stopAngle;
  if (t < RETURN_SEC) return L.stopAngle + (L.restAngle - L.stopAngle) * THREE.MathUtils.smoothstep(t, 0, RETURN_SEC);
  return L.restAngle;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** The arm's rotation (relative to rest) at elevation `angle`: raising the arm turns it clockwise seen from +z. */
export function armQuatInto(angle: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.setFromAxisAngle(Z_AXIS, -(angle - L.restAngle));
}

/** Direction the bucket travels in at elevation `angle` (the throw direction at release). */
export function swingDirectionInto(angle: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(angle), Math.cos(angle), 0);
}

/** Field-ward horizontal pull (world units) that draws the arm back fully. */
export const FULL_DRAW_DRAG = 4.2;
