import * as THREE from 'three';
import type { RollingStage, StageLauncher, StagingArea } from '../stageTypes';
import { CANNON_PHYSICS, DEFAULT_SHOT } from './cannonPhysics';
import { createCannonVisuals } from './cannonVisuals';
import {
  CANNON_LAYOUT as L,
  FIELD_CENTER_X,
  FIELD_HALF_X,
  FULL_DRAW_DRAG,
  PIVOT,
  aimStateAt,
  barrelPointRestInto,
  cannonPoseInto,
  muzzleSlotInto,
  shotDurationSec,
  shotReleaseSec,
} from './layout';

/** The middle of the barrel at rest: pressing on the bombard takes hold of it. */
const GRAB_CENTER = barrelPointRestInto(new THREE.Vector3(0.6, 0, 0), new THREE.Vector3());

const scratch = new THREE.Vector3();
const castPos = new THREE.Vector3();
const castQuat = new THREE.Quaternion();

const CANNON_LAUNCHER: StageLauncher = {
  drawnPoseInto(power, outPos, outQuat, aimRad = 0) {
    cannonPoseInto(power, THREE.MathUtils.clamp(aimRad, -L.maxAimRad, L.maxAimRad), 0, 0, outPos, outQuat);
  },
  shotPoseInto(tSec, shot, outPos, outQuat) {
    const s = aimStateAt(tSec, shot);
    cannonPoseInto(s.power, s.aim, s.recoil, s.kick, outPos, outQuat);
  },
  releaseSec: shotReleaseSec,
  shotDurationSec,
  defaultShot: DEFAULT_SHOT,
  minPower: 0.1,
  grabCenter: GRAB_CENTER,
  grabRadius: 3.2,
  // Drag the bombard back (away from the yard) to raise it and charge it harder; dragging its
  // breech towards or away from you slews the muzzle the other way
  powerFromDrag(start, current) {
    const back = Math.max(0, start.x - current.x);
    const sideways = Math.abs(current.z - start.z) * 0.5;
    return THREE.MathUtils.clamp(Math.hypot(back, sideways) / FULL_DRAW_DRAG, 0, 1);
  },
  aimFromDrag(start, current) {
    const back = Math.max(0.6, start.x - current.x);
    return THREE.MathUtils.clamp(Math.atan2(current.z - start.z, back), -L.maxAimRad, L.maxAimRad);
  },
  drawTicks: 6,
  thumpOffsetSec: 0,
  thumpSurface: 'cannon',
  bannerKeyPrefix: 'cannon',
};

/** The bombard's muzzle: the dice wait loaded in it (8 a layer, four layers for 30). */
const MUZZLE_STAGING: StagingArea = {
  id: 'cannon-muzzle',
  name: 'Bombard Muzzle',
  balticName: 'Patrankos Žiotys',
  capacity: 32,
  slotFloorY: (i, n) => muzzleSlotInto(i, n, scratch).y - 0.5,
  slotPositionInto: muzzleSlotInto,
  // The bombard's shot is the stage's launcher, posed from the roll clock
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

/** An iron bombard on an oak sledge: load the dice in its muzzle, aim, light the fuse and fire them into a palisaded yard. */
export const CANNON_STAGE: RollingStage = {
  id: 'cannon',
  name: 'Cannon',
  balticName: 'Patranka',
  description:
    'Load the dice into the muzzle of an iron bombard, drag it back to raise and charge it, slew it to aim and let go: the fuse fizzes, the bombard booms and the dice arc into a palisaded yard.',
  iconSvg:
    '<path d="M3 20h12" /><path d="M5 20l2-4h6l2 4" /><path d="M6 14.5l10-6 2 3.4-10 6z" /><path d="M9 12.7l1.6 2.7M12.4 10.6l1.6 2.7" /><path d="M6 14.5l-1.8-1.5" /><circle cx="20.5" cy="7" r="1" /><circle cx="21.5" cy="3.8" r="0.8" />',

  physics: CANNON_PHYSICS,
  staging: MUZZLE_STAGING,

  restRegion: { centerX: FIELD_CENTER_X, centerZ: 0, halfWidth: FIELD_HALF_X, halfDepth: L.fieldHalfZ, floorY: 0 },

  input: {
    isPourTarget: () => false,
    // A grabbed die let go over the bombard goes back into its muzzle
    isOverStaging: (p) => Math.hypot(p.x - GRAB_CENTER.x, p.z - GRAB_CENTER.z) < 3,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, PIVOT.x, L.fieldMaxX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, -L.fieldHalfZ + 0.8, L.fieldHalfZ - 0.8);
    },
    grabHeight: 1.8,
  },

  camera: {
    // From in front and a little towards the yard: the bombard, its muzzle and the near end of the yard
    angled: { pos: { x: -4, y: 15, z: 25 }, lookAt: { x: -9.5, y: 2.6, z: 0 }, pullback: { x: 0, y: 1.3, z: 2.0 } },
    overhead: { pos: { x: 2, y: 42, z: 8 }, lookAt: { x: 2, y: 0, z: 0.5 }, pullback: { x: 0, y: 2.4, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: FIELD_CENTER_X, z: 0 } },
    frameAll: {
      angledDir: { x: -0.12, y: 0.55, z: 0.83 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 14,
      maxDistance: 80,
      padding: 2.0,
    },
    fogScale: 0.45,
    far: 200,
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the bore as the bombard fires a Cast
    cannonPoseInto(DEFAULT_SHOT.power, DEFAULT_SHOT.aimRad ?? 0, 0, 0, castPos, castQuat);
    return muzzleSlotInto(i, n, out).sub(PIVOT).applyQuaternion(castQuat).add(castPos);
  },

  launcher: CANNON_LAUNCHER,

  buildVisuals: createCannonVisuals,
};
