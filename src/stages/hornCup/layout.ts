/**
 * Geometry and the scripted motion of the Ragų Taurė horn cup that hangs over the right-hand edge
 * of the oak table, plus its antler rack. Private to the horn-cup stage. +Z faces the camera.
 */
import * as THREE from 'three';

export const HORN_LAYOUT = {
  /** Inner half-size of the (square) cup cavity in x and z, its depth and wall thickness. */
  cupInnerHalf: 1.5,
  cupInnerH: 2.8,
  cupWall: 0.2,
  /** The pour lip the cup tips about: its left outer top edge, just inside the table's right wall. */
  pivotX: 3.1,
  pivotY: 5.0,
  pivotZ: 0,
  /** The table's right wall is lowered to here so the cup can hang above it. */
  rightWallTopY: 1.9,
  ceilingY: 13.5,

  // Antler rack beside the table: 3 columns × 10 rows of pegged slots
  rackCols: [7.35, 8.3, 9.25],
  rackRows: 10,
  rackSlotStepZ: 0.95,
  rackTopY: 0.55,
} as const;

/** Rest pose of the cup's inner floor centre (the staging group's origin). */
export const CUP_REST_POS = new THREE.Vector3(
  HORN_LAYOUT.pivotX + HORN_LAYOUT.cupWall + HORN_LAYOUT.cupInnerHalf,
  HORN_LAYOUT.pivotY - HORN_LAYOUT.cupInnerH,
  HORN_LAYOUT.pivotZ
);

/** Most dice loaded for one shake-and-tip; larger casts pour in successive volleys. */
export const VOLLEY_SIZE = 8;
/** Seconds a die spends hopping from the rack into the cup. */
export const HORN_HOP_SEC = 0.4;
export const LOAD_STAGGER_SEC = 0.03;

/** One volley's timeline (seconds from its start). */
const T = {
  lidCloseStart: 0.85,
  lidCloseEnd: 1.0,
  shakeStart: 1.0,
  shakeEnd: 1.9,
  lidOpenEnd: 2.05,
  tipStart: 2.05,
  tipEnd: 2.6,
  holdEnd: 3.2,
  returnEnd: 3.75,
};
export const VOLLEY_PERIOD_SEC = 3.8;
const TIP_ANGLE = (120 * Math.PI) / 180;

export function volleyCount(n: number): number {
  return Math.max(1, Math.ceil(n / VOLLEY_SIZE));
}

/** Seconds after the batch starts at which die `i` enters the cup. */
export function hornEntryDelaySec(i: number): number {
  const v = Math.floor(i / VOLLEY_SIZE);
  return v * VOLLEY_PERIOD_SEC + HORN_HOP_SEC + (i % VOLLEY_SIZE) * LOAD_STAGGER_SEC;
}

/** Local (cup-frame) start position of the `k`-th die of a volley: two layers of 2 × 2. */
export function cupSlotLocalInto(k: number, out: THREE.Vector3): THREE.Vector3 {
  const q = k % 4;
  const layer = Math.floor(k / 4) % 2;
  return out.set((q % 2 === 0 ? -1 : 1) * 0.72, 0.66 + layer * 1.4, (q < 2 ? -1 : 1) * 0.72);
}

const smooth = (a: number, b: number, t: number): number => THREE.MathUtils.smoothstep(t, a, b);

interface CupState {
  tipAngle: number;
  /** 0 = lid open, 1 = lid closed. */
  lidClosed: number;
  /** Shake progress in [0, 1], or -1 when not shaking. */
  shakeS: number;
}

function stateAt(tSec: number, n: number, out: CupState): CupState {
  out.tipAngle = 0;
  out.lidClosed = 0;
  out.shakeS = -1;
  const v = Math.floor(tSec / VOLLEY_PERIOD_SEC);
  if (tSec < 0 || v >= volleyCount(n)) return out;
  const tau = tSec - v * VOLLEY_PERIOD_SEC;
  out.lidClosed = smooth(T.lidCloseStart, T.lidCloseEnd, tau) * (1 - smooth(T.shakeEnd, T.lidOpenEnd, tau));
  if (tau >= T.shakeStart && tau <= T.shakeEnd) out.shakeS = (tau - T.shakeStart) / (T.shakeEnd - T.shakeStart);
  out.tipAngle = TIP_ANGLE * smooth(T.tipStart, T.tipEnd, tau) * (1 - smooth(T.holdEnd, T.returnEnd, tau));
  return out;
}

const state: CupState = { tipAngle: 0, lidClosed: 0, shakeS: -1 };
const PIVOT = new THREE.Vector3(HORN_LAYOUT.pivotX, HORN_LAYOUT.pivotY, HORN_LAYOUT.pivotZ);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const tipQuat = new THREE.Quaternion();
const shakeQuat = new THREE.Quaternion();
const shakeOffset = new THREE.Vector3();
const local = new THREE.Vector3();

/**
 * World pose of the cup's floor centre at `tSec`: rests upright, shakes with the lid closed, then
 * tips 120° about its pour lip so the dice fall onto the table, and swings back for the next volley.
 */
export function cupPoseAt(tSec: number, n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  stateAt(tSec, n, state);
  tipQuat.setFromAxisAngle(Z_AXIS, state.tipAngle);
  shakeOffset.set(0, 0, 0);
  shakeQuat.identity();
  if (state.shakeS >= 0) {
    const s = state.shakeS * (T.shakeEnd - T.shakeStart);
    const env = Math.sin(Math.PI * state.shakeS);
    shakeOffset.set(
      0.22 * env * Math.sin(2 * Math.PI * 4.2 * s),
      0.08 * env * Math.sin(2 * Math.PI * 5.1 * s),
      0.16 * env * Math.sin(2 * Math.PI * 3.3 * s + 1)
    );
    shakeQuat.setFromAxisAngle(X_AXIS, 0.07 * env * Math.sin(2 * Math.PI * 3.7 * s));
  }
  // Rotate the rest pose about the pour lip, then add the shake
  outPos.copy(CUP_REST_POS).sub(PIVOT).applyQuaternion(tipQuat).add(PIVOT).add(shakeOffset);
  outQuat.copy(tipQuat).multiply(shakeQuat);
}

/** Closed lid position in the cup frame, and where it swings to when open (clear of the mouth). */
const LID_CLOSED = new THREE.Vector3(0, HORN_LAYOUT.cupInnerH + 0.12, 0);
const LID_OPEN = new THREE.Vector3(3.6, HORN_LAYOUT.cupInnerH + 1.7, 0);

/** World pose of the cup's (invisible) lid, which only closes while the cup shakes. */
export function lidPoseAt(tSec: number, n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  cupPoseAt(tSec, n, outPos, outQuat);
  local.lerpVectors(LID_OPEN, LID_CLOSED, state.lidClosed).applyQuaternion(outQuat);
  outPos.add(local);
}

export function hornScriptDurationSec(n: number): number {
  return volleyCount(n) * VOLLEY_PERIOD_SEC;
}
