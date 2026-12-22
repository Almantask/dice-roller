import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { BOWL_LAYOUT as L, CLOTH_TOP_Y } from './layout';

const RELEASE_DURATION_SEC = 0.5;
const tempEuler = new THREE.Euler();
/** The tošinė stands to the right of the bowl and tips towards it (-x). */
const TOWARDS_BOWL = -1;

/**
 * Slot `i` on the linen rankšluostis (zero allocation): rows of up to four dice, centred on the
 * cloth, filled front to back.
 */
export function clothSlotPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const cols = Math.min(L.clothCols, Math.max(1, n));
  const rows = Math.max(1, Math.ceil(n / cols));
  const col = i % cols;
  const row = Math.floor(i / cols);
  return out.set(
    L.clothCenterX + (col - (cols - 1) * 0.5) * L.clothSlotStepX,
    CLOTH_TOP_Y + 0.42,
    L.clothCenterZ + (row - (rows - 1) * 0.5) * L.clothSlotStepZ
  );
}

/** The invisible lid sits well above the rim, so shaken dice visibly leap and drop back in. */
const BOX_CAVITY_H = 3.6;
const BOX_WALL = 0.16;

/**
 * The birch-bark tošinė: a lidless box in the scene, but a lidded one in Shake Mode so
 * vigorously shaken dice stay in. Poured dice hop onto the near rim and are flung round the bowl.
 */
export const TOSINE_SHAKER: StagingShaker = {
  name: 'Birch-Bark Box',
  balticName: 'Tošinė',
  gravityY: -26.0,
  restPos: new THREE.Vector3(L.boxRestX, L.tableTopY + 0.12, L.boxRestZ),
  holdLift: 0.6,
  maxOffsetX: 0.6,
  maxOffsetZ: 0.55,
  maxDice: 12,

  buildContainerColliders(world, body) {
    const hx = L.boxHalfW + BOX_WALL;
    const hz = L.boxHalfD + BOX_WALL;
    const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc, body);
    add(RAPIER.ColliderDesc.cuboid(hx, 0.2, hz).setTranslation(0, -0.2, 0).setFriction(0.5).setRestitution(0.4));
    add(RAPIER.ColliderDesc.cuboid(hx, 0.2, hz).setTranslation(0, BOX_CAVITY_H + 0.2, 0).setFriction(0.25).setRestitution(0.4));
    for (const side of [-1, 1]) {
      add(
        RAPIER.ColliderDesc.cuboid(BOX_WALL * 0.5, BOX_CAVITY_H * 0.5, hz)
          .setTranslation(side * (L.boxHalfW + BOX_WALL * 0.5), BOX_CAVITY_H * 0.5, 0)
          .setRestitution(0.5)
      );
      add(
        RAPIER.ColliderDesc.cuboid(hx, BOX_CAVITY_H * 0.5, BOX_WALL * 0.5)
          .setTranslation(0, BOX_CAVITY_H * 0.5, side * (L.boxHalfD + BOX_WALL * 0.5))
          .setRestitution(0.5)
      );
    }
  },

  initialDieLocalPositionInto(i, out) {
    // 3 × 2 per layer, two layers: up to 12 dice
    const col = i % 3;
    const row = Math.floor(i / 3) % 2;
    const layer = Math.floor(i / 6);
    return out.set((col - 1) * 0.74, 0.55 + layer * 0.6, (row - 0.5) * 0.9);
  },

  pourThrow(i, die) {
    // Launch points on the near (right-hand) side of the rim, flung round the bowl
    const theta = -0.35 + (i % 6) * 0.14;
    const r = 5.3;
    const startPos = new THREE.Vector3(
      L.centerX + r * Math.cos(theta),
      1.9 + Math.floor(i / 6) * 0.35,
      L.centerZ + r * Math.sin(theta)
    );
    const speed = 7.5 + Math.min(3, die.lastShakeVel.length() * 0.2);
    const preferredVelocity = new THREE.Vector3(-Math.sin(theta) * speed, 0.6, Math.cos(theta) * speed);
    return { startPos, preferredVelocity };
  },
};

/** The woven linen rankšluostis beside the bowl, plus the birch-bark tošinė for Shake Mode. */
export const CLOTH_STAGING: StagingArea = {
  id: 'ranksluostis',
  name: 'Linen Cloth',
  balticName: 'Rankšluostis',
  capacity: L.clothCols * 8,
  slotFloorY: () => CLOTH_TOP_Y,
  slotPositionInto: clothSlotPositionInto,

  releaseAnimation: {
    durationSec: RELEASE_DURATION_SEC,
    playOnCast: false, // Dice hop off the cloth; the tošinė only tips when pouring
    // The tošinė lifts, swings towards the bowl and tips, peaking mid-animation.
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const p = Math.sin((remainingSec / RELEASE_DURATION_SEC) * Math.PI);
      outPos.set(restPos.x + TOWARDS_BOWL * p * 1.6, restPos.y + p * 1.4, restPos.z + p * 1.2);
      tempEuler.set(0, 0, -TOWARDS_BOWL * p * 0.9);
      outQuat.setFromEuler(tempEuler);
    },
  },

  shaker: TOSINE_SHAKER,
};
