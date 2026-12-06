import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { TOWER_LAYOUT as L, TOWER_YARD_CENTER_Z, TOWER_YARD_HALF_D } from './layout';
import { TOWER_SHELF_STAGING } from './shelfStaging';
import { TOWER_PHYSICS } from './towerPhysics';
import { createTowerVisuals } from './towerVisuals';

const TOWER_OUTER_HALF_W = L.shaftHalfW + L.wallT;
/** The largest die's circumradius plus a little: how far a hopping die's centre keeps off the wood. */
const HOP_DIE_CLEARANCE = 0.72;
/** Front edge of the bronze rim on the hopper mouth. */
const HOPPER_RIM_FRONT_Z = L.shaftZFront + L.wallT + L.hopperFlare + 0.17;
/** Front of the kaušas hanging beside the hopper. */
const SCOOP_FRONT_Z = L.scoopRestZ + L.scoopHalfD + 0.22;

/** On the drag plane: the tower's base, where a released die is dropped into the hopper. */
function isOverTowerBase(p: THREE.Vector3): boolean {
  return Math.abs(p.x) < TOWER_OUTER_HALF_W + 0.6 && p.z < L.yardZBack + 1.2;
}

/** A log watchtower: dice rattle down its baffles and roll out of the gate into a walled yard. */
export const DICE_TOWER_STAGE: RollingStage = {
  id: 'dice-tower',
  name: 'Dice Tower',
  balticName: 'Pilies Bokštas',
  description: 'Drop the dice into the hill-fort watchtower and watch them tumble through its oak lattice into the yard.',
  iconSvg:
    '<path d="M7 21V9h10v12" /><path d="M5 9l2-5h10l2 5" /><path d="M10 21v-3.5a2 2 0 0 1 4 0V21" /><path d="M9.5 12l5 3M14.5 12l-5 3" />',

  physics: TOWER_PHYSICS,
  staging: TOWER_SHELF_STAGING,

  restRegion: {
    centerX: L.yardCenterX,
    centerZ: TOWER_YARD_CENTER_Z,
    halfWidth: L.yardHalfW,
    halfDepth: TOWER_YARD_HALF_D,
    floorY: 0,
  },

  input: {
    isPourTarget: () => true,
    // Releasing a grabbed die anywhere but the tower's base puts it back on its shelf
    isOverStaging: (p) => !isOverTowerBase(p),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -7.6, 7.6);
      p.z = THREE.MathUtils.clamp(p.z, -4.8, L.yardZFront);
    },
    grabHeight: 1.72,
  },

  camera: {
    // Faces the lattice at a slight angle, high enough to see the hopper and the yard
    angled: { pos: { x: 3.8, y: 12.2, z: 25.0 }, lookAt: { x: 0, y: 3.6, z: 0.8 }, pullback: { x: 0.3, y: 0.8, z: 1.6 } },
    overhead: { pos: { x: 0, y: 21.5, z: 5.4 }, lookAt: { x: 0, y: 0, z: 1.2 }, pullback: { x: 0, y: 1.2, z: 0 } },
    closeup: {
      offset: { x: 0.2, y: 8.4, z: 6.8 },
      lookAtY: 0.3,
      defaultFocus: { x: L.yardCenterX, z: TOWER_YARD_CENTER_Z },
    },
    follow: { weight: 0.55 },
  },

  castStartPositionInto(_i, _n, out) {
    // The hopper mouth; entry kinematics jitter and stagger each die from here
    return out.set(0, L.shaftTopY + 0.8, L.shaftCenterZ);
  },

  // Dice leap off the shelves, climb in front of the tower, arc over the rim and drop into the hopper
  entryHop: {
    clearY: L.hopperTopY + 0.17 + HOP_DIE_CLEARANCE,
    frontZ: Math.max(HOPPER_RIM_FRONT_Z, SCOOP_FRONT_Z) + HOP_DIE_CLEARANCE,
    swingByY: L.shaftTopY - 0.2 - HOP_DIE_CLEARANCE,
    mouth: {
      centerX: 0,
      centerZ: L.shaftCenterZ,
      halfX: L.shaftHalfW + L.hopperFlare - HOP_DIE_CLEARANCE,
      halfZ: L.shaftHalfD + L.hopperFlare - HOP_DIE_CLEARANCE,
    },
  },

  buildVisuals: createTowerVisuals,
};
