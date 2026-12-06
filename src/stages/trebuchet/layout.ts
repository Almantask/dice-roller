/**
 * Geometry and the motion of the Trebušetas: a tall timber trebuchet at the back (-x) end of a
 * fenced field. Its long arm rests raised, the dice heaped in the sling's pouch hanging from its
 * end; the player pulls the pouch to lower the arm, and let go, the hanging counterweight drops, the
 * arm whips up over the top and the dice soar high and drop into the field (+x). Private to the
 * trebuchet stage. +Z faces the camera.
 */
import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

const DEG = Math.PI / 180;

export const TREBUCHET_LAYOUT = {
  /** The axle on top of the A-frames. The arm (staging group) turns about it. */
  pivotX: -14.5,
  pivotY: 8.2,
  pivotZ: 0,
  /** Axle to the sling hook on the long end, and to the counterweight hinge on the short end. */
  longArm: 6.8,
  shortArm: 2.6,
  /** Axle to the pouch along the arm (arm plus the sling), and how far the pouch hangs below that line at rest. */
  pouchRadius: 9.0,
  pouchSag: 1.0,
  /** Elevation of the long arm (pointing back, -x) at rest, raised, and how far a full pull lowers it. */
  restAngle: -5 * DEG,
  maxPullAngle: 35 * DEG,
  /** Where the arm comes to a stop after a shot, over the top and leaning towards the field. */
  stopAngle: 110 * DEG,
  /** The flattest throw (weak shots); stronger shots are thrown steeper so they still land in the field. */
  minElevation: 42 * DEG,
  maxElevation: 88 * DEG,

  /** Inner half-size of the square pouch, its leather wall height and the pouch base thickness. */
  pouchHalf: 1.8,
  pouchWallH: 0.5,
  pouchWallT: 0.12,
  pouchFloorT: 0.18,
  /** Dice heap in the pouch: grid step, first layer height above the floor, layer step. */
  heapStep: 0.82,
  heapFloorH: 0.42,
  heapLayerH: 0.6,
  /** Height of the heap's centre above the pouch floor. */
  heapCenterH: 0.9,

  /** The fenced field the dice land in (floor y = 0): 90 long and 44 wide, four times the catapult's. */
  fieldMinX: -10.5,
  fieldMaxX: 79.5,
  fieldHalfZ: 22,
  fenceH: 1.0,
  fenceT: 0.3,
  /** Where the steepened throws aim their first landing: shots that would carry further are thrown higher. */
  aimX: 30,
} as const;

const L = TREBUCHET_LAYOUT;
const GRAVITY = 25;

export const FIELD_CENTER_X = (L.fieldMinX + L.fieldMaxX) * 0.5;
export const FIELD_HALF_X = (L.fieldMaxX - L.fieldMinX) * 0.5;

/** The axle: the arm (staging group) turns about it and never moves off it. */
export const PIVOT = new THREE.Vector3(L.pivotX, L.pivotY, L.pivotZ);

/** Whether (x, z) lies on the field inside the fence. */
export function isInsideField(x: number, z: number): boolean {
  return x >= L.fieldMinX && x <= L.fieldMaxX && Math.abs(z) <= L.fieldHalfZ;
}

/** Direction from the axle out along the long arm at elevation `angle` (pointing back, -x, at 0). */
export function armDirectionInto(angle: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.cos(angle), Math.sin(angle), 0);
}

/** Centre of the pouch's floor at rest, hanging a little below the arm's line; the pouch lies level there. */
export const POUCH_FLOOR_REST = PIVOT.clone()
  .addScaledVector(armDirectionInto(L.restAngle, new THREE.Vector3()), L.pouchRadius)
  .add(new THREE.Vector3(0, -L.pouchSag, 0));

/** Dice heaped this many layers deep: 4 × 4, 3 × 3, 2 × 2, 1 (30 in all). */
const HEAP_LAYERS = [16, 9, 4, 1];

/**
 * Where die `i` of `n` waits in the pouch: `a` along x, `c` along z and `h` above the floor. Up to
 * 16 dice lie in one centred layer; more are heaped into a pyramid, each layer in the hollows below.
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

/** World position of pouch slot `i` of `n` with the arm at rest (zero allocation). */
export function pouchSlotRestInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const { a, c, h } = heapSlotLocal(i, n);
  return out.set(POUCH_FLOOR_REST.x + a, POUCH_FLOOR_REST.y + h, L.pivotZ + c);
}

// ---- Power: how hard the dice leave, and how steeply ----

/**
 * Speed of the heap when the sling lets go, for a shot of `power`. The wind-up spans 13 to 48
 * (five times the old catapult's 10.5 to 17.5), rising slowly at first so light shots stay easy to judge.
 */
export function releaseSpeed(power: number): number {
  return 13 + 35 * Math.pow(THREE.MathUtils.clamp(power, 0, 1), 1.6);
}

const tmpPoint = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

/** Centre of the heap in the pouch with the arm at elevation `angle` (zero allocation). */
export function heapCenterAtInto(angle: number, out: THREE.Vector3): THREE.Vector3 {
  armQuatInto(angle, tmpQuat);
  return out.set(0, L.heapCenterH, 0).add(POUCH_FLOOR_REST).sub(PIVOT).applyQuaternion(tmpQuat).add(PIVOT);
}

/** Where a throw at `speed` and `elevation` first comes down (x), released from the pouch at that moment. */
export function landingX(speed: number, elevation: number): number {
  heapCenterAtInto(Math.PI / 2 - elevation, tmpPoint);
  const x0 = tmpPoint.x;
  const y0 = tmpPoint.y;
  const vx = speed * Math.cos(elevation);
  const vy = speed * Math.sin(elevation);
  const t = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, y0))) / GRAVITY;
  return x0 + vx * t;
}

const elevationCache = new Map<number, number>();

/**
 * Elevation the dice are thrown at: the flattest (42°) while that still comes down short of the
 * aim point, steeper (up to 88°) for stronger shots so they climb high and drop into the field.
 */
export function releaseElevation(power: number): number {
  const cached = elevationCache.get(power);
  if (cached !== undefined) return cached;
  const v = releaseSpeed(power);
  let result: number = L.minElevation;
  if (landingX(v, L.minElevation) > L.aimX) {
    let lo: number = L.minElevation;
    let hi: number = L.maxElevation;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) * 0.5;
      if (landingX(v, mid) > L.aimX) lo = mid;
      else hi = mid;
    }
    result = hi;
  }
  if (elevationCache.size > 256) elevationCache.clear();
  elevationCache.set(power, result);
  return result;
}

/** Arm angle at which the sling lets go: the pouch is then travelling at the release elevation. */
export function releaseAngle(power: number): number {
  return Math.PI / 2 - releaseElevation(power);
}

// ---- The shot: wind back, swing, let go, follow through over the top, wind back down ----

/** Arm elevation lowered by a pull of `power`. */
export function drawnAngle(power: number): number {
  return L.restAngle - THREE.MathUtils.clamp(power, 0, 1) * L.maxPullAngle;
}

/** Seconds from the start of the swing (arm wound back) to the release: shorter for harder shots. */
export function swingSec(power: number): number {
  return THREE.MathUtils.lerp(0.85, 0.42, THREE.MathUtils.clamp(power, 0, 1));
}

const BRAKE_SEC = 0.65;
const HOLD_SEC = 0.45;
const RETURN_SEC = 1.8;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + swingSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + BRAKE_SEC + HOLD_SEC + RETURN_SEC;
}

/**
 * Cubic from `a` (at rest) to `b`, arriving with slope `w` (per unit of u), or leaving with slope
 * `w` and arriving at rest when `leave` is set. Slopes are kept small enough not to overshoot.
 */
function hermite(u: number, a: number, b: number, w: number, leave: boolean): number {
  const d = b - a;
  const s = Math.min(w, 2.9 * Math.abs(d));
  if (leave) return a + s * u + (3 * d - 2 * s) * u * u + (s - 2 * d) * u * u * u;
  return a + (3 * d - s) * u * u + (s - 2 * d) * u * u * u;
}

/** Arm elevation `tSec` after a shot starts. */
export function armAngleAt(tSec: number, shot: LaunchShot): number {
  const drawn = drawnAngle(shot.power);
  let t = tSec;
  if (t < shot.windUpSec) {
    return L.restAngle + (drawn - L.restAngle) * THREE.MathUtils.smoothstep(t, 0, shot.windUpSec);
  }
  t -= shot.windUpSec;
  const omega = releaseSpeed(shot.power) / L.pouchRadius;
  const rel = releaseAngle(shot.power);
  const swing = swingSec(shot.power);
  if (t < swing) return hermite(t / swing, drawn, rel, omega * swing, false);
  t -= swing;
  if (t < BRAKE_SEC) return hermite(t / BRAKE_SEC, rel, L.stopAngle, omega * BRAKE_SEC, true);
  t -= BRAKE_SEC + HOLD_SEC;
  if (t < 0) return L.stopAngle;
  if (t < RETURN_SEC) return L.stopAngle + (L.restAngle - L.stopAngle) * THREE.MathUtils.smoothstep(t, 0, RETURN_SEC);
  return L.restAngle;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** The arm's rotation (relative to rest) at elevation `angle`: raising the arm turns it clockwise seen from +z. */
export function armQuatInto(angle: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.setFromAxisAngle(Z_AXIS, -(angle - L.restAngle));
}

/** Direction the pouch travels in at arm elevation `angle`. */
export function swingDirectionInto(angle: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(angle), Math.cos(angle), 0);
}

/** Pull (world units) that lowers the arm fully. */
export const FULL_DRAW_DRAG = 5.5;
