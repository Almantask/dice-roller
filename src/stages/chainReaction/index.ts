import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import { chainVisuals } from './chainVisuals';
import { CHAIN_PHYSICS } from './chainPhysics';
import { CHAIN_LAYOUT as L, RAIL_BOTTOM, RAIL_TOP, FELT_CX, FELT_HALF_X, HOPPER_CAPACITY, hopperSlotInto } from './layout';

/** The glass hopper over the belt: the dice wait in it, two layers deep, on the closed trapdoor. */
const HOPPER_STAGING: StagingArea = {
  id: 'chain-hopper',
  name: 'Glass Hopper',
  balticName: 'Stiklinis Piltuvas',
  capacity: HOPPER_CAPACITY,
  slotFloorY: (i) => L.hopperFloorY + (i >= HOPPER_CAPACITY / 2 ? 1.0 : 0),
  slotPositionInto: hopperSlotInto,
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

/** How near the ball or its rail a tap must land: roomy enough for a finger on a phone. */
const BALL_TAP_RADIUS = 1.3;

/** A contraption: a ball sets off a chain of parts that opens the hopper, and a belt carries the dice to the felt. */
export const CHAIN_REACTION_STAGE: RollingStage = {
  id: 'chain-reaction',
  name: 'Chain Reaction',
  balticName: 'Grandininė Reakcija',
  description:
    'Tap the brass ball to set off a contraption: it runs down its rail, tips a seesaw, topples a row of dominoes and trips the lever that drops the hopper’s trapdoor, and a running belt carries the dice to a fanned chute and down onto the felt.',
  iconSvg:
    '<circle cx="5" cy="5" r="2" /><path d="M3 11l8-2" /><path d="M13 7v5M16 7v5M19 7v5" /><path d="M3 19h13l3-3" /><circle cx="6" cy="19" r="1" /><circle cx="13" cy="19" r="1" />',

  physics: CHAIN_PHYSICS,
  staging: HOPPER_STAGING,

  restRegion: { centerX: FELT_CX, centerZ: 0, halfWidth: FELT_HALF_X, halfDepth: L.feltHalfZ, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => p.x > L.hopperX0 - 0.6 && p.x < L.hopperX1 + 0.6 && Math.abs(p.z) < L.hopperHalfZ + 0.8,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.chuteFootX + 0.7, L.feltX1 - 0.7);
      p.z = THREE.MathUtils.clamp(p.z, -L.feltHalfZ + 0.7, L.feltHalfZ - 0.7);
    },
    grabHeight: 1.6,
  },

  camera: {
    angled: { pos: { x: -0.8, y: 21, z: 36 }, lookAt: { x: -0.8, y: 5.6, z: -1.2 }, pullback: { x: -1.0, y: 2.2, z: 4.5 } },
    overhead: { pos: { x: FELT_CX, y: 20, z: 9 }, lookAt: { x: FELT_CX, y: 0, z: 0 }, pullback: { x: 0, y: 1.5, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.0, z: 6.4 }, lookAtY: 0.3, defaultFocus: { x: FELT_CX, z: 0 } },
    follow: { weight: 0.2 },
    // The ball on its rail, the dominoes and the hopper fill a phone's width until the dice are on the belt
    portraitStart: {
      pose: { pos: { x: -8.8, y: 13.5, z: 24 }, lookAt: { x: -9.4, y: 8.0, z: -2 }, pullback: { x: 0, y: 0, z: 0 } },
      untilY: 4,
    },
    fogScale: 0.6,
    far: 100,
  },

  castStartPositionInto(i, n, out) {
    return hopperSlotInto(i, n, out);
  },

  // Tap the brass ball, or the rail it waits on, to let it go
  trigger: { isHit: (ray) => ray.distanceSqToSegment(RAIL_TOP, RAIL_BOTTOM) <= BALL_TAP_RADIUS ** 2 },

  buildVisuals: chainVisuals,
};

