import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { buildCupColliders } from './hornPhysics';
import { CUP_REST_POS, HORN_LAYOUT as L, VOLLEY_SIZE, cupSlotLocalInto } from './layout';

/** Slot `i` on the antler rack (zero allocation): three columns, filled nearest the table first. */
export function rackSlotPositionInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const cols = L.rackCols.length;
  const col = i % cols;
  const row = Math.floor(i / cols);
  return out.set(L.rackCols[col]!, L.rackTopY + 0.42, (row - (L.rackRows - 1) * 0.5) * L.rackSlotStepZ);
}

/**
 * Shake Mode drives the horn itself by mouse. Its lid is closed here (and invisible, like the other
 * shakers'), so vigorously shaken dice stay in; pouring hands the dice to the scripted shake-and-tip.
 */
export const HORN_SHAKER: StagingShaker = {
  balticName: 'Ragų Taurė',
  gravityY: -26.0,
  restPos: CUP_REST_POS.clone(),
  holdLift: 0.45,
  maxOffsetX: 0.5,
  maxOffsetZ: 0.5,
  maxDice: VOLLEY_SIZE,

  buildContainerColliders(world, body) {
    buildCupColliders(world, body);
    const half = L.cupInnerHalf + L.cupWall;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(half, 0.12, half)
        .setTranslation(0, L.cupInnerH + 0.12, 0)
        .setFriction(0.25)
        .setRestitution(0.4),
      body
    );
  },

  initialDieLocalPositionInto(i, out) {
    return cupSlotLocalInto(i, out);
  },

  pourThrow(_i, die) {
    // The horn's own script takes over: the dice settle back into its cup, then it shakes and tips
    return { startPos: die.pos.clone(), preferredVelocity: die.lastShakeVel.clone().multiplyScalar(0.1) };
  },
};

/** A carved antler rack with pegged slots beside the table; the horn cup above the table's edge. */
export const ANTLER_RACK_STAGING: StagingArea = {
  id: 'antler-rack',
  name: 'Antler Rack',
  balticName: 'Ragų Lentyna',
  capacity: L.rackCols.length * L.rackRows,
  slotFloorY: () => L.rackTopY,
  slotPositionInto: rackSlotPositionInto,

  // The horn's motion is the stage's kinematic script, replayed from the roll clock
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },

  shaker: HORN_SHAKER,
};
