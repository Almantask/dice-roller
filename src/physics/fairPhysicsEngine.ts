import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { commitDieOutcome, computeBatchProofDigest, drawCryptoFloat01, drawCryptoRange, faceIndexToValue } from '../crypto/csprng';
import { evaluateTopReadingIndex } from '../math/polyhedra';
import { findSymmetryRotation } from '../math/symmetryGroups';
import type { CollisionImpactEvent, CsprngDrawProof, PhysicalDieKind } from '../types';
import { GELDA_SHAKER } from '../stages/oakTable/geldaStaging';
import { OAK_TABLE_PHYSICS } from '../stages/oakTable/oakTablePhysics';
import type { LaunchShot, ShakerPoseTarget, StagePhysics, StagingShaker } from '../stages/stageTypes';
import { type LockedDieObstacle, createDieColliderDesc } from './rapierWorld';

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
const LIN_QUIET_SQ = 0.035 * 0.035;
const ANG_QUIET_SQ = 0.07 * 0.07;
const IMPACT_DV_SQ = 0.65 * 0.65;
const SHAKE_IMPACT_DV_SQ = 1.25 * 1.25;

/** Container speed (units/s) where a shake starts to toss the dice, and where it does so fully. */
const SHAKE_SPEED_MIN = 1.2;
const SHAKE_SPEED_FULL = 6;
/** How fast the shake dies down once the hand stops (1/s); bridges the turn-around of each swing. */
const SHAKE_DECAY = 5;
/** The container's own up-and-down rattle at full shake: frequency (Hz), height and rocking (rad). */
const SHAKE_BOB_HZ = 4.5;
const SHAKE_BOB_HEIGHT = 0.2;
const SHAKE_BOB_TILT = 0.08;
/** Tosses per second of each die lying in the container at full shake. */
const SHAKE_TOSS_RATE = 11;
/** Tossed dice peak about this high over the container floor, which keeps them in view. */
const SHAKE_PEAK_HEIGHT = 2.4;
/** On every this many rattles the whole pile is heaved up at once, so a full container loosens too. */
const SHAKE_HEAVE_EVERY = 2;
/** Only dice below this height over the container floor are tossed; higher ones are already in the air. */
const SHAKE_TOSS_MAX_HEIGHT = 1.4;
/** Impacts recorded per roll (sounds), plus extra room for hits on a stage's active parts. */
const MAX_IMPACTS = 180;
const MAX_PRIORITY_IMPACTS = 720;

/**
 * Every die in an accepted trial must have rotated through at least one full turn.
 * Entry spin (24-36.5 rad/s) normally gives 2-4 turns, but in a packed multi-die burst
 * mid-air die-die contacts can bleed most of that spin within the first ~0.1 s. A trial
 * where any die tumbled less than this is rejected and re-thrown with fresh CSPRNG
 * kinematics, exactly like a cocked trial, so no visibly "placed" roll is ever shown.
 * Outcomes are committed before any trial runs, so re-throwing cannot bias results.
 */
export const MIN_TUMBLE_TRAVEL_RAD = Math.PI * 2;

export interface DieThrowSpec {
  id: string;
  kind: PhysicalDieKind;
  startPos: THREE.Vector3;
  startVisualQuat: THREE.Quaternion;
  preferredVelocity?: THREE.Vector3; // Provided on mouse flick or tray pour
  preferredSpin?: THREE.Vector3;
  /** A launcher shot (the trebuchet): how far its arm was wound back, used by the stage's entry. */
  launch?: LaunchShot;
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
  entryDelaySec: number;         // Held at its start pose until then; the blend starts at entry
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
  /** How many physics trials it took to find one where every die tumbled and settled validly. */
  attempts: number;
  /** The stage rig's recorded poses (`StagePhysics.rig`), when the stage has one. */
  rig?: RecordedRigTrack;
}

/** Every frame's pose of each body of a stage rig, recorded by the pre-sim at {@link PHYSICS_HZ}. */
export interface RecordedRigTrack {
  bodyCount: number;
  frameCount: number;
  positions: Float32Array; // frameCount * bodyCount * 3, frame-major
  quaternions: Float32Array; // frameCount * bodyCount * 4
}

const TEMP_POS = new THREE.Vector3();
const TEMP_POS_B = new THREE.Vector3();
const TEMP_VEL = new THREE.Vector3();
const TEMP_ACC = new THREE.Vector3();
const TEMP_QUAT_A = new THREE.Quaternion();
const TEMP_QUAT_B = new THREE.Quaternion();
const TEMP_QUAT_OFFSET = new THREE.Quaternion();
const IDENTITY_QUAT = new THREE.Quaternion(0, 0, 0, 1);

/**
 * Runs the cryptographically fair, headless Rapier3D pre-simulation and computes
 * smooth airborne isohedral symmetry conjugations for 1..30 simultaneous dice.
 * The rolling stage supplies the apparatus geometry; outcomes never depend on it.
 */
export function simulateFairRollBatch(
  specs: DieThrowSpec[],
  obstacles: LockedDieObstacle[] = [],
  physics: StagePhysics = OAK_TABLE_PHYSICS,
  /** Trials before the last one is shown anyway (tests use 1 to measure a single trial). */
  maxAttempts = 14
): PreSimulatedRollBatch {
  const maxSimSteps = physics.maxSimSteps;
  if (specs.length === 0) {
    throw new Error('Cannot simulate an empty dice batch.');
  }

  const timestamp = Date.now();
  // 1. Commit authoritative CSPRNG outcomes FIRST (never re-drawn if a physics trial is cocked!)
  const proofs = specs.map((s) => commitDieOutcome(s.id, s.kind));
  const batchDigestHex = computeBatchProofDigest(proofs, timestamp);

  const dieCount = specs.length;

  // Reuse buffers across retry attempts to avoid large repeated TypedArray allocations
  const posBuffers = Array.from({ length: dieCount }, () => new Float32Array((maxSimSteps + 1) * 3));
  const quatBuffers = Array.from({ length: dieCount }, () => new Float32Array((maxSimSteps + 1) * 4));
  const prevVx = new Float32Array(dieCount);
  const prevVy = new Float32Array(dieCount);
  const prevVz = new Float32Array(dieCount);
  const firstImpactSec = new Float32Array(dieCount);
  const hasImpacted = new Uint8Array(dieCount);
  const angularTravel = new Float32Array(dieCount);
  const lastImpactStep = new Int32Array(dieCount);
  const entryStep = new Int32Array(dieCount);

  let chosenImpacts: CollisionImpactEvent[] = [];
  let chosenSteps = 0;
  let attemptsUsed = 0;
  // The stage rig's per-frame poses (sized on the first trial, reused by the rest)
  let rigPos: Float32Array | null = null;
  let rigQuat: Float32Array | null = null;
  let rigCount = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    attemptsUsed = attempt + 1;
    const world = new RAPIER.World({ x: 0, y: physics.gravityY, z: 0 });
    world.timestep = PHYSICS_DT;
    physics.buildColliders(world, obstacles);

    const bodies: RAPIER.RigidBody[] = new Array(dieCount);
    firstImpactSec.fill(0.24);
    hasImpacted.fill(0);
    angularTravel.fill(0);
    lastImpactStep.fill(-10);
    const impacts: CollisionImpactEvent[] = [];
    const placedStarts: THREE.Vector3[] = [];
    const placedDelays: number[] = [];

    for (let i = 0; i < dieCount; i++) {
      const spec = specs[i]!;
      const kin = physics.entryKinematics(spec, i, dieCount, attempt);
      const delaySec = Math.max(0, kin.entryDelaySec ?? 0);
      entryStep[i] = Math.round(delaySec * PHYSICS_HZ);

      // Separate overlapping start spheres so multi-die bursts never interpenetrate at t=0.
      // Pushes are sideways or upward only: pushing a die down could release it below the
      // stage's minimum drop height (e.g. a row of dice sharing one x was pushed to y≈0.7).
      for (let relax = 0; relax < 16; relax++) {
        let moved = false;
        for (let j = 0; j < placedStarts.length; j++) {
          // Dice entering well apart in time never coexist at their start positions
          if (Math.abs(placedDelays[j]! - delaySec) > 0.2) continue;
          const other = placedStarts[j]!;
          const dx = kin.pos.x - other.x;
          const dy = kin.pos.y - other.y;
          const dz = kin.pos.z - other.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          const minSep = 1.32;
          if (distSq < minSep * minSep) {
            const dist = Math.sqrt(distSq);
            let nx = dx;
            let ny = Math.max(dy, 0);
            let nz = dz;
            if (Math.hypot(nx, ny, nz) < 1e-4) {
              // Coincident, or directly below another die: pick a random sideways-up direction
              nx = drawCryptoRange(-1, 1);
              ny = 0.35;
              nz = drawCryptoRange(-1, 1);
            }
            const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
            nx *= inv;
            ny *= inv;
            nz *= inv;
            const push = minSep - dist + 0.05;
            kin.pos.x += nx * push;
            kin.pos.y += ny * push;
            kin.pos.z += nz * push;
            moved = true;
          }
        }
        if (!moved) break;
      }

      physics.clampStartPosition(kin.pos);
      placedStarts.push(kin.pos.clone());
      placedDelays.push(delaySec);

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
        .setAngularDamping(0.38)
        .setEnabled(entryStep[i]! === 0);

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

    // Scripted kinematic apparatus (no current stage uses one): posed from the same clock as playback
    const script = physics.kinematicScript;
    const accelerationAt = physics.accelerationAt?.bind(physics);
    const angularAccelerationAt = physics.angularAccelerationAt?.bind(physics);
    // A field that keeps per-die state (a planet holding a die in orbit) starts every attempt afresh
    physics.resetFieldState?.(dieCount);
    const isPriorityImpact = physics.isPriorityImpact?.bind(physics);
    const kinematicBodies: RAPIER.RigidBody[] = [];
    const scriptEndSec = script ? script.durationSec(dieCount) : 0;
    if (script) {
      for (const kb of script.bodies) {
        kb.poseAt(0, dieCount, TEMP_POS, TEMP_QUAT_A);
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(TEMP_POS.x, TEMP_POS.y, TEMP_POS.z)
            .setRotation({ x: TEMP_QUAT_A.x, y: TEMP_QUAT_A.y, z: TEMP_QUAT_A.z, w: TEMP_QUAT_A.w })
        );
        kb.buildColliders(world, body);
        kinematicBodies.push(body);
      }
    }

    // Stage-owned bodies (a contraption): recorded every frame so playback replays the trial exactly
    const rig = physics.rig?.build(world, dieCount);
    if (rig) {
      rigCount = rig.bodies.length;
      rigPos ??= new Float32Array((maxSimSteps + 1) * rigCount * 3);
      rigQuat ??= new Float32Array((maxSimSteps + 1) * rigCount * 4);
      recordRigFrame(rig.bodies, 0, rigPos, rigQuat);
    }
    const rigEndSec = physics.rig ? physics.rig.durationSec(dieCount) : 0;

    let quietFrames = 0;
    let totalSteps = maxSimSteps;
    // On the last attempt run to the end anyway: its result is shown even if it is not valid
    const lostBelowY = attempt < maxAttempts - 1 ? (physics.lostBelowY ?? -Infinity) : -Infinity;
    let lostDie = false;

    for (let step = 1; step <= maxSimSteps; step++) {
      if (script) {
        for (let k = 0; k < kinematicBodies.length; k++) {
          script.bodies[k]!.poseAt(step * PHYSICS_DT, dieCount, TEMP_POS, TEMP_QUAT_A);
          kinematicBodies[k]!.setNextKinematicTranslation(TEMP_POS);
          kinematicBodies[k]!.setNextKinematicRotation(TEMP_QUAT_A);
        }
      }
      rig?.beforeStep?.(step * PHYSICS_DT);
      world.step();
      if (rig) recordRigFrame(rig.bodies, step, rigPos!, rigQuat!);
      let allQuiet = true;
      const simTime = step * PHYSICS_DT;
      const pOff = step * 3;
      const qOff = step * 4;

      for (let i = 0; i < dieCount; i++) {
        const b = bodies[i]!;
        const pb = posBuffers[i]!;
        const qb = quatBuffers[i]!;

        if (step <= entryStep[i]!) {
          // Not entered yet: hold the start pose, keep the batch "busy", enable on the entry step
          if (step === entryStep[i]!) b.setEnabled(true);
          pb[pOff] = pb[pOff - 3]!;
          pb[pOff + 1] = pb[pOff - 2]!;
          pb[pOff + 2] = pb[pOff - 1]!;
          qb[qOff] = qb[qOff - 4]!;
          qb[qOff + 1] = qb[qOff - 3]!;
          qb[qOff + 2] = qb[qOff - 2]!;
          qb[qOff + 3] = qb[qOff - 1]!;
          allQuiet = false;
          continue;
        }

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

        if (accelerationAt) {
          TEMP_POS_B.set(p.x, p.y, p.z);
          TEMP_VEL.set(lv.x, lv.y, lv.z);
          if (accelerationAt(TEMP_POS_B, TEMP_VEL, simTime, TEMP_ACC, i)) {
            const k = b.mass() * PHYSICS_DT;
            b.applyImpulse({ x: TEMP_ACC.x * k, y: TEMP_ACC.y * k, z: TEMP_ACC.z * k }, true);
          }
        }

        if (angularAccelerationAt) {
          TEMP_VEL.set(av.x, av.y, av.z);
          if (angularAccelerationAt(TEMP_VEL, simTime, TEMP_ACC, i)) {
            TEMP_VEL.addScaledVector(TEMP_ACC, PHYSICS_DT);
            b.setAngvel(TEMP_VEL, true);
          }
        }

        pb[pOff] = p.x;
        pb[pOff + 1] = p.y;
        pb[pOff + 2] = p.z;
        if (p.y < lostBelowY) lostDie = true;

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
          const underCap = impacts.length < MAX_IMPACTS;
          const surface =
            underCap || (isPriorityImpact && impacts.length < MAX_IMPACTS + MAX_PRIORITY_IMPACTS)
              ? physics.classifySurface(p.x, p.y, p.z)
              : undefined;
          // Past the cap only hits on the stage's active parts are kept (they drive its sounds and lights)
          if (surface !== undefined && (underCap || isPriorityImpact!(surface))) {
            const dv = Math.sqrt(dvSq);
            const intensity = THREE.MathUtils.clamp((dv - 0.5) / 11.0, 0.06, 1.0);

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

      if (lostDie) {
        totalSteps = step;
        break;
      }

      if (allQuiet && step > 35 && step * PHYSICS_DT >= Math.max(scriptEndSec, rigEndSec)) {
        quietFrames += 1;
        if (quietFrames >= 14) {
          totalSteps = step;
          break;
        }
      } else {
        quietFrames = 0;
      }
    }

    // Check whether all dice genuinely tumbled and settled flat inside bounds without cocking
    let allFlatAndValid = !lostDie;
    const endPOff = totalSteps * 3;
    const endQOff = totalSteps * 4;
    for (let i = 0; i < dieCount; i++) {
      if (angularTravel[i]! <= MIN_TUMBLE_TRAVEL_RAD) {
        allFlatAndValid = false;
        break;
      }
      const pb = posBuffers[i]!;
      TEMP_POS.set(pb[endPOff]!, pb[endPOff + 1]!, pb[endPOff + 2]!);
      const qb = quatBuffers[i]!;
      TEMP_QUAT_A.set(qb[endQOff]!, qb[endQOff + 1]!, qb[endQOff + 2]!, qb[endQOff + 3]!);
      const { alignmentDot } = evaluateTopReadingIndex(specs[i]!.kind, TEMP_QUAT_A);
      if (!physics.isValidRest(TEMP_POS, alignmentDot)) {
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
    const entryDelaySec = entryStep[i]! * PHYSICS_DT;
    const airborneSec = hasImpacted[i] ? firstImpactSec[i]! - entryDelaySec : 0.24;
    const blendDurationSec = THREE.MathUtils.clamp(airborneSec * 0.9, 0.14, 0.24);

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
      entryDelaySec,
      finalPosition,
      finalHullQuat,
      finalVisualQuat,
      totalAngularTravelRad: angularTravel[i]!,
    };
  });

  return {
    tracks,
    rig:
      rigPos && rigQuat
        ? {
            bodyCount: rigCount,
            frameCount,
            positions: rigPos.slice(0, frameCount * rigCount * 3),
            quaternions: rigQuat.slice(0, frameCount * rigCount * 4),
          }
        : undefined,
    impacts: chosenImpacts,
    attempts: attemptsUsed,
    durationSec: chosenSteps * PHYSICS_DT,
    proofs,
    batchDigestHex,
    timestamp,
  };
}

function recordRigFrame(bodies: RAPIER.RigidBody[], frame: number, pos: Float32Array, quat: Float32Array): void {
  for (let k = 0; k < bodies.length; k++) {
    const p = bodies[k]!.translation();
    const r = bodies[k]!.rotation();
    const o = (frame * bodies.length + k) * 3;
    pos[o] = p.x;
    pos[o + 1] = p.y;
    pos[o + 2] = p.z;
    const q = (frame * bodies.length + k) * 4;
    quat[q] = r.x;
    quat[q + 1] = r.y;
    quat[q + 2] = r.z;
    quat[q + 3] = r.w;
  }
}

/** Interpolated world pose of body `body` of a recorded stage rig `tSec` into playback. */
export function sampleRigPoseAtTime(
  rig: RecordedRigTrack,
  body: number,
  tSec: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion
): void {
  const exactFrame = THREE.MathUtils.clamp(tSec * PHYSICS_HZ, 0, rig.frameCount - 1);
  const f0 = Math.floor(exactFrame);
  const f1 = Math.min(f0 + 1, rig.frameCount - 1);
  const alpha = exactFrame - f0;
  const P = rig.positions;
  const p0 = (f0 * rig.bodyCount + body) * 3;
  const p1 = (f1 * rig.bodyCount + body) * 3;
  outPos.set(P[p0]! + (P[p1]! - P[p0]!) * alpha, P[p0 + 1]! + (P[p1 + 1]! - P[p0 + 1]!) * alpha, P[p0 + 2]! + (P[p1 + 2]! - P[p0 + 2]!) * alpha);
  const Q = rig.quaternions;
  const q0 = (f0 * rig.bodyCount + body) * 4;
  const q1 = (f1 * rig.bodyCount + body) * 4;
  outQuat.set(Q[q0]!, Q[q0 + 1]!, Q[q0 + 2]!, Q[q0 + 3]!);
  TEMP_QUAT_B.set(Q[q1]!, Q[q1 + 1]!, Q[q1 + 2]!, Q[q1 + 3]!);
  outQuat.slerp(TEMP_QUAT_B, alpha);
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

  // Smooth C1 airborne symmetry conjugation over the first blendDurationSec after the die
  // enters the sim, then strictly locked!
  const tLocal = tSec - track.entryDelaySec;
  if (tLocal <= 0) {
    TEMP_QUAT_OFFSET.copy(IDENTITY_QUAT);
  } else if (tLocal >= track.blendDurationSec) {
    TEMP_QUAT_OFFSET.copy(track.targetSymmetryQuat);
  } else {
    const u = tLocal / track.blendDurationSec;
    const smooth = u * u * (3 - 2 * u);
    TEMP_QUAT_OFFSET.slerpQuaternions(IDENTITY_QUAT, track.targetSymmetryQuat, smooth);
  }

  outVisualQuat.multiplyQuaternions(TEMP_QUAT_A, TEMP_QUAT_OFFSET).normalize();
}

const TEMP_EULER = new THREE.Euler();
const TOSS_SPIN = new THREE.Vector3();

export interface ShakeDiePose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  linVel: THREE.Vector3;
  angVel: THREE.Vector3;
}

/**
 * Live interactive Rapier3D physics container for shaking dice inside a stage's
 * shaker (e.g. the carved Samogitian Gelda tray) in real time via mouse movements.
 */
export class ShakerSimulator {
  private shaker: StagingShaker = GELDA_SHAKER;
  private world: RAPIER.World | null = null;
  private trayBody: RAPIER.RigidBody | null = null;
  private diceBodies = new Map<
    string,
    {
      body: RAPIER.RigidBody;
      kind: PhysicalDieKind;
      collider: RAPIER.Collider;
      prevVel: THREE.Vector3;
      /** Physics step of this die's last reported impact (one bounce spans a few steps). */
      lastImpactStep: number;
      poseOut: ShakeDiePose;
    }
  >();
  private trayUp = new THREE.Vector3();
  private stepIndex = 0;
  private dicePosesOut = new Map<string, ShakeDiePose>();
  private trayOffset = new THREE.Vector3(0, GELDA_SHAKER.holdLift, 0);
  private trayTilt = new THREE.Euler(0, 0, 0);
  private trayWorldPosOut = new THREE.Vector3();
  private trayWorldQuatOut = new THREE.Quaternion();
  private accumulator = 0;
  /** How hard the container is being shaken, 0..1. */
  private shakeIntensity = 0;
  private bobPhase = 0;
  private lastHeave = 0;

  start(
    dice: {
      id: string;
      kind: PhysicalDieKind;
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
    }[],
    shaker: StagingShaker = GELDA_SHAKER
  ): void {
    this.dispose();
    this.shaker = shaker;
    this.trayOffset.set(0, shaker.holdLift, 0);
    const world = new RAPIER.World({ x: 0, y: shaker.gravityY, z: 0 });
    world.timestep = PHYSICS_DT;

    const rest = shaker.restPos;
    const trayDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      rest.x,
      rest.y + this.trayOffset.y,
      rest.z
    );
    const trayBody = world.createRigidBody(trayDesc);
    shaker.buildContainerColliders(world, trayBody);

    const local = new THREE.Vector3();
    for (let i = 0; i < dice.length; i++) {
      const d = dice[i]!;
      shaker.initialDieLocalPositionInto(i, local);

      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(rest.x + local.x, rest.y + this.trayOffset.y + local.y, rest.z + local.z)
        .setRotation({ x: d.quat.x, y: d.quat.y, z: d.quat.z, w: d.quat.w })
        .setLinvel(drawCryptoRange(-2.5, 2.5), drawCryptoRange(3.5, 7.0), drawCryptoRange(-2.5, 2.5))
        .setAngvel({
          x: drawCryptoRange(-12, 12),
          y: drawCryptoRange(-12, 12),
          z: drawCryptoRange(-12, 12),
        });

      const body = world.createRigidBody(bodyDesc);
      const collider = world.createCollider(createDieColliderDesc(d.kind), body);
      const poseOut: ShakeDiePose = {
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        linVel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
      };
      this.diceBodies.set(d.id, { body, kind: d.kind, collider, prevVel: new THREE.Vector3(), lastImpactStep: -10, poseOut });
      this.dicePosesOut.set(d.id, poseOut);
    }

    this.world = world;
    this.trayBody = trayBody;
    this.accumulator = 0;
  }

  /**
   * What a die is touching right after an impact: a container wall (contact normal across the
   * tray), the container floor or lid (normal along the tray's up), or another die.
   * A wall wins over the rest, since that is the knock a hand feels most.
   */
  private classifyContact(dieCollider: RAPIER.Collider): 'wall' | 'floor' | 'die' | undefined {
    const world = this.world;
    const tray = this.trayBody;
    if (!world || !tray) return undefined;
    let result: 'wall' | 'floor' | 'die' | undefined;
    world.contactPairsWith(dieCollider, (other) => {
      if (result === 'wall') return;
      world.contactPair(dieCollider, other, (manifold) => {
        if (result === 'wall' || manifold.numContacts() === 0) return;
        if (other.parent()?.handle !== tray.handle) {
          result ??= 'die';
          return;
        }
        const n = manifold.normal();
        const along = Math.abs(n.x * this.trayUp.x + n.y * this.trayUp.y + n.z * this.trayUp.z);
        result = along < 0.6 ? 'wall' : 'floor';
      });
    });
    return result;
  }

  /**
   * Tosses the dice lying in the shaken container: each is flung up out of the pile at its own
   * moment, tumbling about a random axis, so a shake shows dice leaping, spinning and falling back.
   * Velocities are set directly, so heavy and light dice leap alike.
   */
  private tossDice(floorVelY: number, heave: boolean): void {
    const k = this.shakeIntensity;
    const chance = SHAKE_TOSS_RATE * k * PHYSICS_DT;
    for (const entry of this.diceBodies.values()) {
      if (!heave && drawCryptoFloat01() >= chance) continue;
      const lv = entry.body.linvel();
      const height = entry.body.translation().y - this.trayWorldPosOut.y;
      if (!heave && (height > SHAKE_TOSS_MAX_HEIGHT || Math.abs(lv.y - floorVelY) > 2.5)) continue;
      const strength = 0.5 + 0.5 * k;
      const peakSpeed = Math.sqrt(2 * -this.shaker.gravityY * Math.max(0.4, SHAKE_PEAK_HEIGHT - height));
      const vel = {
        x: lv.x + drawCryptoRange(-3, 3) * strength,
        // In a heave the upper dice leave faster, which opens the pile up for those below
        y: Math.min(peakSpeed, (heave ? drawCryptoRange(4, 6.5) + Math.min(height, 2) * 2 : drawCryptoRange(5.5, 10)) * strength),
        z: lv.z + drawCryptoRange(-3, 3) * strength,
      };
      entry.body.setLinvel(vel, true);
      // The toss itself is not a knock: only what the die then hits is heard and felt
      entry.prevVel.set(vel.x, vel.y, vel.z);
      TOSS_SPIN.set(drawCryptoRange(-1, 1), drawCryptoRange(-1, 1), drawCryptoRange(-1, 1));
      if (TOSS_SPIN.lengthSq() < 0.01) TOSS_SPIN.set(1, 0, 0);
      TOSS_SPIN.setLength(drawCryptoRange(10, 20) * strength);
      entry.body.setAngvel(TOSS_SPIN, true);
    }
  }

  /**
   * Steps live tray shaking in response to normalized mouse delta / shake impulse (zero per-frame allocs).
   * `pose` (a phone's motion) adds a lift and a held tilt; without it the tray tilts with its sway.
   */
  step(
    dtSec: number,
    shakeTargetOffsetX: number,
    shakeTargetOffsetZ: number,
    onImpact?: (ev: CollisionImpactEvent) => void,
    pose?: ShakerPoseTarget
  ): {
    trayWorldPos: THREE.Vector3;
    trayWorldQuat: THREE.Quaternion;
    dicePoses: Map<string, ShakeDiePose>;
  } {
    const { restPos: rest, maxOffsetX, maxOffsetZ } = this.shaker;
    const clampedDt = Math.min(dtSec, 0.05);
    this.accumulator += clampedDt;

    const prevOffX = this.trayOffset.x;
    const prevOffY = this.trayOffset.y;
    const prevOffZ = this.trayOffset.z;
    this.trayOffset.y = THREE.MathUtils.lerp(
      this.trayOffset.y,
      this.shaker.holdLift + THREE.MathUtils.clamp(pose?.liftY ?? 0, -0.5, 0.6),
      0.35
    );
    this.trayOffset.x = THREE.MathUtils.lerp(
      this.trayOffset.x,
      THREE.MathUtils.clamp(shakeTargetOffsetX, -maxOffsetX, maxOffsetX),
      0.35
    );
    this.trayOffset.z = THREE.MathUtils.lerp(
      this.trayOffset.z,
      THREE.MathUtils.clamp(shakeTargetOffsetZ, -maxOffsetZ, maxOffsetZ),
      0.35
    );

    const vx = (this.trayOffset.x - prevOffX) / Math.max(clampedDt, 0.008);
    const vy = (this.trayOffset.y - prevOffY) / Math.max(clampedDt, 0.008);
    const vz = (this.trayOffset.z - prevOffZ) / Math.max(clampedDt, 0.008);

    const swayTiltZ = THREE.MathUtils.clamp(-vx * 0.022, -0.24, 0.24);
    const swayTiltX = THREE.MathUtils.clamp(vz * 0.022, -0.24, 0.24);
    if (pose && (pose.tiltX !== undefined || pose.tiltZ !== undefined)) {
      // The hand's tilt, smoothed like the offsets, plus a little sway
      const holdX = THREE.MathUtils.clamp(pose.tiltX ?? 0, -0.6, 0.6);
      const holdZ = THREE.MathUtils.clamp(pose.tiltZ ?? 0, -0.6, 0.6);
      this.trayTilt.x = THREE.MathUtils.lerp(this.trayTilt.x, holdX + swayTiltX * 0.4, 0.35);
      this.trayTilt.z = THREE.MathUtils.lerp(this.trayTilt.z, holdZ + swayTiltZ * 0.4, 0.35);
    } else {
      this.trayTilt.z = swayTiltZ;
      this.trayTilt.x = swayTiltX;
    }

    // How hard the hand shakes, from the container's speed (its own rattle below never feeds back)
    const drive = THREE.MathUtils.smoothstep(Math.hypot(vx, vy, vz), SHAKE_SPEED_MIN, SHAKE_SPEED_FULL);
    const decayed = this.shakeIntensity * Math.exp(-clampedDt * SHAKE_DECAY);
    this.shakeIntensity = Math.max(decayed, Math.min(drive, this.shakeIntensity + clampedDt * 12));
    if (this.shakeIntensity < 0.02) this.shakeIntensity = 0;

    // The shaken container bounces and rocks with the dice
    this.bobPhase += clampedDt * Math.PI * 2 * SHAKE_BOB_HZ;
    const bobY = Math.sin(this.bobPhase) * SHAKE_BOB_HEIGHT * this.shakeIntensity;
    const rock = SHAKE_BOB_TILT * this.shakeIntensity;
    TEMP_EULER.set(
      this.trayTilt.x + Math.sin(this.bobPhase * 0.71) * rock,
      0,
      this.trayTilt.z + Math.cos(this.bobPhase * 0.83) * rock
    );
    this.trayWorldQuatOut.setFromEuler(TEMP_EULER);
    this.trayWorldPosOut.set(
      rest.x + this.trayOffset.x,
      rest.y + this.trayOffset.y + bobY,
      rest.z + this.trayOffset.z
    );

    if (this.world && this.trayBody) {
      // Spread the container's move over this frame's physics steps, so it pushes the dice smoothly
      let stepsLeft = Math.floor(this.accumulator / PHYSICS_DT);
      while (stepsLeft > 0) {
        this.accumulator -= PHYSICS_DT;
        const from = this.trayBody.translation();
        const rot = this.trayBody.rotation();
        const share = 1 / stepsLeft;
        stepsLeft -= 1;
        const stepY = (this.trayWorldPosOut.y - from.y) * share;
        this.trayBody.setNextKinematicTranslation({
          x: from.x + (this.trayWorldPosOut.x - from.x) * share,
          y: from.y + stepY,
          z: from.z + (this.trayWorldPosOut.z - from.z) * share,
        });
        TEMP_QUAT_A.set(rot.x, rot.y, rot.z, rot.w).slerp(this.trayWorldQuatOut, share);
        this.trayBody.setNextKinematicRotation(TEMP_QUAT_A);

        if (this.shakeIntensity > 0) {
          const heaveCount = Math.floor(this.bobPhase / (Math.PI * 2 * SHAKE_HEAVE_EVERY));
          this.tossDice(stepY / PHYSICS_DT, heaveCount !== this.lastHeave);
          this.lastHeave = heaveCount;
        }

        this.world.step();
        this.stepIndex += 1;

        if (onImpact) {
          this.trayUp.set(0, 1, 0).applyQuaternion(this.trayWorldQuatOut);
          for (const [id, entry] of this.diceBodies.entries()) {
            const lv = entry.body.linvel();
            const dvx = lv.x - entry.prevVel.x;
            const dvy = lv.y - entry.prevVel.y;
            const dvz = lv.z - entry.prevVel.z;
            entry.prevVel.set(lv.x, lv.y, lv.z);
            const dvSq = dvx * dvx + dvy * dvy + dvz * dvz;
            if (dvSq > SHAKE_IMPACT_DV_SQ && this.stepIndex - entry.lastImpactStep >= 4) {
              entry.lastImpactStep = this.stepIndex;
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
                contact: this.classifyContact(entry.collider),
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
    this.trayOffset.set(0, this.shaker.holdLift, 0);
    this.trayTilt.set(0, 0, 0);
    this.shakeIntensity = 0;
    this.bobPhase = 0;
    this.lastHeave = 0;
  }
}

/** @deprecated Kept for existing callers; use {@link ShakerSimulator}. */
export const TrayShakeSimulator = ShakerSimulator;
