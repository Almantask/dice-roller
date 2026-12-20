import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import { GARDEN_PHYSICS } from './gardenPhysics';
import { gardenVisuals } from './gardenVisuals';
import { BASKET_BACK_Z, BASKET_CZ, BASKET_HALF_Z, CREEK_HEAD, GARDEN_CAPACITY, GARDEN_LAYOUT as L, TRAY_TOP_Y, traySlotInto } from './layout';

/** The seed tray on the hilltop: the dice wait there, then hop one by one into the spring. */
export const GARDEN_TRAY_STAGING: StagingArea = {
  id: 'garden-tray',
  name: 'Seed Tray',
  balticName: 'Sėklų Dėžutė',
  capacity: GARDEN_CAPACITY,
  slotFloorY: () => TRAY_TOP_Y,
  slotPositionInto: traySlotInto,
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

function isOverTray(p: THREE.Vector3): boolean {
  const halfX = (L.trayCols * L.trayStep) / 2 + 0.4;
  return Math.abs(p.x - L.trayX) < halfX && p.z < L.trayZ + L.trayStep * 1.7 && p.z > L.trayZ - L.trayStep * 3.8;
}

/** A terraced garden hillside: the dice ride a stream that winds across it, dropping a waterfall at every terrace, into a wicker harvest basket. */
export const GARDEN_PATH_STAGE: RollingStage = {
  id: 'garden-path',
  name: 'Garden Path',
  balticName: 'Daržų Takelis',
  description:
    'Tip the dice into a spring on a terraced garden hillside: a stream carries them back and forth across the garden, over a little waterfall at every terrace, past pumpkins and cabbages and under a footbridge, into a wicker harvest basket.',
  iconSvg:
    '<path d="M12 3c-2 3 2 5 0 8s-3 5 0 8" /><path d="M5 17h14l-1.5 4h-11z" /><circle cx="6" cy="7" r="2" /><circle cx="18" cy="9" r="2" />',

  physics: GARDEN_PHYSICS,
  staging: GARDEN_TRAY_STAGING,

  restRegion: { centerX: 0, centerZ: BASKET_CZ, halfWidth: L.basketHalfX, halfDepth: BASKET_HALF_Z, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => isOverTray(p),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -L.basketHalfX + 0.7, L.basketHalfX - 0.7);
      p.z = THREE.MathUtils.clamp(p.z, BASKET_BACK_Z + 0.7, L.basketFrontZ - 0.7);
    },
    grabHeight: 1.6,
  },

  camera: {
    angled: { pos: { x: 7.5, y: 24.0, z: 29.0 }, lookAt: { x: 0, y: 2.6, z: -3.4 }, pullback: { x: 0.4, y: 1.0, z: 1.4 } },
    overhead: { pos: { x: 0, y: 19, z: 10.5 }, lookAt: { x: 0, y: 0, z: BASKET_CZ - 0.6 }, pullback: { x: 0, y: 1.2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.0, z: 6.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: BASKET_CZ } },
    follow: { weight: 0.35 },
  },

  castStartPositionInto(_i, _n, out) {
    return out.copy(CREEK_HEAD).setY(CREEK_HEAD.y + 1.4);
  },

  buildVisuals: gardenVisuals,
};
