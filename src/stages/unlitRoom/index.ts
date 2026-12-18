import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import { ROOM_CAPACITY, ROOM_CZ, ROOM_HALF_Z, ROOM_LAYOUT as L, traySlotInto } from './layout';
import { ROOM_PHYSICS } from './roomPhysics';
import { roomVisuals } from './roomVisuals';

/** The iron tray on the roof: the dice wait there, then drop in through the hatch one by one. */
const ROOF_TRAY: StagingArea = {
  id: 'room-roof-tray',
  name: 'Roof Tray',
  balticName: 'Stogo Padėklas',
  capacity: ROOM_CAPACITY,
  slotFloorY: () => L.trayY,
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

/** A dark room whose gravity wanders: the dice fall onto the walls and the ceiling before they settle. */
export const UNLIT_ROOM_STAGE: RollingStage = {
  id: 'unlit-room',
  name: 'The Unlit Room',
  balticName: 'Tamsus Kambarys',
  description:
    'Drop the dice through the roof of a dark room whose gravity wanders: they fall onto the right wall, up to the ceiling and onto the back wall past slowly turning boards, until down is down again and they settle on the floor.',
  iconSvg:
    '<rect x="4" y="4" width="16" height="16" rx="1" /><path d="M8 16h3v-3h3v-3h3" /><path d="M7 8l2-2 2 2" /><circle cx="16" cy="16" r="1" />',

  physics: ROOM_PHYSICS,
  staging: ROOF_TRAY,

  restRegion: { centerX: 0, centerZ: ROOM_CZ, halfWidth: L.halfX, halfDepth: ROOM_HALF_Z, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => Math.abs(p.x) < 3.2 && p.z < L.trayZ + 2.4 && p.z > L.trayZ - 2.6,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -L.halfX + 0.7, L.halfX - 0.7);
      p.z = THREE.MathUtils.clamp(p.z, L.backZ + 0.7, L.frontZ - 0.7);
    },
    grabHeight: 1.6,
  },

  camera: {
    angled: { pos: { x: 3.0, y: 19.0, z: 21.5 }, lookAt: { x: 0, y: 3.6, z: -0.8 }, pullback: { x: 0.2, y: 1.1, z: 1.5 } },
    overhead: { pos: { x: 0, y: 24, z: 7.5 }, lookAt: { x: 0, y: 0, z: ROOM_CZ }, pullback: { x: 0, y: 1.5, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.0, z: 6.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: ROOM_CZ } },
    lightScale: 0.32,
  },

  castStartPositionInto(i, n, out) {
    return traySlotInto(i, n, out);
  },

  buildVisuals: roomVisuals,
};
