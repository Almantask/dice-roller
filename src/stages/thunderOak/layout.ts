/**
 * Geometry of Perkūno Ąžuolas, the sacred thunder oak: dice drop into its leafy crown, ricochet down
 * through its boughs and settle in the mossy clearing ringed by field stones at its roots.
 * Private to the thunder-oak stage. +Z faces the camera; the trunk stands at the back.
 */

export interface Bough {
  /** Centre of the bough's cross-section where it leaves the trunk. */
  x: number;
  y: number;
}

export const OAK_LAYOUT = {
  trunkX: 0,
  trunkZ: -4.75,
  trunkRadius: 1.6,
  /** Where the trunk forks into the crown. */
  trunkTopY: 12.5,

  // Mossy clearing (floor y = 0) between the trunk and the stone ring
  clearingHalfW: 6.4,
  clearingZBack: -3.1,
  clearingZFront: 5.9,

  /** The dense crown hides everything above this height (fairness invariant 3: the blend happens in the leaves). */
  canopyBottomY: 11.1,
  /** Invisible lid over the whole stage. */
  lidY: 17.5,

  // Where dice enter the crown, above the first bough
  entryHalfX: 1.1,
  entryZMin: -2.2,
  entryZMax: 0.4,
  entryYMin: 12.7,
  entryYMax: 13.7,

  /** Boughs are round (capsules) running from the trunk towards the camera, dipping slightly. */
  boughRadius: 0.42,
  boughZBack: -3.6,
  boughZFront: 2.6,
  /** How much lower a bough's tip is than its root. */
  boughDip: 1.0,
  /** Staggered like pegs: each die is split left or right by the bough below it. */
  boughs: [
    { x: 0, y: 10.3 },
    { x: -2.5, y: 8.2 },
    { x: 2.5, y: 8.2 },
    { x: -4.25, y: 6.0 },
    { x: 0, y: 6.0 },
    { x: 4.25, y: 6.0 },
    { x: -2.2, y: 3.8 },
    { x: 2.2, y: 3.8 },
  ] as readonly Bough[],

  // Field-stone ring round the clearing (visual; the physics walls are invisible and taller)
  ringStoneH: 0.7,

  // Flat offering stones (aukurai) on both flanks: 3 rows × 2 sides × 5 slots
  altarInnerX: 7.7,
  altarSlotStep: 0.98,
  altarSlotsPerSide: 5,
  altarRows: [2.7, 1.6, 0.5],
  altarTopY: 0.32,

  /** Perkūno kulka (the thunder-stone) rests on the right-hand altar, behind the dice. */
  thunderStoneX: 9.6,
  thunderStoneZ: -0.9,
} as const;

export const CLEARING_CENTER_Z = (OAK_LAYOUT.clearingZBack + OAK_LAYOUT.clearingZFront) * 0.5;
export const CLEARING_HALF_D = (OAK_LAYOUT.clearingZFront - OAK_LAYOUT.clearingZBack) * 0.5;
export const ENTRY_CENTER_Z = (OAK_LAYOUT.entryZMin + OAK_LAYOUT.entryZMax) * 0.5;

/** Length of a bough along its axis and its dip angle (radians, tip down towards +z). */
export function boughGeometry(): { length: number; dipRad: number; centerZ: number } {
  const run = OAK_LAYOUT.boughZFront - OAK_LAYOUT.boughZBack;
  return {
    length: Math.hypot(run, OAK_LAYOUT.boughDip),
    dipRad: Math.atan2(OAK_LAYOUT.boughDip, run),
    centerZ: (OAK_LAYOUT.boughZBack + OAK_LAYOUT.boughZFront) * 0.5,
  };
}

export function isInsideClearing(x: number, z: number): boolean {
  return (
    Math.abs(x) <= OAK_LAYOUT.clearingHalfW && z >= OAK_LAYOUT.clearingZBack && z <= OAK_LAYOUT.clearingZFront
  );
}
