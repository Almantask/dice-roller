import * as THREE from 'three';
import type { RollingStage, StageLauncher, StagingArea } from '../stageTypes';
import {
  POUCH_REST,
  SLING_LAYOUT as L,
  aimAndPowerFromDrag,
  pouchPoseInto,
  pouchSlotInto,
  pullAt,
  shotDurationSec,
  shotReleaseSec,
} from './layout';
import { DEFAULT_SHOT, SLING_PHYSICS } from './slingshotPhysics';
import { createSlingshotVisuals } from './slingshotVisuals';

const GRAB_CENTER = POUCH_REST.clone().add(new THREE.Vector3(0, 0.55, 0));
const scratch = new THREE.Vector3();

const SLING_LAUNCHER: StageLauncher = {
  drawnPoseInto(power, outPos, outQuat, aimRad = 0) {
    pouchPoseInto(THREE.MathUtils.clamp(power, 0, 1) * L.maxPull, aimRad, outPos, outQuat);
  },
  shotPoseInto(tSec, shot, outPos, outQuat) {
    pouchPoseInto(pullAt(tSec, shot), shot.aimRad ?? 0, outPos, outQuat);
  },
  releaseSec: shotReleaseSec,
  shotDurationSec,
  defaultShot: DEFAULT_SHOT,
  minPower: 0.12,
  grabCenter: GRAB_CENTER,
  grabRadius: 2.1,
  // Pull the pouch out any way round the fork: the fork swings to face away and the dice fly the other way
  powerFromDrag: (start, current) => aimAndPowerFromDrag(start, current).power,
  aimFromDrag: (start, current) => aimAndPowerFromDrag(start, current).aim,
  drawTicks: 8,
  thumpOffsetSec: 0,
  thumpSurface: 'leather',
  bannerKeyPrefix: 'slingshot',
};

/** The leather pouch: every die waits heaped in it (16 in the bottom layer, a pyramid of 30). */
const POUCH_STAGING: StagingArea = {
  id: 'sling-pouch',
  name: 'Leather Pouch',
  balticName: 'Odinis Krepšelis',
  capacity: 30,
  slotFloorY: (i, n) => pouchSlotInto(i, n, scratch).y - 0.42,
  slotPositionInto: pouchSlotInto,
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

/** An oak slingshot on a swivel: pull the pouch of dice out any way, let go, and they sail across a wide sandy yard. */
export const SLINGSHOT_STAGE: RollingStage = {
  id: 'slingshot',
  name: 'Slingshot',
  balticName: 'Laidynė',
  description: 'Pull the leather pouch of an oak slingshot out any way you like and let go: the fork swings round and the dice sail far out across a wide sandy yard ringed by linen curtains.',
  iconSvg:
    '<path d="M12 21v-8" /><path d="M12 13L7 5M12 13l5-8" /><path d="M7 5l5 9 5-9" /><circle cx="12" cy="15.5" r="1.6" />',

  physics: SLING_PHYSICS,
  staging: POUCH_STAGING,

  restRegion: { centerX: 0, centerZ: 0, halfWidth: L.yardRadius, halfDepth: L.yardRadius, floorY: 0 },

  input: {
    isPourTarget: () => false,
    isOverStaging: (p) => Math.hypot(p.x - POUCH_REST.x, p.z - POUCH_REST.z) < 2.0,
    clampGrabPosition(p) {
      const r = Math.hypot(p.x, p.z);
      const maxR = L.yardRadius - 1.2;
      if (r > maxR) {
        p.x *= maxR / r;
        p.z *= maxR / r;
      }
    },
    grabHeight: 1.8,
  },

  camera: {
    // Far enough back and high to see the fork's surroundings and pull the pouch in any direction
    angled: { pos: { x: 0, y: 24, z: 43 }, lookAt: { x: 0, y: 0, z: 2 }, pullback: { x: 0, y: 2.2, z: 2.6 } },
    overhead: { pos: { x: 0, y: 56, z: 6 }, lookAt: { x: 0, y: 0, z: 1 }, pullback: { x: 0, y: 2.4, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: -8 } },
    frameAll: {
      angledDir: { x: 0, y: 0.55, z: 0.83 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 10,
      maxDistance: 95,
      padding: 1.6,
    },
    fogScale: 0.35,
    far: 240,
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the heap as the pouch whips past the fork on a Cast
    return pouchSlotInto(i, n, out).add(new THREE.Vector3(0, 0, -L.overshoot));
  },

  launcher: SLING_LAUNCHER,

  buildVisuals: createSlingshotVisuals,
};
