import * as THREE from 'three';

/**
 * Geometry of Audros Sūkurys, the kraken's maelstrom: a storm-sea diorama in a big wooden tub on the
 * captain's chart table. A ship's deck pitches and rolls at the back; the dice slide off its stern
 * into a whirlpool that swirls them down through its eye, and a ramp under the sea carries them out
 * through a sluice in the tub's front onto the chart. Private to the stage.
 */
export const KRAKEN_LAYOUT = {
  /** The tub: its sides and back, the sea's level inside it, and its front (the sluice is in it). */
  tubHalfX: 6.4,
  tubBackZ: -21.0,
  tubFrontZ: -0.3,
  seaY: 5.4,
  tubTopY: 6.0,
  sluiceTopY: 1.3,

  // The whirlpool: a cone from its rim at sea level down to its eye
  whirlX: 0,
  whirlZ: -5.6,
  rimR: 4.9,
  eyeR: 1.45,
  eyeY: 2.6,

  // The ramp under the sea, from behind the eye out through the sluice to the chart (y = 0)
  rampBackZ: -7.6,
  rampBackY: 1.55,
  rampFrontZ: 0.0,

  // The ship's deck: a kinematic body pivoting about the middle of its stern edge
  deckHalfW: 2.8,
  deckLen: 9.0,
  sternZ: -9.2,
  sternY: 6.6,
  /** The deck's resting tilt (bow up), so the dice always slide aft. */
  deckPitch: 0.21,
  railH: 2.6,

  // The chart table (floor y = 0)
  chartHalfX: 6.4,
  chartFrontZ: 9.2,

  // The cargo rack behind the bow, where the dice wait
  rackZ: -19.9,
  rackY: 9.6,
  rackCols: 6,
  rackRows: 5,
  rackStep: 0.92,
} as const;

const L = KRAKEN_LAYOUT;

export const CHART_CZ = (L.rampFrontZ + L.chartFrontZ) * 0.5;
export const CHART_HALF_Z = (L.chartFrontZ - L.rampFrontZ) * 0.5;

export function isOnChart(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.chartHalfX - margin && z >= L.rampFrontZ + margin && z <= L.chartFrontZ - margin;
}

/**
 * Barrels lashed on their sides across the deck's corners, in its local frame (x across, z towards
 * the stern, y up): each lies at 45° from a rail, so a die sliding along the rail is turned in
 * towards the middle, never caught in a pocket.
 */
export const DECK_BARRELS = [
  { x: -2.5, z: -6.3, side: -1, r: 0.45, halfLen: 0.62 },
  { x: 2.5, z: -3.5, side: 1, r: 0.45, halfLen: 0.62 },
];
/** The foremast stands on the forecastle, beyond the bow wall, clear of the dice. */
export const DECK_MAST = { x: 0, z: -L.deckLen - 0.75, r: 0.24, h: 7.5 };

/** Height of the whirlpool's water at radius `r` from its axis: level at the eye, sea level at the rim. */
export function funnelY(r: number): number {
  const u = THREE.MathUtils.clamp((r - L.eyeR) / (L.rimR - L.eyeR), 0, 1);
  return L.eyeY + (L.seaY - L.eyeY) * (u * 0.55 + 0.45 * Math.sqrt(u)) - 0.04;
}

export const KRAKEN_CAPACITY = L.rackCols * L.rackRows;

/** Slot `i` in the cargo rack behind the bow, front row first. */
export function rackSlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % L.rackCols;
  const row = Math.floor(i / L.rackCols) % L.rackRows;
  return out.set((col - (L.rackCols - 1) * 0.5) * L.rackStep, L.rackY + 0.42, L.rackZ + 1.0 - row * L.rackStep);
}

export const KRAKEN_HOP_SEC = 0.4;
export const KRAKEN_STAGGER_SEC = 0.1;
export const KRAKEN_LANES = 3;
export const KRAKEN_LANE_STEP = 1.45;
/** Where the dice are dropped onto the deck: this far aft of the bow, in the deck's frame. */
export const KRAKEN_DROP_LOCAL_Z = -8.2;

export function krakenLastEntrySec(n: number): number {
  return KRAKEN_HOP_SEC + Math.max(0, n - 1) * KRAKEN_STAGGER_SEC;
}

/** The storm swell's strength: rises at the start, holds while the dice are aboard, then calms. */
export function swellAt(t: number, n: number): number {
  if (t <= 0) return 0;
  const end = krakenScriptEnd(n);
  const up = THREE.MathUtils.smoothstep(t, 0, 0.8);
  const down = 1 - THREE.MathUtils.smoothstep(t, end - 1.4, end);
  return up * down;
}

export function krakenScriptEnd(n: number): number {
  return krakenLastEntrySec(n) + 3.4;
}

const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/** The deck's pose `t` into an `n`-die roll: at rest (and back at rest after the script) it only has its tilt. */
export function deckPoseInto(t: number, n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
  const s = swellAt(t, n);
  const pitch = L.deckPitch + s * 0.06 * Math.sin((t * Math.PI * 2) / 2.7);
  const roll = s * 0.14 * Math.sin((t * Math.PI * 2) / 3.5 + 0.7);
  const heave = s * 0.22 * Math.sin((t * Math.PI * 2) / 2.7 + 1.3);
  outPos.set(0, L.sternY + heave, L.sternZ);
  tmpEuler.set(pitch, 0, roll, 'YXZ');
  outQuat.setFromEuler(tmpEuler);
}
