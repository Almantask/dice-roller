/**
 * Geometry of the Medinis Dubuo rolling bowl, the linen rankšluostis cloth beside it and the
 * birch-bark tošinė. Private to the rolling-bowl stage. +Z faces the camera.
 */

export const BOWL_LAYOUT = {
  centerX: -1.6,
  centerZ: 0,

  /** Flat inner base (floor y = 0). */
  baseRadius: 5.2,
  /**
   * Dice count as settled inside this radius: the base plus the gentle first ring of the wall,
   * which is shallow enough (~12°) that a die resting on it still reads flat.
   */
  restRadius: 6.05,
  /**
   * Inner wall profile as (radius, height) points from the base edge to the rim: a shallow ring
   * dice slide off, a curve, then a steep wall, so flung dice ride round the rim and spiral down.
   */
  wallProfile: [
    { r: 5.2, y: 0 },
    { r: 6.1, y: 0.2 },
    { r: 6.55, y: 0.75 },
    { r: 6.75, y: 2.1 },
  ],
  rimRadius: 6.75,
  rimTopY: 2.1,
  /** The rolled lip overhangs the wall inwards by this much and slopes down into the bowl. */
  lipOverhang: 0.3,
  /** Width of the turned lip outside the rim. */
  lipWidth: 0.42,
  /** Segments in each ring of wall colliders (convex cuboids, no trimesh). */
  wallSegments: 36,
  wallThick: 0.45,

  /** Top of the oak table the bowl, cloth and tošinė stand on. */
  tableTopY: -0.4,

  // Woven linen rankšluostis on the table to the right of the bowl
  clothCenterX: 9.75,
  clothCenterZ: 0,
  clothHalfW: 2.2,
  clothHalfD: 4.25,
  clothCols: 4,
  clothSlotStepX: 1.0,
  clothSlotStepZ: 0.98,

  // Birch-bark tošinė behind the cloth
  boxRestX: 9.75,
  boxRestZ: -6.1,
  boxHalfW: 1.25,
  boxHalfD: 1.0,
  boxWallH: 1.05,
} as const;

/** Height of the cloth's top surface (slot floor). */
export const CLOTH_TOP_Y = BOWL_LAYOUT.tableTopY + 0.02;

/** Horizontal distance of (x, z) from the bowl's axis. */
export function bowlRadiusAt(x: number, z: number): number {
  return Math.hypot(x - BOWL_LAYOUT.centerX, z - BOWL_LAYOUT.centerZ);
}
