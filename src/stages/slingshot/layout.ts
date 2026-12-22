import * as THREE from 'three';
import type { LaunchShot } from '../stageTypes';

/**
 * Geometry of Laidynė, the oak slingshot: a Y-shaped fork on a swivel stands in the middle of a
 * round sandy yard ringed by linen curtains. The leather pouch holds the dice between the fork's two
 * rubber bands; it can be pulled out in any direction, the fork swings round to face away from it,
 * and the dice fly the opposite way. Private to the slingshot stage.
 */
export const SLING_LAYOUT = {
  /** The fork's swivel stands at the yard's centre (x = z = 0). */
  forkJointY: 1.7,
  forkTipY: 5.4,
  /** The fork is much wider than the pouch, so the whole heap flies out between its arms without touching them. */
  forkHalfX: 3.9,

  /** The pouch's floor centre at rest, hanging just behind the fork (aim 0: behind is +z). */
  pouchRestX: 0,
  pouchRestY: 4.3,
  pouchRestZ: 0.9,
  /** Furthest the pouch can be pulled back (world units away from the fork): the rubber bands stretch a long way. */
  maxPull: 16,
  /** How far past its rest point the pouch whips forward when it lets go: the whole heap is through the fork by then. */
  overshoot: 2.2,

  // The round sandy yard (floor y = 0), ringed by curtains: wide enough for a full shot to fly and roll out in
  yardRadius: 50,
  curtainH: 3.0,
  /**
   * The sand banks gently up towards the curtains: a hard shot runs up it and back, so a full pouch
   * spreads out instead of piling against the linen. Gentle enough that a die can rest on it flat.
   */
  bankWidth: 7,
  bankH: 0.95,
  /** The swivel's stone footing and the oak stem: dice that drop short land round them. */
  stoneRadius: 1.15,
  stoneH: 0.75,
  stemRadius: 0.42,
} as const;

const L = SLING_LAYOUT;

export const POUCH_REST = new THREE.Vector3(L.pouchRestX, L.pouchRestY, L.pouchRestZ);
/** Pull (world units on the drag plane) that draws the sling fully: a little more than the pouch moves, so it follows the finger. */
export const FULL_DRAW_DRAG = L.maxPull * 1.25;

/**
 * How fast a shot of `power` leaves the pouch (before the crypto jitter), and how steeply: a short
 * draw lobs the dice a few paces, a full draw sends them sailing right across the yard to the
 * curtain on the far side.
 */
export function launchSpeed(power: number): number {
  return THREE.MathUtils.lerp(5, 31, THREE.MathUtils.clamp(power, 0, 1));
}
export function launchElevation(power: number): number {
  return THREE.MathUtils.lerp(0.45, 0.34, THREE.MathUtils.clamp(power, 0, 1));
}

/** Radius where the sand starts to bank up towards the curtains. */
export const BANK_START = L.yardRadius - L.bankWidth;

/** Height of the sand `r` from the yard's centre (flat, then banking up to the curtains). */
export function sandHeightAt(r: number): number {
  return Math.max(0, r - BANK_START) * (L.bankH / L.bankWidth);
}

/** Whether (x, z) is on the yard's sand (shrunk by `margin` from the curtains) and off the swivel's stone footing. */
export function isOnSand(x: number, z: number, margin = 0): boolean {
  const r = Math.hypot(x, z);
  return r <= L.yardRadius - margin && r >= L.stoneRadius;
}

/**
 * Aim and power of a drag on the pouch from `start` to `current` (on the drag plane): the pouch
 * follows the finger, the fork turns to face away from it, and the further it is from the fork the
 * harder the shot. Near the fork the pull is slack and the aim leans towards straight ahead.
 */
export function aimAndPowerFromDrag(start: THREE.Vector3, current: THREE.Vector3): { aim: number; power: number } {
  const x = L.pouchRestX + current.x - start.x;
  const z = L.pouchRestZ + current.z - start.z;
  const dist = Math.hypot(x, z);
  const restDist = Math.hypot(L.pouchRestX, L.pouchRestZ);
  return {
    aim: Math.atan2(x, z),
    power: THREE.MathUtils.clamp((dist - restDist) / FULL_DRAW_DRAG, 0, 1),
  };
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
 * The pouch's pose pulled back by `pull` and aimed by `aimRad`: its rest point swung round the fork's
 * swivel by the aim, then drawn straight out from the fork. Drawn back, it sags a little under the
 * dice, never more than a unit, so even a full draw stays well clear of the ground; whipped forward
 * past its rest point it keeps its height.
 */
export function pouchPoseInto(pull: number, aimRad: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  const out = L.pouchRestZ + pull;
  const s = Math.sin(aimRad);
  const c = Math.cos(aimRad);
  outPos.set(L.pouchRestX * c + s * out, L.pouchRestY - (1 - Math.exp(-Math.max(0, pull) / 3)), -L.pouchRestX * s + c * out);
  outQuat.setFromAxisAngle(Y_AXIS, aimRad);
}

/** Unit direction a shot aimed by `aimRad` flies in (horizontal; +aim is to the left, ±π straight back). */
export function shotDirInto(aimRad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(aimRad), 0, -Math.cos(aimRad));
}
