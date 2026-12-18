import * as THREE from 'three';
import type { RollingStage, StagingArea } from '../stageTypes';
import { KRAKEN_PHYSICS } from './krakenPhysics';
import { krakenVisuals } from './krakenVisuals';
import { CHART_CZ, CHART_HALF_Z, KRAKEN_CAPACITY, KRAKEN_LAYOUT as L, rackSlotInto } from './layout';

/** The cargo rack behind the ship's bow: the dice wait there, then hop aboard one by one. */
export const KRAKEN_RACK_STAGING: StagingArea = {
  id: 'kraken-rack',
  name: 'Cargo Rack',
  balticName: 'Krovinių Lentyna',
  capacity: KRAKEN_CAPACITY,
  slotFloorY: () => L.rackY,
  slotPositionInto: rackSlotInto,
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};

function isOverRack(p: THREE.Vector3): boolean {
  const halfX = (L.rackCols * L.rackStep) / 2 + 0.4;
  return Math.abs(p.x) < halfX && p.z < L.rackZ + 1.9 && p.z > L.rackZ - 4.6;
}

/** A storm-sea diorama in a tub: the dice slide off a pitching ship into a whirlpool that spits them onto the chart. */
export const KRAKEN_STAGE: RollingStage = {
  id: 'kraken',
  name: "Kraken's Maelstrom",
  balticName: 'Audros Sūkurys',
  description:
    'Load the dice aboard a ship pitching and rolling on a storm sea: they slide off its stern into a whirlpool that swirls them down and spits them out across the captain’s chart.',
  iconSvg:
    '<path d="M12 4a8 8 0 1 0 8 8" /><path d="M12 8a4 4 0 1 0 4 4" /><circle cx="12" cy="12" r="1" /><path d="M3 20c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" />',

  physics: KRAKEN_PHYSICS,
  staging: KRAKEN_RACK_STAGING,

  restRegion: { centerX: 0, centerZ: CHART_CZ, halfWidth: L.chartHalfX, halfDepth: CHART_HALF_Z, floorY: 0 },

  input: {
    isPourTarget: () => true,
    isOverStaging: (p) => isOverRack(p),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, -L.chartHalfX + 0.7, L.chartHalfX - 0.7);
      p.z = THREE.MathUtils.clamp(p.z, L.rampFrontZ + 0.7, L.chartFrontZ - 0.7);
    },
    grabHeight: 1.6,
  },

  camera: {
    angled: { pos: { x: 6.5, y: 28.0, z: 28.5 }, lookAt: { x: 0, y: 3.0, z: -8.6 }, pullback: { x: 0.3, y: 1.7, z: 1.5 } },
    overhead: { pos: { x: 0, y: 19, z: 12.5 }, lookAt: { x: 0, y: 0, z: CHART_CZ - 0.5 }, pullback: { x: 0, y: 1.2, z: 0 } },
    closeup: { offset: { x: 0.2, y: 8.0, z: 6.4 }, lookAtY: 0.3, defaultFocus: { x: 0, z: CHART_CZ } },
    follow: { weight: 0.35 },
  },

  castStartPositionInto(_i, _n, out) {
    return out.set(0, L.sternY + 3.2, L.sternZ - 8);
  },

  buildVisuals: krakenVisuals,
};
