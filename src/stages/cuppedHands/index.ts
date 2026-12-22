import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { HANDS_STAGING } from './handsStaging';
import { HANDS_PHYSICS } from './handsPhysics';
import { createHandsVisuals } from './handsVisuals';
import { HANDS_LAYOUT as L, RELEASE_MAX_Z, TABLE_FAR_Z, isUnderHandsOrCloth } from './layout';

/**
 * Iš Saujos: the oldest dice roller there is. The dice rest in two carved cupped hands; shake them
 * (with the mouse, or by shaking the phone) and swing them forward to spill the dice down a long
 * linen-covered table.
 */
export const CUPPED_HANDS_STAGE: RollingStage = {
  id: 'cupped-hands',
  name: 'Cupped Hands',
  balticName: 'Iš Saujos',
  description: 'Take hold of the cupped hands, rattle the dice with the mouse, a finger or by shaking your phone, and swing them forward to spill them down a long linen-covered table.',
  iconSvg:
    '<path d="M3 11c0 4.5 4 8 9 8s9-3.5 9-8" /><path d="M3 11h18" /><path d="M7 11V8.5M10 11V7.5M14 11V7.5M17 11V8.5" /><circle cx="12" cy="14.5" r="1.3" />',

  physics: HANDS_PHYSICS,
  staging: HANDS_STAGING,

  restRegion: {
    centerX: L.tableCenterX,
    centerZ: L.tableCenterZ,
    halfWidth: L.tableHalfW,
    halfDepth: L.tableHalfD,
    floorY: 0,
  },

  input: {
    isPourTarget: (p) => p.z < L.handsZ - L.cupRZ,
    isOverStaging: (p) => isUnderHandsOrCloth(p.x, p.z, 0.2),
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.tableCenterX - L.tableHalfW + 0.8, L.tableCenterX + L.tableHalfW - 0.8);
      p.z = THREE.MathUtils.clamp(p.z, TABLE_FAR_Z + 1.0, L.handsZ + L.cupRZ);
    },
    grabHeight: 1.8,
  },

  camera: {
    // Low behind the hands, like your own view down the table
    angled: { pos: { x: 0, y: 7.6, z: 14.2 }, lookAt: { x: 0, y: 0, z: -0.8 }, pullback: { x: 0, y: 1.0, z: 1.3 } },
    overhead: { pos: { x: 0, y: 26, z: -3.5 }, lookAt: { x: 0, y: 0, z: -6.5 }, pullback: { x: 0, y: 1.6, z: 0 } },
    closeup: { offset: { x: 0.2, y: 9.6, z: 7.2 }, lookAtY: 0.28, defaultFocus: { x: 0, z: -3 } },
    frameAll: {
      angledDir: { x: 0, y: 0.7, z: 0.71 },
      overheadDir: { x: 0, y: 0.98, z: 0.2 },
      minDistance: 9,
      maxDistance: 40,
      padding: 1.4,
    },
  },

  castStartPositionInto(i, n, out) {
    const cols = Math.min(5, Math.max(1, n));
    const col = i % cols;
    const row = Math.floor(i / cols);
    const step = cols > 1 ? Math.min(0.9, (L.cavityHX * 2 - 0.4) / (cols - 1)) : 0;
    return out.set(L.handsX + (col - (cols - 1) * 0.5) * step, 1.5 + (row % 3) * 0.28, RELEASE_MAX_Z - 0.1 - row * 0.15);
  },

  buildVisuals: createHandsVisuals,
};
