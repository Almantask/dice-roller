import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import { type ColliderOpts, addWallRing, box, isFlatRest, randomEntrySpin, walledFloor } from '../shared/physicsKit';
import type { EntryKinematics, StageKinematicScript, StagePhysics } from '../stageTypes';
import {
  CHART_CZ,
  CHART_HALF_Z,
  DECK_BARRELS,
  KRAKEN_DROP_LOCAL_Z,
  KRAKEN_HOP_SEC,
  KRAKEN_LANES,
  KRAKEN_LANE_STEP,
  KRAKEN_LAYOUT as L,
  KRAKEN_STAGGER_SEC,
  deckPoseInto,
  funnelY,
  isOnChart,
  krakenScriptEnd,
} from './layout';

/** Wet planks: the dice always slide aft down the tilted deck. */
const DECK: ColliderOpts = { friction: 0.08, restitution: 0.32, slick: true };
const RAIL: ColliderOpts = { friction: 0.1, restitution: 0.4, slick: true };
/** The whirlpool's water-smoothed cone: almost no grip, the swirl carries the dice round. */
const WATER: ColliderOpts = { friction: 0.05, restitution: 0.18, slick: true };
const RAMP: ColliderOpts = { friction: 0.06, restitution: 0.3, slick: true };
/** The chart: oiled vellum over oak, slick enough that the dice spread across it. */
const CHART: ColliderOpts = { friction: 0.14, restitution: 0.36, slick: true };
const OAK: ColliderOpts = { friction: 0.1, restitution: 0.45, slick: true };

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const barrelRot = new THREE.Quaternion();
const rot = new THREE.Quaternion();

/** The swirl inside the whirlpool: pushes the dice round its eye up to this speed. */
const SWIRL_ACCEL = 15;
const SWIRL_MAX_SPEED = 5.5;
const SWIRL_REACH = L.rimR + 2.4;
/**
 * The whirlpool's chop: each crest of its spiral waves (the ones drawn on the water) lifts a die as
 * it passes under it, and eddies jostle it from side to side, so the dice bob, hop and tumble as they
 * swirl round. Only where the water is (not over the eye), and only on dice touching it.
 */
const CHOP_LIFT = 36;
const CHOP_JOSTLE = 8;

const deckBody = {
  buildColliders(world: RAPIER.World, body: RAPIER.RigidBody) {
    const halfLen = L.deckLen * 0.5;
    box(world, L.deckHalfW + 0.3, 0.15, halfLen + 0.05, 0, -0.15, -halfLen, DECK, body);
    for (const side of [-1, 1]) {
      box(world, 0.15, L.railH * 0.5, halfLen + 0.15, side * (L.deckHalfW + 0.15), L.railH * 0.5, -halfLen, RAIL, body);
    }
    box(world, L.deckHalfW + 0.3, L.railH * 0.5, 0.15, 0, L.railH * 0.5, -L.deckLen - 0.15, RAIL, body);
    for (const b of DECK_BARRELS) {
      // A capsule lying on the deck, its axis 45° in from the rail towards the stern
      barrelRot.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).premultiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -b.side * (Math.PI / 4)));
      world.createCollider(
        RAPIER.ColliderDesc.capsule(b.halfLen, b.r)
          .setTranslation(b.x, b.r, b.z)
          .setRotation({ x: barrelRot.x, y: barrelRot.y, z: barrelRot.z, w: barrelRot.w })
          .setFriction(0.1)
          .setRestitution(0.4)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),
        body
      );
    }
  },
  poseAt(t: number, n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion) {
    deckPoseInto(t, n, outPos, outQuat);
  },
};

/** The ship's deck rides the storm swell while the dice are aboard, then lies still again. */
export const KRAKEN_SCRIPT: StageKinematicScript = {
  bodies: [deckBody],
  durationSec: krakenScriptEnd,
};

function buildKrakenColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const t = 0.25;
  const tubCz = (L.tubBackZ + L.tubFrontZ) * 0.5;
  const tubHalfD = (L.tubFrontZ - L.tubBackZ) * 0.5;
  const tallY = L.tubTopY + 5;

  // The tub's sides and back, tall and invisible above the rim, so nothing is ever thrown out
  for (const side of [-1, 1]) {
    box(world, t, tallY * 0.5, tubHalfD + t, side * (L.tubHalfX + t), tallY * 0.5, tubCz, OAK);
  }
  box(world, L.tubHalfX + t, tallY * 0.5, t, 0, tallY * 0.5, L.tubBackZ - t, OAK);
  // Its front above the sluice
  box(world, L.tubHalfX + t, (tallY - L.sluiceTopY) * 0.5, t, 0, (tallY + L.sluiceTopY) * 0.5, L.tubFrontZ + t, OAK);
  // A lid high over the sea, and the sea's surface behind the whirlpool (under the deck)
  box(world, L.tubHalfX + 1, 0.3, tubHalfD + 1, 0, tallY + 0.3, tubCz, OAK);
  const seaBackZ = L.whirlZ - L.rimR - 1.0;
  box(world, L.tubHalfX, 0.3, (seaBackZ - L.tubBackZ) * 0.5, 0, L.seaY - 0.3, (seaBackZ + L.tubBackZ) * 0.5, WATER);

  // The whirlpool: its cone down to the eye, and a gentler ring round its rim that tips strays in
  addWallRing(world, L.whirlX, L.whirlZ, L.eyeR, L.eyeY, L.rimR, L.seaY, { segments: 30, thick: 0.3, ...WATER });
  addWallRing(world, L.whirlX, L.whirlZ, L.rimR - 0.05, L.seaY - 0.04, L.rimR + 2.6, L.seaY + 1.1, { segments: 30, thick: 0.3, ...WATER });

  // The ramp under the sea: from behind the eye, down and out through the sluice onto the chart
  const run = L.rampFrontZ - L.rampBackZ;
  const slope = Math.atan2(L.rampBackY, run);
  rot.setFromAxisAngle(X_AXIS, slope);
  const th = 0.4;
  box(world, L.tubHalfX, th * 0.5, Math.hypot(run, L.rampBackY) * 0.5, 0, L.rampBackY * 0.5 - (th * 0.5) / Math.cos(slope), (L.rampBackZ + L.rampFrontZ) * 0.5, { ...RAMP, rotation: rot });
  box(world, L.tubHalfX, (L.eyeY + 1.5) * 0.5, t, 0, (L.eyeY + 1.5) * 0.5, L.rampBackZ - t, OAK);

  // The chart table, walled round (its back is the sluice) with a lid
  walledFloor(world, { centerX: 0, centerZ: CHART_CZ, halfW: L.chartHalfX, halfD: CHART_HALF_Z }, {
    wallHalfH: 3,
    lidY: 5.0,
    floor: CHART,
    wall: OAK,
    skipSides: ['back'],
  });

  buildLockedObstacleColliders(world, obstacles);
}

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

/**
 * Each die is dropped onto the deck near the bow, in one of three lanes in turn, a little above
 * wherever the swell has the deck at that moment, with a crypto-jittered start, a nudge aft and the
 * standard random spin.
 */
function krakenEntryKinematics(spec: DieThrowSpec, indexInBatch: number, n: number, attempt: number): EntryKinematics {
  const entryDelaySec = KRAKEN_HOP_SEC + indexInBatch * KRAKEN_STAGGER_SEC;
  const lane = (indexInBatch % KRAKEN_LANES) - (KRAKEN_LANES - 1) * 0.5;
  deckPoseInto(entryDelaySec, n, tmpPos, tmpQuat);
  const local = new THREE.Vector3(
    lane * KRAKEN_LANE_STEP + drawCryptoRange(-0.2, 0.2),
    drawCryptoRange(1.4, 1.9),
    KRAKEN_DROP_LOCAL_Z + drawCryptoRange(-0.3, 0.3)
  );
  const pos = local.applyQuaternion(tmpQuat).add(tmpPos);
  const linVel = new THREE.Vector3(drawCryptoRange(-0.4, 0.4), drawCryptoRange(-0.8, 0), drawCryptoRange(1.0, 2.0) + attempt * 0.08);
  return { pos, linVel, angVel: randomEntrySpin(spec), entryDelaySec };
}

export const KRAKEN_PHYSICS: StagePhysics = {
  gravityY: -25.0,
  maxSimSteps: 2040, // 17 s: 30 dice go aboard over 3.3 s, slide aft, swirl down and settle on the chart
  buildColliders: buildKrakenColliders,
  entryKinematics: krakenEntryKinematics,
  kinematicScript: KRAKEN_SCRIPT,

  accelerationAt(pos, vel, t, out) {
    const dx = pos.x - L.whirlX;
    const dz = pos.z - L.whirlZ;
    const r = Math.hypot(dx, dz);
    if (r > SWIRL_REACH || r < 0.15 || pos.y > L.seaY + 1.6 || pos.y < L.eyeY - 0.2) return false;
    const tx = -dz / r;
    const tz = dx / r;
    const vt = vel.x * tx + vel.z * tz;
    const k = THREE.MathUtils.clamp((SWIRL_MAX_SPEED - vt) / SWIRL_MAX_SPEED, 0, 1);
    out.set(tx * SWIRL_ACCEL * k, 0, tz * SWIRL_ACCEL * k);

    const inWater =
      THREE.MathUtils.smoothstep(r, L.eyeR + 0.1, L.eyeR + 0.7) * (1 - THREE.MathUtils.smoothstep(r, L.rimR - 0.2, L.rimR + 0.4));
    if (inWater > 0 && pos.y - funnelY(r) < 1.1) {
      const wave = Math.sin(7 * Math.atan2(dz, dx) - 11 * Math.log(r) - 3.1 * t);
      // Lift straight off the water (along the funnel's normal), never up its slope, so the chop
      // never holds the dice back from the eye
      const slope = (funnelY(r + 0.05) - funnelY(r - 0.05)) / 0.1;
      const lift = (CHOP_LIFT * inWater * THREE.MathUtils.smoothstep(wave, 0.55, 1)) / Math.hypot(1, slope);
      out.x += -lift * slope * (dx / r) + CHOP_JOSTLE * inWater * Math.sin(5.3 * t + 2.1 * pos.z + 0.7);
      out.y += lift;
      out.z += -lift * slope * (dz / r) + CHOP_JOSTLE * inWater * Math.sin(4.7 * t - 1.9 * pos.x + 2.3);
      return true;
    }
    return k > 0;
  },

  clampStartPosition(pos) {
    pos.y = Math.max(pos.y, L.sternY + 1);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (z < L.sternZ + 0.4 && y > L.seaY + 0.3) return 'wood';
    if (Math.hypot(x - L.whirlX, z - L.whirlZ) < SWIRL_REACH && y > L.eyeY - 0.3 && y < L.seaY + 1.4) return 'water';
    if (!isOnChart(x, z, 0.7)) return 'wood';
    return y < 0.78 ? 'wood' : 'die';
  },

  isValidRest(pos, alignmentDot) {
    return isFlatRest(pos, alignmentDot) && isOnChart(pos.x, pos.z);
  },
};
