import * as THREE from 'three';

/**
 * Geometry of Daržų Takelis, the harvest garden path: a grassy slope running down towards the
 * camera (+z), with a creek winding down it between stone banks into a wicker harvest basket at
 * its foot. The creek bed is the slope itself (one smooth plane, so a die never catches on a seam);
 * only the banks wind. Dice wait in a seed tray on the hilltop. Private to the stage.
 */
export const GARDEN_LAYOUT = {
  /**
   * The slope: from the creek's head (zTop, topY) down to its mouth (zMouth, mouthY), where it
   * pours over a stone ledge into the basket standing on the ground (y = 0) in front.
   */
  zTop: -14.5,
  topY: 8.1,
  zMouth: 3.0,
  mouthY: 1.8,
  lawnHalfX: 7.0,

  /** The creek winds side to side, never more than about 35° off straight downhill. */
  creekAmp: 1.3,
  creekHalfX: 2.0,

  // The wicker harvest basket (floor y = 0)
  basketHalfX: 6.0,
  basketFrontZ: 10.4,
  basketWallH: 0.95,

  // Seed tray on the hilltop behind the creek's head
  trayZ: -17.4,
  trayCols: 6,
  trayRows: 5,
  trayStep: 0.95,
  trayTopY: 8.9,

  /** The wooden footbridge across the creek. */
  bridgeZ: -5.0,
} as const;

const L = GARDEN_LAYOUT;
const SLOPE = (L.topY - L.mouthY) / (L.zMouth - L.zTop);
const CREEK_K = (3 * Math.PI) / (L.zMouth - L.zTop);

export const GARDEN_SLOPE_RAD = Math.atan(SLOPE);
export const BASKET_CZ = (L.zMouth + L.basketFrontZ) * 0.5;
export const BASKET_HALF_Z = (L.basketFrontZ - L.zMouth) * 0.5;

/** Height of the slope's plane at `z` (it runs on past the creek's head and mouth). */
export function slopeY(z: number): number {
  return L.mouthY + (L.zMouth - z) * SLOPE;
}

/** Height of the grassy slope (and the creek bed) at `z`; flat on the hilltop, the ground in front. */
export function lawnY(z: number): number {
  if (z <= L.zTop) return L.topY;
  if (z >= L.zMouth) return 0;
  return slopeY(z);
}

/** The creek's centreline at `z`: zero at its head and at its mouth. */
export function creekX(z: number): number {
  return L.creekAmp * Math.sin(CREEK_K * (z - L.zMouth));
}

export function isInsideBasket(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.basketHalfX - margin && z >= L.zMouth + margin && z <= L.basketFrontZ - margin;
}

export const GARDEN_CAPACITY = L.trayCols * L.trayRows;

/** Slot `i` in the seed tray: front row (nearest the creek) first. */
export function traySlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % L.trayCols;
  const row = Math.floor(i / L.trayCols) % L.trayRows;
  return out.set((col - (L.trayCols - 1) * 0.5) * L.trayStep, L.trayTopY + 0.42, L.trayZ + (1 - row) * L.trayStep);
}

/** The creek's head, where every die is dropped in. */
export const CREEK_HEAD = new THREE.Vector3(0, L.topY, L.zTop + 0.9);

export const GARDEN_HOP_SEC = 0.4;
export const GARDEN_STAGGER_SEC = 0.1;
/** The dice drop into the spring in three lanes, in turn, so no two land on top of each other. */
export const GARDEN_LANES = 3;
export const GARDEN_LANE_STEP = 1.2;

/** Mossy stones in the creek bed: low and round, the dice bump over them. */
export const CREEK_STONES: { z: number; dx: number; r: number; rise: number }[] = [];
