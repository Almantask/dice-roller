import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import {
  OUB_LAYOUT as L,
  OUB_LEDGE_CAPACITY,
  OUB_YARD_CENTER_Z,
  OUB_YARD_HALF_D,
  ledgeSlotPositionInto,
  ledgeTierTopY,
} from './layout';
import { createOublietteVisuals } from './oublietteVisuals';
import { OUB_PHYSICS } from './shaftPhysics';

const OUTER_HALF_W = L.shaftHalfW + L.wallT;
/** The largest die's circumradius plus a little: how far a hopping die's centre keeps off the stone. */
const HOP_DIE_CLEARANCE = 0.72;
const HOPPER_RIM_FRONT_Z = L.shaftZFront + L.wallT + L.hopperFlare + 0.17;
const LEVER_SEC = 0.5;
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Stone ledges on the shaft's flanks; the rusty lever is the staging group, yanked on every cast. */
export const OUB_LEDGE_STAGING: StagingArea = {
  id: 'oubliette-ledges',
  name: 'Stone Ledges',
  balticName: 'Akmens Atbrailos',
  capacity: OUB_LEDGE_CAPACITY,
  slotFloorY: (i) => ledgeTierTopY(i),
  slotPositionInto: ledgeSlotPositionInto,
  releaseAnimation: {
    durationSec: LEVER_SEC,
    playOnCast: true,
    // The lever is yanked forward and down, then springs back up
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const u = 1 - remainingSec / LEVER_SEC;
      const pull = u < 0.35 ? THREE.MathUtils.smoothstep(u, 0, 0.35) : 1 - THREE.MathUtils.smoothstep(u, 0.55, 1);
      outPos.copy(restPos);
      outQuat.setFromAxisAngle(X_AXIS, pull * 1.5);
    },
  },
};

function isOverShaftBase(p: THREE.Vector3): boolean {
  return Math.abs(p.x) < OUTER_HALF_W + 0.6 && p.z < L.yardZBack + 1.2;
}

/** A dungeon oubliette: yank the lever and the dice drop through a trapdoor past swinging rams and iron grates. */
export const OUBLIETTE_STAGE: RollingStage = {
  id: 'oubliette',
  name: 'Oubliette',
  balticName: 'Požemio Šulinys',
  description: 'Yank the rusty lever: a trapdoor drops the dice down a stone shaft past swinging iron rams and grates onto torch-lit flagstones.',
  iconSvg:
    '<path d="M6 21V5h12v16" /><path d="M4 21h16" /><path d="M12 5v4" /><circle cx="12" cy="11" r="2" /><path d="M9 15l6 2M15 18l-6 1.5" />',

  physics: OUB_PHYSICS,
  staging: OUB_LEDGE_STAGING,

  restRegion: { centerX: 0, centerZ: OUB_YARD_CENTER_Z, halfWidth: L.yardHalfW, halfDepth: OUB_YARD_HALF_D, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => !isOverShaftBase(p),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -8.4, 8.4);
      p.z = THREE.MathUtils.clamp(p.z, -4.8, L.yardZFront);
    },
    grabHeight: 1.72,
  },

  camera: {
    angled: { pos: { x: 5.2, y: 17.5, z: 33.0 }, lookAt: { x: 0, y: 6.6, z: 0.4 }, pullback: { x: 0.3, y: 0.8, z: 1.6 } },
    overhead: { pos: { x: 0, y: 24, z: 6.4 }, lookAt: { x: 0, y: 0, z: 1.4 }, pullback: { x: 0, y: 1.2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.4, z: 6.8 }, lookAtY: 0.3, defaultFocus: { x: 0, z: OUB_YARD_CENTER_Z } },
    follow: { weight: 0.55 },
  },

  castStartPositionInto(_i, _n, out) {
    return out.set(0, L.shaftTopY + 0.8, L.shaftCenterZ);
  },

  entryHop: {
    clearY: L.hopperTopY + 0.17 + HOP_DIE_CLEARANCE,
    frontZ: HOPPER_RIM_FRONT_Z + HOP_DIE_CLEARANCE,
    swingByY: L.shaftTopY - 0.2 - HOP_DIE_CLEARANCE,
    mouth: {
      centerX: 0,
      centerZ: L.shaftCenterZ,
      halfX: L.shaftHalfW + L.hopperFlare - HOP_DIE_CLEARANCE,
      halfZ: L.shaftHalfD + L.hopperFlare - HOP_DIE_CLEARANCE,
    },
  },

  buildVisuals: createOublietteVisuals,
};
