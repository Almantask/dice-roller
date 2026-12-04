import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, StagePhysics } from '../stageTypes';
import { BOWL_LAYOUT as L, bowlRadiusAt } from './layout';

/** Seconds a cast or poured die spends hopping from the cloth or tošinė onto the rim. */
export const BOWL_HOP_SEC = 0.4;
/** Gap between consecutive dice launched round the rim. */
const STAGGER_SEC = 0.05;

/** Dice are launched from this radius, just inside where the steep wall starts. */
const LAUNCH_RADIUS = 5.6;
const LAUNCH_Y_MIN = 1.45;
const LAUNCH_Y_MAX = 2.6;
/** Every throw travels round the bowl at least this fast (tangentially) so it spirals. */
const MIN_TANGENTIAL_SPEED = 4.0;

/** Low-friction maple: dice slide down the walls rather than resting on them. */
const WALL_FRICTION = 0.12;
const BASE_FRICTION = 0.25;

const basis = new THREE.Matrix4();
const segQuat = new THREE.Quaternion();
const tangent = new THREE.Vector3();
const normal = new THREE.Vector3();
const slope = new THREE.Vector3();
const negTangent = new THREE.Vector3();

/**
 * One ring of tilted wall segments between two profile points: each segment is a convex cuboid
 * whose inner face lies on the profile's cone.
 */
function addWallRing(world: RAPIER.World, r1: number, y1: number, r2: number, y2: number): void {
  const n = L.wallSegments;
  const thick = L.wallThick;
  const alpha = Math.atan2(y2 - y1, r2 - r1);
  const slopeLen = Math.hypot(r2 - r1, y2 - y1);
  const rMid = (r1 + r2) * 0.5;
  const yMid = (y1 + y2) * 0.5;
  // Wide enough at the back face that neighbouring segments overlap (no gaps between them)
  const halfTangent = (Math.max(r1, r2) + thick) * Math.tan(Math.PI / n) + 0.04;

  for (let k = 0; k < n; k++) {
    const theta = (k / n) * Math.PI * 2;
    const ux = Math.cos(theta);
    const uz = Math.sin(theta);
    tangent.set(-uz, 0, ux);
    // Inward-up surface normal and the up-slope direction
    normal.set(-Math.sin(alpha) * ux, Math.cos(alpha), -Math.sin(alpha) * uz);
    slope.set(Math.cos(alpha) * ux, Math.sin(alpha), Math.cos(alpha) * uz);
    negTangent.copy(tangent).negate();
    // Local x = -tangent, y = normal, z = slope (right-handed)
    basis.makeBasis(negTangent, normal, slope);
    segQuat.setFromRotationMatrix(basis);

    const cx = L.centerX + rMid * ux - normal.x * thick * 0.5;
    const cy = yMid - normal.y * thick * 0.5;
    const cz = L.centerZ + rMid * uz - normal.z * thick * 0.5;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfTangent, thick * 0.5, slopeLen * 0.5 + 0.03)
        .setTranslation(cx, cy, cz)
        .setRotation({ x: segQuat.x, y: segQuat.y, z: segQuat.z, w: segQuat.w })
        .setFriction(WALL_FRICTION)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.3)
    );
  }
}

/**
 * Static colliders of the bowl: a flat base, two rings of tilted wall segments (all convex), plus
 * a tall invisible catch ring and lid so no die can leave the bowl.
 */
function buildBowlColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  // Flat base (top at y = 0), wide enough to sit under every wall segment
  const baseHalf = L.rimRadius + 1.2;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(baseHalf, 0.5, baseHalf)
      .setTranslation(L.centerX, -0.5, L.centerZ)
      .setFriction(BASE_FRICTION)
      .setRestitution(0.36)
  );

  const profile = L.wallProfile;
  for (let i = 0; i + 1 < profile.length; i++) {
    addWallRing(world, profile[i]!.r, profile[i]!.y, profile[i + 1]!.r, profile[i + 1]!.y);
  }
  // Rolled lip: overhangs the wall and slopes down into the bowl, so a climbing die is turned back
  // and one landing on top slides in (no ledge for dice to rest on)
  addWallRing(world, L.rimRadius - L.lipOverhang, L.rimTopY - 0.05, L.rimRadius + L.lipWidth, L.rimTopY + 0.12);

  // Invisible vertical catch ring just outside the rim, and a lid over everything
  const catchR = L.rimRadius + L.lipWidth + 0.3;
  const catchHalfH = 3.2;
  const n = 24;
  const half = (catchR + 0.4) * Math.tan(Math.PI / n) + 0.05;
  for (let k = 0; k < n; k++) {
    const theta = (k / n) * Math.PI * 2;
    segQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -theta);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.2, catchHalfH, half)
        .setTranslation(L.centerX + (catchR + 0.2) * Math.cos(theta), catchHalfH, L.centerZ + (catchR + 0.2) * Math.sin(theta))
        .setRotation({ x: segQuat.x, y: segQuat.y, z: segQuat.z, w: segQuat.w })
        .setFriction(0.2)
        .setRestitution(0.4)
    );
  }
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(catchR + 1, 0.3, catchR + 1)
      .setTranslation(L.centerX, catchHalfH * 2 + 0.3, L.centerZ)
      .setFriction(0.2)
      .setRestitution(0.2)
  );

  buildLockedObstacleColliders(world, obstacles);
}

const tmpDir = new THREE.Vector3();

/**
 * Every die is flung round the bowl: cast dice are launched from evenly spread points on the rim,
 * poured dice from the tošinė's side, flicked dice from where they were released. Each throw gets
 * crypto jitter, a guaranteed tangential speed and the standard random-axis spin.
 */
function bowlEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  batchSize: number,
  attempt: number
): EntryKinematics {
  const pos = new THREE.Vector3();
  const linVel = new THREE.Vector3();
  // Flicks start where the die was released; casts and pours hop onto the rim first
  const isFlick = !!spec.preferredVelocity && !spec.preferredSpin;
  const entryDelaySec = isFlick ? 0 : BOWL_HOP_SEC + indexInBatch * STAGGER_SEC;

  if (spec.preferredVelocity && spec.preferredVelocity.lengthSq() > 0.01) {
    pos.copy(spec.startPos);
    pos.x += drawCryptoRange(-0.2, 0.2);
    pos.z += drawCryptoRange(-0.2, 0.2);
    pos.y = THREE.MathUtils.clamp(pos.y + drawCryptoRange(-0.1, 0.2), LAUNCH_Y_MIN, LAUNCH_Y_MAX);
    clampInsideRim(pos);

    linVel.copy(spec.preferredVelocity);
    linVel.y = THREE.MathUtils.clamp(linVel.y, -1.5, 2.0);
    const horiz = Math.hypot(linVel.x, linVel.z);
    if (horiz > 12) {
      linVel.x *= 12 / horiz;
      linVel.z *= 12 / horiz;
    }
    linVel.x *= drawCryptoRange(0.94, 1.06);
    linVel.z *= drawCryptoRange(0.94, 1.06);
  } else {
    // Evenly spread launch points (rotated by a random offset), all travelling the same way round
    const theta0 = drawCryptoRange(0, Math.PI * 2);
    const theta = theta0 + (indexInBatch / Math.max(1, batchSize)) * Math.PI * 2 + drawCryptoRange(-0.2, 0.2);
    const r = LAUNCH_RADIUS - drawCryptoRange(0, 0.35);
    pos.set(L.centerX + r * Math.cos(theta), drawCryptoRange(LAUNCH_Y_MIN + 0.1, LAUNCH_Y_MAX - 0.3), L.centerZ + r * Math.sin(theta));
    const speed = drawCryptoRange(6.5, 9.5) * (1 + attempt * 0.04);
    linVel.set(-Math.sin(theta) * speed, drawCryptoRange(-0.5, 1.0), Math.cos(theta) * speed);
    linVel.x += Math.cos(theta) * drawCryptoRange(0.3, 1.4);
    linVel.z += Math.sin(theta) * drawCryptoRange(0.3, 1.4);
  }

  // Guarantee a spiral: at least MIN_TANGENTIAL_SPEED round the bowl (counter-clockwise from above)
  tmpDir.set(-(pos.z - L.centerZ), 0, pos.x - L.centerX);
  if (tmpDir.lengthSq() < 1e-6) tmpDir.set(0, 0, 1);
  tmpDir.normalize();
  const tangential = linVel.x * tmpDir.x + linVel.z * tmpDir.z;
  if (tangential < MIN_TANGENTIAL_SPEED) {
    const add = MIN_TANGENTIAL_SPEED - tangential + drawCryptoRange(0, 1.5);
    linVel.x += tmpDir.x * add;
    linVel.z += tmpDir.z * add;
  }

  const u = drawCryptoRange(-1, 1);
  const phi = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(phi) * spinMag, u * spinMag, s * Math.sin(phi) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }

  return { pos, linVel, angVel, entryDelaySec };
}

/** Keeps a start position inside the launch circle (within the rim, clear of the wall). */
function clampInsideRim(pos: THREE.Vector3): void {
  const dx = pos.x - L.centerX;
  const dz = pos.z - L.centerZ;
  const r = Math.hypot(dx, dz);
  if (r > LAUNCH_RADIUS) {
    const k = LAUNCH_RADIUS / r;
    pos.x = L.centerX + dx * k;
    pos.z = L.centerZ + dz * k;
  }
}

export const BOWL_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 1320, // 11 s ceiling: the spiral (~3-5 s) plus settling on the base
  buildColliders: buildBowlColliders,
  entryKinematics: bowlEntryKinematics,

  clampStartPosition(pos) {
    clampInsideRim(pos);
    pos.y = THREE.MathUtils.clamp(pos.y, LAUNCH_Y_MIN, LAUNCH_Y_MAX + 0.8);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (bowlRadiusAt(x, z) > L.baseRadius - 0.45) return 'bowl';
    return y < 0.78 ? 'bowl' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35 && bowlRadiusAt(pos.x, pos.z) <= L.restRadius;
  },
};
