import * as THREE from 'three';
import { type PendulumSpec, swingEnvelope } from '../dungeonKit/pendulum';

/**
 * Geometry of Požemių Žygis, the dungeon crawl: a cut-away dungeon seen from the front (+z) that
 * zig-zags down. The dice drop into the top room past a swinging ram, through a door, slide down a
 * chute to the right, fall onto a rubble ramp running back left into a pit, and spill out of the
 * pit's front gate down an apron into the treasure yard in front of the dungeon. Every room shares
 * one depth (back wall z = zBack, invisible front z = zFront). Private to the stage.
 */
export const CRAWL_LAYOUT = {
  zBack: -2.2,
  zFront: 1.0,
  leftX: -7.0,
  rightX: 7.0,

  // The drop room (top left): a shaft with a flared hopper on top
  roomLeftX: -7.0,
  roomRightX: -0.6,
  roomFloorLeftY: 11.2,
  roomFloorRightY: 10.0,
  shaftTopY: 16.2,
  hopperTopY: 17.4,
  hopperFlare: 0.75,
  /** Solid stone covers the room's front from here up (fairness invariant 3). */
  solidFrontY: 14.0,
  /** Top of the door opening in the room's right wall. */
  doorTopY: 12.6,

  // Chute 1 runs right and down from the door; dice drop off its end onto chute 2
  chute1EndX: 4.6,
  chute1EndY: 7.54,
  chuteHeadroom: 2.8,

  // Chute 2 (the rubble ramp) runs back left and down to its lip over the treasure room
  chute2RightY: 5.6,
  chute2LipX: -0.6,
  chute2LipY: 2.4,
  slabThick: 0.3,

  // The pit at the ramp's foot: its floor tilts towards the front gate
  pitFloorBackY: 1.5,
  pitFloorFrontY: 0.9,
  pitCeilY: 5.2,
  gateTopY: 3.6,
  apronFrontZ: 2.6,

  // The treasure yard in front of the dungeon (floor y = 0), reaching past its left wall
  yardLeftX: -10.6,
  roomFrontZ: 9.0,
  treasureLidY: 6.5,
  /** The chest's niche in the rock under the ramp (decorative: no die can reach it). */
  chestX: 3.4,

  // Dice wait on a stone terrace on the dungeon's roof, right of the hopper
  terraceY: 16.2,
  terraceX0: 0.7,
  terraceZ0: -1.75,
  slotStep: 0.98,
  slotCols: 6,
  slotRows: 5,
} as const;

const L = CRAWL_LAYOUT;

export const CRAWL_ROOM_CX = (L.roomLeftX + L.roomRightX) * 0.5;
export const CRAWL_ROOM_HALF_W = (L.roomRightX - L.roomLeftX) * 0.5;
export const CRAWL_CZ = (L.zBack + L.zFront) * 0.5;
export const CRAWL_HALF_D = (L.zFront - L.zBack) * 0.5;
export const TREASURE_CZ = (L.zFront + L.roomFrontZ) * 0.5;
export const YARD_CX = (L.yardLeftX + L.rightX) * 0.5;
/** The pit's floor (and the apron after it) also falls this much per unit to the right. */
export const PIT_SIDE_SLOPE = -0.12;

/** Height of the pit's floor at (x, z): down towards the gate and a little to the right. */
export function pitFloorYAt(x: number, z: number): number {
  const dz = (L.pitFloorBackY - L.pitFloorFrontY) / (L.zFront - L.zBack);
  return L.pitFloorFrontY + (L.zFront - z) * dz + (x - PIT_CX) * PIT_SIDE_SLOPE;
}
export const YARD_HALF_W = (L.rightX - L.yardLeftX) * 0.5;
export const TREASURE_HALF_D = (L.roomFrontZ - L.zFront) * 0.5;
export const PIT_CX = (L.leftX + L.chute2LipX) * 0.5;
export const PIT_HALF_W = (L.chute2LipX - L.leftX) * 0.5;

/** Floor height of a slab running from (x1, y1) to (x2, y2), at `x`. */
export function slabYAt(x1: number, y1: number, x2: number, y2: number, x: number): number {
  return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
}

export const CRAWL_HOP_SEC = 0.4;
export const CRAWL_STAGGER_SEC = 0.25;
export function crawlLastEntrySec(n: number): number {
  return CRAWL_HOP_SEC + Math.max(0, n - 1) * CRAWL_STAGGER_SEC;
}

/** The ram swings across the drop room while the dice fall through it. */
export const CRAWL_SWING = swingEnvelope(0.6, (n) => crawlLastEntrySec(n) + 1.6, 1.0);

const RAM_RADIUS = 0.42;
const RAM_HALF_LEN = CRAWL_HALF_D - RAM_RADIUS - 0.12;
export const CRAWL_RAM: PendulumSpec = {
  pivot: new THREE.Vector3(CRAWL_ROOM_CX, 15.4, CRAWL_CZ),
  length: 2.3,
  amplitude: 0.5,
  periodSec: 1.6,
  phase: 0,
  ramRadius: RAM_RADIUS,
  ramHalfLen: RAM_HALF_LEN,
  chainZ: RAM_HALF_LEN * 0.8,
};

/** The door swings open before the first die reaches it and shuts long after the last. */
export function doorOpenAt(t: number, n: number): number {
  if (t <= 0) return 0;
  const close = crawlLastEntrySec(n) + 3.0;
  return THREE.MathUtils.smoothstep(t, 0.15, 0.5) * (1 - THREE.MathUtils.smoothstep(t, close, close + 0.8));
}

/** The chest creaks open as the dice settle, glints, and slams shut by the end of the roll. */
export function chestOpenAt(t: number, n: number): number {
  const last = crawlLastEntrySec(n);
  if (t <= last + 3.6) return 0;
  return THREE.MathUtils.smoothstep(t, last + 3.6, last + 4.1) * (1 - THREE.MathUtils.smoothstep(t, last + 5.0, last + 5.5));
}

export const CRAWL_SCRIPT_END = (n: number) => crawlLastEntrySec(n) + 5.5;

/** Chute 2's rock ceiling: 2.8 above its floor, from just under the end of chute 1 to over its lip. */
export const CHUTE2_CEILING = {
  x1: 3.8,
  y1: slabYAt(L.rightX, L.chute2RightY, L.chute2LipX, L.chute2LipY, 3.8) + L.chuteHeadroom,
  x2: L.chute2LipX,
  y2: L.pitCeilY,
};

/** Rubble on the ramp: low round boulders, partly sunk into it. */
export const RUBBLE: { x: number; z: number; r: number; rise: number }[] = [
  { x: 5.0, z: -0.6, r: 0.45, rise: 0.22 },
  { x: 2.7, z: -0.6, r: 0.45, rise: 0.22 },
];

export function isInsideTreasureRoom(x: number, z: number, margin = 0): boolean {
  return x >= L.yardLeftX + margin && x <= L.rightX - margin && z >= L.zFront + margin && z <= L.roomFrontZ - margin;
}

export const CRAWL_CAPACITY = L.slotCols * L.slotRows;

/** Slot `i` on the roof terrace: rows from the front, nearest the hopper first. */
export function terraceSlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % L.slotCols;
  const row = Math.floor(i / L.slotCols) % L.slotRows;
  return out.set(L.terraceX0 + col * L.slotStep, L.terraceY + 0.42, L.terraceZ0 + row * L.slotStep);
}
