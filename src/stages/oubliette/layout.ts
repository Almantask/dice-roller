import * as THREE from 'three';
import { type PendulumSpec, swingEnvelope } from '../dungeonKit/pendulum';

/**
 * Geometry of Požemio Šulinys, the oubliette: a tall stone shaft with an iron-barred front, two
 * swinging rams and two sloping iron grates inside, an exit chute out through an arched gate, and
 * a walled flagstone yard in front. +Z faces the camera. Private to the oubliette stage (the
 * Dungeon Crawl reuses its shaft through these exports).
 */

const W = 3.2; // inner shaft x in [-3.2, 3.2]
const Z_BACK = -4.3;
const Z_FRONT = -1.7;
const WALL_T = 0.4;

export const OUB_LAYOUT = {
  shaftHalfW: W,
  shaftZBack: Z_BACK,
  shaftZFront: Z_FRONT,
  shaftCenterZ: (Z_BACK + Z_FRONT) * 0.5,
  shaftHalfD: (Z_FRONT - Z_BACK) * 0.5,
  wallT: WALL_T,

  shaftTopY: 14.0,
  hopperTopY: 15.2,
  hopperFlare: 0.75,
  /** Solid stone covers the front from here up (fairness invariant 3); iron bars below. */
  latticeTopY: 11.7,
  gateTopY: 2.6,

  grateThick: 0.22,
  grateSlopeRad: THREE.MathUtils.degToRad(28),
  grateRun: 2.3,
  grates: [
    { highY: 9.0, side: -1 },
    { highY: 4.4, side: 1 },
  ],

  rampBackY: 1.5,
  rampFrontY: 0.4,
  rampFrontZ: -1.0,
  apronFrontZ: 1.6,

  yardHalfW: 5.5,
  yardZBack: Z_FRONT + WALL_T,
  yardZFront: 6.5,
  yardWallH: 0.95,
  yardWallT: 0.34,

  // Stone ledges on both flanks of the shaft (3 tiers × 2 sides × 5 slots)
  ledgeInnerX: W + WALL_T + 0.75,
  ledgeSlotStep: 0.98,
  ledgeSlotsPerSide: 5,
  ledgeTiers: [
    { topY: 0.75, z: -2.2 },
    { topY: 1.45, z: -3.25 },
    { topY: 2.15, z: -4.3 },
  ],
  ledgeDepth: 1.05,

  /** The rusty lever on the shaft's right wall. */
  leverPivot: new THREE.Vector3(W + WALL_T + 0.12, 5.6, -2.5),
} as const;

const L = OUB_LAYOUT;

export const OUB_YARD_CENTER_Z = (L.yardZBack + L.yardZFront) * 0.5;
export const OUB_YARD_HALF_D = (L.yardZFront - L.yardZBack) * 0.5;

/** Seconds every die spends hopping from its ledge up into the hopper before it enters. */
export const OUB_HOP_SEC = 0.4;
/** Gap between consecutive dice dropping through the trapdoor. */
export const OUB_STAGGER_SEC = 0.25;

export function lastEntrySec(n: number): number {
  return OUB_HOP_SEC + Math.max(0, n - 1) * OUB_STAGGER_SEC;
}

/** The rams swing from the lever pull until every die is well past them, then settle. */
export const OUB_SWING = swingEnvelope(0.6, (n) => lastEntrySec(n) + 1.7, 1.1);
export const OUB_SWING_END = (n: number) => lastEntrySec(n) + 1.7 + 1.1;

const RAM_RADIUS = 0.42;
/** The rams span the shaft's depth, leaving less than a die's width at each end. */
const RAM_HALF_LEN = L.shaftHalfD - RAM_RADIUS - 0.12;

export const OUB_PENDULUMS: PendulumSpec[] = [
  {
    pivot: new THREE.Vector3(0, 13.1, L.shaftCenterZ),
    length: 2.4,
    amplitude: 0.5,
    periodSec: 1.7,
    phase: 0,
    ramRadius: RAM_RADIUS,
    ramHalfLen: RAM_HALF_LEN,
    chainZ: RAM_HALF_LEN * 0.8,
  },
  {
    pivot: new THREE.Vector3(0, 7.4, L.shaftCenterZ),
    length: 1.9,
    amplitude: 0.55,
    periodSec: 1.45,
    phase: Math.PI * 0.6,
    ramRadius: RAM_RADIUS,
    ramHalfLen: RAM_HALF_LEN,
    chainZ: RAM_HALF_LEN * 0.8,
  },
];

/** Centre and z-rotation of grate `g` (a slab sloping down away from the wall it hangs on). */
export function grateTransform(g: { highY: number; side: number }): { x: number; y: number; rotZ: number } {
  const wallX = g.side * L.shaftHalfW;
  const x = wallX - g.side * (L.grateRun - 0.25) * 0.5;
  const y = g.highY - Math.tan(L.grateSlopeRad) * (L.grateRun - 0.25) * 0.5;
  return { x, y, rotZ: g.side < 0 ? -L.grateSlopeRad : L.grateSlopeRad };
}

/** Full length of a grate along its slope, including the part set into the wall. */
export function grateLength(): number {
  return (L.grateRun + 0.25) / Math.cos(L.grateSlopeRad);
}

export function isInsideYard(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.yardHalfW - margin && z >= L.yardZBack + margin && z <= L.yardZFront - margin;
}

const SLOTS_PER_TIER = L.ledgeSlotsPerSide * 2;
export const OUB_LEDGE_CAPACITY = SLOTS_PER_TIER * L.ledgeTiers.length;

/** Slot `i` on the stone ledges: lowest tier first, alternating flanks, nearest the shaft first. */
export function ledgeSlotPositionInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const tier = L.ledgeTiers[Math.min(L.ledgeTiers.length - 1, Math.floor(i / SLOTS_PER_TIER))]!;
  const within = i % SLOTS_PER_TIER;
  const side = within % 2 === 0 ? -1 : 1;
  const k = Math.floor(within / 2);
  return out.set(side * (L.ledgeInnerX + k * L.ledgeSlotStep), tier.topY + 0.42, tier.z);
}

export function ledgeTierTopY(i: number): number {
  return L.ledgeTiers[Math.min(L.ledgeTiers.length - 1, Math.floor(i / SLOTS_PER_TIER))]!.topY;
}
