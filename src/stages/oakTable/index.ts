import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { GELDA_STAGING } from './geldaStaging';
import { TABLE_LAYOUT } from './layout';
import { OAK_TABLE_PHYSICS } from './oakTablePhysics';
import { createOakTableVisuals } from './oakTableVisuals';

const { arenaCenterX: CX, arenaCenterZ: CZ, arenaHalfWidth: HW, arenaHalfDepth: HD, arenaFloorY } = TABLE_LAYOUT;

/** Right-hand edge of the arena; the Gelda tray sits beyond it. */
const ARENA_RIGHT_X = CX + HW;

/** The original roller: a sacred bog-oak table with the Gelda trough beside it. */
export const OAK_TABLE_STAGE: RollingStage = {
  id: 'oak-table',
  name: 'Oak Table',
  balticName: 'Alko Stalas',
  description: 'Cast the dice across the sacred bog-oak table from the carved Gelda trough.',
  iconSvg: '<rect x="2" y="7" width="14" height="11" rx="1.5" /><rect x="18" y="8" width="4" height="9" rx="1" />',

  physics: OAK_TABLE_PHYSICS,
  staging: GELDA_STAGING,

  restRegion: { centerX: CX, centerZ: CZ, halfWidth: HW, halfDepth: HD, floorY: arenaFloorY },

  input: {
    isPourTarget: (p) => p.x < ARENA_RIGHT_X + 0.4,
    isOverStaging: (p) => p.x > ARENA_RIGHT_X + 0.35,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -5.2, 7.2);
      p.z = THREE.MathUtils.clamp(p.z, -3.2, 3.2);
    },
    grabHeight: 1.72,
  },

  camera: {
    angled: { pos: { x: 1.1, y: 12.1, z: 8.2 }, lookAt: { x: 1.1, y: 0.0, z: 0.35 }, pullback: { x: 0, y: 0.85, z: 0.6 } },
    overhead: { pos: { x: 1.1, y: 15.6, z: 0.9 }, lookAt: { x: 1.1, y: 0.0, z: 0.15 }, pullback: { x: 0, y: 1, z: 0 } },
    closeup: { offset: { x: 0.2, y: 10.2, z: 7.4 }, lookAtY: 0.28, defaultFocus: { x: CX, z: CZ } },
  },

  castStartPositionInto(i, _n, out) {
    const zSpread = ((i % 6) - 2.5) * 0.85;
    return out.set(
      ARENA_RIGHT_X - 0.65 - Math.floor(i / 6) * 0.65,
      1.85 + (i % 3) * 0.28,
      THREE.MathUtils.clamp(zSpread, -2.6, 2.6)
    );
  },

  buildVisuals: createOakTableVisuals,
};
