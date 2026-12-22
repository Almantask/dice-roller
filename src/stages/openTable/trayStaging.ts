import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { OPEN_TABLE_LAYOUT as L, RELEASE_MAX_Z } from './layout';

const RELEASE_DURATION_SEC = 0.45;
/** The invisible lid sits well above the rim, so shaken dice visibly leap and drop back in. */
const SHAKER_CAVITY_H = 2.8;
const tempEuler = new THREE.Euler();


/**
 * Slot `i` of `n` dice lying in the tray (zero allocation): up to six across, rows centred in the
 * tray and filled from the front.
 */
export function traySlotPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const cols = n <= 4 ? Math.max(1, n) : n <= 12 ? 4 : n <= 20 ? 5 : 6;
  const rows = Math.max(1, Math.ceil(n / cols));
  const col = i % cols;
  const row = Math.floor(i / cols);
  const usableW = L.trayHalfWidth * 2 - 0.9;
  const usableD = L.trayHalfDepth * 2 - 0.9;
  const stepX = cols > 1 ? Math.min(1.25, usableW / (cols - 1)) : 0;
  const stepZ = rows > 1 ? Math.min(1.2, usableD / (rows - 1)) : 0;
  return out.set(
    L.trayCenterX + (col - (cols - 1) * 0.5) * stepX,
    L.trayFloorY + 0.42,
    L.trayCenterZ + (row - (rows - 1) * 0.5) * stepZ
  );
}

/**
 * The tray in the hand: lifted off the table and shaken (by a phone's motion, a finger or the
 * mouse). In Shake Mode it has an invisible lid so a hard shake never spills dice early.
 */
export const PADEKLAS_SHAKER: StagingShaker = {
  name: 'Ashwood Tray',
  balticName: 'Padėklas',
  gravityY: -26.0,
  restPos: new THREE.Vector3(L.trayCenterX, L.trayFloorY, L.trayCenterZ),
  holdLift: 1.0,
  maxOffsetX: 0.9,
  maxOffsetZ: 0.7,

  buildContainerColliders(world, body) {
    const wt = L.trayWallThickness;
    const hx = L.trayHalfWidth + wt;
    const hz = L.trayHalfDepth + wt;
    const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc, body);
    // Leather-padded floor, lid, and four ashwood walls
    add(RAPIER.ColliderDesc.cuboid(hx, 0.25, hz).setTranslation(0, -0.25, 0).setFriction(0.5).setRestitution(0.46));
    add(
      RAPIER.ColliderDesc.cuboid(hx, 0.25, hz)
        .setTranslation(0, SHAKER_CAVITY_H + 0.25, 0)
        .setFriction(0.25)
        .setRestitution(0.45)
    );
    for (const side of [-1, 1]) {
      add(
        RAPIER.ColliderDesc.cuboid(wt * 0.5, SHAKER_CAVITY_H * 0.5, hz)
          .setTranslation(side * (L.trayHalfWidth + wt * 0.5), SHAKER_CAVITY_H * 0.5, 0)
          .setRestitution(0.55)
      );
      add(
        RAPIER.ColliderDesc.cuboid(hx, SHAKER_CAVITY_H * 0.5, wt * 0.5)
          .setTranslation(0, SHAKER_CAVITY_H * 0.5, side * (L.trayHalfDepth + wt * 0.5))
          .setRestitution(0.55)
      );
    }
  },

  initialDieLocalPositionInto(i, out) {
    // 5 × 3 per layer, two layers: up to 30 dice
    const col = i % 5;
    const row = Math.floor(i / 5) % 3;
    const layer = Math.floor(i / 15);
    return out.set((col - 2) * 0.95, 0.6 + layer * 0.7, (row - 1) * 0.95);
  },

  pourThrow(i, die, release) {
    // Each die leaves over the far lip (where the swung tray is at release) in the order it lay in
    // the tray, keeping its own rattle
    const startPos = new THREE.Vector3(
      THREE.MathUtils.clamp(die.pos.x, L.trayCenterX - L.trayHalfWidth + 0.4, L.trayCenterX + L.trayHalfWidth - 0.4),
      Math.max(die.pos.y, 1.6) + Math.floor(i / 10) * 0.25,
      RELEASE_MAX_Z - 0.2 + THREE.MathUtils.clamp(die.pos.z - L.trayCenterZ, -1.2, 1.2) * 0.15
    );
    const preferredVelocity = release
      ? release.velocity.clone().addScaledVector(die.lastShakeVel, 0.25)
      : new THREE.Vector3(die.lastShakeVel.x * 0.3, 2.2, -8.0 - Math.min(3, Math.abs(die.lastShakeVel.z) * 0.3));
    return { startPos, preferredVelocity };
  },
};

/** The hand-held ashwood tray (Padėklas) at the thrower's end of the table. */
export const PADEKLAS_STAGING: StagingArea = {
  id: 'padeklas',
  name: 'Ashwood Tray',
  balticName: 'Padėklas',
  capacity: 30,
  slotFloorY: () => L.trayFloorY,
  slotPositionInto: traySlotPositionInto,

  releaseAnimation: {
    durationSec: RELEASE_DURATION_SEC,
    playOnCast: true,
    // Swung up and forward, its far edge dipping as the dice leave, then set back down.
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const u = 1 - remainingSec / RELEASE_DURATION_SEC; // 0 → 1
      const p = Math.sin(u * Math.PI);
      outPos.set(restPos.x, restPos.y + p * 1.1, restPos.z - p * 0.9);
      tempEuler.set(-p * 0.7, 0, 0);
      outQuat.setFromEuler(tempEuler);
    },
  },

  shaker: PADEKLAS_SHAKER,
};
