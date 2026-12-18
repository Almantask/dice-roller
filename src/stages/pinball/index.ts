import * as THREE from 'three';
import type { RollingStage, StageLauncher } from '../stageTypes';
import {
  DIE0_REST_POS,
  FULL_DRAW_DRAG,
  PINBALL_LAYOUT as L,
  PLAYFIELD_CENTER_X,
  PLAYFIELD_HALF_W,
  PLUNGER_KNOB_REST_POS,
  PLUNGER_REST_POS,
  SLOPE_DOWN,
  TRAY_CENTER_Z,
  TRAY_HALF_D,
  plungerPullAt,
  shotDurationSec,
  shotReleaseSec,
} from './layout';
import { DEFAULT_SHOT, PINBALL_PHYSICS } from './pinballPhysics';
import { createPinballVisuals } from './pinballVisuals';
import { PLUNGER_STAGING } from './plungerStaging';

/** Centre of the plunger handle / shooter breech, used for the horizontal drag plane. */
const GRAB_CENTER = PLUNGER_REST_POS.clone().lerp(PLUNGER_KNOB_REST_POS, 0.55);

/** Segment spanning the waiting die in the shooter lane down past the brass pull knob. */
const GRAB_SEG_TOP = DIE0_REST_POS.clone().add(new THREE.Vector3(0, 0.2, -0.6));
const GRAB_SEG_BOT = PLUNGER_KNOB_REST_POS.clone().add(new THREE.Vector3(0, -0.1, 1.0));
const GRAB_TUBE_RADIUS = 1.65;

const PINBALL_LAUNCHER: StageLauncher = {
  drawnPoseInto(power, outPos, outQuat) {
    const pull = THREE.MathUtils.clamp(power, 0, 1) * L.plungerMaxPull;
    outPos.copy(PLUNGER_REST_POS).addScaledVector(SLOPE_DOWN, pull);
    outQuat.identity();
  },
  shotPoseInto(tSec, shot, outPos, outQuat, batchSize = 1) {
    const pull = plungerPullAt(tSec, shot, batchSize);
    outPos.copy(PLUNGER_REST_POS).addScaledVector(SLOPE_DOWN, pull);
    outQuat.identity();
  },
  releaseSec: shotReleaseSec,
  shotDurationSec,
  defaultShot: DEFAULT_SHOT,
  minPower: 0.12,
  grabCenter: GRAB_CENTER,
  grabRadius: 2.8,
  isGrabHit(ray) {
    return ray.distanceSqToSegment(GRAB_SEG_TOP, GRAB_SEG_BOT) <= GRAB_TUBE_RADIUS * GRAB_TUBE_RADIUS;
  },
  // Pulling straight back toward yourself (+z) compresses the plunger spring; pushing forward releases it
  powerFromDrag(start, current) {
    const pull = Math.max(0, current.z - start.z);
    return THREE.MathUtils.clamp(pull / FULL_DRAW_DRAG, 0, 1);
  },
  slotRidesLauncher: (slotIndex) => slotIndex === 0,
  thumpOffsetSec: 0,
  thumpSurface: 'iron',
  bannerKeyPrefix: 'pinball',
};

/**
 * A Samogitian flipperless pinball / bagatelle machine: pull the spring-loaded brass plunger back
 * to your chosen strength and let go — the dice rocket up the shooter lane, curve around the top
 * arch, and cascade down through upper rollover gates, five amber pop bumpers, angled side-wall
 * wedges, a central diamond splitter island, and brass pins before settling flat in the catch tray.
 */
export const PINBALL_STAGE: RollingStage = {
  id: 'pinball',
  name: 'Pinball',
  balticName: 'Pinbolas',
  description:
    'Pull back the spring-loaded brass plunger to choose your strength: the dice shoot up the arch and tumble down through amber bumpers, wedges, and pins.',
  iconSvg:
    '<path d="M5 21V9a7 7 0 0 1 14 0v12H5z" /><path d="M15.5 10v11" /><circle cx="8.5" cy="9" r="1.2" /><circle cx="12.2" cy="9" r="1.2" /><circle cx="10.3" cy="12.8" r="1.2" /><path d="M10.3 15.6l1.5 1.5-1.5 1.5-1.5-1.5z" /><circle cx="17.2" cy="14" r="0.8" />',

  physics: PINBALL_PHYSICS,
  staging: PLUNGER_STAGING,

  restRegion: {
    centerX: PLAYFIELD_CENTER_X,
    centerZ: TRAY_CENTER_Z,
    halfWidth: PLAYFIELD_HALF_W,
    halfDepth: TRAY_HALF_D,
    floorY: 0,
  },

  input: {
    isPourTarget: () => false,
    // Releasing a grabbed die back over the shooter lane or feeder shelf returns it to staging
    isOverStaging: (p) => p.x > L.playfieldRightX + 0.1,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.leftWallX + 0.8, L.laneRightX);
      p.z = THREE.MathUtils.clamp(p.z, L.trayZBack + 0.7, L.trayZFront - 0.7);
    },
    grabHeight: 1.75,
  },

  camera: {
    // Classic standing-at-the-pinball-machine view: entire glowing backbox, playfield, plunger pull & landing tray fit cleanly between HUD bars
    angled: {
      pos: { x: 0.5, y: 26.0, z: 33.5 },
      lookAt: { x: 0.4, y: 2.2, z: -0.4 },
      pullback: { x: 0, y: 1.6, z: 2.0 },
    },
    overhead: {
      pos: { x: 0.4, y: 39.0, z: 5.0 },
      lookAt: { x: 0.4, y: 2.0, z: -0.6 },
      pullback: { x: 0, y: 2.4, z: 0.4 },
    },
    closeup: {
      offset: { x: 0.2, y: 9.2, z: 7.2 },
      lookAtY: 0.3,
      defaultFocus: { x: PLAYFIELD_CENTER_X, z: TRAY_CENTER_Z },
    },
    follow: { weight: 0.28 },
    fogScale: 0.45,
    far: 150,
  },

  castStartPositionInto(_i, _n, out) {
    return out.copy(DIE0_REST_POS);
  },

  launcher: PINBALL_LAUNCHER,

  buildVisuals: createPinballVisuals,
};
