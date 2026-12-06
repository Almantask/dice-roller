/**
 * Geometry of the Open Table stage (Tuščias Stalas): a long bog-oak table with a low wall around
 * its edge, and a hand-held ashwood tray (Padėklas) resting at the thrower's end. The thrower stands at +z and
 * casts towards -z. Private to the open-table stage.
 */
export const OPEN_TABLE_LAYOUT = {
  // Table top (y = 0). A die that hops the wall falls off, so the fair sim re-throws such trials.
  tableCenterX: 0.0,
  tableCenterZ: -12.0,
  tableHalfWidth: 12.0, // x in [-12, +12]
  tableHalfDepth: 18.0, // z in [-30, +6]
  tableThickness: 0.9,
  /** The low wall standing on the table top along its edge (its outer face flush with the edge). */
  wallHeight: 0.8,
  wallThickness: 0.3,
  /** The room's floor under the table (a die knocked off the edge lands here). */
  floorY: -8.4,

  // Hand-held ashwood tray at the near end
  trayCenterX: 0.0,
  trayCenterZ: 3.4,
  trayHalfWidth: 2.6, // inner cavity x in [-2.6, +2.6]
  trayHalfDepth: 1.9, // inner cavity z in [1.5, 5.3]
  trayFloorY: 0.16, // leather pad on top of the tray base
  trayWallTopY: 0.95,
  trayWallThickness: 0.2,
} as const;

const L = OPEN_TABLE_LAYOUT;

/** Outer face of the resting tray's far (-z) wall. */
export const TRAY_OUTER_FAR_Z = L.trayCenterZ - L.trayHalfDepth - L.trayWallThickness;
/** Dice are released no further back than this: just past the tray's far lip, clear of its walls. */
export const RELEASE_MAX_Z = TRAY_OUTER_FAR_Z - 0.75;

/** Near (+z) and far (-z) edges of the table top. */
export const TABLE_NEAR_Z = L.tableCenterZ + L.tableHalfDepth;
export const TABLE_FAR_Z = L.tableCenterZ - L.tableHalfDepth;

/** Whether (x, z) is under the resting tray (plus `margin`), where no die may settle. */
export function isUnderTray(x: number, z: number, margin = 0): boolean {
  const hx = L.trayHalfWidth + L.trayWallThickness + margin;
  const hz = L.trayHalfDepth + L.trayWallThickness + margin;
  return Math.abs(x - L.trayCenterX) <= hx && Math.abs(z - L.trayCenterZ) <= hz;
}

/** Whether (x, z) lies on the table top, at least `margin` in from its edges. */
export function isOnTable(x: number, z: number, margin = 0): boolean {
  return (
    Math.abs(x - L.tableCenterX) <= L.tableHalfWidth - margin &&
    Math.abs(z - L.tableCenterZ) <= L.tableHalfDepth - margin
  );
}
