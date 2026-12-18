import * as THREE from 'three';
import type { RollingStage, StageLauncher, StagingArea } from '../stageTypes';
import {
  FULL_DRAW_DRAG,
  PAD_CZ,
  PAD_HALF_Z,
  SLED_REST,
  STAR_CAPACITY,
  STAR_LAYOUT as L,
  pullAt,
  shotDurationSec,
  shotReleaseSec,
  sledPoseInto,
  traySlotInto,
} from './layout';
import { DEFAULT_SHOT, STAR_PHYSICS } from './starPhysics';
import { starVisuals } from './starVisuals';

const GRAB_CENTER = SLED_REST.clone().add(new THREE.Vector3(0, 0.6, 0));

const SLED_LAUNCHER: StageLauncher = {
  drawnPoseInto(power, outPos, outQuat, aimRad = 0) {
    sledPoseInto(THREE.MathUtils.clamp(power, 0, 1) * L.maxPull, aimRad, outPos, outQuat);
  },
  shotPoseInto(tSec, shot, outPos, outQuat) {
    sledPoseInto(pullAt(tSec, shot), shot.aimRad ?? 0, outPos, outQuat);
  },
  releaseSec: shotReleaseSec,
  shotDurationSec,
  defaultShot: DEFAULT_SHOT,
  minPower: 0.12,
  grabCenter: GRAB_CENTER,
  grabRadius: 2.8,
  // Pull the sled back towards yourself; pulling it to one side swings the rails the other way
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
  thumpSurface: 'iron',
  bannerKeyPrefix: 'starmap',
};

/** The sled's tray: every die waits in one layer in it, six to a row. */
const SLED_STAGING: StagingArea = {
  id: 'star-sled',
  name: 'Brass Sled',
  balticName: 'Žalvarinės Rogutės',
  capacity: STAR_CAPACITY,
  slotFloorY: () => L.mapY + 0.08,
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

/** An astronomer's star table: fling the dice past the pull of Saulė, Mėnulis and Aušrinė onto the landing pad. */
export const GRAVITY_SLINGSHOT_STAGE: RollingStage = {
  id: 'gravity-slingshot',
  name: 'Gravity Slingshot',
  balticName: 'Žvaigždžių Svaidyklė',
  description:
    'Pull back the brass sled of an astronomer’s star table, aim and let go: the dice skim across the star map, bent round the pull of Saulė, Mėnulis and Aušrinė, through a belt of rocks and down onto the landing pad.',
  iconSvg:
    '<circle cx="9" cy="10" r="3" /><circle cx="17" cy="15" r="1.6" /><path d="M3 20c5-1 9-4 11-9" stroke-dasharray="2 2" /><path d="M18 5l.6 1.4L20 7l-1.4.6L18 9l-.6-1.4L16 7l1.4-.6z" />',

  physics: STAR_PHYSICS,
  staging: SLED_STAGING,

  restRegion: { centerX: 0, centerZ: PAD_CZ, halfWidth: L.halfX, halfDepth: PAD_HALF_Z, floorY: 0 },

  input: {
    isPourTarget: () => false,
    isOverStaging: (p) => Math.abs(p.x - SLED_REST.x) < 2.8 && Math.abs(p.z - SLED_REST.z) < 2.4,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -L.halfX + 0.8, L.halfX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, L.padBackZ + 0.8, SLED_REST.z);
    },
    grabHeight: 1.8,
  },

  camera: {
    angled: { pos: { x: 2.5, y: 17, z: 19 }, lookAt: { x: 0, y: 0.5, z: -5 }, pullback: { x: 0, y: 1.4, z: 1.6 } },
    overhead: { pos: { x: 0, y: 34, z: -2 }, lookAt: { x: 0, y: 0, z: -6 }, pullback: { x: 0, y: 2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: PAD_CZ } },
    frameAll: {
      angledDir: { x: 0, y: 0.62, z: 0.78 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 13,
      maxDistance: 60,
      padding: 1.8,
    },
    fogScale: 0.5,
    far: 140,
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the tray as the sled slams into its stop on a Cast
    return traySlotInto(i, n, out).add(new THREE.Vector3(0, 0, -L.overshoot));
  },

  launcher: SLED_LAUNCHER,

  buildVisuals: starVisuals,
};
