import * as THREE from 'three';

/**
 * Geometry of Daržų Takelis, the harvest garden path: a terraced garden hillside running down
 * towards the camera (+z). A stream winds back and forth across the whole hillside, one terrace
 * per run: it rises in a spring on the hilltop, runs right along the first terrace, swings round a
 * bend and drops over a little waterfall onto the next terrace down, runs back left, and so on down
 * five terraces, until it pours over the stone ledge at the hill's foot into a wicker harvest basket.
 *
 * Each terrace's stream bed is one gently tilted plane (no seams for a die to catch on), and a
 * downstream current carries the dice along it. Private to the stage.
 */
export const GARDEN_LAYOUT = {
  /** Stream width, and the width of the strip of garden between two terraces' streams. */
  streamW: 2.7,
  stripW: 1.3,
  /** Centre line of the first (top) terrace's stream; each terrace below is `stripW + streamW` nearer. */
  row1Z: -14.35,
  /** The stream runs straight between bends centred at x = ±bendX. */
  bendX: 3.1,
  /** Each terrace's bed falls this much along it, in the direction the water flows. */
  bedSlope: 0.03,
  /** Height of the waterfall in each bend, from one terrace's bed down to the next. */
  fallH: 1.3,
  /** Bed height of the last terrace where it pours over the ledge into the basket (floor y = 0). */
  mouthY: 1.75,
  /** The stone banks stand this high above the bed; the terrace lawns are at that height. */
  bankH: 0.5,
  /** Thickness of the stone ledge between the last terrace and the basket. */
  ledgeT: 0.4,
  /** The spring: the stream's head end wall, and where the dice are dropped in. */
  headEndX: -3.4,
  headX: -1.2,

  lawnHalfX: 7.0,

  // The wicker harvest basket (floor y = 0); its back is the ledge's front face
  basketHalfX: 6.0,
  basketFrontZ: 11.4,
  basketWallH: 0.95,

  // Seed tray on the hilltop behind the spring
  trayX: -1.2,
  trayZ: -17.45,
  trayCols: 6,
  trayRows: 5,
  trayStep: 0.95,

  /** Speed (units/s) the current carries a die at, and how quickly it takes a die along. */
  currentSpeed: 22.5,
  currentGrip: 5.2,
} as const;

const L = GARDEN_LAYOUT;
export const TERRACES = 5;
const ROW_STEP = L.streamW + L.stripW;
const HALF_W = L.streamW * 0.5;
/** Radius of a strip's rounded end (the inside of a bend) and of a bend's outer bank. */
export const NOSE_R = L.stripW * 0.5;
export const BEND_OUTER_R = NOSE_R + L.streamW;
/** Furthest the stream reaches to either side. */
export const COURSE_HALF_X = L.bendX + BEND_OUTER_R;

/** Which way terrace `k` (0 = top) flows along x: +1 to the right, -1 to the left. */
export function terraceDir(k: number): number {
  return k % 2 === 0 ? 1 : -1;
}

/** Centre line z of terrace `k`'s stream. */
export function rowZ(k: number): number {
  return L.row1Z + k * ROW_STEP;
}

/** The waterfall line of the bend below terrace `k` (k = 0..3): the middle of the strip in front of it. */
export function lipZ(k: number): number {
  return rowZ(k) + HALF_W + NOSE_R;
}

/** Centre x of the bend that ends terrace `k` (k = 0..3). */
export function bendCX(k: number): number {
  return terraceDir(k) * L.bendX;
}

/** The last terrace's front bank line. */
export const LAST_BANK_Z = rowZ(TERRACES - 1) + HALF_W;
/** The ledge's front face: the basket's back. */
export const LEDGE_FRONT_Z = LAST_BANK_Z + L.ledgeT;
/**
 * The last terrace pours over a broad weir in the ledge, from WEIR_X0 to its end wall at WEIR_X1,
 * so the dice spill into the basket along its width rather than all in one place.
 */
export const WEIR_X0 = -3.1;
export const WEIR_X1 = 3.6;
/** The current slows on the last terrace, so the dice spill cleanly into the basket. */
const WEIR_SPEED = 0.48;
/** ...and takes a firm hold so the dice leave without skidding into the far side wall. */
const WEIR_GRIP = 1.7;

/** Bed height of terrace `k` at its centre (x = 0). */
const BED_C: number[] = (() => {
  const c = new Array<number>(TERRACES);
  c[TERRACES - 1] = L.mouthY;
  for (let k = TERRACES - 2; k >= 0; k--) c[k] = c[k + 1]! + L.fallH + 2 * L.bedSlope * L.bendX;
  return c;
})();

/** Bed height of terrace `k` at `x`: it falls gently the way its water flows. */
export function bedY(k: number, x: number): number {
  return BED_C[k]! - L.bedSlope * terraceDir(k) * x;
}

/** Height of terrace `k`'s lawn (the top of its stream's banks) at `x`. */
export function rimY(k: number, x: number): number {
  return bedY(k, x) + L.bankH;
}

/** The spring's bed height, where the dice drop in. */
export const HEAD_Y = bedY(0, L.headX);

/** Terrace whose bed is under (x, z), or -1 past the ledge. Bed k reaches from lip k-1 to lip k. */
export function terraceAt(z: number): number {
  if (z >= LEDGE_FRONT_Z) return -1;
  for (let k = 0; k < TERRACES - 1; k++) if (z < lipZ(k)) return k;
  return TERRACES - 1;
}

export const BASKET_BACK_Z = LEDGE_FRONT_Z;
export const BASKET_CZ = (BASKET_BACK_Z + L.basketFrontZ) * 0.5;
export const BASKET_HALF_Z = (L.basketFrontZ - BASKET_BACK_Z) * 0.5;

export function isInsideBasket(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= L.basketHalfX - margin && z >= BASKET_BACK_Z + margin && z <= L.basketFrontZ - margin;
}

/** Straight run of terrace `k`: x from `x0` to `x1` (x0 < x1). */
export function straightRun(k: number): { x0: number; x1: number } {
  if (k === 0) return { x0: L.headEndX, x1: L.bendX };
  if (k === TERRACES - 1) return { x0: -L.bendX, x1: WEIR_X1 };
  return { x0: -L.bendX, x1: L.bendX };
}

/**
 * The current at (x, z): the direction (unit, horizontal) the water flows, and the terrace whose
 * bed is below. Straight runs flow along x; bends swing round their centre; along the last terrace the
 * water turns over the weir towards the basket. `speed` and `grip` scale the current's speed and hold. Returns false outside the stream (over the basket, or off the course).
 */
export function flowAt(x: number, z: number, out: { dx: number; dz: number; k: number; speed: number; grip: number }): boolean {
  const k = terraceAt(z);
  if (k < 0) return false;
  // In a bend: beyond its strip's rounded end, between lip k-1 (above it) and the next row
  for (let b = 0; b < TERRACES - 1; b++) {
    const cx = bendCX(b);
    const cz = lipZ(b);
    const dir = terraceDir(b);
    if ((x - cx) * dir < 0) continue;
    const rx = x - cx;
    const rz = z - cz;
    if (Math.abs(rz) > BEND_OUTER_R + 0.6) continue;
    const r = Math.hypot(rx, rz);
    if (r < 1e-3) return false;
    // Right bends (dir +1) turn +x → +z → -x; left bends mirror that
    out.dx = (-rz / r) * dir;
    out.dz = (rx / r) * dir;
    out.k = z < cz ? b : b + 1;
    out.speed = 1;
    out.grip = 1;
    return true;
  }
  out.k = k;
  out.speed = 1;
  out.grip = 1;
  if (k === TERRACES - 1) {
    // Smooth flow across the weir: gently +x out of bend 3 (never trapping dice at the bend exit),
    // curving into +z and slightly back left near the weir's right end
    out.speed = WEIR_SPEED;
    out.grip = WEIR_GRIP;
    const u = THREE.MathUtils.clamp((x - WEIR_X0) / (WEIR_X1 - WEIR_X0), 0, 1);
    const fx = THREE.MathUtils.lerp(0.22, -0.45, u);
    const fz = THREE.MathUtils.lerp(0.95, 0.9, u);
    const len = Math.hypot(fx, fz);
    out.dx = fx / len;
    out.dz = fz / len;
    return true;
  }
  out.dx = terraceDir(k);
  out.dz = 0;
  return true;
}

export const GARDEN_CAPACITY = L.trayCols * L.trayRows;
export const TRAY_TOP_Y = rimY(0, L.trayX) + 0.6;

/** Slot `i` in the seed tray: front row (nearest the spring) first. */
export function traySlotInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % L.trayCols;
  const row = Math.floor(i / L.trayCols) % L.trayRows;
  return out.set(L.trayX + (col - (L.trayCols - 1) * 0.5) * L.trayStep, TRAY_TOP_Y + 0.42, L.trayZ + (1 - row) * L.trayStep);
}

/** The spring at the stream's head, where every die is dropped in. */
export const CREEK_HEAD = new THREE.Vector3(L.headX, HEAD_Y, rowZ(0));

export const GARDEN_HOP_SEC = 0.3;
export const GARDEN_STAGGER_SEC = 0.045;
/** The dice drop into the spring in four lanes along the stream, in turn (well clear of start overlap). */
export const GARDEN_LANES = 4;
export const GARDEN_LANE_STEP = 1.35;
