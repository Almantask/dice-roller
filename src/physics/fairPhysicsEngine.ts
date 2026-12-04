import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { commitDieOutcome, computeBatchProofDigest, drawCryptoRange, faceIndexToValue } from '../crypto/csprng';
import { evaluateTopReadingIndex } from '../math/polyhedra';
import { findSymmetryRotation } from '../math/symmetryGroups';
import type { CollisionImpactEvent, CsprngDrawProof, PhysicalDieKind } from '../types';
import { type LockedDieObstacle, TABLE_LAYOUT, buildArenaStaticColliders, createDieColliderDesc } from './rapierWorld';

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
const MAX_SIM_STEPS = 540; // 4.5s ceiling
const LIN_QUIET_SQ = 0.035 * 0.035;
const ANG_QUIET_SQ = 0.07 * 0.07;
const IMPACT_DV_SQ = 0.65 * 0.65;
const SHAKE_IMPACT_DV_SQ = 1.25 * 1.25;

export interface DieThrowSpec {
  id: string;
  kind: PhysicalDieKind;
  startPos: THREE.Vector3;
  startVisualQuat: THREE.Quaternion;
  preferredVelocity?: THREE.Vector3; // Provided on mouse flick or tray pour
  preferredSpin?: THREE.Vector3;
}

export interface SimulatedDieTrack {
  id: string;
  kind: PhysicalDieKind;
  proof: CsprngDrawProof;
  label: string;
  frameCount: number;
  positions: Float32Array;       // frameCount * 3
  hullQuaternions: Float32Array; // frameCount * 4
  startVisualQuat: THREE.Quaternion;
  targetSymmetryQuat: THREE.Quaternion;
  blendDurationSec: number;      // Airborne conjugation window (~0.18s) before lock
  finalPosition: THREE.Vector3;
  finalHullQuat: THREE.Quaternion;
  finalVisualQuat: THREE.Quaternion;
  totalAngularTravelRad: number;
}

export interface PreSimulatedRollBatch {
  tracks: SimulatedDieTrack[];
  impacts: CollisionImpactEvent[];
  durationSec: number;
  proofs: CsprngDrawProof[];
  batchDigestHex: string;
  timestamp: number;
}

const TEMP_POS = new THREE.Vector3();
const TEMP_POS_B = new THREE.Vector3();
const TEMP_QUAT_A = new THREE.Quaternion();
const TEMP_QUAT_B = new THREE.Quaternion();
const TEMP_QUAT_OFFSET = new THREE.Quaternion();
const IDENTITY_QUAT = new THREE.Quaternion(0, 0, 0, 1);

/**
 * Enforces minimum drop height, arena clamping, and chaotic tumble spin so
 * zero-velocity "micro-drops" or deterministic script replays cannot game physics.
 */
function sanitizeThrowKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  batchSize: number,
  attempt: number
): {
  pos: THREE.Vector3;
  linVel: THREE.Vector3;
  angVel: THREE.Vector3;
} {
  const { arenaCenterX: cx, arenaCenterZ: cz, arenaHalfWidth: hw, arenaHalfDepth: hd } = TABLE_LAYOUT;

  const pos = spec.startPos.clone();
  const minReleaseY = 1.65 + (indexInBatch % 3) * 0.24;
  if (pos.y < minReleaseY) {
    pos.y = minReleaseY;
  }

  const safeMargin = 0.85;
  pos.x = THREE.MathUtils.clamp(pos.x, cx - hw + safeMargin, cx + hw - 0.35);
  pos.z = THREE.MathUtils.clamp(pos.z, cz - hd + safeMargin, cz + hd - safeMargin);

  const linVel = new THREE.Vector3();
  if (spec.preferredVelocity && spec.preferredVelocity.lengthSq() > 0.01) {
    linVel.copy(spec.preferredVelocity);
    const horizSpeed = Math.hypot(linVel.x, linVel.z);
    if (horizSpeed < 2.6) {
      const aimX = cx - pos.x + drawCryptoRange(-1.4, 1.4);
      const aimZ = cz - pos.z + drawCryptoRange(-1.4, 1.4);
      const aimLen = Math.hypot(aimX, aimZ) || 1;
      const targetSpeed = drawCryptoRange(3.2, 5.4);
      linVel.x = (aimX / aimLen) * targetSpeed;
      linVel.z = (aimZ / aimLen) * targetSpeed;
    } else if (horizSpeed > 15.5) {
      const scale = 15.5 / horizSpeed;
      linVel.x *= scale;
      linVel.z *= scale;
    } else {
      linVel.x *= drawCryptoRange(0.96, 1.04);
      linVel.z *= drawCryptoRange(0.96, 1.04);
    }
    linVel.y = THREE.MathUtils.clamp(linVel.y, -2.5, 4.2);
    if (pos.y < 1.9 && linVel.y < 1.2) {
      linVel.y = drawCryptoRange(1.4, 2.6);
    }
  } else {
    // Wider fan for large pools & retry attempts so 15-30 dice spread cleanly and settle on attempt 1
    const fanWidth = (batchSize > 8 ? 1.15 : 0.85) + attempt * 0.1;
    const spreadAngle =
      batchSize > 1
        ? ((indexInBatch / batchSize) - 0.5) * fanWidth + drawCryptoRange(-0.22, 0.22)
        : drawCryptoRange(-0.28, 0.28);
    const baseDir = new THREE.Vector2(cx - pos.x, cz - pos.z);
    if (baseDir.lengthSq() < 0.25) {
      baseDir.set(-1, 0);
    }
    baseDir.normalize().rotateAround(new THREE.Vector2(0, 0), spreadAngle);
    const speed = drawCryptoRange(4.8, batchSize > 8 ? 9.4 : 8.2);
    linVel.set(baseDir.x * speed, drawCryptoRange(1.2, 2.8), baseDir.y * speed);
  }

  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) {
      angVel.setLength(24.0);
    }
  }

  return { pos, linVel, angVel };
}

/**
 * Runs the cryptographically fair, headless Rapier3D pre-simulation and computes
 * smooth airborne isohedral symmetry conjugations for 1..30 simultaneous dice.
 */
export function simulateFairRollBatch(
  specs: DieThrowSpec[],
  obstacles: LockedDieObstacle[] = []
): PreSimulatedRollBatch {
  if (specs.length === 0) {
    throw new Error('Cannot simulate an empty dice batch.');
  }

  const timestamp = Date.now();
  // 1. Commit authoritative CSPRNG outcomes FIRST (never re-drawn if a physics trial is cocked!)
  const proofs = specs.map((s) => commitDieOutcome(s.id, s.kind));
  const batchDigestHex = computeBatchProofDigest(proofs, timestamp);

  const dieCount = specs.length;
  const maxAttempts = 14;

  // Reuse buffers across retry attempts to avoid large repeated TypedArray allocations
  const posBuffers = Array.from({ length: dieCount }, () => new Float32Array((MAX_SIM_STEPS + 1) * 3));
  const quatBuffers = Array.from({ length: dieCount }, () => new Float32Array((MAX_SIM_STEPS + 1) * 4));
  const prevVx = new Float32Array(dieCount);
  const prevVy = new Float32Array(dieCount);
  const prevVz = new Float32Array(dieCount);
  const firstImpactSec = new Float32Array(dieCount);
  const hasImpacted = new Uint8Array(dieCount);
  const angularTravel = new Float32Array(dieCount);
  const lastImpactStep = new Int32Array(dieCount);

  let chosenImpacts: CollisionImpactEvent[] = [];
  let chosenSteps = 0;

  const { arenaCenterX, arenaCenterZ, arenaHalfWidth, arenaHalfDepth } = TABLE_LAYOUT;
  const nearWallX = arenaHalfWidth - 0.85;
  const nearWallZ = arenaHalfDepth - 0.85;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const world = new RAPIER.World({ x: 0, y: -25.0, z: 0 });
    world.timestep = PHYSICS_DT;
    buildArenaStaticColliders(world, obstacles);

    const bodies: RAPIER.RigidBody[] = new Array(dieCount);
    firstImpactSec.fill(0.24);
    hasImpacted.fill(0);
    angularTravel.fill(0);
    lastImpactStep.fill(-10);
    const impacts: CollisionImpactEvent[] = [];
    const placedStarts: THREE.Vector3[] = [];

    for (let i = 0; i < dieCount; i++) {
      const spec = specs[i]!;
      const kin = sanitizeThrowKinematics(spec, i, dieCount, attempt);

      // Separate overlapping start spheres so multi-die bursts never interpenetrate at t=0
      for (let relax = 0; relax < 16; relax++) {
        let moved = false;
        for (let j = 0; j < placedStarts.length; j++) {
          const other = placedStarts[j]!;
          const dx = kin.pos.x - other.x;
          const dy = kin.pos.y - other.y;
          const dz = kin.pos.z - other.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          const minSep = 1.32;
          if (distSq < minSep * minSep) {
            const dist = Math.sqrt(distSq);
            let nx: number;
            let ny: number;
            let nz: number;
            if (dist < 1e-4) {
              nx = drawCryptoRange(-1, 1);
              ny = 0.35;
              nz = drawCryptoRange(-1, 1);
              const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
              nx *= inv;
              ny *= inv;
              nz *= inv;
            } else {
              const inv = 1 / dist;
              nx = dx * inv;
              ny = dy * inv;
              nz = dz * inv;
            }
            const push = minSep - dist + 0.05;
            kin.pos.x += nx * push;
            kin.pos.y += ny * push;
            kin.pos.z += nz * push;
            moved = true;
          }
        }
        if (!moved) break;
      }

      kin.pos.x = THREE.MathUtils.clamp(
        kin.pos.x,
        arenaCenterX - arenaHalfWidth + 0.75,
        arenaCenterX + arenaHalfWidth - 0.55
      );
      kin.pos.z = THREE.MathUtils.clamp(
        kin.pos.z,
        arenaCenterZ - arenaHalfDepth + 0.75,
        arenaCenterZ + arenaHalfDepth - 0.75
      );
      placedStarts.push(kin.pos.clone());

      // Note: At 120Hz with max speed 15.5, max displacement is 0.129 units/step vs 0.84+ wall thickness.
      // Discrete collision avoids expensive multi-body CCD sweeps (2-4x faster with zero tunneling!).
      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(kin.pos.x, kin.pos.y, kin.pos.z)
        .setRotation({
          x: spec.startVisualQuat.x,
          y: spec.startVisualQuat.y,
          z: spec.startVisualQuat.z,
          w: spec.startVisualQuat.w,
        })
        .setLinvel(kin.linVel.x, kin.linVel.y, kin.linVel.z)
        .setAngvel({ x: kin.angVel.x, y: kin.angVel.y, z: kin.angVel.z })
        .setLinearDamping(0.14)
        .setAngularDamping(0.38);

      const body = world.createRigidBody(bodyDesc);
      world.createCollider(createDieColliderDesc(spec.kind), body);
      bodies[i] = body;

      prevVx[i] = kin.linVel.x;
      prevVy[i] = kin.linVel.y;
      prevVz[i] = kin.linVel.z;

      const pb = posBuffers[i]!;
      pb[0] = kin.pos.x;
      pb[1] = kin.pos.y;
      pb[2] = kin.pos.z;
      const qb = quatBuffers[i]!;
      qb[0] = spec.startVisualQuat.x;
      qb[1] = spec.startVisualQuat.y;
      qb[2] = spec.startVisualQuat.z;
      qb[3] = spec.startVisualQuat.w;
    }

    let quietFrames = 0;
    let totalSteps = MAX_SIM_STEPS;

    for (let step = 1; step <= MAX_SIM_STEPS; step++) {
      world.step();
      let allQuiet = true;
      const simTime = step * PHYSICS_DT;
      const pOff = step * 3;
      const qOff = step * 4;

      for (let i = 0; i < dieCount; i++) {
        const b = bodies[i]!;
        const pb = posBuffers[i]!;
        const qb = quatBuffers[i]!;

        // Skip 4 WASM-JS calls per sleeping die!
        if (b.isSleeping()) {
          pb[pOff] = pb[pOff - 3]!;
          pb[pOff + 1] = pb[pOff - 2]!;
          pb[pOff + 2] = pb[pOff - 1]!;
          qb[qOff] = qb[qOff - 4]!;
          qb[qOff + 1] = qb[qOff - 3]!;
          qb[qOff + 2] = qb[qOff - 2]!;
          qb[qOff + 3] = qb[qOff - 1]!;
          continue;
        }

        const p = b.translation();
        const r = b.rotation();
        const lv = b.linvel();
        const av = b.angvel();

        pb[pOff] = p.x;
        pb[pOff + 1] = p.y;
        pb[pOff + 2] = p.z;

        qb[qOff] = r.x;
        qb[qOff + 1] = r.y;
        qb[qOff + 2] = r.z;
        qb[qOff + 3] = r.w;

        const angSpeedSq = av.x * av.x + av.y * av.y + av.z * av.z;
        const linSpeedSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
        if (angSpeedSq > 1e-6) {
          angularTravel[i] = angularTravel[i]! + Math.sqrt(angSpeedSq) * PHYSICS_DT;
        }

        if (linSpeedSq > LIN_QUIET_SQ || angSpeedSq > ANG_QUIET_SQ) {
          allQuiet = false;
        }

        const dvx = lv.x - prevVx[i]!;
        const dvy = lv.y - prevVy[i]!;
        const dvz = lv.z - prevVz[i]!;
        prevVx[i] = lv.x;
        prevVy[i] = lv.y;
        prevVz[i] = lv.z;

        const dvSq = dvx * dvx + dvy * dvy + dvz * dvz;
        if (dvSq > IMPACT_DV_SQ && step - lastImpactStep[i]! >= 4) {
          lastImpactStep[i] = step;
          if (hasImpacted[i] === 0) {
            hasImpacted[i] = 1;
            firstImpactSec[i] = simTime;
          }
          if (impacts.length < 180) {
            const dv = Math.sqrt(dvSq);
            const intensity = THREE.MathUtils.clamp((dv - 0.5) / 11.0, 0.06, 1.0);
            const nearWall =
              Math.abs(p.x - arenaCenterX) > nearWallX ||
              Math.abs(p.z - arenaCenterZ) > nearWallZ;
            const surface: CollisionImpactEvent['surface'] = nearWall
              ? p.y > 0.9
                ? 'iron'
                : 'wood'
              : p.y < 0.78
                ? 'wood'
                : 'die';

            impacts.push({
              dieId: specs[i]!.id,
              time: simTime,
              x: p.x,
              y: p.y,
              z: p.z,
              intensity,
              surface,
              dieKind: specs[i]!.kind,
            });
          }
        }
      }

      if (allQuiet && step > 35) {
        quietFrames += 1;
        if (quietFrames >= 14) {
          totalSteps = step;
          break;
        }
      } else {
        quietFrames = 0;
      }
    }

    // Check whether all dice settled flat inside bounds without cocking
    let allFlatAndValid = true;
    const endPOff = totalSteps * 3;
    const endQOff = totalSteps * 4;
    for (let i = 0; i < dieCount; i++) {
      const py = posBuffers[i]![endPOff + 1]!;
      const qb = quatBuffers[i]!;
      TEMP_QUAT_A.set(qb[endQOff]!, qb[endQOff + 1]!, qb[endQOff + 2]!, qb[endQOff + 3]!);
      const { alignmentDot } = evaluateTopReadingIndex(specs[i]!.kind, TEMP_QUAT_A);
      if (alignmentDot < 0.97 || py < 0.08 || py > 1.35) {
        allFlatAndValid = false;
        break;
      }
    }

    world.free();

    chosenImpacts = impacts;
    chosenSteps = totalSteps;

    if (allFlatAndValid) {
      break;
    }
  }

  // 2. Compute exact proper symmetry rotation g_i in G subset SO(3) for each die
  const frameCount = chosenSteps + 1;
  const tracks: SimulatedDieTrack[] = specs.map((spec, i) => {
    const proof = proofs[i]!;
    // Copy exact trimmed slice so unused trailing frames can be GC'd
    const posArr = posBuffers[i]!.slice(0, frameCount * 3);
    const quatArr = quatBuffers[i]!.slice(0, frameCount * 4);

    const lastP = (frameCount - 1) * 3;
    const finalPosition = new THREE.Vector3(posArr[lastP]!, posArr[lastP + 1]!, posArr[lastP + 2]!);

    const lastQ = (frameCount - 1) * 4;
    const finalHullQuat = new THREE.Quaternion(
      quatArr[lastQ]!,
      quatArr[lastQ + 1]!,
      quatArr[lastQ + 2]!,
      quatArr[lastQ + 3]!
    ).normalize();

    const { topIndex: settledHullFacet } = evaluateTopReadingIndex(spec.kind, finalHullQuat);
    const targetSymmetryQuat = findSymmetryRotation(
      spec.kind,
      proof.faceIndex,
      settledHullFacet,
      IDENTITY_QUAT
    );

    const finalVisualQuat = finalHullQuat.clone().multiply(targetSymmetryQuat).normalize();
    const { label } = faceIndexToValue(spec.kind, proof.faceIndex);
    const blendDurationSec = THREE.MathUtils.clamp(firstImpactSec[i]! * 0.9, 0.14, 0.24);

    return {
      id: spec.id,
      kind: spec.kind,
      proof,
      label,
      frameCount,
      positions: posArr,
      hullQuaternions: quatArr,
      startVisualQuat: spec.startVisualQuat.clone(),
      targetSymmetryQuat,
      blendDurationSec,
      finalPosition,
      finalHullQuat,
      finalVisualQuat,
      totalAngularTravelRad: angularTravel[i]!,
    };
  });

  return {
    tracks,
    impacts: chosenImpacts,
    durationSec: chosenSteps * PHYSICS_DT,
    proofs,
    batchDigestHex,
    timestamp,
  };
}

/**
 * Evaluates a die's interpolated world position and world visual quaternion at elapsed time `tSec`
 * during roll playback.
 */
export function sampleTrackPoseAtTime(
  track: SimulatedDieTrack,
  tSec: number,
  outPos: THREE.Vector3,
  outVisualQuat: THREE.Quaternion
): void {
  const exactFrame = THREE.MathUtils.clamp(tSec * PHYSICS_HZ, 0, track.frameCount - 1);
  const f0 = Math.floor(exactFrame);
  const f1 = Math.min(f0 + 1, track.frameCount - 1);
  const alpha = exactFrame - f0;

  const p0 = f0 * 3;
  const p1 = f1 * 3;
  TEMP_POS.set(track.positions[p0]!, track.positions[p0 + 1]!, track.positions[p0 + 2]!);
  TEMP_POS_B.set(track.positions[p1]!, track.positions[p1 + 1]!, track.positions[p1 + 2]!);
  outPos.lerpVectors(TEMP_POS, TEMP_POS_B, alpha);

  const q0 = f0 * 4;
  const q1 = f1 * 4;
  TEMP_QUAT_A.set(
    track.hullQuaternions[q0]!,
    track.hullQuaternions[q0 + 1]!,
    track.hullQuaternions[q0 + 2]!,
    track.hullQuaternions[q0 + 3]!
  );
  TEMP_QUAT_B.set(
    track.hullQuaternions[q1]!,
    track.hullQuaternions[q1 + 1]!,
    track.hullQuaternions[q1 + 2]!,
    track.hullQuaternions[q1 + 3]!
  );
  if (TEMP_QUAT_A.dot(TEMP_QUAT_B) < 0) {
    TEMP_QUAT_B.set(-TEMP_QUAT_B.x, -TEMP_QUAT_B.y, -TEMP_QUAT_B.z, -TEMP_QUAT_B.w);
  }
  TEMP_QUAT_A.slerp(TEMP_QUAT_B, alpha);

  // Smooth C1 airborne symmetry conjugation over [0, blendDurationSec], then strictly locked!
  if (tSec <= 0) {
    TEMP_QUAT_OFFSET.copy(IDENTITY_QUAT);
  } else if (tSec >= track.blendDurationSec) {
    TEMP_QUAT_OFFSET.copy(track.targetSymmetryQuat);
  } else {
    const u = tSec / track.blendDurationSec;
    const smooth = u * u * (3 - 2 * u);
    TEMP_QUAT_OFFSET.slerpQuaternions(IDENTITY_QUAT, track.targetSymmetryQuat, smooth);
  }

  outVisualQuat.multiplyQuaternions(TEMP_QUAT_A, TEMP_QUAT_OFFSET).normalize();
}

export interface ShakeDiePose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  linVel: THREE.Vector3;
  angVel: THREE.Vector3;
}

/**
 * Live interactive Rapier3D physics container for shaking selected dice inside the
 * carved Samogitian Gelda staging tray in real time via mouse movements.
 */
export class TrayShakeSimulator {
  private world: RAPIER.World | null = null;
  private trayBody: RAPIER.RigidBody | null = null;
  private diceBodies = new Map<
    string,
    {
      body: RAPIER.RigidBody;
      kind: PhysicalDieKind;
      prevVel: THREE.Vector3;
      poseOut: ShakeDiePose;
    }
  >();
  private dicePosesOut = new Map<string, ShakeDiePose>();
  private trayOffset = new THREE.Vector3(0, 0.72, 0);
  private trayTilt = new THREE.Euler(0, 0, 0);
  private trayWorldPosOut = new THREE.Vector3();
  private trayWorldQuatOut = new THREE.Quaternion();
  private accumulator = 0;

  start(
    selectedDice: {
      id: string;
      kind: PhysicalDieKind;
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
    }[]
  ): void {
    this.dispose();
    const world = new RAPIER.World({ x: 0, y: -26.0, z: 0 });
    world.timestep = PHYSICS_DT;

    const { trayCenterX: tx, trayCenterZ: tz, trayHalfWidth: hw, trayHalfDepth: hd, trayFloorY: fy } =
      TABLE_LAYOUT;

    const trayDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      tx,
      fy + this.trayOffset.y,
      tz
    );
    const trayBody = world.createRigidBody(trayDesc);

    const wallThick = 0.28;
    const cavityH = 1.65;
    // Tray floor, ceiling lid (keeps vigorously shaken dice inside the trough!), and 4 walls
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw + wallThick, 0.25, hd + wallThick)
        .setTranslation(0, -0.25, 0)
        .setFriction(0.5)
        .setRestitution(0.46),
      trayBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw + wallThick, 0.25, hd + wallThick)
        .setTranslation(0, cavityH + 0.25, 0)
        .setFriction(0.25)
        .setRestitution(0.45),
      trayBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(wallThick, cavityH, hd + wallThick)
        .setTranslation(-hw - wallThick, cavityH * 0.5, 0)
        .setRestitution(0.55),
      trayBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(wallThick, cavityH, hd + wallThick)
        .setTranslation(hw + wallThick, cavityH * 0.5, 0)
        .setRestitution(0.55),
      trayBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw + wallThick, cavityH, wallThick)
        .setTranslation(0, cavityH * 0.5, -hd - wallThick)
        .setRestitution(0.55),
      trayBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw + wallThick, cavityH, wallThick)
        .setTranslation(0, cavityH * 0.5, hd + wallThick)
        .setRestitution(0.55),
      trayBody
    );

    for (let i = 0; i < selectedDice.length; i++) {
      const d = selectedDice[i]!;
      const col = i % 3;
      const row = Math.floor(i / 3);
      const localX = (col - 1) * 0.85;
      const localZ = THREE.MathUtils.clamp((row - 2.5) * 0.85, -hd + 0.65, hd - 0.65);
      const localY = 0.65 + Math.floor(i / 18) * 0.72;

      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(tx + localX, fy + this.trayOffset.y + localY, tz + localZ)
        .setRotation({ x: d.quat.x, y: d.quat.y, z: d.quat.z, w: d.quat.w })
        .setLinvel(drawCryptoRange(-2.5, 2.5), drawCryptoRange(1.2, 3.0), drawCryptoRange(-2.5, 2.5))
        .setAngvel({
          x: drawCryptoRange(-12, 12),
          y: drawCryptoRange(-12, 12),
          z: drawCryptoRange(-12, 12),
        });

      const body = world.createRigidBody(bodyDesc);
      world.createCollider(createDieColliderDesc(d.kind), body);
      const poseOut: ShakeDiePose = {
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        linVel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
      };
      this.diceBodies.set(d.id, { body, kind: d.kind, prevVel: new THREE.Vector3(), poseOut });
      this.dicePosesOut.set(d.id, poseOut);
    }

    this.world = world;
    this.trayBody = trayBody;
    this.accumulator = 0;
  }

  /**
   * Steps live tray shaking in response to normalized mouse delta / shake impulse (zero per-frame allocs).
   */
  step(
    dtSec: number,
    shakeTargetOffsetX: number,
    shakeTargetOffsetZ: number,
    onImpact?: (ev: CollisionImpactEvent) => void
  ): {
    trayWorldPos: THREE.Vector3;
    trayWorldQuat: THREE.Quaternion;
    dicePoses: Map<string, ShakeDiePose>;
  } {
    const { trayCenterX: tx, trayCenterZ: tz, trayFloorY: fy } = TABLE_LAYOUT;
    const clampedDt = Math.min(dtSec, 0.05);
    this.accumulator += clampedDt;

    const prevOffX = this.trayOffset.x;
    const prevOffZ = this.trayOffset.z;
    this.trayOffset.x = THREE.MathUtils.lerp(
      this.trayOffset.x,
      THREE.MathUtils.clamp(shakeTargetOffsetX, -0.75, 0.75),
      0.35
    );
    this.trayOffset.z = THREE.MathUtils.lerp(
      this.trayOffset.z,
      THREE.MathUtils.clamp(shakeTargetOffsetZ, -0.85, 0.85),
      0.35
    );

    const vx = (this.trayOffset.x - prevOffX) / Math.max(clampedDt, 0.008);
    const vz = (this.trayOffset.z - prevOffZ) / Math.max(clampedDt, 0.008);

    this.trayTilt.z = THREE.MathUtils.clamp(-vx * 0.022, -0.24, 0.24);
    this.trayTilt.x = THREE.MathUtils.clamp(vz * 0.022, -0.24, 0.24);
    this.trayWorldQuatOut.setFromEuler(this.trayTilt);
    this.trayWorldPosOut.set(tx + this.trayOffset.x, fy + this.trayOffset.y, tz + this.trayOffset.z);

    if (this.world && this.trayBody) {
      const shakeEnergy = Math.hypot(vx, vz);
      const shouldAgitate = shakeEnergy > 1.8;
      const impulseScale = shouldAgitate ? Math.min(shakeEnergy * 0.014, 0.26) : 0;
      const impulseY = shouldAgitate ? Math.min(shakeEnergy * 0.009, 0.18) : 0;

      while (this.accumulator >= PHYSICS_DT) {
        this.accumulator -= PHYSICS_DT;
        this.trayBody.setNextKinematicTranslation({
          x: this.trayWorldPosOut.x,
          y: this.trayWorldPosOut.y,
          z: this.trayWorldPosOut.z,
        });
        this.trayBody.setNextKinematicRotation({
          x: this.trayWorldQuatOut.x,
          y: this.trayWorldQuatOut.y,
          z: this.trayWorldQuatOut.z,
          w: this.trayWorldQuatOut.w,
        });

        if (shouldAgitate) {
          for (const entry of this.diceBodies.values()) {
            entry.body.wakeUp();
            entry.body.applyImpulse(
              {
                x: -vx * 0.008 + drawCryptoRange(-impulseScale, impulseScale),
                y: impulseY,
                z: -vz * 0.008 + drawCryptoRange(-impulseScale, impulseScale),
              },
              true
            );
          }
        }

        this.world.step();

        if (onImpact) {
          for (const [id, entry] of this.diceBodies.entries()) {
            const lv = entry.body.linvel();
            const dvx = lv.x - entry.prevVel.x;
            const dvy = lv.y - entry.prevVel.y;
            const dvz = lv.z - entry.prevVel.z;
            entry.prevVel.set(lv.x, lv.y, lv.z);
            const dvSq = dvx * dvx + dvy * dvy + dvz * dvz;
            if (dvSq > SHAKE_IMPACT_DV_SQ) {
              const p = entry.body.translation();
              onImpact({
                dieId: id,
                time: 0,
                x: p.x,
                y: p.y,
                z: p.z,
                intensity: THREE.MathUtils.clamp((Math.sqrt(dvSq) - 1.0) / 10.0, 0.08, 0.85),
                surface: 'leather',
                dieKind: entry.kind,
              });
            }
          }
        }
      }
    }

    for (const entry of this.diceBodies.values()) {
      const p = entry.body.translation();
      const r = entry.body.rotation();
      const lv = entry.body.linvel();
      const av = entry.body.angvel();
      entry.poseOut.pos.set(p.x, p.y, p.z);
      entry.poseOut.quat.set(r.x, r.y, r.z, r.w);
      entry.poseOut.linVel.set(lv.x, lv.y, lv.z);
      entry.poseOut.angVel.set(av.x, av.y, av.z);
    }

    return {
      trayWorldPos: this.trayWorldPosOut,
      trayWorldQuat: this.trayWorldQuatOut,
      dicePoses: this.dicePosesOut,
    };
  }

  dispose(): void {
    if (this.world) {
      this.world.free();
      this.world = null;
      this.trayBody = null;
      this.diceBodies.clear();
      this.dicePosesOut.clear();
    }
    this.trayOffset.set(0, 0.72, 0);
    this.trayTilt.set(0, 0, 0);
  }
}
