import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

/**
 * Geometry of Laidynė, the oak slingshot: a Y-shaped fork stands at the near end (+z) of a sandy
 * walled field with a hanging linen backstop at its far end (-z). The leather pouch holds the dice
 * between the fork's two rubber bands. Private to the slingshot stage.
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
  /** Furthest the pouch can be pulled back (world units towards the thrower): the rubber bands stretch a long way. */
  maxPull: 16,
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
/** Pull (world units on the drag plane) that draws the sling fully: a little more than the pouch moves, so it follows the finger. */
export const FULL_DRAW_DRAG = L.maxPull * 1.25;

/** How fast a shot of `power` leaves the pouch (before the crypto jitter), and how steeply. */
export function launchSpeed(power: number): number {
  return THREE.MathUtils.lerp(8.5, 21.5, THREE.MathUtils.clamp(power, 0, 1));
}
export function launchElevation(power: number): number {
  return THREE.MathUtils.lerp(0.5, 0.32, THREE.MathUtils.clamp(power, 0, 1));
}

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

/** How long the bands take to snap the pouch from full draw to just past the fork. */
export function snapSec(power: number): number {
  return THREE.MathUtils.lerp(0.2, 0.34, THREE.MathUtils.clamp(power, 0, 1));
}
const WOBBLE_SEC = 1.8;
/** The bands' follow-through after letting go: how fast it dies away and how fast it bounces. */
const WOBBLE_DAMP = 3.0;
const WOBBLE_RATE = 11.0;

export function shotReleaseSec(shot: LaunchShot): number {
  return shot.windUpSec + snapSec(shot.power);
}

export function shotDurationSec(shot: LaunchShot): number {
  return shotReleaseSec(shot) + WOBBLE_SEC;
}

/**
 * How far the pouch is pulled back (negative: whipped forward past the fork) `tSec` into a shot.
 * The snap eases into the moment of letting go at the dice's own launch speed, so they leave the
 * pouch without a jolt; the stretched rubber then carries the pouch on past the fork and it bounces
 * back and forth to rest.
 */
export function pullAt(tSec: number, shot: LaunchShot): number {
  const power = THREE.MathUtils.clamp(shot.power, 0, 1);
  const p = power * L.maxPull;
  if (tSec < shot.windUpSec) return p * THREE.MathUtils.smoothstep(tSec, 0, shot.windUpSec);
  const snap = snapSec(power);
  const t = tSec - shot.windUpSec;
  const releaseSpeed = launchSpeed(power) * Math.cos(launchElevation(power));
  if (t < snap) {
    // Cubic from rest (no speed) at full draw to the launch speed at the release point
    const u = t / snap;
    const span = p + L.overshoot;
    const m = Math.min(2.5, (releaseSpeed * snap) / Math.max(span, 1e-6));
    const f = u * u * (3 - 2 * u) + m * u * u * (u - 1);
    return p - span * f;
  }
  const w = t - snap;
  if (w >= WOBBLE_SEC) return 0;
  // Damped bounce that starts at the release point moving forward at the release speed
  const a = -L.overshoot;
  const b = (WOBBLE_DAMP * a - releaseSpeed) / WOBBLE_RATE;
  return Math.exp(-WOBBLE_DAMP * w) * (a * Math.cos(WOBBLE_RATE * w) + b * Math.sin(WOBBLE_RATE * w));
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * The pouch's pose (relative to rest) pulled back by `pull` and aimed by `aimRad`. Drawn back, it
 * sags a little under the dice, never more than a unit, so even a full draw stays well clear of the
 * ground; whipped forward past the fork it keeps its height.
 */
export function pouchPoseInto(pull: number, aimRad: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outPos.set(
    L.pouchRestX + Math.sin(aimRad) * pull,
    L.pouchRestY - (1 - Math.exp(-Math.max(0, pull) / 3)),
    L.pouchRestZ + Math.cos(aimRad) * pull
  );
  outQuat.setFromAxisAngle(Y_AXIS, aimRad);
}

/** Unit direction a shot aimed by `aimRad` flies in (horizontal; +aim is to the left). */
export function shotDirInto(aimRad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(aimRad), 0, -Math.cos(aimRad));
}
