import * as THREE from 'three';

/**
 * Geometry and timeline of Grandininė Reakcija, the chain-reaction contraption: a brass ball runs
 * down a rail, tips a seesaw, topples a row of dominoes and trips a lever that opens the hopper's
 * trapdoor; the dice drop onto a running belt that carries them to a fanned chute and down onto a
 * landing felt. The machine runs on a fixed timeline (the same every roll); only the trapdoor and
 * the belt touch the dice. Private to the stage.
 */
export const CHAIN_LAYOUT = {
  // The hopper the dice wait in: its floor is the trapdoor, two flaps hinged at its sides
  hopperX0: -9.5,
  hopperX1: -4.5,
  hopperHalfZ: 2.1,
  hopperFloorY: 6.0,
  hopperTopY: 9.2,

  // The belt under it, running towards +x
  beltX0: -9.7,
  beltX1: 1.0,
  beltTopY: 2.0,
  beltHalfZ: 2.5,
  beltSpeed: 3.6,

  // The fanned chute from the belt's end down to the felt
  chuteTopX: 1.0,
  chuteTopY: 1.4,
  chuteFootX: 5.2,

  // The waxed oak landing (floor y = 0)
  feltX1: 14.6,
  feltHalfZ: 5.0,

  // The machine along the back (z), above the hopper
  machineZ: -4.2,
} as const;

const L = CHAIN_LAYOUT;

export const HOPPER_CX = (L.hopperX0 + L.hopperX1) * 0.5;
export const FELT_CX = (L.chuteFootX + L.feltX1) * 0.5;
export const FELT_HALF_X = (L.feltX1 - L.chuteFootX) * 0.5;

/** On the felt, `margin` in from its walls (its near edge is the chute's foot, a seam, not a wall). */
export function isOnFelt(x: number, z: number, margin = 0): boolean {
  return x >= L.chuteFootX - 0.1 && x <= L.feltX1 - margin && Math.abs(z) <= L.feltHalfZ - margin;
}

/** Two layers of five by three dice in the hopper. */
export const HOPPER_COLS = 5;
export const HOPPER_ROWS = 3;
export const HOPPER_CAPACITY = HOPPER_COLS * HOPPER_ROWS * 2;

/** Slot `i` in the hopper, bottom layer first. */
export function hopperSlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const perLayer = HOPPER_COLS * HOPPER_ROWS;
  const layer = Math.floor(i / perLayer) % 2;
  const k = i % perLayer;
  const col = k % HOPPER_COLS;
  const row = Math.floor(k / HOPPER_COLS);
  return out.set(HOPPER_CX + (col - (HOPPER_COLS - 1) * 0.5) * 0.98, L.hopperFloorY + 0.46 + layer * 1.0, (row - 1) * 1.3);
}

// ---- The timeline (seconds into the roll) ----

export const T = {
  ballStart: 0.25,
  ballRailEnd: 1.0,
  ballOnSeesaw: 1.2,
  seesawTipped: 1.42,
  ballInCup: 1.9,
  firstDomino: 1.42,
  dominoStep: 0.13,
  dominoFall: 0.22,
  leverStart: 2.25,
  leverEnd: 2.45,
  flapsOpen: 2.5,
  flapsOpened: 2.85,
  flapsClose: 5.6,
  flapsClosed: 6.4,
  beltStart: 2.4,
  resetStart: 6.2,
  resetEnd: 7.0,
} as const;

export const SCRIPT_SEC = T.resetEnd;
/** Just short of hanging straight down: open any further and the left flap would swing past the belt's end. */
export const FLAP_OPEN_RAD = 1.55;

/** How far open the trapdoor is (radians) `t` into a roll: shut at rest and again after the script. */
export function flapAngleAt(t: number): number {
  if (t <= T.flapsOpen || t >= T.flapsClosed) return 0;
  if (t < T.flapsOpened) {
    const u = (t - T.flapsOpen) / (T.flapsOpened - T.flapsOpen);
    return FLAP_OPEN_RAD * u * u; // dropping open under its own weight
  }
  if (t < T.flapsClose) return FLAP_OPEN_RAD;
  return FLAP_OPEN_RAD * (1 - THREE.MathUtils.smoothstep(t, T.flapsClose, T.flapsClosed));
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** A flap's hinge and how it swings: the left one's free end is towards +x, the right one's towards -x. */
export const FLAPS = [
  { hingeX: L.hopperX0, dir: 1 },
  { hingeX: L.hopperX1, dir: -1 },
] as const;
export const FLAP_LEN = (L.hopperX1 - L.hopperX0) * 0.5;
export const FLAP_THICK = 0.14;

/** A flap's pose: its body origin is the hinge; swinging open turns its free end down. */
export function flapPoseInto(flap: (typeof FLAPS)[number], t: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outPos.set(flap.hingeX, L.hopperFloorY, 0);
  outQuat.setFromAxisAngle(Z_AXIS, -flap.dir * flapAngleAt(t));
}

// ---- The machine's visual links, posed from the same clock ----

export const RAIL_TOP = new THREE.Vector3(-15.2, 12.4, L.machineZ);
export const RAIL_BOTTOM = new THREE.Vector3(-12.6, 10.3, L.machineZ);
export const SEESAW_PIVOT = new THREE.Vector3(-11.1, 9.1, L.machineZ);
export const SEESAW_HALF = 1.6;
export const SEESAW_REST = 0.22;
export const CUP = new THREE.Vector3(-13.4, 8.2, L.machineZ);
export const DOMINO_SHELF_Y = 9.0;
export const DOMINO_COUNT = 6;
export const DOMINO_X0 = -9.0;
export const DOMINO_GAP = 0.7;
export const DOMINO_H = 1.05;
export const DOMINO_THICK = 0.16;
/** How far a toppled domino leans (radians): its top resting on the next one. */
const DOMINO_LEAN = 0.62;
export const LEVER_PIVOT = new THREE.Vector3(DOMINO_X0 + DOMINO_COUNT * DOMINO_GAP + 0.25, 8.75, L.machineZ);
export const BALL_R = 0.34;

function reset(t: number): number {
  return THREE.MathUtils.smoothstep(t, T.resetStart, T.resetEnd);
}

/** The seesaw's tilt (radians, + is its left end up). */
export function seesawAngleAt(t: number): number {
  const tipped = THREE.MathUtils.smoothstep(t, T.ballOnSeesaw, T.seesawTipped);
  return THREE.MathUtils.lerp(SEESAW_REST, -SEESAW_REST, tipped * (1 - reset(t)));
}

/** Domino `i`'s lean (radians, toppling towards +x). */
export function dominoAngleAt(i: number, t: number): number {
  const start = T.firstDomino + i * T.dominoStep;
  const fall = THREE.MathUtils.smoothstep(t, start, start + T.dominoFall);
  // Each comes to rest leaning on the next one (the last on the lever)
  return -DOMINO_LEAN * fall * (1 - reset(t));
}

/** The lever's swing (radians). */
export function leverAngleAt(t: number): number {
  return -0.6 * THREE.MathUtils.smoothstep(t, T.leverStart, T.leverEnd) * (1 - reset(t));
}

/** The ball's centre: down the rail, onto the seesaw, into the cup, and lifted back up to the top. */
export function ballPosInto(t: number, out: THREE.Vector3): THREE.Vector3 {
  const seesawLeft = (angle: number) =>
    out.set(SEESAW_PIVOT.x - Math.cos(angle) * (SEESAW_HALF - 0.3), SEESAW_PIVOT.y + Math.sin(angle) * (SEESAW_HALF - 0.3) + BALL_R + 0.08, L.machineZ);
  if (t <= T.ballStart || t >= T.resetEnd) return out.copy(RAIL_TOP);
  if (t < T.ballRailEnd) {
    const u = (t - T.ballStart) / (T.ballRailEnd - T.ballStart);
    return out.copy(RAIL_TOP).lerp(RAIL_BOTTOM, u * u);
  }
  if (t < T.ballOnSeesaw) {
    const u = (t - T.ballRailEnd) / (T.ballOnSeesaw - T.ballRailEnd);
    const target = seesawLeft(SEESAW_REST).clone();
    return out.copy(RAIL_BOTTOM).lerp(target, u).setY(THREE.MathUtils.lerp(RAIL_BOTTOM.y, target.y, u * u));
  }
  if (t < T.seesawTipped) return seesawLeft(seesawAngleAt(t));
  if (t < T.ballInCup) {
    const from = seesawLeft(-SEESAW_REST).clone();
    const u = (t - T.seesawTipped) / (T.ballInCup - T.seesawTipped);
    return out.copy(from).lerp(CUP, u).setY(THREE.MathUtils.lerp(from.y, CUP.y, u * u));
  }
  if (t < T.resetStart) return out.copy(CUP);
  return out.copy(CUP).lerp(RAIL_TOP, reset(t));
}
