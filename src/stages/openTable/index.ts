import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { OPEN_TABLE_LAYOUT as L, RELEASE_MAX_Z, TABLE_FAR_Z, TRAY_OUTER_FAR_Z, isUnderTray } from './layout';
import { OPEN_TABLE_PHYSICS } from './openTablePhysics';
import { createOpenTableVisuals } from './openTableVisuals';
import { PADEKLAS_STAGING } from './trayStaging';


/**
 * A long table with a low wall round its edge: dice are shaken in a hand-held tray (by moving the phone) and
 * flung down the table, and the camera follows them so every die stays in view.
 */
export const OPEN_TABLE_STAGE: RollingStage = {
  id: 'open-table',
  name: 'Open Table',
  balticName: 'Tuščias Stalas',
  description: 'Shake the dice in a hand-held tray and fling them down a long walled table; the camera follows every die.',
  iconSvg: '<path d="M2 9h20" /><path d="M5 9v10" /><path d="M19 9v10" /><rect x="8" y="4" width="8" height="3" rx="1" />',

  physics: OPEN_TABLE_PHYSICS,
  staging: PADEKLAS_STAGING,

  restRegion: {
    centerX: L.tableCenterX,
    centerZ: L.tableCenterZ,
    halfWidth: L.tableHalfWidth,
    halfDepth: L.tableHalfDepth,
    floorY: 0,
  },

  input: {
    isPourTarget: (p) => p.z < TRAY_OUTER_FAR_Z + 0.3,
    isOverStaging: (p) => isUnderTray(p.x, p.z, 0.2),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.tableCenterX - L.tableHalfWidth + 0.8, L.tableCenterX + L.tableHalfWidth - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, TABLE_FAR_Z + 1.0, L.trayCenterZ + L.trayHalfDepth);
    },
    grabHeight: 1.8,
  },

  camera: {
    // Standing behind the tray, looking down the table
    angled: { pos: { x: 0, y: 8.2, z: 13.2 }, lookAt: { x: 0, y: 0, z: -1.2 }, pullback: { x: 0, y: 1.1, z: 1.3 } },
    overhead: { pos: { x: 0, y: 27, z: -5.5 }, lookAt: { x: 0, y: 0, z: -8.5 }, pullback: { x: 0, y: 1.6, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.2 }, lookAtY: 0.28, defaultFocus: { x: 0, z: -4 } },
    frameAll: {
      angledDir: { x: 0, y: 0.72, z: 0.69 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 9,
      maxDistance: 46,
      padding: 1.4,
    },
  },

  castStartPositionInto(i, n, out) {
    // Just past the tray's far lip, spread across its width
    const cols = Math.min(6, Math.max(1, n));
    const col = i % cols;
    const row = Math.floor(i / cols);
    const step = cols > 1 ? Math.min(0.95, (L.trayHalfWidth * 2 - 0.8) / (cols - 1)) : 0;
    return out.set(L.trayCenterX + (col - (cols - 1) * 0.5) * step, 1.6 + (row % 3) * 0.3, RELEASE_MAX_Z - 0.1 - row * 0.15);
  },

  buildVisuals: createOpenTableVisuals,
};
