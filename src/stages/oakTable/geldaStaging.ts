import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StagingArea, StagingShaker } from '../stageTypes';
import { TABLE_LAYOUT } from './layout';

const {
  arenaCenterX: ACX,
  arenaHalfWidth: AHW,
  trayCenterX: TX,
  trayCenterZ: TZ,
  trayHalfWidth: THW,
  trayHalfDepth: THD,
  trayFloorY: TFY,
} = TABLE_LAYOUT;

const RELEASE_DURATION_SEC = 0.42;
const tempEuler = new THREE.Euler();

/**
 * Computes neat grid slot positions inside the Gelda staging tray into `out` (zero allocation).
 */
export function getTraySlotWorldPositionInto(
  slotIndex: number,
  totalStaged: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const cols = totalStaged <= 8 ? 2 : totalStaged <= 18 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(totalStaged / cols));
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);

  const usableW = THW * 2 - 0.95;
  const usableD = THD * 2 - 1.05;
  const stepX = cols > 1 ? usableW / (cols - 1) : 0;
  const stepZ = rows > 1 ? Math.min(1.05, usableD / (rows - 1)) : 0;

  const startX = cols > 1 ? TX - usableW * 0.5 : TX;
  const spanZ = stepZ * (rows - 1);
  const startZ = TZ - spanZ * 0.5;

  return out.set(startX + col * stepX, TFY + 0.42, startZ + row * stepZ);
}

/**
 * Computes neat grid slot positions inside the Gelda staging tray for `count` staged dice (up to 30).
 */
export function getTraySlotWorldPosition(slotIndex: number, totalStaged: number): THREE.Vector3 {
  return getTraySlotWorldPositionInto(slotIndex, totalStaged, new THREE.Vector3());
}

/** The Gelda trough as a live Shake Mode container. */
export const GELDA_SHAKER: StagingShaker = {
  name: 'Gelda Trough',
  balticName: 'Gelda',
  gravityY: -26.0,
  restPos: new THREE.Vector3(TX, TFY, TZ),
  holdLift: 0.72,
  maxOffsetX: 0.75,
  maxOffsetZ: 0.85,

  buildContainerColliders(world, body) {
    const wallThick = 0.28;
    const cavityH = 2.8; // Well above the rim: shaken dice visibly leap out of the trough and drop back in
    // Tray floor, ceiling lid (keeps vigorously shaken dice inside the trough!), and 4 walls
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(THW + wallThick, 0.25, THD + wallThick)
        .setTranslation(0, -0.25, 0)
        .setFriction(0.5)
        .setRestitution(0.46),
      body
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(THW + wallThick, 0.25, THD + wallThick)
        .setTranslation(0, cavityH + 0.25, 0)
        .setFriction(0.25)
        .setRestitution(0.45),
      body
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(wallThick, cavityH, THD + wallThick)
        .setTranslation(-THW - wallThick, cavityH * 0.5, 0)
        .setRestitution(0.55),
      body
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(wallThick, cavityH, THD + wallThick)
        .setTranslation(THW + wallThick, cavityH * 0.5, 0)
        .setRestitution(0.55),
      body
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(THW + wallThick, cavityH, wallThick)
        .setTranslation(0, cavityH * 0.5, -THD - wallThick)
        .setRestitution(0.55),
      body
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(THW + wallThick, cavityH, wallThick)
        .setTranslation(0, cavityH * 0.5, THD + wallThick)
        .setRestitution(0.55),
      body
    );
  },

  initialDieLocalPositionInto(i, out) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const localX = (col - 1) * 0.85;
    const localZ = THREE.MathUtils.clamp((row - 2.5) * 0.85, -THD + 0.65, THD - 0.65);
    const localY = 0.65 + Math.floor(i / 18) * 0.72;
    return out.set(localX, localY, localZ);
  },

  pourThrow(i, die) {
    const startPos = new THREE.Vector3(
      ACX + AHW - 0.55 - (i % 3) * 0.45,
      1.85 + Math.floor(i / 4) * 0.22,
      THREE.MathUtils.clamp(die.pos.z, -2.6, 2.6)
    );
    const preferredVelocity = new THREE.Vector3(
      -5.6 - Math.min(3.5, Math.abs(die.lastShakeVel.x) * 0.35),
      1.6,
      die.lastShakeVel.z * 0.35
    );
    return { startPos, preferredVelocity };
  },
};

/** The carved ashwood Gelda trough beside the oak table. */
export const GELDA_STAGING: StagingArea = {
  id: 'gelda',
  name: 'Gelda Trough',
  balticName: 'Gelda',
  capacity: 30,
  slotFloorY: () => TFY,
  slotPositionInto: getTraySlotWorldPositionInto,

  releaseAnimation: {
    durationSec: RELEASE_DURATION_SEC,
    playOnCast: true,
    // Lifts and tips the trough towards the table, peaking mid-animation.
    poseInto(remainingSec, restPos, outPos, outQuat) {
      const p = Math.sin((remainingSec / RELEASE_DURATION_SEC) * Math.PI);
      outPos.set(restPos.x - p * 0.85, restPos.y + p * 0.95, restPos.z);
      tempEuler.set(0, 0, p * 0.58);
      outQuat.setFromEuler(tempEuler);
    },
  },

  shaker: GELDA_SHAKER,
};
