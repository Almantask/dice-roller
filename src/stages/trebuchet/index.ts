import * as THREE from 'three';
import type { RollingStage, StageLauncher } from '../stageTypes';
import { POUCH_STAGING } from './pouchStaging';
import { DEFAULT_SHOT, TREBUCHET_PHYSICS } from './trebuchetPhysics';
import { createTrebuchetVisuals } from './trebuchetVisuals';
import {
  FIELD_CENTER_X,
  FIELD_HALF_X,
  FULL_DRAW_DRAG,
  PIVOT,
  POUCH_FLOOR_REST,
  TREBUCHET_LAYOUT as L,
  armAngleAt,
  armQuatInto,
  drawnAngle,
  pouchSlotRestInto,
  releaseAngle,
  shotDurationSec,
  shotReleaseSec,
} from './layout';

/** The arm where the sling lets go of a Cast (the default shot). */
const defaultReleaseQuat = armQuatInto(releaseAngle(DEFAULT_SHOT.power), new THREE.Quaternion());

/** The loaded pouch at rest, where a press takes hold of the sling. */
const GRAB_CENTER = POUCH_FLOOR_REST.clone().add(new THREE.Vector3(0, 0.8, 0));

const TREBUCHET_LAUNCHER: StageLauncher = {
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
  // Pulling the pouch back (away from the field, -x) or towards the viewer (+z) winds the arm
  // down; moving it towards the field lets it off
  powerFromDrag(start, current) {
    const back = Math.max(0, start.x - current.x);
    const toward = Math.max(0, current.z - start.z);
    const forward = Math.max(0, current.x - start.x);
    return THREE.MathUtils.clamp((Math.hypot(back, toward) - forward) / FULL_DRAW_DRAG, 0, 1);
  },
};

/** A tall timber trebuchet: wind its arm down by the sling pouch of dice, let go, and the dice soar into a fenced field. */
export const TREBUCHET_STAGE: RollingStage = {
  id: 'trebuchet',
  name: 'Trebuchet',
  balticName: 'Trebušetas',
  description: 'Wind back the trebuchet by its sling pouch of dice and let go: the dice soar high and drop into a fenced field.',
  iconSvg:
    '<path d="M3 21h18" /><path d="M7 21l5-9 5 9" /><path d="M4 7l13 8" /><path d="M15.5 15.5h3v3h-3z" /><path d="M4 7l-1.2 3.6" /><circle cx="2.8" cy="11.8" r="1" />',

  physics: TREBUCHET_PHYSICS,
  staging: POUCH_STAGING,

  restRegion: { centerX: FIELD_CENTER_X, centerZ: 0, halfWidth: FIELD_HALF_X, halfDepth: L.fieldHalfZ, floorY: 0 },

  input: {
    isPourTarget: () => false,
    // A grabbed die let go over the pouch goes back into it
    isOverStaging: (p) => Math.hypot(p.x - GRAB_CENTER.x, p.z - GRAB_CENTER.z) < L.pouchHalf + 0.6,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, GRAB_CENTER.x - 1, L.fieldMaxX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, -L.fieldHalfZ + 0.8, L.fieldHalfZ - 0.8);
    },
    grabHeight: 1.8,
  },

  camera: {
    // From in front, close enough to take hold of the pouch: the trebuchet and the near end of the field
    angled: { pos: { x: -3.0, y: 22.0, z: 42.0 }, lookAt: { x: -8.0, y: 6.5, z: 0 }, pullback: { x: 0, y: 1.5, z: 2.2 } },
    overhead: { pos: { x: -5.5, y: 40, z: 6.0 }, lookAt: { x: -5.5, y: 0, z: 0.4 }, pullback: { x: 0, y: 2.0, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.4 }, lookAtY: 0.3, defaultFocus: { x: 20, z: 0 } },
    frameAll: {
      angledDir: { x: 0.05, y: 0.45, z: 0.89 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 16,
      maxDistance: 150,
      padding: 2.2,
    },
    fogScale: 0.25,
    far: 400,
  },

  castStartPositionInto(i, n, out) {
    // The die's place in the heap at the moment the sling lets go of a Cast
    return pouchSlotRestInto(i, n, out).sub(PIVOT).applyQuaternion(defaultReleaseQuat).add(PIVOT);
  },

  launcher: TREBUCHET_LAUNCHER,

  buildVisuals: createTrebuchetVisuals,
};
