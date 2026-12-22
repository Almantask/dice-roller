import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, box, isFlatRest, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, StageKinematicScript, StagePhysics } from '../stageTypes';
import {
  BOARDS_END,
  BOARD_HALF_THICK,
  DRIFT_END,
  DRIFT_START,
  ROOM_BOARDS,
  ROOM_CZ,
  ROOM_HALF_Z,
  ROOM_HOP_SEC,
  ROOM_LANES,
  ROOM_LAYOUT as L,
  ROOM_STAGGER_SEC,
  SCATTER_START,
  boardPoseInto,
  gravityDirInto,
  gravityPullAt,
  isOnFloor,
  scatterSpotInto,
} from './layout';

const GRAVITY = 25.0;
/** Slate floor: grips enough that the dice settle where gravity drops them. */
const FLOOR: ColliderOpts = { friction: 0.3, restitution: 0.34 };
/** Plaster walls and the glass roof and front: slick, so no die rests leaning on one for long. */
const WALL: ColliderOpts = { friction: 0.15, restitution: 0.68, slick: true };
const BOARD: ColliderOpts = { friction: 0.12, restitution: 0.55, slick: true };

/** The three boards: each a slab on its own kinematic body, turning about its axis. */
export const ROOM_SCRIPT: StageKinematicScript = {
  bodies: ROOM_BOARDS.map((b) => ({
    buildColliders(world: RAPIER.World, body: RAPIER.RigidBody) {
      // Stands on edge at rest: its length along the axis it turns about, its width up, thin across
      const along = b.axis === 'x';
      box(world, along ? b.halfLen : BOARD_HALF_THICK, b.halfWidth, along ? BOARD_HALF_THICK : b.halfLen, 0, 0, 0, BOARD, body);
    },
    poseAt(t: number, _n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion) {
      boardPoseInto(b, t, outPos, outQuat);
    },
  })),
  durationSec: () => BOARDS_END,
};

function buildRoomColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const t = 0.3;
  const hy = L.ceilingY * 0.5;
  // Floor, walls, glass front and glass roof: a closed box, since gravity visits every side
  box(world, L.halfX + 1, 0.5, ROOM_HALF_Z + 1, 0, -0.5, ROOM_CZ, FLOOR);
  for (const s of [-1, 1]) box(world, t, hy + 0.5, ROOM_HALF_Z + 2 * t, s * (L.halfX + t), hy, ROOM_CZ, WALL);
  box(world, L.halfX + 2 * t, hy + 0.5, t, 0, hy, L.backZ - t, WALL);
  box(world, L.halfX + 2 * t, hy + 0.5, t, 0, hy, L.frontZ + t, WALL);
  box(world, L.halfX + 1, t, ROOM_HALF_Z + 1, 0, L.ceilingY + t, ROOM_CZ, WALL);
  buildLockedObstacleColliders(world, obstacles);
}

/**
 * Each die drops in through the roof hatch, in one of three lanes in turn, with a crypto-jittered
 * start and drift and the standard random spin.
 */
function roomEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const lane = (indexInBatch % ROOM_LANES) - (ROOM_LANES - 1) * 0.5;
  const pos = new THREE.Vector3(
    lane * 1.15 + drawCryptoRange(-0.2, 0.2),
    L.ceilingY - 0.9 + drawCryptoRange(-0.1, 0.1),
    L.hatchZ + drawCryptoRange(-0.4, 0.4)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(-1.6, 1.6), drawCryptoRange(-3, -1), drawCryptoRange(-2.2, 0.6) - attempt * 0.05);
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: ROOM_HOP_SEC + indexInBatch * ROOM_STAGGER_SEC };
}

const dir = new THREE.Vector3();
const spot = new THREE.Vector3();
/** Strongest pull towards a die's patch of floor: it parts the dice as they fall, so they don't land in a heap. */
const SCATTER_MAX = 34;

export const ROOM_PHYSICS: StagePhysics = {
  gravityY: -GRAVITY,
  maxSimSteps: 1440, // 12 s: the drop (~1.3 s), the drift to 7 s, then settling on plain gravity
  buildColliders: buildRoomColliders,
  entryKinematics: roomEntryKinematics,
  kinematicScript: ROOM_SCRIPT,

  /** The room's gravity drifts: add whatever turns plain down into the tour's direction just now. */
  accelerationAt(pos, vel, tSec, out, dieIndex) {
    if (tSec <= DRIFT_START || tSec >= DRIFT_END) return false;
    gravityDirInto(tSec, dir);
    dir.multiplyScalar(GRAVITY * gravityPullAt(tSec));
    out.set(dir.x, dir.y + GRAVITY, dir.z);
    if (dieIndex !== undefined && tSec > SCATTER_START) {
      scatterSpotInto(dieIndex, spot);
      const k = THREE.MathUtils.smoothstep(tSec, SCATTER_START, SCATTER_START + 0.3);
      out.x += k * THREE.MathUtils.clamp((spot.x - pos.x) * 9 - vel.x * 4, -SCATTER_MAX, SCATTER_MAX);
      out.z += k * THREE.MathUtils.clamp((spot.z - pos.z) * 9 - vel.z * 4, -SCATTER_MAX, SCATTER_MAX);
    }
    return true;
  },

  /** Every slam into a wall is heard, however many dice are in the room. */
  isPriorityImpact: (surface) => surface === 'stone' || surface === 'bowl',

  clampStartPosition(pos) {
    pos.y = Math.min(Math.max(pos.y, 1), L.ceilingY - 0.6);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    for (const b of ROOM_BOARDS) {
      if (Math.hypot(y - b.center.y, b.axis === 'x' ? z - b.center.z : x - b.center.x) < b.halfWidth + 0.7) {
        const along = b.axis === 'x' ? Math.abs(x - b.center.x) : Math.abs(z - b.center.z);
        if (along < b.halfLen + 0.5) return 'wood';
      }
    }
    if (y > L.ceilingY - 0.9 || z > L.frontZ - 0.8) return 'bowl';
    if (y < 0.78) return 'stone';
    return Math.abs(x) > L.halfX - 0.8 || z < L.backZ + 0.8 ? 'stone' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnFloor(pos.x, pos.z, 0.25);
  },
};
