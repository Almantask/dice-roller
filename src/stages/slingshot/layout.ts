import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

/**
 * Geometry of Laidynė, the oak slingshot: a Y-shaped fork stands at the near end (+z) of a sandy
 * walled field with a hanging linen backstop at its far end (-z). The leather pouch holds the dice
 * between the fork's two straps. Private to the slingshot stage.
 */
export const SLING_LAYOUT = {
  forkZ: 6.0,
  forkJointY: 1.7,
  forkTipY: 4.1,
  /** The fork is wider than the pouch, so the pouch can be seen hanging between its tips. */
  forkHalfX: 2.6,

  /** The pouch's floor centre at rest, hanging just behind the fork. */
  pouchRestX: 0,
  pouchRestY: 3.3,
  pouchRestZ: 6.9,
  /** Furthest the pouch can be pulled back (world units towards the thrower). */
  maxPull: 3.2,
  /** How far past the fork line the pouch whips forward when it lets go. */
  overshoot: 0.5,
  /** Aim limit either side of straight down the field. */
  maxAimRad: THREE.MathUtils.degToRad(12),

  // The sandy field (floor y = 0)
  fieldHalfX: 8.0,
  fieldZBack: -24.0,
  fieldZFront: 3.8,
  fenceH: 0.9,
  backstopH: 6.0,
} as const;

const L = SLING_LAYOUT;

export const POUCH_REST = new THREE.Vector3(L.pouchRestX, L.pouchRestY, L.pouchRestZ);
export const FIELD_CENTER_Z = (L.fieldZBack + L.fieldZFront) * 0.5;
export const FIELD_HALF_Z = (L.fieldZFront - L.fieldZBack) * 0.5;
/** Pull (world units on the drag plane) that draws the sling fully. */
export const FULL_DRAW_DRAG = 4.0;

export function isInsideField(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.fieldHalfX - margin && z >= L.fieldZBack + margin && z <= L.fieldZFront - margin;
}

/** Slot `i` of `n` dice heaped in the pouch (relative to the world at rest; zero allocation). */
export function pouchSlotInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const step = 0.74;
  const layers = [
    { count: 16, side: 4, y: 0.42 },
    { count: 9, side: 3, y: 1.04 },
    { count: 4, side: 2, y: 1.66 },
    { count: 1, side: 1, y: 2.28 },
  ];
  let k = i;
  let remaining = n;
  for (const layer of layers) {
    const inLayer = Math.min(layer.count, Math.max(1, remaining));
    if (k < layer.count) {
      // A partly filled bottom layer is centred: a near-square grid of just the dice it holds
      const side = layer === layers[0] ? Math.min(layer.side, Math.ceil(Math.sqrt(inLayer))) : layer.side;
      const rows = Math.ceil(Math.min(inLayer, layer.count) / side);
      const col = k % side;
      const row = Math.floor(k / side);
      return out.set(
        L.pouchRestX + (col - (side - 1) * 0.5) * step,
        L.pouchRestY + layer.y,
        L.pouchRestZ + (row - (Math.max(rows, row + 1) - 1) * 0.5) * step
      );
    }
    k -= layer.count;
    remaining -= layer.count;
  }
  return out.copy(POUCH_REST).add(new THREE.Vector3(0, 2.9, 0));
}

// ---- The shot: pull back, snap forward past the fork, let go, wobble back to rest ----

export function snapSec(power: number): number {
  return THREE.MathUtils.lerp(0.16, 0.09, THREE.MathUtils.clamp(power, 0, 1));
}
const WOBBLE_SEC = 1.4;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + snapSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + WOBBLE_SEC;
}

/** How far the pouch is pulled back (negative: whipped forward past the fork) `tSec` into a shot. */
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
  if (w >= WOBBLE_SEC) return 0;
  return -L.overshoot * Math.exp(-4 * w) * Math.cos(9 * w);
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** The pouch's pose (relative to rest) pulled back by `pull` and aimed by `aimRad`. */
export function pouchPoseInto(pull: number, aimRad: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outPos.set(
    L.pouchRestX + Math.sin(aimRad) * pull,
    L.pouchRestY - 0.25 * Math.max(0, pull),
    L.pouchRestZ + Math.cos(aimRad) * pull
  );
  outQuat.setFromAxisAngle(Y_AXIS, aimRad);
}

/** Unit direction a shot aimed by `aimRad` flies in (horizontal; +aim is to the left). */
export function shotDirInto(aimRad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(aimRad), 0, -Math.cos(aimRad));
}
