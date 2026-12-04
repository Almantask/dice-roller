import * as THREE from 'three';
import type { RollingStage } from '../stageTypes';
import { BOWL_PHYSICS } from './bowlPhysics';
import { createBowlVisuals } from './bowlVisuals';
import { CLOTH_STAGING } from './clothStaging';
import { BOWL_LAYOUT as L, bowlRadiusAt } from './layout';

/** Left edge of the cloth and tošinė area (on the drag plane). */
const STAGING_LEFT_X = L.clothCenterX - L.clothHalfW - 0.6;

/** A turned maple bowl: dice are flung round its rim and spiral down onto the flat base. */
export const ROLLING_BOWL_STAGE: RollingStage = {
  id: 'rolling-bowl',
  name: 'Rolling Bowl',
  balticName: 'Medinis Dubuo',
  description: 'Fling the dice round the rim of a turned maple bowl and watch them spiral onto its carved sun.',
  iconSvg:
    '<path d="M3 10h18" /><path d="M4 10a8 7 0 0 0 16 0" /><path d="M9 20h6" /><path d="M12 17v3" /><circle cx="12" cy="13" r="1.4" />',

  physics: BOWL_PHYSICS,
  staging: CLOTH_STAGING,

  restRegion: {
    centerX: L.centerX,
    centerZ: L.centerZ,
    halfWidth: L.restRadius,
    halfDepth: L.restRadius,
    floorY: 0,
  },

  input: {
    isPourTarget: (p) => bowlRadiusAt(p.x, p.z) < L.rimRadius + L.lipWidth + 0.6,
    isOverStaging: (p) => p.x > STAGING_LEFT_X && bowlRadiusAt(p.x, p.z) > L.rimRadius + L.lipWidth,
    clampGrabPosition(p) {
      p.x = THREE.MathUtils.clamp(p.x, L.centerX - L.rimRadius, L.clothCenterX + L.clothHalfW);
      p.z = THREE.MathUtils.clamp(p.z, -L.rimRadius, L.rimRadius);
    },
    grabHeight: 2.6,
  },

  camera: {
    angled: { pos: { x: 2.0, y: 19.5, z: 17.0 }, lookAt: { x: 2.0, y: 0, z: 0.9 }, pullback: { x: 0, y: 1.0, z: 0.9 } },
    overhead: { pos: { x: 2.4, y: 23.5, z: 1.4 }, lookAt: { x: 2.4, y: 0, z: 0.2 }, pullback: { x: 0, y: 1.3, z: 0 } },
    closeup: {
      offset: { x: 0.2, y: 9.6, z: 7.6 },
      lookAtY: 0.3,
      defaultFocus: { x: L.centerX, z: L.centerZ },
    },
  },

  castStartPositionInto(i, n, out) {
    // A point on the rim; the entry kinematics spread and jitter the real launch points
    const theta = (i / Math.max(1, n)) * Math.PI * 2;
    return out.set(L.centerX + 5.4 * Math.cos(theta), 2.0, L.centerZ + 5.4 * Math.sin(theta));
  },

  buildVisuals: createBowlVisuals,
};
