/**
 * The Pinbolas playfield's active parts and how they strike a die. Pure geometry in playfield
 * `(x, s)` coordinates, shared by the physics (the kicks and the surface of each recorded hit)
 * and the visuals (which part flashes for a hit).
 *
 * - Pop bumpers blast a die radially outward.
 * - Slingshot kickers (the faces of the side-wall wedges) fire it off perpendicular to the face.
 * - The diamond target knocks it back.
 * - Posts (brass pins, wedge apex posts, rollover fins) give a lively rebound.
 */
import { PINBALL_LAYOUT as L } from './layout';

export type PinballElementKind = 'bumper' | 'kicker' | 'target' | 'post';

export const PINBALL_ELEMENT_KINDS: readonly PinballElementKind[] = ['bumper', 'kicker', 'target', 'post'];

interface CircleShape {
  type: 'circle';
  x: number;
  s: number;
  r: number;
}
interface CapsuleShape {
  type: 'capsule';
  x1: number;
  s1: number;
  x2: number;
  s2: number;
  r: number;
}
interface PolygonShape {
  type: 'polygon';
  verts: readonly (readonly [number, number])[];
  r: number;
}

export interface PinballElementPart {
  kind: PinballElementKind;
  /** Index among the parts of its kind (bumper 0..4, kicker face 0..7, target 0, post 0..). */
  index: number;
  shape: CircleShape | CapsuleShape | PolygonShape;
  /** Speed (u/s) the part fires a die off with, along its outward normal in the playfield plane. */
  kickSpeed: number;
  /** A die arriving faster leaves at this fraction of its arrival speed instead (when that is more). */
  rebound: number;
  /** Hop (u/s) off the deck so the struck die tumbles instead of sliding like a puck. */
  hop: number;
  /** How unpredictable the part is: its kick turns up to this far (rad) off its normal direction… */
  scatterRad: number;
  /** …and its strength varies by up to this fraction either way. */
  scatterPower: number;
  /** Coarse `s` band for a quick reject. */
  minS: number;
  maxS: number;
}

/** A die's centre within this distance of a part's surface is touching it (largest die circumradius ≈ 0.73). */
export const KICK_SHELL = 0.76;
/** Hits are recorded a little further out: the die has already moved off a step after the kick. */
export const HIT_SHELL = 1.0;

/** Kicks are at full strength until this time into a roll, then fade out so every roll settles. */
export const KICK_FULL_UNTIL_SEC = 9;
export const KICK_FADE_END_SEC = 13;
/**
 * A die struck on a part's upper side is flung off sideways: its kick direction gets this much
 * sideways for each unit of uphill, and keeps only `1 - UPHILL_KICK_LOSS` of its uphill part. So
 * dice are flung across and down at full strength but only tossed a little back up, and still
 * drain like a ball on a real table.
 */
export const UPHILL_SIDEWAYS = 0.9;
export const UPHILL_KICK_LOSS = 0.55;

function isWallEnd(x: number): boolean {
  return Math.abs(x - L.leftWallX) < 0.05 || Math.abs(x - L.playfieldRightX) < 0.05;
}

function buildParts(): PinballElementPart[] {
  const parts: PinballElementPart[] = [];
  const counts: Record<PinballElementKind, number> = { bumper: 0, kicker: 0, target: 0, post: 0 };
  const push = (
    kind: PinballElementKind,
    shape: PinballElementPart['shape'],
    tuning: Pick<PinballElementPart, 'kickSpeed' | 'rebound' | 'hop' | 'scatterRad' | 'scatterPower'>
  ): void => {
    let minS: number;
    let maxS: number;
    if (shape.type === 'circle') {
      minS = shape.s - shape.r;
      maxS = shape.s + shape.r;
    } else if (shape.type === 'capsule') {
      minS = Math.min(shape.s1, shape.s2) - shape.r;
      maxS = Math.max(shape.s1, shape.s2) + shape.r;
    } else {
      minS = Math.min(...shape.verts.map((v) => v[1])) - shape.r;
      maxS = Math.max(...shape.verts.map((v) => v[1])) + shape.r;
    }
    parts.push({ kind, index: counts[kind]++, shape, ...tuning, minS: minS - HIT_SHELL, maxS: maxS + HIT_SHELL });
  };

  const BUMPER = { kickSpeed: 13.5, rebound: 0.85, hop: 3.6, scatterRad: 0.85, scatterPower: 0.42 };
  const KICKER = { kickSpeed: 12.0, rebound: 0.8, hop: 2.8, scatterRad: 0.5, scatterPower: 0.35 };
  const TARGET = { kickSpeed: 8.5, rebound: 0.75, hop: 2.2, scatterRad: 0.6, scatterPower: 0.35 };
  const POST = { kickSpeed: 6.5, rebound: 0.95, hop: 1.6, scatterRad: 0.5, scatterPower: 0.3 };

  for (const b of L.bumpers) push('bumper', { type: 'circle', x: b.x, s: b.s, r: b.radius }, BUMPER);

  // Posts first, so a die at a wedge apex (equally close to the apex post and both faces) hits the post
  for (const p of L.pins) push('post', { type: 'circle', x: p.x, s: p.s, r: p.radius }, POST);
  const apexKeys = new Set<string>();
  for (const r of L.rails) {
    if (r.kind === 'rollover') {
      push('post', { type: 'capsule', x1: r.x1, s1: r.s1, x2: r.x2, s2: r.s2, r: r.halfT }, POST);
      continue;
    }
    for (const [px, ps] of [
      [r.x1, r.s1],
      [r.x2, r.s2],
    ] as const) {
      const key = `${px},${ps}`;
      if (isWallEnd(px) || apexKeys.has(key)) continue;
      apexKeys.add(key);
      push('post', { type: 'circle', x: px, s: ps, r: r.halfT }, POST);
    }
  }

  for (const r of L.rails) {
    if (r.kind !== 'wedge') continue;
    push('kicker', { type: 'capsule', x1: r.x1, s1: r.s1, x2: r.x2, s2: r.s2, r: r.halfT }, KICKER);
  }

  for (const d of L.diamonds) {
    push(
      'target',
      {
        type: 'polygon',
        verts: [
          [d.x, d.s + d.halfS],
          [d.x + d.halfW, d.s],
          [d.x, d.s - d.halfS],
          [d.x - d.halfW, d.s],
        ],
        r: 0.14,
      },
      TARGET
    );
  }
  return parts;
}

export const PINBALL_ELEMENT_PARTS: readonly PinballElementPart[] = buildParts();

/** How many parts of each kind the playfield has. */
export function elementCount(kind: PinballElementKind): number {
  return PINBALL_ELEMENT_PARTS.filter((p) => p.kind === kind).length;
}

/** Result of {@link elementContactAt}: the part, its surface distance and outward normal `(nx, ns)`. */
export interface ElementContact {
  part: PinballElementPart;
  dist: number;
  nx: number;
  ns: number;
}

const contactOut: ElementContact = { part: PINBALL_ELEMENT_PARTS[0]!, dist: 0, nx: 0, ns: 0 };

/** Closest point on segment `(x1,s1)-(x2,s2)` to `(x,s)`, written into `seg`. */
const seg = { x: 0, s: 0 };
function closestOnSegment(x: number, s: number, x1: number, s1: number, x2: number, s2: number): void {
  const dx = x2 - x1;
  const ds = s2 - s1;
  const lenSq = dx * dx + ds * ds;
  const t = lenSq > 0 ? Math.min(1, Math.max(0, ((x - x1) * dx + (s - s1) * ds) / lenSq)) : 0;
  seg.x = x1 + dx * t;
  seg.s = s1 + ds * t;
}

/**
 * The part whose surface is closest to a die centred at playfield `(x, s)`, if any is within
 * `shell`; optionally only parts of `kind`. Returns a shared object (no allocation): copy what you keep.
 */
export function elementContactAt(
  x: number,
  s: number,
  shell: number,
  kind?: PinballElementKind
): ElementContact | null {
  let best = shell;
  let found = false;
  for (const part of PINBALL_ELEMENT_PARTS) {
    if (s < part.minS || s > part.maxS) continue;
    if (kind && part.kind !== kind) continue;
    const sh = part.shape;
    let cx: number;
    let cs: number;
    if (sh.type === 'circle') {
      cx = sh.x;
      cs = sh.s;
    } else if (sh.type === 'capsule') {
      closestOnSegment(x, s, sh.x1, sh.s1, sh.x2, sh.s2);
      cx = seg.x;
      cs = seg.s;
    } else {
      // Convex polygon: nearest point on its boundary (dice never get inside it)
      let bestSq = Infinity;
      cx = sh.verts[0]![0];
      cs = sh.verts[0]![1];
      for (let k = 0; k < sh.verts.length; k++) {
        const a = sh.verts[k]!;
        const b = sh.verts[(k + 1) % sh.verts.length]!;
        closestOnSegment(x, s, a[0], a[1], b[0], b[1]);
        const dSq = (x - seg.x) ** 2 + (s - seg.s) ** 2;
        if (dSq < bestSq) {
          bestSq = dSq;
          cx = seg.x;
          cs = seg.s;
        }
      }
    }
    const ox = x - cx;
    const os = s - cs;
    const centreDist = Math.hypot(ox, os);
    const dist = centreDist - sh.r;
    if (dist < best && centreDist > 1e-6) {
      best = dist;
      found = true;
      contactOut.part = part;
      contactOut.dist = dist;
      contactOut.nx = ox / centreDist;
      contactOut.ns = os / centreDist;
    }
  }
  return found ? contactOut : null;
}

/** Strength of every kick `tSec` into a roll: 1, fading to 0 late in a roll so dice always settle. */
export function kickFade(tSec: number): number {
  if (tSec <= KICK_FULL_UNTIL_SEC) return 1;
  if (tSec >= KICK_FADE_END_SEC) return 0;
  return 1 - (tSec - KICK_FULL_UNTIL_SEC) / (KICK_FADE_END_SEC - KICK_FULL_UNTIL_SEC);
}
