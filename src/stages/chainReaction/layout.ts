import * as THREE from 'three';

/**
 * Geometry of Grandininė Reakcija, the chain-reaction contraption: a brass ball runs down a rail
 * and drops onto a seesaw, whose striker knocks over a row of dominoes; the last one tips a lever
 * that draws the bolt from under the hopper's trapdoor, which falls open under the dice. The dice
 * drop onto a running belt that carries them to a fanned chute and down onto a landing felt. The
 * machine is simulated with the dice (see chainRig.ts). Private to the stage.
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

/**
 * The fixed beats of a roll. Everything between the ball's release and the trapdoor opening is
 * simulated (the trapdoor opens at about 2.5 s); these only start the machine, the belt, and the
 * reset that puts every part back where it started.
 */
export const T = {
  ballRelease: 0.05,
  beltStart: 2.4,
  flapsClose: 5.6,
  flapsClosed: 6.4,
  resetStart: 6.2,
  resetEnd: 7.0,
} as const;

/** Just short of hanging straight down: open any further and the left flap would swing past the belt's end. */
export const FLAP_OPEN_RAD = 1.55;

/** A flap's hinge and how it swings: the left one's free end is towards +x, the right one's towards -x. */
export const FLAPS = [
  { hingeX: L.hopperX0, dir: 1 },
  { hingeX: L.hopperX1, dir: -1 },
] as const;
export const FLAP_LEN = (L.hopperX1 - L.hopperX0) * 0.5;
export const FLAP_THICK = 0.14;
/** The tab at each flap's free end, past the hopper's back wall, that rests on the bolt. */
export const FLAP_TAB_LEN = 0.42;
export const FLAP_TAB_DEPTH = 0.36;

// ---- The machine along the back (all of it at z = machineZ) ----

export const BALL_R = 0.34;
/** The ball's centre at the rail's top (where it waits) and where it runs off the rail's end. */
export const RAIL_TOP = new THREE.Vector3(-15.2, 12.8, L.machineZ);
export const RAIL_BOTTOM = new THREE.Vector3(-11.0, 10.8, L.machineZ);
/** The rail's two rods: either side of the ball, below its centre (radius + rod radius from it). */
export const RAIL_ROD_R = 0.05;
export const RAIL_ROD_HALF_GAP = 0.22;
export const RAIL_ROD_DROP = Math.sqrt((BALL_R + RAIL_ROD_R) ** 2 - RAIL_ROD_HALF_GAP ** 2);

export const SEESAW_PIVOT = new THREE.Vector3(-10.7, 9.3, L.machineZ);
export const SEESAW_HALF = 1.6;
/** The seesaw's tilt at rest (radians, + is its right end up, weighted down at the left). */
export const SEESAW_REST = 0.22;
/** The striker post on its right end, which knocks the first domino as that end comes down. */
export const STRIKER_X = 1.48;
export const STRIKER_H = 0.86;
/** The low lip that closes the basket the ball lands in, between it and the striker. */
export const STRIKER_LIP_X = 0.55;
export const STRIKER_LIP_H = 0.16;

export const DOMINO_SHELF_Y = 9.0;
export const DOMINO_COUNT = 6;
/** Left face of the first domino; they stand DOMINO_GAP apart and topple towards +x. */
export const DOMINO_X0 = -9.0;
export const DOMINO_GAP = 0.7;
export const DOMINO_H = 1.05;
export const DOMINO_THICK = 0.16;
export const DOMINO_DEPTH = 0.62;
export const SHELF_X0 = DOMINO_X0 - 0.05;

/** The trip lever: top-heavy, leaning back on its stop until the last domino pushes it over. */
export const LEVER_PIVOT = new THREE.Vector3(DOMINO_X0 + DOMINO_COUNT * DOMINO_GAP + 0.25, 8.75, L.machineZ);
export const LEVER_REST = 0.06;
export const LEVER_TRIPPED = -0.6;
export const LEVER_ARM_DOWN = 0.7;
export const SHELF_X1 = LEVER_PIVOT.x - 0.3;

/** The bolt under the flaps' tabs; the lever's pull rod draws it back (-z) as the lever falls. */
export const BOLT_REST = new THREE.Vector3((L.hopperX0 + L.hopperX1) * 0.5, L.hopperFloorY - FLAP_THICK - 0.06, -L.hopperHalfZ - FLAP_TAB_DEPTH * 0.5);
export const BOLT_HALF = { x: 0.45, y: 0.06, z: 0.2 };
export const BOLT_TRAVEL = 0.62;

/** How far the bolt is drawn back (0 home .. 1 fully out) with the lever at `angle`. */
export function boltDrawFor(leverAngle: number): number {
  return THREE.MathUtils.clamp((LEVER_REST - leverAngle) / (LEVER_REST - LEVER_TRIPPED), 0, 1);
}

/** The rig's bodies, in the order they are simulated and recorded. */
export const RIG = {
  ball: 0,
  seesaw: 1,
  domino0: 2,
  lever: 2 + DOMINO_COUNT,
  bolt: 3 + DOMINO_COUNT,
  flap0: 4 + DOMINO_COUNT,
  count: 6 + DOMINO_COUNT,
} as const;

const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Rest pose of rig body `i` (the pose of its origin: a pivot, hinge or toppling edge). */
export function rigRestPoseInto(i: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  outQuat.identity();
  if (i === RIG.ball) {
    outPos.copy(RAIL_TOP);
  } else if (i === RIG.seesaw) {
    outPos.copy(SEESAW_PIVOT);
    outQuat.setFromAxisAngle(Z_AXIS, SEESAW_REST);
  } else if (i < RIG.lever) {
    // A domino's origin is its foot's leading (+x) edge, the edge it topples over
    outPos.set(DOMINO_X0 + (i - RIG.domino0) * DOMINO_GAP + DOMINO_THICK, DOMINO_SHELF_Y, L.machineZ);
  } else if (i === RIG.lever) {
    outPos.copy(LEVER_PIVOT);
    outQuat.setFromAxisAngle(Z_AXIS, LEVER_REST);
  } else if (i === RIG.bolt) {
    outPos.copy(BOLT_REST);
  } else {
    outPos.set(FLAPS[i - RIG.flap0]!.hingeX, L.hopperFloorY, 0);
  }
}

/** The turn (radians, about z) of a pose that only turns about z. */
export function zAngleOf(q: { z: number; w: number }): number {
  return 2 * Math.atan2(q.z, q.w);
}
