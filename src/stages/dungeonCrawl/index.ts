import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import { crawlVisuals } from './crawlVisuals';
import { CRAWL_PHYSICS } from './crawlPhysics';
import {
  CRAWL_CAPACITY,
  CRAWL_CZ,
  CRAWL_HALF_D,
  CRAWL_LAYOUT as L,
  CRAWL_ROOM_CX,
  CRAWL_ROOM_HALF_W,
  TREASURE_CZ,
  TREASURE_HALF_D,
  YARD_CX,
  YARD_HALF_W,
  terraceSlotInto,
} from './layout';

const HOP_DIE_CLEARANCE = 0.72;

/** The stone terrace on the dungeon's roof: the party of dice waits there before going in. */
export const CRAWL_TERRACE_STAGING: StagingArea = {
  id: 'crawl-terrace',
  name: 'Roof Terrace',
  balticName: 'Stogo Terasa',
  capacity: CRAWL_CAPACITY,
  slotFloorY: () => L.terraceY,
  slotPositionInto: terraceSlotInto,
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

/** On the drag plane: over the roof terrace, where a released die goes back to wait. */
function isOverTerrace(p: THREE.Vector3): boolean {
  return p.x > L.roomRightX - 0.2 && p.y > L.terraceY - 1;
}

/** A cut-away dungeon: the dice drop in past a ram, slide down a chute, tumble over rubble and spill into a treasure room. */
export const DUNGEON_CRAWL_STAGE: RollingStage = {
  id: 'dungeon-crawl',
  name: 'Dungeon Crawl',
  balticName: 'Požemių Žygis',
  description:
    'Send the dice into a cut-away dungeon: past a swinging ram, through a creaking door, down a chute and over rubble into a treasure room where the chest creaks open.',
  iconSvg:
    '<path d="M4 3h16v18H4z" /><path d="M4 9h9" /><path d="M20 14H9" /><path d="M7 9l-2 3M17 14l2 3" /><rect x="13" y="17" width="5" height="3" rx="0.6" />',

  physics: CRAWL_PHYSICS,
  staging: CRAWL_TERRACE_STAGING,

  restRegion: { centerX: YARD_CX, centerZ: TREASURE_CZ, halfWidth: YARD_HALF_W, halfDepth: TREASURE_HALF_D, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => isOverTerrace(p),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.yardLeftX + 0.8, L.rightX - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, L.zFront + 0.8, L.roomFrontZ - 0.8);
    },
    grabHeight: 1.72,
  },

  camera: {
    angled: { pos: { x: -0.6, y: 12.0, z: 39.5 }, lookAt: { x: -1.8, y: 7.6, z: 0 }, pullback: { x: 0.2, y: 0.6, z: 1.8 } },
    overhead: { pos: { x: YARD_CX, y: 26, z: 9.0 }, lookAt: { x: YARD_CX, y: 0, z: 1.0 }, pullback: { x: 0, y: 1.2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.4, z: 6.8 }, lookAtY: 0.3, defaultFocus: { x: 0, z: TREASURE_CZ } },
    follow: { weight: 0.45 },
  },

  castStartPositionInto(_i, _n, out) {
    return out.set(CRAWL_ROOM_CX, L.shaftTopY + 0.8, CRAWL_CZ);
  },

  entryHop: {
    clearY: L.hopperTopY + 0.17 + HOP_DIE_CLEARANCE,
    frontZ: L.zFront + 0.4 + L.hopperFlare + 0.17 + HOP_DIE_CLEARANCE,
    swingByY: L.shaftTopY - 0.2 - HOP_DIE_CLEARANCE,
    mouth: {
      centerX: CRAWL_ROOM_CX,
      centerZ: CRAWL_CZ,
      halfX: CRAWL_ROOM_HALF_W + L.hopperFlare - HOP_DIE_CLEARANCE,
      halfZ: CRAWL_HALF_D + L.hopperFlare - HOP_DIE_CLEARANCE,
    },
  },

  buildVisuals: crawlVisuals,
};
