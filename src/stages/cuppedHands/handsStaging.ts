import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { HANDS_LAYOUT as L, PALM_COLS, PALM_ROWS, PALM_SLOTS, RELEASE_MAX_Z, cupRiseAt } from './layout';

const RELEASE_DURATION_SEC = 0.72;
const tempEuler = new THREE.Euler();
const PALM_STEP_X = 0.86;
const PALM_STEP_Z = 0.8;

/**
 * Slot `i` (zero allocation): the first 12 dice lie in the palms (4 × 3, nestled into the cup's
 * curve), the rest on the folded cloth beside the hands.
 */
export function handsSlotPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  if (i < PALM_SLOTS) {
    const inPalms = Math.min(n, PALM_SLOTS);
    const cols = Math.min(PALM_COLS, Math.max(1, inPalms));
    const rows = Math.max(1, Math.min(PALM_ROWS, Math.ceil(inPalms / cols)));
    const col = i % cols;
    const row = Math.floor(i / cols);
    const dx = (col - (cols - 1) * 0.5) * PALM_STEP_X;
    const dz = (row - (rows - 1) * 0.5) * PALM_STEP_Z;
    return out.set(L.handsX + dx, L.handsFloorY + 0.42 + cupRiseAt(dx, dz) * 0.8, L.handsZ + dz);
  }
  const k = i - PALM_SLOTS;
  const col = k % L.clothCols;
  const row = Math.floor(k / L.clothCols) % L.clothRows;
  return out.set(
    L.clothX + (col - (L.clothCols - 1) * 0.5) * L.clothStepX,
    L.clothTopY + 0.42,
    L.clothZ + (row - (L.clothRows - 1) * 0.5) * L.clothStepZ
  );
}

/** Around the resting hands and the dice in them: where a press takes hold of them. */
const HANDS_BOX = new THREE.Box3(
  new THREE.Vector3(L.handsX - L.cupRX, 0, L.handsZ - L.cupRZ),
  new THREE.Vector3(L.handsX + L.cupRX, 1.7, L.handsZ + L.cupRZ)
);

/**
 * The cupped hands in Shake Mode: a lidded cavity (so a hard shake never spills early) that the
 * mouse or the phone rattles. A phone swing releases the dice over the fingertips with the hand's
 * own speed and wrist spin.
 */
export const SAUJA_SHAKER: StagingShaker = {
  name: 'Cupped Hands',
  balticName: 'Sauja',
  gravityY: -26.0,
  restPos: new THREE.Vector3(L.handsX, L.handsFloorY, L.handsZ),
  holdLift: 1.1,
  maxOffsetX: 0.8,
  maxOffsetZ: 0.6,
  maxDice: PALM_SLOTS,
  overflowJoinsPour: true,
  isGrabHit: (ray) => ray.intersectsBox(HANDS_BOX),

  buildContainerColliders(world, body) {
    const wt = 0.22;
    const hx = L.cavityHX + wt;
    const hz = L.cavityHZ + wt;
    const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc, body);
    add(RAPIER.ColliderDesc.cuboid(hx, 0.25, hz).setTranslation(0, -0.25, 0).setFriction(0.55).setRestitution(0.3));
    add(RAPIER.ColliderDesc.cuboid(hx, 0.25, hz).setTranslation(0, L.cavityH + 0.25, 0).setFriction(0.25).setRestitution(0.3));
    for (const side of [-1, 1]) {
      add(
        RAPIER.ColliderDesc.cuboid(wt * 0.5, L.cavityH * 0.5, hz)
          .setTranslation(side * (L.cavityHX + wt * 0.5), L.cavityH * 0.5, 0)
          .setRestitution(0.35)
      );
      add(
        RAPIER.ColliderDesc.cuboid(hx, L.cavityH * 0.5, wt * 0.5)
          .setTranslation(0, L.cavityH * 0.5, side * (L.cavityHZ + wt * 0.5))
          .setRestitution(0.35)
      );
    }
  },

  initialDieLocalPositionInto(i, out) {
    const col = i % 4;
    const row = Math.floor(i / 4) % 3;
    return out.set((col - 1.5) * 0.82, 0.55 + Math.floor(i / 12) * 0.6, (row - 1) * 0.78);
  },

  pourThrow(i, die, release) {
    // Each die spills over the fingertips where it lay across the palms
    const startPos = new THREE.Vector3(
      THREE.MathUtils.clamp(die.pos.x, L.handsX - L.cavityHX + 0.3, L.handsX + L.cavityHX - 0.3),
      Math.max(die.pos.y, 1.5) + Math.floor(i / 6) * 0.2,
      RELEASE_MAX_Z - 0.15 + THREE.MathUtils.clamp(die.pos.z - L.handsZ, -1, 1) * 0.12
    );
    const preferredVelocity = release
      ? release.velocity.clone().addScaledVector(die.lastShakeVel, 0.2)
      : new THREE.Vector3(die.lastShakeVel.x * 0.25, 2.2, -9.5 - Math.min(3, Math.abs(die.lastShakeVel.z) * 0.3));
    return { startPos, preferredVelocity };
  },
};

export const HANDS_STAGING: StagingArea = {
  id: 'sauja',
  name: 'Cupped Hands',
  balticName: 'Sauja',
  capacity: PALM_SLOTS + L.clothCols * L.clothRows,
  slotFloorY: (i) => (i < PALM_SLOTS ? L.handsFloorY : L.clothTopY),
  slotPositionInto: handsSlotPositionInto,

  releaseAnimation: {
    durationSec: RELEASE_DURATION_SEC,
    playOnCast: true,
    // Snappy forward throw peaking around t = 0.2 s (aligned with the dice leaving over 0..0.2 s
    // and the fingers flinging open in handsMotion), then a smooth follow-through back to rest.
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const u = THREE.MathUtils.clamp(1 - remainingSec / RELEASE_DURATION_SEC, 0, 1);
      const peak = 0.28;
      const p =
        u < peak
          ? 1 - (1 - u / peak) ** 2
          : 0.5 * (1 + Math.cos((Math.PI * (u - peak)) / (1 - peak)));
      outPos.set(restPos.x, restPos.y + p * 1.7, restPos.z - p * 1.45);
      tempEuler.set(-p * 0.55, 0, 0);
      outQuat.setFromEuler(tempEuler);
    },
  },

  shaker: SAUJA_SHAKER,
};
