import * as THREE from 'three';
import type { EntryHopRoute } from './stageTypes';

/**
 * The playback-only hop that carries a delayed die from where it waited (a shelf slot, the scoop)
 * into the pose the fair sim starts it from. It never touches the sim: it ends exactly at the
 * track's first frame, with a whole number of spin turns so the orientation lands there too.
 *
 * Each die draws its own look (speed, height, swing, spin) so a batch does not move in lockstep.
 * That randomness is cosmetic, so it uses Math.random, not the CSPRNG.
 */

/** How one die hops: drawn once per die per roll. */
export interface EntryHopStyle {
  durationSec: number;
  /** Fraction of the hop at which the die tops its arc. */
  peakAt: number;
  /** Extra height above the route's clearance (or above the plain arc). */
  lift: number;
  /** Extra distance the die swings out past the route's `frontZ`. */
  swing: number;
  /** Fraction of the hop before the die starts travelling sideways. */
  sideDelay: number;
  spinAxis: THREE.Vector3;
  /** Whole turns, so the hop ends in exactly the sim's start orientation. */
  spinTurns: number;
}

export const ENTRY_HOP_MIN_SEC = 0.28;
export const ENTRY_HOP_MAX_SEC = 0.4;

export function drawEntryHopStyle(out?: EntryHopStyle, rand: () => number = Math.random): EntryHopStyle {
  const style = out ?? {
    durationSec: 0,
    peakAt: 0,
    lift: 0,
    swing: 0,
    sideDelay: 0,
    spinAxis: new THREE.Vector3(),
    spinTurns: 1,
  };
  const range = (a: number, b: number) => a + (b - a) * rand();
  style.durationSec = range(ENTRY_HOP_MIN_SEC, ENTRY_HOP_MAX_SEC);
  style.peakAt = range(0.48, 0.6);
  style.lift = range(0.5, 1.9);
  style.swing = range(0, 1.1);
  style.sideDelay = range(0.04, 0.14);
  // Uniform random axis
  const u = range(-1, 1);
  const theta = range(0, Math.PI * 2);
  const s = Math.sqrt(1 - u * u);
  style.spinAxis.set(s * Math.cos(theta), u, s * Math.sin(theta));
  style.spinTurns = 1 + Math.floor(rand() * 3);
  return style;
}

/** A hop solved for one die's origin and entry pose; sampled every frame without allocating. */
export interface EntryHopPlan {
  durationSec: number;
  origin: THREE.Vector3;
  target: THREE.Vector3;
  routed: boolean;
  peakY: number;
  peakAt: number;
  /** Descent's end slope (Hermite tangent, per unit of the descent) matching the sim's entry speed. */
  endSlope: number;
  /** Plain arc only: height of the parabola over the straight line. */
  arcHeight: number;
  /** Routed only: how far out the die swings, by when, and its travel window to the target. */
  swingZ: number;
  swingEnd: number;
  zStart: number;
  xStart: number;
  travelEnd: number;
  spinAxis: THREE.Vector3;
  spinTurns: number;
}

export function createEntryHopPlan(): EntryHopPlan {
  return {
    durationSec: ENTRY_HOP_MAX_SEC,
    origin: new THREE.Vector3(),
    target: new THREE.Vector3(),
    routed: false,
    peakY: 0,
    peakAt: 0.5,
    endSlope: 0,
    arcHeight: 1,
    swingZ: 0,
    swingEnd: 0.25,
    zStart: 0.5,
    xStart: 0,
    travelEnd: 1,
    spinAxis: new THREE.Vector3(1, 0, 0),
    spinTurns: 1,
  };
}

/** Share of the climb done at `u` of it: a brisk launch that eases into the top of the arc. */
function climb(u: number): number {
  return 0.35 * (1 - (1 - u) * (1 - u)) + 0.65 * smoothstep(u);
}

function smoothstep(u: number): number {
  const c = THREE.MathUtils.clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Inverse of smoothstep on [0, 1]. */
function smoothstepInverse(f: number): number {
  const c = THREE.MathUtils.clamp(f, 0, 1);
  return 0.5 - Math.sin(Math.asin(1 - 2 * c) / 3);
}

/** Height of a routed hop at fraction `s`. */
function routedY(plan: EntryHopPlan, s: number): number {
  const { origin, target, peakY, peakAt } = plan;
  if (s <= peakAt) return origin.y + (peakY - origin.y) * climb(s / peakAt);
  const t = (s - peakAt) / (1 - peakAt);
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * peakY + (-2 * t3 + 3 * t2) * target.y + (t3 - t2) * plan.endSlope;
}

/** First `s` in [lo, hi] at which the monotone `routedY` crosses `y` (rising or falling). */
function crossing(plan: EntryHopPlan, y: number, lo: number, hi: number, rising: boolean): number {
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) * 0.5;
    const above = routedY(plan, mid) >= y;
    if (above === rising) hi = mid;
    else lo = mid;
  }
  return (lo + hi) * 0.5;
}

/** Shortest swing out in front (fraction of the hop), for dice that start high, like a poured scoop. */
const MIN_SWING_END = 0.1;

/**
 * Solves one die's hop from `origin` to its entry pose `target`, arriving with the sim's entry
 * velocity `targetVel` (world units/s) so playback carries on without a jolt.
 */
export function planEntryHop(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  targetVel: THREE.Vector3,
  style: EntryHopStyle,
  durationSec: number,
  route: EntryHopRoute | undefined,
  out: EntryHopPlan
): EntryHopPlan {
  out.durationSec = durationSec;
  out.origin.copy(origin);
  out.target.copy(target);
  out.spinAxis.copy(style.spinAxis);
  out.spinTurns = style.spinTurns;
  out.peakAt = style.peakAt;
  out.routed = Boolean(route);

  if (!route) {
    out.arcHeight = 0.8 + origin.distanceTo(target) * 0.08 + style.lift * 0.45;
    return out;
  }

  const { mouth } = route;
  out.swingZ = Math.max(route.frontZ, origin.z) + style.swing;

  // Progress needed before the die may drop below the clearance: inside the mouth on both axes
  const mouthFrontZ = mouth.centerZ + mouth.halfZ;
  const needZ = THREE.MathUtils.clamp((out.swingZ - mouthFrontZ) / Math.max(1e-6, out.swingZ - target.z), 0, 1);
  const xGap = Math.abs(origin.x - mouth.centerX) - mouth.halfX;
  const needX = xGap > 0 ? THREE.MathUtils.clamp(xGap / Math.max(1e-6, Math.abs(target.x - origin.x)), 0, 1) : 0;
  const gZ = smoothstepInverse(needZ);
  const gX = smoothstepInverse(needX);

  const drop = Math.max(0, -targetVel.y) * durationSec * (1 - style.peakAt);
  let peakY = Math.max(route.clearY, origin.y, target.y) + style.lift;
  for (let attempt = 0; attempt < 16; attempt++) {
    out.peakY = peakY;
    // Hermite end tangent, capped so the descent stays monotone
    out.endSlope = -Math.min(drop, 3 * Math.max(0, peakY - target.y));

    // Out in front within about a quarter of the hop, and before the die climbs past the flare
    const sSwing = origin.y >= route.swingByY ? 0 : crossing(out, route.swingByY, 0, out.peakAt, true);
    out.swingEnd = THREE.MathUtils.clamp(sSwing, MIN_SWING_END, 0.24);
    // Sideways travel waits until the die is mostly out in front, clear of the apparatus's corners
    out.xStart = out.swingEnd * 0.6 + style.sideDelay;

    const sUp = origin.y >= route.clearY ? 0 : crossing(out, route.clearY, 0, out.peakAt, true);
    const sDown = target.y >= route.clearY ? 1 : crossing(out, route.clearY, out.peakAt, 1, false);
    const zStart = Math.max(sUp, out.swingEnd);
    let travelEnd = 0.97;
    if (gZ > 0) travelEnd = Math.min(travelEnd, zStart + (sDown - zStart) / gZ);
    if (gX > 0) travelEnd = Math.min(travelEnd, out.xStart + (sDown - out.xStart) / gX);
    out.zStart = zStart;
    out.travelEnd = travelEnd;
    if (travelEnd >= zStart + 0.18) return out;
    // Not enough time above the rim: arc higher
    peakY += 0.4;
  }
  return out;
}

const HOP_QUAT = new THREE.Quaternion();

/**
 * Pose of the hop `secondsToEntry` before the die enters the sim (it waits at its origin until
 * the hop starts). `outQuat` must hold the sim's start orientation; the hop's spin goes on top.
 */
export function entryHopPoseInto(
  plan: EntryHopPlan,
  secondsToEntry: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion
): void {
  const s = THREE.MathUtils.clamp(1 - secondsToEntry / plan.durationSec, 0, 1);
  const { origin, target } = plan;

  if (!plan.routed) {
    outPos.lerpVectors(origin, target, s);
    outPos.y += plan.arcHeight * 4 * s * (1 - s);
  } else {
    outPos.y = routedY(plan, s);
    outPos.x = origin.x + (target.x - origin.x) * smoothstep((s - plan.xStart) / (plan.travelEnd - plan.xStart));
    if (s <= plan.swingEnd) {
      const u = s / plan.swingEnd;
      outPos.z = origin.z + (plan.swingZ - origin.z) * (1 - (1 - u) * (1 - u));
    } else {
      outPos.z = plan.swingZ + (target.z - plan.swingZ) * smoothstep((s - plan.zStart) / (plan.travelEnd - plan.zStart));
    }
  }

  HOP_QUAT.setFromAxisAngle(plan.spinAxis, s * Math.PI * 2 * plan.spinTurns);
  outQuat.premultiply(HOP_QUAT);
}
