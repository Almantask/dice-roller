import * as THREE from 'three';

/**
 * Geometry of Tamsus Kambarys, the unlit room: a dark box with a glass roof and a glass front.
 * The dice drop in through a hatch in the roof; then the room's gravity drifts — onto the right
 * wall, up to the ceiling, onto the back wall — while three boards turn slowly in mid-air, and
 * settles back to plain down so the dice come to rest on the floor. Private to the stage.
 */
export const ROOM_LAYOUT = {
  halfX: 6.5,
  backZ: -6.5,
  frontZ: 5.0,
  ceilingY: 9.5,

  // The hatch in the roof the dice drop through, and the iron tray on the roof where they wait
  hatchZ: 1.4,
  trayZ: -3.2,
  trayY: 9.62,
  trayCols: 6,
  trayRows: 5,
  trayStep: 0.86,
} as const;

const L = ROOM_LAYOUT;

export const ROOM_CZ = (L.backZ + L.frontZ) * 0.5;
export const ROOM_HALF_Z = (L.frontZ - L.backZ) * 0.5;
export const ROOM_CAPACITY = L.trayCols * L.trayRows;

export function isOnFloor(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.halfX - margin && z >= L.backZ + margin && z <= L.frontZ - margin;
}

/** Slot `i` on the roof tray, front row first. */
export function traySlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % L.trayCols;
  const row = Math.floor(i / L.trayCols) % L.trayRows;
  return out.set((col - (L.trayCols - 1) * 0.5) * L.trayStep, L.trayY + 0.42, L.trayZ + 1.7 - row * L.trayStep);
}

export const ROOM_HOP_SEC = 0.4;
export const ROOM_STAGGER_SEC = 0.03;
export const ROOM_LANES = 3;

// ---- The drift: a fixed tour of the room's gravity, the same for every roll ----

/** Gravity points down until this, then tours the room... */
export const DRIFT_START = 1.4;
/** ...and is plain down again from here on: every die settles on true gravity. */
export const DRIFT_END = 5.6;
/** The boards turn over this span, then stand still on edge again. */
export const BOARDS_START = 1.2;
export const BOARDS_END = 5.4;

const DOWN = new THREE.Vector3(0, -1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const BACK = new THREE.Vector3(0, 0, -1);
/**
 * Down, tilted towards the front left: the dice the tour has gathered against the back right slide
 * out across the floor before down is plain down again, instead of heaping in that corner.
 */
const SPREAD = new THREE.Vector3(-0.24, -1, 0.31).normalize();

/** Keyframes of gravity's direction: [time, direction]; held between a key and the next one's ramp. */
const TOUR: readonly { from: number; to: number; a: THREE.Vector3; b: THREE.Vector3 }[] = [
  { from: DRIFT_START, to: 2.1, a: DOWN, b: RIGHT },
  { from: 2.4, to: 3.1, a: RIGHT, b: UP },
  { from: 3.4, to: 4.0, a: UP, b: BACK },
  { from: 4.3, to: 4.8, a: BACK, b: SPREAD },
  { from: 5.0, to: DRIFT_END, a: SPREAD, b: DOWN },
];

const qa = new THREE.Quaternion();

/** Unit direction of the room's gravity `t` seconds into a roll (pure: the same every replay). */
export function gravityDirInto(t: number, out: THREE.Vector3): THREE.Vector3 {
  if (t <= DRIFT_START || t >= DRIFT_END) return out.copy(DOWN);
  let current = DOWN;
  for (const leg of TOUR) {
    if (t < leg.from) return out.copy(current);
    if (t < leg.to) {
      const u = THREE.MathUtils.smoothstep(t, leg.from, leg.to);
      // Turn from a to b about their common perpendicular (they are always at right angles)
      qa.setFromUnitVectors(leg.a, leg.b);
      return out.copy(leg.a).applyQuaternion(new THREE.Quaternion().slerp(qa, u));
    }
    current = leg.b;
  }
  return out.copy(DOWN);
}

/** A board turning in mid-air about `axis` through `center`, standing on edge at rest. */
export interface RoomBoard {
  center: THREE.Vector3;
  axis: 'x' | 'z';
  halfLen: number;
  halfWidth: number;
  turns: number;
}

export const ROOM_BOARDS: readonly RoomBoard[] = [
  { center: new THREE.Vector3(0, 4.6, -2.6), axis: 'x', halfLen: 2.8, halfWidth: 1.1, turns: 1 },
  { center: new THREE.Vector3(-3.3, 4.0, 1.6), axis: 'z', halfLen: 2.3, halfWidth: 1.05, turns: -1 },
  { center: new THREE.Vector3(3.3, 5.3, 1.7), axis: 'z', halfLen: 2.3, halfWidth: 1.05, turns: 1 },
];
export const BOARD_HALF_THICK = 0.09;

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * A board's pose `t` into a roll. Its local frame: length along local x (or z for the 'z' boards,
 * whose length runs along z), width along local y, so at rest (angle 0) it stands on edge; during
 * the drift it turns `turns` whole times about its axis and stands on edge again.
 */
export function boardPoseInto(b: RoomBoard, t: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outPos.copy(b.center);
  const u = THREE.MathUtils.smoothstep(t, BOARDS_START, BOARDS_END);
  outQuat.setFromAxisAngle(b.axis === 'x' ? X_AXIS : Z_AXIS, u * b.turns * Math.PI * 2);
}

/** How lit the room is `t` into a roll: full while idle, a deep dusk while gravity wanders. */
export function roomLightAt(t: number): number {
  if (t <= 0) return 1;
  const down = THREE.MathUtils.smoothstep(t, 0.9, 1.6);
  const up = THREE.MathUtils.smoothstep(t, DRIFT_END - 0.6, DRIFT_END + 0.5);
  return 1 - 0.78 * down * (1 - up);
}
