import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { TOWER_LAYOUT as L } from './layout';

const SLOTS_PER_TIER = L.shelfSlotsPerSide * 2;
const RELEASE_DURATION_SEC = 0.5;
const tempEuler = new THREE.Euler();
/** Direction from the kaušas towards the hopper (the scoop hangs on one flank of the tower). */
const TOWARDS_HOPPER = -Math.sign(L.scoopRestX);

/**
 * Slot `i` on the stepped oak shelves (zero allocation). Slots fill the lowest tier first,
 * alternating between the left and right flank of the tower, nearest the tower first.
 */
export function shelfSlotPositionInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const tier = L.shelfTiers[Math.min(L.shelfTiers.length - 1, Math.floor(i / SLOTS_PER_TIER))]!;
  const within = i % SLOTS_PER_TIER;
  const side = within % 2 === 0 ? -1 : 1;
  const k = Math.floor(within / 2);
  return out.set(side * (L.shelfInnerX + k * L.shelfSlotStep), tier.topY + 0.42, tier.z);
}

const SCOOP_INNER_HX = L.scoopHalfW;
const SCOOP_INNER_HZ = L.scoopHalfD;
/** The invisible lid sits well above the rim, so shaken dice visibly leap and drop back in. */
const SCOOP_CAVITY_H = 3.6;
const SCOOP_WALL = 0.22;

/**
 * The carved kaušas: a shallow rounded scoop that hangs beside the hopper. In Shake Mode it is a
 * lidded box (so vigorously shaken dice stay in); the handle never collides.
 */
export const KAUSAS_SHAKER: StagingShaker = {
  name: 'Carved Scoop',
  balticName: 'Kaušas',
  gravityY: -26.0,
  restPos: new THREE.Vector3(L.scoopRestX, L.scoopRestY, L.scoopRestZ),
  holdLift: 0.55,
  maxOffsetX: 0.55,
  maxOffsetZ: 0.5,
  maxDice: 12,

  buildContainerColliders(world, body) {
    const hx = SCOOP_INNER_HX + SCOOP_WALL;
    const hz = SCOOP_INNER_HZ + SCOOP_WALL;
    const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc, body);
    add(RAPIER.ColliderDesc.cuboid(hx, 0.2, hz).setTranslation(0, -0.2, 0).setFriction(0.5).setRestitution(0.42));
    add(RAPIER.ColliderDesc.cuboid(hx, 0.2, hz).setTranslation(0, SCOOP_CAVITY_H + 0.2, 0).setFriction(0.25).setRestitution(0.4));
    for (const side of [-1, 1]) {
      add(
        RAPIER.ColliderDesc.cuboid(SCOOP_WALL * 0.5, SCOOP_CAVITY_H * 0.5, hz)
          .setTranslation(side * (SCOOP_INNER_HX + SCOOP_WALL * 0.5), SCOOP_CAVITY_H * 0.5, 0)
          .setRestitution(0.5)
      );
      add(
        RAPIER.ColliderDesc.cuboid(hx, SCOOP_CAVITY_H * 0.5, SCOOP_WALL * 0.5)
          .setTranslation(0, SCOOP_CAVITY_H * 0.5, side * (SCOOP_INNER_HZ + SCOOP_WALL * 0.5))
          .setRestitution(0.5)
      );
    }
  },

  initialDieLocalPositionInto(i, out) {
    // 3 × 2 per layer, two layers: up to 12 dice
    const col = i % 3;
    const row = Math.floor(i / 3) % 2;
    const layer = Math.floor(i / 6);
    return out.set((col - 1) * 0.72, 0.55 + layer * 0.62, (row - 0.5) * 0.9);
  },

  pourThrow(_i, die) {
    // The tower drops every die into the hopper itself; the pour only carries the shake's momentum
    const startPos = new THREE.Vector3(0, L.shaftTopY + 0.8, L.shaftCenterZ);
    const preferredVelocity = new THREE.Vector3(
      TOWARDS_HOPPER * 2.5 + die.lastShakeVel.x * 0.2,
      0.5,
      die.lastShakeVel.z * 0.2
    );
    return { startPos, preferredVelocity };
  },
};

/** Three stepped oak shelves on the tower's flanks (ten slots each) plus the hanging kaušas. */
export const TOWER_SHELF_STAGING: StagingArea = {
  id: 'tower-shelves',
  name: 'Oak Shelves',
  balticName: 'Lentynos',
  capacity: SLOTS_PER_TIER * L.shelfTiers.length,
  slotFloorY: (i) => L.shelfTiers[Math.min(L.shelfTiers.length - 1, Math.floor(i / SLOTS_PER_TIER))]!.topY,
  slotPositionInto: shelfSlotPositionInto,

  releaseAnimation: {
    durationSec: RELEASE_DURATION_SEC,
    playOnCast: false, // Dice hop off the shelves; the kaušas only tips when pouring
    // The kaušas swings over towards the hopper and tips, peaking mid-animation.
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const p = Math.sin((remainingSec / RELEASE_DURATION_SEC) * Math.PI);
      outPos.set(restPos.x + TOWARDS_HOPPER * p * 1.4, restPos.y + p * 0.9, restPos.z);
      tempEuler.set(0, 0, -TOWARDS_HOPPER * p * 0.85);
      outQuat.setFromEuler(tempEuler);
    },
  },

  shaker: KAUSAS_SHAKER,
};
