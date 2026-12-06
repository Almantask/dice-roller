import * as THREE from 'three';
import type { RollingStage, StageLauncher } from '../stageTypes';
import { BUCKET_STAGING } from './bucketStaging';
import { CATAPULT_PHYSICS, DEFAULT_SHOT } from './catapultPhysics';
import { createCatapultVisuals } from './catapultVisuals';
import {
  BUCKET_FLOOR_REST,
  CATAPULT_LAYOUT as L,
  FIELD_CENTER_X,
  FIELD_HALF_X,
  FULL_DRAW_DRAG,
  PIVOT,
  armAngleAt,
  armQuatInto,
  bucketSlotRestInto,
  drawnAngle,
  shotDurationSec,
  shotReleaseSec,
} from './layout';

const releaseQuat = armQuatInto(L.releaseAngle, new THREE.Quaternion());

/** The loaded bucket at rest, where a press takes hold of the arm. */
const GRAB_CENTER = BUCKET_FLOOR_REST.clone().add(new THREE.Vector3(Math.sin(L.restAngle), Math.cos(L.restAngle), 0).multiplyScalar(0.8));

const CATAPULT_LAUNCHER: StageLauncher = {
  drawnPoseInto(power, outPos, outQuat) {
    outPos.copy(PIVOT);
    armQuatInto(drawnAngle(power), outQuat);
  },
  shotPoseInto(tSec, shot, outPos, outQuat) {
    outPos.copy(PIVOT);
    armQuatInto(armAngleAt(tSec, shot), outQuat);
  },
  releaseSec: shotReleaseSec,
  shotDurationSec,
  defaultShot: DEFAULT_SHOT,
  minPower: 0.12,
  grabCenter: GRAB_CENTER,
  grabRadius: 2.7,
  // Drawing the bucket back (away from the field, -x) or towards the viewer (+z) draws the arm;
  // moving it towards the field lets it off
  powerFromDrag(start, current) {
    const back = Math.max(0, start.x - current.x);
    const toward = Math.max(0, current.z - start.z);
    const forward = Math.max(0, current.x - start.x);
    return THREE.MathUtils.clamp((Math.hypot(back, toward) - forward) / FULL_DRAW_DRAG, 0, 1);
  },
};

/** A timber catapult: draw its arm back by the loaded bucket, let go, and the dice fly down a fenced field. */
export const CATAPULT_STAGE: RollingStage = {
  id: 'catapult',
  name: 'Catapult',
  balticName: 'Katapulta',
  description: 'Draw back the timber catapult by its loaded bucket and let go: the dice fly down a fenced field.',
  iconSvg:
    '<path d="M3 20h18" /><path d="M6 20l4-7 4 7" /><path d="M10 13L19 6" /><path d="M17 4.5a2.2 2.2 0 1 0 3 3" /><path d="M7 15h6" />',

  physics: CATAPULT_PHYSICS,
  staging: BUCKET_STAGING,

  restRegion: { centerX: FIELD_CENTER_X, centerZ: 0, halfWidth: FIELD_HALF_X, halfDepth: L.fieldHalfZ, floorY: 0 },

  input: {
    isPourTarget: () => false,
    // A grabbed die let go over the bucket goes back into it
    isOverStaging: (p) => Math.hypot(p.x - GRAB_CENTER.x, p.z - GRAB_CENTER.z) < L.bucketHalf + 0.6,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, GRAB_CENTER.x - 1, L.fieldMaxX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, -L.fieldHalfZ + 0.8, L.fieldHalfZ - 0.8);
    },
    grabHeight: 1.8,
  },

  camera: {
    // From in front of the field, a little towards its far end, seeing the catapult and the whole field
    angled: { pos: { x: -6.2, y: 15.5, z: 25.0 }, lookAt: { x: -5.6, y: 1.6, z: 0 }, pullback: { x: 0, y: 1.3, z: 1.9 } },
    overhead: { pos: { x: -4.4, y: 33, z: 5.0 }, lookAt: { x: -4.4, y: 0, z: 0.4 }, pullback: { x: 0, y: 1.8, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: FIELD_CENTER_X - 3, z: 0 } },
    frameAll: {
      angledDir: { x: 0.08, y: 0.55, z: 0.83 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 13,
      maxDistance: 52,
      padding: 1.8,
    },
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the heap at the moment the arm lets go
    return bucketSlotRestInto(i, n, out).sub(PIVOT).applyQuaternion(releaseQuat).add(PIVOT);
  },

  launcher: CATAPULT_LAUNCHER,

  buildVisuals: createCatapultVisuals,
};
