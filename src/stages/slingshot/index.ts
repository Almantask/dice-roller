import * as THREE from 'three';
import type { RollingStage, StageLauncher, StagingArea } from '../stageTypes';
import {
  FIELD_CENTER_Z,
  FIELD_HALF_Z,
  FULL_DRAW_DRAG,
  POUCH_REST,
  SLING_LAYOUT as L,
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
  // Pull the pouch back towards yourself; pulling it to one side aims the other way
  powerFromDrag(start, current) {
    const back = Math.max(0, current.z - start.z);
    const sideways = Math.abs(current.x - start.x) * 0.5;
    return THREE.MathUtils.clamp(Math.hypot(back, sideways) / FULL_DRAW_DRAG, 0, 1);
  },
  aimFromDrag(start, current) {
    const back = Math.max(0.6, current.z - start.z);
    return THREE.MathUtils.clamp(Math.atan2(current.x - start.x, back), -L.maxAimRad, L.maxAimRad);
  },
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

/** An oak slingshot: pull the leather pouch of dice back, aim a little, let go, and the dice skim down a sandy field. */
export const SLINGSHOT_STAGE: RollingStage = {
  id: 'slingshot',
  name: 'Slingshot',
  balticName: 'Laidynė',
  description: 'Pull back the leather pouch of an oak slingshot, aim a little and let go: the dice whip down a sandy field into a linen backstop.',
  iconSvg:
    '<path d="M12 21v-8" /><path d="M12 13L7 5M12 13l5-8" /><path d="M7 5l5 9 5-9" /><circle cx="12" cy="15.5" r="1.6" />',

  physics: SLING_PHYSICS,
  staging: POUCH_STAGING,

  restRegion: { centerX: 0, centerZ: FIELD_CENTER_Z, halfWidth: L.fieldHalfX, halfDepth: FIELD_HALF_Z, floorY: 0 },

  input: {
    isPourTarget: () => false,
    isOverStaging: (p) => Math.hypot(p.x - POUCH_REST.x, p.z - POUCH_REST.z) < 2.0,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -L.fieldHalfX + 0.8, L.fieldHalfX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, L.fieldZBack + 0.8, POUCH_REST.z);
    },
    grabHeight: 1.8,
  },

  camera: {
    // Far enough back to see the whole field and the pouch at full draw, well behind the fork
    angled: { pos: { x: 4, y: 16.4, z: 40.9 }, lookAt: { x: 0, y: 0, z: 10 }, pullback: { x: 0, y: 1.4, z: 1.0 } },
    overhead: { pos: { x: 0, y: 56, z: 6 }, lookAt: { x: 0, y: 0, z: 1 }, pullback: { x: 0, y: 2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: -8 } },
    frameAll: {
      angledDir: { x: 0, y: 0.55, z: 0.83 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 10,
      maxDistance: 60,
      padding: 1.6,
    },
    fogScale: 0.5,
    far: 140,
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the heap as the pouch whips past the fork on a Cast
    return pouchSlotInto(i, n, out).add(new THREE.Vector3(0, 0, -L.overshoot));
  },

  launcher: SLING_LAUNCHER,

  buildVisuals: createSlingshotVisuals,
};
