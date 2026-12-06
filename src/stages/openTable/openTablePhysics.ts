import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { OPEN_TABLE_LAYOUT as L, RELEASE_MAX_Z, TABLE_FAR_Z, isOnTable, isUnderTray } from './layout';

/** Fastest horizontal launch of a cast (world units/s): the wall round the table stops even these. */
export const OPEN_TABLE_MAX_LAUNCH_SPEED = 26.0;
/** Slower flicks than this are treated as a gentle tip-out, aimed down the table. */
const MIN_AIMED_SPEED = 3.0;
/** Casts may be aimed at most this far (radians) off straight down the table. */
const MAX_AIM_ANGLE = THREE.MathUtils.degToRad(55);

/**
 * The bog-oak top (same wood as the oak table: friction 0.25, restitution 0.36) with a low wall
 * round its edge and no ceiling, the resting tray, the room's floor below the table, and the locked
 * settled dice. A die that hops the wall fails `isValidRest`, so the fair sim re-throws the trial.
 */
export function buildOpenTableColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const halfY = L.tableThickness * 0.5;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(L.tableHalfWidth, halfY, L.tableHalfDepth)
      .setTranslation(L.tableCenterX, -halfY, L.tableCenterZ)
      .setFriction(0.25)
      .setRestitution(0.36)
  );
  // The low wall standing on the top along its edge: hard casts bang into it and roll back
  const rh = L.wallHeight * 0.5;
  const rt = L.wallThickness * 0.5;
  const wallDesc = (x: number, z: number, cx: number, cz: number) =>
    RAPIER.ColliderDesc.cuboid(x, rh, z)
      .setTranslation(L.tableCenterX + cx, rh, L.tableCenterZ + cz)
      .setFriction(0.3)
      .setRestitution(0.4);
  for (const side of [-1, 1]) {
    world.createCollider(wallDesc(rt, L.tableHalfDepth, side * (L.tableHalfWidth - rt), 0));
    world.createCollider(wallDesc(L.tableHalfWidth - L.wallThickness, rt, 0, side * (L.tableHalfDepth - rt)));
  }

  // The tray, set back down on its spot after the cast: dice rolling back bounce off its walls
  const wt = L.trayWallThickness;
  const hx = L.trayHalfWidth + wt;
  const hz = L.trayHalfDepth + wt;
  const wallH = L.trayWallTopY;
  const trayDesc = (x: number, y: number, z: number, cx: number, cy: number, cz: number) =>
    RAPIER.ColliderDesc.cuboid(x, y, z)
      .setTranslation(L.trayCenterX + cx, cy, L.trayCenterZ + cz)
      .setFriction(0.4)
      .setRestitution(0.5);
  world.createCollider(trayDesc(hx, L.trayFloorY * 0.5, hz, 0, L.trayFloorY * 0.5, 0));
  for (const side of [-1, 1]) {
    world.createCollider(trayDesc(wt * 0.5, wallH * 0.5, hz, side * (L.trayHalfWidth + wt * 0.5), wallH * 0.5, 0));
    world.createCollider(trayDesc(hx, wallH * 0.5, wt * 0.5, 0, wallH * 0.5, side * (L.trayHalfDepth + wt * 0.5)));
  }

  // The room's floor: a die knocked off the edge lands there rather than falling forever
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(60, 0.5, 60)
      .setTranslation(L.tableCenterX, L.floorY - 0.5, L.tableCenterZ)
      .setFriction(0.5)
      .setRestitution(0.3)
  );
  buildLockedObstacleColliders(world, obstacles);
}

const tempDir = new THREE.Vector2();
const RELEASE_WAVE_SEC = 0.05;

/**
 * Keeps the requested cast (a phone flick, a mouse pour or a plain Cast) but with the anti-gaming
 * guarantees of every stage: a minimum release height, ±4 % crypto speed jitter, a small crypto aim
 * jitter and a random-axis spin of at least 24 rad/s. Each retry throws a little softer, so a trial
 * where a die flew off the table is followed by ones that stay on it.
 */
function openTableEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  batchSize: number,
  attempt: number
): EntryKinematics {
  const pos = spec.startPos.clone();
  const minReleaseY = 1.35 + (indexInBatch % 3) * 0.2;
  if (pos.y < minReleaseY) pos.y = minReleaseY;
  pos.x = THREE.MathUtils.clamp(pos.x, L.tableCenterX - L.tableHalfWidth + 1.0, L.tableCenterX + L.tableHalfWidth - 1.0);
  pos.z = THREE.MathUtils.clamp(pos.z, TABLE_FAR_Z + 2.0, RELEASE_MAX_Z);

  // Retries throw a little straighter and cap the hardest flicks lower, so a trial where a die
  // hopped the wall is followed by ones that stay on the table
  // A tray full of dice cannot be flung as hard as a handful
  const batchCap = batchSize > 12 ? 23.0 : OPEN_TABLE_MAX_LAUNCH_SPEED;
  const maxSpeed = Math.max(5.0, batchCap - attempt * 0.6);
  const narrowing = Math.max(0.35, 1 - attempt * 0.08) * (batchSize > 12 ? 0.65 : batchSize > 4 ? 0.85 : 1);
  const linVel = new THREE.Vector3();

  if (spec.preferredVelocity && spec.preferredVelocity.lengthSq() > 0.01) {
    const pv = spec.preferredVelocity;
    tempDir.set(pv.x, pv.z);
    let speed = tempDir.length();
    // Aim angle measured from straight down the table (-z); clamp into a forward cone
    let aim = speed > 1e-3 ? Math.atan2(tempDir.x, -tempDir.y) : 0;
    if (speed < MIN_AIMED_SPEED) {
      speed = drawCryptoRange(5.0, 7.0);
      aim = THREE.MathUtils.clamp(aim, -0.3, 0.3);
    } else {
      speed = Math.min(speed, maxSpeed) * drawCryptoRange(0.96, 1.04);
    }
    aim = THREE.MathUtils.clamp(aim, -MAX_AIM_ANGLE * narrowing, MAX_AIM_ANGLE * narrowing) + drawCryptoRange(-0.06, 0.06);
    linVel.set(Math.sin(aim) * speed, THREE.MathUtils.clamp(pv.y, -1.5, 5.0), -Math.cos(aim) * speed);
    if (pos.y < 1.9 && linVel.y < 1.0) linVel.y = drawCryptoRange(1.2, 2.4);
  } else {
    const fanWidth = (batchSize > 8 ? 0.9 : 0.6) * narrowing;
    const aim =
      batchSize > 1
        ? (indexInBatch / (batchSize - 1) - 0.5) * fanWidth + drawCryptoRange(-0.18, 0.18)
        : drawCryptoRange(-0.25, 0.25);
    const speed = Math.min(maxSpeed, drawCryptoRange(7.0, batchSize > 8 ? 11.0 : 10.0));
    linVel.set(Math.sin(aim) * speed, drawCryptoRange(1.5, 3.0), -Math.cos(aim) * speed);
  }

  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }

  // Dice leave a tray in a short stream, not all at once: a packed burst knocks dice back under it
  const waves = batchSize > 12 ? 6 : batchSize > 4 ? 4 : 1;
  const entryDelaySec = (indexInBatch % waves) * RELEASE_WAVE_SEC;

  return { pos, linVel, angVel, entryDelaySec };
}

export const OPEN_TABLE_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 720, // 6 s ceiling: a hard cast rolls a long way, off the wall and back
  lostBelowY: -1.0, // Hopped the wall and fell off the table: no need to simulate the rest of this trial
  buildColliders: buildOpenTableColliders,
  entryKinematics: openTableEntryKinematics,

  clampStartPosition(pos) {
    pos.x = THREE.MathUtils.clamp(pos.x, L.tableCenterX - L.tableHalfWidth + 0.8, L.tableCenterX + L.tableHalfWidth - 0.8);
    pos.z = THREE.MathUtils.clamp(pos.z, TABLE_FAR_Z + 1.5, RELEASE_MAX_Z + 0.3);
  },

  classifySurface(_x, y): CollisionImpactEvent['surface'] {
    return y < 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return (
      alignmentDot >= 0.97 &&
      pos.y >= 0.08 &&
      pos.y <= 1.35 &&
      isOnTable(pos.x, pos.z, 0.45) &&
      // Not in or on the tray
      !isUnderTray(pos.x, pos.z, 0.25)
    );
  },
};
