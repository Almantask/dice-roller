/**
 * Geometry of the Pilies Bokštas dice tower, its landing yard and the oak staging shelves.
 * Private to the dice-tower stage. +Z faces the camera; the open lattice front is the shaft's +Z wall.
 */

const SHAFT_HALF_W = 2.0; // inner shaft x in [-2.0, +2.0]
const SHAFT_Z_BACK = -3.95;
const SHAFT_Z_FRONT = -1.6; // inner shaft z in [-3.95, -1.60]
const WALL_T = 0.3;

const BAFFLE_THICK = 0.24;
const BAFFLE_SLOPE_RAD = (30 * Math.PI) / 180;
const BAFFLE_RUN = 1.95; // horizontal reach from the wall it hangs on; leaves a ~2.05 drop gap

export const TOWER_LAYOUT = {
  shaftHalfW: SHAFT_HALF_W,
  shaftZBack: SHAFT_Z_BACK,
  shaftZFront: SHAFT_Z_FRONT,
  shaftCenterZ: (SHAFT_Z_BACK + SHAFT_Z_FRONT) * 0.5,
  shaftHalfD: (SHAFT_Z_FRONT - SHAFT_Z_BACK) * 0.5,
  wallT: WALL_T,

  /** Top of the closed shaft walls; the hopper flares out above it. */
  shaftTopY: 9.6,
  hopperTopY: 10.8,
  hopperFlare: 0.75,

  /** Opaque planks cover the front from here up (fairness invariant 3); the lattice is below. */
  latticeTopY: 8.15,
  /** Top of the arched gate in the front wall. */
  gateTopY: 2.4,

  baffleThick: BAFFLE_THICK,
  baffleSlopeRad: BAFFLE_SLOPE_RAD,
  baffleRun: BAFFLE_RUN,
  /** Each baffle's high end (on the wall) and the wall it hangs on (-1 left, +1 right). */
  baffles: [
    { highY: 7.9, side: -1 },
    { highY: 5.8, side: 1 },
    { highY: 3.7, side: -1 },
  ],

  /** Exit chute from the back of the shaft down through the gate ... */
  rampBackY: 2.3,
  rampFrontY: 0.45,
  rampFrontZ: -1.0,
  /** ... then a gentle apron that carries the dice's speed out into the yard. */
  apronFrontZ: 1.6,

  // Walled landing yard in front of the tower (floor y = 0)
  yardCenterX: 0,
  yardHalfW: 5.5,
  yardZBack: SHAFT_Z_FRONT + WALL_T, // -1.30: the tower's front face
  yardZFront: 6.5,
  yardWallH: 0.95,
  yardWallT: 0.32,

  // Stepped oak shelves on both flanks of the tower base (3 tiers × 2 sides × 5 slots)
  shelfInnerX: 3.05,
  shelfSlotStep: 0.98,
  shelfSlotsPerSide: 5,
  shelfTiers: [
    { topY: 0.75, z: -2.2 },
    { topY: 1.45, z: -3.25 },
    { topY: 2.15, z: -4.3 },
  ],
  shelfDepth: 1.05,

  // The kaušas scoop hangs on a bracket beside the hopper, on the key-lit (left) side
  scoopRestX: -4.1,
  scoopRestY: 6.0,
  scoopRestZ: -2.6,
  scoopHalfW: 1.2,
  scoopHalfD: 1.0,
} as const;

export const TOWER_YARD_CENTER_Z = (TOWER_LAYOUT.yardZBack + TOWER_LAYOUT.yardZFront) * 0.5;
export const TOWER_YARD_HALF_D = (TOWER_LAYOUT.yardZFront - TOWER_LAYOUT.yardZBack) * 0.5;

/** Centre and z-rotation of baffle `b` (a cuboid sloping down away from its wall). */
export function baffleTransform(b: { highY: number; side: number }): { x: number; y: number; rotZ: number } {
  const { shaftHalfW, baffleRun, baffleSlopeRad } = TOWER_LAYOUT;
  const wallX = b.side * shaftHalfW;
  // Embed 0.25 into the wall so no gap opens at the hinge
  const x = wallX - b.side * (baffleRun - 0.25) * 0.5;
  const y = b.highY - Math.tan(baffleSlopeRad) * (baffleRun - 0.25) * 0.5;
  // Left-hung baffles slope down towards +x (negative rotation about z), right-hung ones towards -x
  return { x, y, rotZ: b.side < 0 ? -baffleSlopeRad : baffleSlopeRad };
}

/** Full length of a baffle along its slope, including the part embedded in the wall. */
export function baffleLength(): number {
  return (TOWER_LAYOUT.baffleRun + 0.25) / Math.cos(TOWER_LAYOUT.baffleSlopeRad);
}
