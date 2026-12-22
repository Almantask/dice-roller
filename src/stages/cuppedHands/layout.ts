/**
 * Geometry of Iš Saujos (rolling from cupped hands): a long linen-covered table with a low rail
 * round its edge. Two carved cupped hands rest at the thrower's end (+z) with the dice in their
 * palms; extra dice wait on a folded cloth beside them. The thrower casts towards -z.
 */
export const HANDS_LAYOUT = {
  // Table top (y = 0)
  tableCenterX: 0,
  tableCenterZ: -6.5,
  tableHalfW: 8.0,
  tableHalfD: 14.5, // z in [-21, +8]
  railH: 0.75,
  railT: 0.3,
  /** The room floor below the table (a die that hops the rail lands here, and the trial is re-thrown). */
  floorY: -8.4,

  // The resting cupped hands (their cup's floor centre)
  handsX: 0,
  handsZ: 4.6,
  handsFloorY: 0.32,
  /** Bowl formed by the two palms: an ellipsoid's lower half (radii). */
  cupRX: 2.6,
  cupRY: 0.85,
  cupRZ: 2.0,
  /** Shake Mode cavity inside the cup (the collider box). */
  cavityHX: 1.75,
  cavityHZ: 1.25,
  /** The invisible lid sits well above the fingers, so shaken dice visibly leap and drop back in. */
  cavityH: 3.2,

  // Folded linen cloth to the right of the hands for dice beyond what the palms hold
  clothX: 5.55,
  clothZ: 5.2,
  clothCols: 4,
  clothRows: 5,
  clothStepX: 0.92,
  clothStepZ: 0.95,
  clothTopY: 0.04,
} as const;

const L = HANDS_LAYOUT;

/** Palm slots: 4 × 3 (12 dice). */
export const PALM_COLS = 4;
export const PALM_ROWS = 3;
export const PALM_SLOTS = PALM_COLS * PALM_ROWS;

/** Height of the cup's inner surface above its floor centre at (dx, dz) from it. */
export function cupRiseAt(dx: number, dz: number): number {
  const k = 1 - (dx / L.cupRX) ** 2 - (dz / L.cupRZ) ** 2;
  return k <= 0 ? L.cupRY : (1 - Math.sqrt(k)) * L.cupRY;
}

/** Dice are released no further back than this: just past the fingertips. */
export const RELEASE_MAX_Z = L.handsZ - L.cupRZ - 0.7;
export const TABLE_FAR_Z = L.tableCenterZ - L.tableHalfD;

/** Whether (x, z) is under the resting hands or on the cloth (plus `margin`), where no die may settle. */
export function isUnderHandsOrCloth(x: number, z: number, margin = 0): boolean {
  const underHands = Math.abs(x - L.handsX) <= L.cupRX + 0.4 + margin && Math.abs(z - L.handsZ) <= L.cupRZ + 0.6 + margin;
  const clothHW = ((L.clothCols - 1) * L.clothStepX) / 2 + 0.6;
  const clothHD = ((L.clothRows - 1) * L.clothStepZ) / 2 + 0.6;
  const onCloth = Math.abs(x - L.clothX) <= clothHW + margin && Math.abs(z - L.clothZ) <= clothHD + margin;
  return underHands || onCloth;
}

export function isOnTable(x: number, z: number, margin = 0): boolean {
  return Math.abs(x - L.tableCenterX) <= L.tableHalfW - margin && Math.abs(z - L.tableCenterZ) <= L.tableHalfD - margin;
}
