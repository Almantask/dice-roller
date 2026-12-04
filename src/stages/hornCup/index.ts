import * as THREE from 'three';
import { OAK_TABLE_STAGE } from '../oakTable';
import type { RollingStage } from '../stageTypes';
import { HORN_PHYSICS } from './hornPhysics';
import { createHornVisuals } from './hornVisuals';
import { CUP_REST_POS, HORN_LAYOUT as L } from './layout';
import { ANTLER_RACK_STAGING } from './rackStaging';

/** Left edge of the antler rack on the drag plane. */
const RACK_LEFT_X = L.rackCols[0]! - 0.6;

/** A carved drinking horn that shakes the dice and upends them onto the oak table. */
export const HORN_CUP_STAGE: RollingStage = {
  id: 'horn-cup',
  name: 'Horn Cup',
  balticName: 'Ragų Taurė',
  description: 'Load the dice into a bronze-banded drinking horn, hear them rattle, and watch it upend them onto the oak table.',
  iconSvg: '<path d="M14 4h6l-1.5 9a4 4 0 0 1-4 3.4" /><path d="M14 4c-1 6-4 9-10 10 2 3 6 4 9.6 2.4" /><path d="M3 21h10" />',

  physics: HORN_PHYSICS,
  staging: ANTLER_RACK_STAGING,
  restRegion: OAK_TABLE_STAGE.restRegion,

  input: {
    isPourTarget: () => true,
    // Releasing a grabbed die over the rack puts it back; anywhere else drops it into the horn
    isOverStaging: (p) => p.x > RACK_LEFT_X,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -5.2, 10.0);
      p.z = THREE.MathUtils.clamp(p.z, -4.8, 4.8);
    },
    grabHeight: 1.72,
  },

  camera: {
    angled: { pos: { x: 2.6, y: 18.0, z: 15.0 }, lookAt: { x: 2.6, y: 1.2, z: 0.2 }, pullback: { x: 0, y: 0.9, z: 0.8 } },
    overhead: { pos: { x: 2.4, y: 23.0, z: 1.2 }, lookAt: { x: 2.4, y: 0, z: 0.15 }, pullback: { x: 0, y: 1.1, z: 0 } },
    closeup: OAK_TABLE_STAGE.camera.closeup,
  },

  castStartPositionInto(_i, _n, out) {
    // The cup's mouth; the entry kinematics put each die in its own slot inside the cup
    return out.set(CUP_REST_POS.x, CUP_REST_POS.y + L.cupInnerH * 0.5, CUP_REST_POS.z);
  },

  buildVisuals: createHornVisuals,
};
