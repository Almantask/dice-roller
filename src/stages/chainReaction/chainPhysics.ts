import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, box, isFlatRest, ramp, randomEntrySpin } from '../shared/physicsKit';
import type { EntryKinematics, StageKinematicScript, StagePhysics } from '../stageTypes';
import {
  CHAIN_LAYOUT as L,
  FELT_CX,
  FELT_HALF_X,
  FLAPS,
  FLAP_LEN,
  FLAP_THICK,
  HOPPER_CX,
  SCRIPT_SEC,
  T,
  flapPoseInto,
  isOnFelt,
} from './layout';

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const OAK: ColliderOpts = { friction: 0.25, restitution: 0.35 };
const GLASS: ColliderOpts = { friction: 0.12, restitution: 0.4, slick: true };
/** The belt's leather: slick, so the drive (not friction) sets how fast a die rides it. */
const BELT: ColliderOpts = { friction: 0.05, restitution: 0.3, slick: true };
const CHUTE: ColliderOpts = { friction: 0.08, restitution: 0.3, slick: true };
/** The landing is waxed oak: slick enough that the fill drift (below) can place the dice on it. */
const WAX: ColliderOpts = { friction: 0.15, restitution: 0.3, slick: true };
const GUARD: ColliderOpts = { friction: 0.12, restitution: 0.4, slick: true };

/** The trapdoor's two flaps: each its own kinematic body hinged at the hopper's side. */
export const CHAIN_SCRIPT: StageKinematicScript = {
  bodies: FLAPS.map((flap) => ({
    buildColliders(world: RAPIER.World, body: RAPIER.RigidBody) {
      // Its top face is level with the hinge, reaching FLAP_LEN from it (and a hair past the middle)
      box(world, (FLAP_LEN + 0.02) * 0.5, FLAP_THICK * 0.5, L.hopperHalfZ, flap.dir * (FLAP_LEN + 0.02) * 0.5, -FLAP_THICK * 0.5, 0, OAK, body);
    },
    poseAt(t: number, _n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion) {
      flapPoseInto(flap, t, outPos, outQuat);
    },
  })),
  durationSec: () => SCRIPT_SEC,
};

function buildChainColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const t = 0.25;
  // The hopper: glass sides and a lid (its floor is the trapdoor)
  const hHalfY = (L.hopperTopY - L.hopperFloorY) * 0.5 + 0.2;
  const hCy = (L.hopperTopY + L.hopperFloorY) * 0.5 + 0.1;
  const hHalfX = (L.hopperX1 - L.hopperX0) * 0.5;
  for (const s of [-1, 1]) {
    box(world, t, hHalfY, L.hopperHalfZ + 2 * t, HOPPER_CX + s * (hHalfX + t), hCy, 0, GLASS);
    box(world, hHalfX + 2 * t, hHalfY, t, HOPPER_CX, hCy, s * (L.hopperHalfZ + t), GLASS);
  }
  box(world, hHalfX + 1, t, L.hopperHalfZ + 1, HOPPER_CX, L.hopperTopY + 0.4 + t, 0, GLASS);

  // The belt, its end stop and its guards (tall and invisible, up past the open trapdoor)
  const bHalfX = (L.beltX1 - L.beltX0) * 0.5;
  const bCx = (L.beltX0 + L.beltX1) * 0.5;
  box(world, bHalfX, 0.5, L.beltHalfZ + 0.3, bCx, L.beltTopY - 0.5, 0, BELT);
  box(world, t, 3, L.beltHalfZ + 2 * t, L.beltX0 - t, L.beltTopY + 2.6, 0, GUARD);
  const guardTop = L.hopperFloorY - 0.2;
  const gHalfY = guardTop * 0.5;
  const gHalfX = (L.beltX1 - L.beltX0) * 0.5;
  for (const s of [-1, 1]) box(world, gHalfX, gHalfY, t, bCx, gHalfY, s * (L.beltHalfZ + t), GUARD);

  // The chute: tucked under the belt's end at the top, a hair above the felt at its foot, fanning
  // out between guards that flare from the belt's width to the felt's
  ramp(world, { x: L.chuteFootX, y: 0.02, z: 0 }, { x: L.chuteTopX, y: L.chuteTopY, z: 0 }, L.feltHalfZ, CHUTE, 0.5);
  const run = L.chuteFootX - L.chuteTopX;
  const flare = L.feltHalfZ - L.beltHalfZ;
  const flareLen = Math.hypot(run, flare);
  for (const s of [-1, 1]) {
    const rot = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -s * Math.atan2(flare, run));
    box(world, flareLen * 0.5 + t, gHalfY, t, (L.chuteTopX + L.chuteFootX) * 0.5, gHalfY, s * ((L.beltHalfZ + L.feltHalfZ) * 0.5 + t), { ...GUARD, rotation: rot });
  }

  // The felt, walled (open towards the chute, where the guards meet it) with a lid
  box(world, FELT_HALF_X + 0.5, 0.5, L.feltHalfZ + 0.5, FELT_CX, -0.5, 0, WAX);
  box(world, (L.chuteFootX - L.chuteTopX) * 0.5 + 0.5, 0.5, L.feltHalfZ, (L.chuteFootX + L.chuteTopX) * 0.5, -0.6, 0, WAX);
  const wallH = 2.5;
  for (const s of [-1, 1]) box(world, FELT_HALF_X + 2 * t, wallH, t, FELT_CX, wallH, s * (L.feltHalfZ + t), GUARD);
  box(world, t, wallH, L.feltHalfZ + 2 * t, L.feltX1 + t, wallH, 0, { friction: 0.8, restitution: 0.08 });
  box(world, FELT_HALF_X + 1, 0.3, L.feltHalfZ + 1, FELT_CX, wallH * 2 + 0.3, 0, GUARD);
  // A catch floor under the whole contraption: nothing can ever fall for ever
  box(world, 20, 0.5, 9, -2, -1.5, 0, OAK);
  buildLockedObstacleColliders(world, obstacles);
}

/**
 * The dice rain into the closed hopper from under its lid, one at a time across a 5 x 3 grid of
 * drop points taken in a scattered order (so no die drops onto the one just before it), with a
 * crypto-jittered start and the standard random spin, and rattle there until the machine opens
 * the trapdoor. (Setting them straight into a full two-layer heap overlaps big dice, and the
 * overlap flings them out.)
 */
const DROP_ORDER = [0, 7, 14, 3, 10, 1, 8, 12, 5, 11, 4, 13, 6, 2, 9];
function chainEntryKinematics(spec: DieThrowSpec, indexInBatch: number, _n: number, attempt: number): EntryKinematics {
  const k = DROP_ORDER[indexInBatch % DROP_ORDER.length]!;
  const col = k % 5;
  const row = Math.floor(k / 5);
  const pos = new THREE.Vector3(
    HOPPER_CX + (col - 2) * 0.95 + drawCryptoRange(-0.12, 0.12),
    L.hopperTopY - 0.6 + drawCryptoRange(-0.08, 0.08),
    (row - 1) * 1.25 + drawCryptoRange(-0.12, 0.12)
  );
  const linVel = new THREE.Vector3(drawCryptoRange(-0.8, 0.8), drawCryptoRange(-2.5, -1) - attempt * 0.05, drawCryptoRange(-0.8, 0.8));
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec: 0.1 + indexInBatch * 0.05 };
}

/** The landing's fill sweep (seconds): the first dice reach it at about 4 s, the last by about 7. */
const FILL_START = 4.0;
const FILL_SWEEP_END = 7.6;
const FILL_END = 8.6;

export const CHAIN_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1560, // 13 s: the machine runs 2.5 s, the belt and chute take ~4 s, then settling
  buildColliders: buildChainColliders,
  entryKinematics: chainEntryKinematics,
  kinematicScript: CHAIN_SCRIPT,

  /**
   * The belt drives what rides on it towards the chute (from when the machine starts it); on the
   * chute the dice are fanned out sideways so they spread across the felt.
   */
  accelerationAt(pos, vel, tSec, out) {
    if (pos.x > L.beltX0 && pos.x < L.beltX1 && Math.abs(pos.z) < L.beltHalfZ && pos.y > L.beltTopY && pos.y < L.beltTopY + 0.95) {
      if (tSec < T.beltStart) return false;
      out.set(THREE.MathUtils.clamp(6 * (L.beltSpeed - vel.x), -10, 10), 0, 0);
      return true;
    }
    // The landing fills from the back: a mark sweeps from its far end back towards the chute; dice
    // short of it are drifted out to it and dice past it are braked, so each die stops a little
    // nearer than the one before it instead of piling into it. Then everything is left to settle.
    if (pos.x >= L.chuteTopX + 2.4 && pos.y < 1.6) {
      if (tSec < T.beltStart || tSec > FILL_END) return false;
      const u = THREE.MathUtils.clamp((tSec - FILL_START) / (FILL_SWEEP_END - FILL_START), 0, 1);
      const mark = THREE.MathUtils.lerp(L.feltX1 - 1.4, L.chuteFootX + 1.3, u);
      let ax = 0;
      if (pos.x < mark) ax = 6 * THREE.MathUtils.clamp((mark - pos.x) / 1.2, 0.3, 1) * THREE.MathUtils.clamp((2.4 - vel.x) / 2.4, 0, 1);
      else if (vel.x > 0) ax = -Math.min(8, 3.5 * vel.x);
      // ...and kept off the side walls, where a die leaning on one would not lie flat
      const edge = Math.abs(pos.z) - (L.feltHalfZ - 1.1);
      const az = edge > 0 ? -Math.sign(pos.z) * Math.min(5, 6 * edge) : 0;
      if (ax === 0 && az === 0) return false;
      out.set(ax, 0, az);
      return true;
    }
    // The fan works on the chute's upper half only: lower down it would press dice into the corners
    if (pos.x >= L.chuteTopX && pos.x < L.chuteTopX + 2.4 && pos.y < L.chuteTopY + 1.0) {
      out.set(0, 0, 3.5 * THREE.MathUtils.clamp(pos.z, -L.beltHalfZ, L.beltHalfZ));
      return true;
    }
    return false;
  },

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, L.hopperFloorY + 0.4);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (x < L.hopperX1 + 0.3 && x > L.hopperX0 - 0.3 && y > L.hopperFloorY - 0.4) return Math.abs(z) > L.hopperHalfZ - 0.7 ? 'bowl' : 'wood';
    if (x < L.beltX1 && y > L.beltTopY - 0.2) return 'leather';
    if (x < L.chuteFootX) return 'wood';
    if (!isOnFelt(x, z, 0.8)) return 'wood';
    return y < 0.78 ? 'leather' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnFelt(pos.x, pos.z, 0.25);
  },
};
