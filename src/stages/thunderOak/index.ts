import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { ALTAR_STAGING } from './altarStaging';
import { CLEARING_CENTER_Z, CLEARING_HALF_D, ENTRY_CENTER_Z, OAK_LAYOUT as L } from './layout';
import { OAK_PHYSICS } from './oakPhysics';
import { createOakVisuals } from './oakVisuals';

/** The largest die's circumradius plus a little: how far a hopping die's centre keeps off the bark. */
const HOP_DIE_CLEARANCE = 0.72;

/**
 * Perkūno Ąžuolas: the dice are hurled up into the crown of the sacred thunder oak, vanish into its
 * leaves, then crack down through its boughs like hail and settle in the mossy clearing at its roots.
 */
export const THUNDER_OAK_STAGE: RollingStage = {
  id: 'thunder-oak',
  name: 'Thunder Oak',
  balticName: 'Perkūno Ąžuolas',
  description:
    "Hurl the dice into the crown of Perkūnas' sacred oak and watch them crack down through its boughs into the mossy clearing.",
  iconSvg:
    '<path d="M12 21v-7" /><path d="M9 21h6" /><path d="M12 14c-4.5 0-7-2.4-7-5.2C5 5.8 8 3 12 3s7 2.8 7 5.8c0 2.8-2.5 5.2-7 5.2z" /><path d="M13 6l-2 3h2.5L11 12.5" />',

  physics: OAK_PHYSICS,
  staging: ALTAR_STAGING,

  restRegion: {
    centerX: 0,
    centerZ: CLEARING_CENTER_Z,
    halfWidth: L.clearingHalfW,
    halfDepth: CLEARING_HALF_D,
    floorY: 0,
  },

  input: {
    isPourTarget: () => true,
    // Releasing a grabbed die over the clearing drops it into the crown; anywhere else returns it
    isOverStaging: (p) => Math.abs(p.x) > L.clearingHalfW + 0.3,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -11.9, 11.9);
      p.z = THREE.MathUtils.clamp(p.z, L.clearingZBack, L.clearingZFront);
    },
    grabHeight: 1.7,
  },

  camera: {
    // Standing in the clearing's mouth, looking up into the crown and down to the roots
    angled: { pos: { x: 2.2, y: 11.5, z: 28.5 }, lookAt: { x: 0, y: 6.0, z: 0.6 }, pullback: { x: 0.2, y: 0.9, z: 1.8 } },
    overhead: { pos: { x: 0, y: 26.0, z: 7.0 }, lookAt: { x: 0, y: 0, z: 1.4 }, pullback: { x: 0, y: 1.4, z: 0 } },
    closeup: {
      offset: { x: 0.2, y: 8.4, z: 6.8 },
      lookAtY: 0.3,
      defaultFocus: { x: 0, z: CLEARING_CENTER_Z },
    },
    follow: { weight: 0.5 },
    fogScale: 0.7,
    far: 90,
  },

  castStartPositionInto(_i, _n, out) {
    return out.set(0, (L.entryYMin + L.entryYMax) * 0.5, ENTRY_CENTER_Z);
  },

  // Dice leap off the offering stones, swing out in front of the boughs, climb and drop into the crown
  entryHop: {
    clearY: L.entryYMax + HOP_DIE_CLEARANCE,
    frontZ: L.boughZFront + L.boughRadius + HOP_DIE_CLEARANCE,
    swingByY: L.ringStoneH + HOP_DIE_CLEARANCE,
    mouth: {
      centerX: 0,
      centerZ: ENTRY_CENTER_Z,
      halfX: L.entryHalfX,
      halfZ: (L.entryZMax - L.entryZMin) * 0.5,
    },
  },

  buildVisuals: createOakVisuals,
};
