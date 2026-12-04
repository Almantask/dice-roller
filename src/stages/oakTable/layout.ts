/**
 * Geometry of the Sacred Bog-Oak Rolling Arena (Alko Stalas) and its carved ashwood
 * Gelda staging tray. Private to the oak-table stage.
 */
export const TABLE_LAYOUT = {
  // Sacred Bog-Oak Rolling Arena (Alko Stalas)
  arenaCenterX: -1.15,
  arenaCenterZ: 0.0,
  arenaHalfWidth: 4.45,  // x in [-5.60, +3.30]
  arenaHalfDepth: 3.45,  // z in [-3.45, +3.45]
  arenaFloorY: 0.0,
  arenaWallHeight: 1.45,
  arenaWallThickness: 0.42,

  // Carved Ashwood Staging Tray (Gelda) sitting beside the right oak wall
  trayCenterX: 5.55,
  trayCenterZ: 0.0,
  trayHalfWidth: 1.55,   // inner cavity x in [4.00, 7.10]
  trayHalfDepth: 3.25,   // inner cavity z in [-3.25, +3.25]
  trayFloorY: 0.28,
  trayWallHeight: 1.15,
  trayWallThickness: 0.26,
} as const;
