import * as THREE from 'three';
import { type HandPose, POSE_GRIP, POSE_OPEN, POSE_REST } from './handsRig';

/**
 * Finger timing of the throw, on the roll's own clock (t = 0 when the dice leave the hands; the
 * first dice enter the sim at once and the rest follow within 0.2 s, while the hands swing up and
 * forward for 0.5 s). The fingers fling open from the knuckles out to the tips, index finger
 * first, so the dice spill out over and between them; once the hands are back down they relax
 * into the cupped rest pose.
 */
export const OPEN_START_SEC = 0.01;
/** Each finger starts this much after the one on its thumb side, each joint after the one before it. */
export const FINGER_STAGGER_SEC = 0.022;
export const JOINT_STAGGER_SEC = 0.032;
export const OPEN_SEC = 0.17;
/** The hands hold open until here, then relax back to rest by `RELAX_END_SEC`. */
export const RELAX_START_SEC = 0.52;
export const RELAX_END_SEC = 1.05;

const easeOut = (x: number) => {
  const c = THREE.MathUtils.clamp(x, 0, 1);
  return 1 - (1 - c) ** 3;
};
const smooth = (x: number) => THREE.MathUtils.smoothstep(x, 0, 1);

/** `out` = rest pose closed `grip` of the way towards the shaking grip (may exceed 1 for a squeeze). */
export function gripPoseInto(grip: number, out: HandPose): HandPose {
  for (let i = 0; i < 12; i++) out.flex[i] = POSE_REST.flex[i]! + (POSE_GRIP.flex[i]! - POSE_REST.flex[i]!) * grip;
  for (let i = 0; i < 4; i++) {
    out.spread[i] = POSE_REST.spread[i]! + (POSE_GRIP.spread[i]! - POSE_REST.spread[i]!) * grip;
    out.thumb[i] = POSE_REST.thumb[i]! + (POSE_GRIP.thumb[i]! - POSE_REST.thumb[i]!) * grip;
  }
  out.roll = POSE_REST.roll + (POSE_GRIP.roll - POSE_REST.roll) * grip;
  out.apart = POSE_REST.apart + (POSE_GRIP.apart - POSE_REST.apart) * grip;
  return out;
}

/** How far joint `j` (0 knuckle, 1 middle, 2 tip) of finger `f` (0 index … 3 little) is open at `t`. */
export function jointOpenAt(t: number, f: number, j: number): number {
  return easeOut((t - OPEN_START_SEC - f * FINGER_STAGGER_SEC - j * JOINT_STAGGER_SEC) / OPEN_SEC);
}

/** How far the hands have relaxed back to rest at `t` (0 still open, 1 at rest). */
export function relaxAt(t: number): number {
  return smooth((t - RELAX_START_SEC) / (RELAX_END_SEC - RELAX_START_SEC));
}

const mix3 = (a: number, open: number, rest: number, o: number, c: number) => {
  const v = a + (open - a) * o;
  return v + (rest - v) * c;
};

/** Hand pose `t` seconds into a throw that started from pose `start`. */
export function throwPoseInto(t: number, start: HandPose, out: HandPose): HandPose {
  const c = relaxAt(t);
  for (let f = 0; f < 4; f++) {
    for (let j = 0; j < 3; j++) {
      const i = f * 3 + j;
      out.flex[i] = mix3(start.flex[i]!, POSE_OPEN.flex[i]!, POSE_REST.flex[i]!, jointOpenAt(t, f, j), c);
    }
    out.spread[f] = mix3(start.spread[f]!, POSE_OPEN.spread[f]!, POSE_REST.spread[f]!, jointOpenAt(t, f, 0), c);
  }
  for (let k = 0; k < 4; k++) {
    // The thumb swings out with the index finger, its joints a beat apart
    const o = easeOut((t - OPEN_START_SEC - Math.max(0, k - 1) * JOINT_STAGGER_SEC) / (OPEN_SEC * 1.1));
    out.thumb[k] = mix3(start.thumb[k]!, POSE_OPEN.thumb[k]!, POSE_REST.thumb[k]!, o, c);
  }
  const oh = easeOut((t - OPEN_START_SEC) / (OPEN_SEC * 1.4));
  out.roll = mix3(start.roll, POSE_OPEN.roll, POSE_REST.roll, oh, c);
  out.apart = mix3(start.apart, POSE_OPEN.apart, POSE_REST.apart, oh, c);
  return out;
}
