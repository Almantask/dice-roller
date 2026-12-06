import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DICE_TOWER_STAGE } from '../src/stages/diceTower';
import { TOWER_LAYOUT as L } from '../src/stages/diceTower/layout';
import { shelfSlotPositionInto } from '../src/stages/diceTower/shelfStaging';
import {
  ENTRY_HOP_MAX_SEC,
  createEntryHopPlan,
  drawEntryHopStyle,
  entryHopPoseInto,
  planEntryHop,
} from '../src/stages/entryHop';

/** Largest die circumradius (d20 / d10 family). */
const DIE_R = 0.68;

interface Box {
  min: THREE.Vector3;
  max: THREE.Vector3;
}
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({
  min: new THREE.Vector3(x0, y0, z0),
  max: new THREE.Vector3(x1, y1, z1),
});

const outerW = L.shaftHalfW + L.wallT + 0.06; // iron bands included
// Shaft walls below the hopper (the shaft is closed: a die never belongs inside it during the hop)
const SHAFT = box(-outerW, 0, L.shaftZBack - L.wallT - 0.06, outerW, L.shaftTopY - 0.2, L.shaftZFront + L.wallT + 0.06);
// The flared hopper and its rim: solid unless the die is inside the mouth
const rimHalfW = L.shaftHalfW + L.wallT + L.hopperFlare + 0.1;
const rimHalfD = L.shaftHalfD + L.wallT + L.hopperFlare + 0.1;
const HOPPER = box(-rimHalfW, L.shaftTopY - 0.2, L.shaftCenterZ - rimHalfD, rimHalfW, L.hopperTopY + 0.17, L.shaftCenterZ + rimHalfD);
const MOUTH_HALF_X = L.shaftHalfW + L.hopperFlare;
const MOUTH_HALF_Z = L.shaftHalfD + L.hopperFlare;
// The kaušas hanging on its bracket
const SCOOP = box(
  L.scoopRestX - L.scoopHalfW - 0.22,
  L.scoopRestY - 0.4,
  L.scoopRestZ - L.scoopHalfD - 0.22,
  L.scoopRestX + L.scoopHalfW + 0.22,
  L.scoopRestY + 1.9,
  L.scoopRestZ + L.scoopHalfD + 0.22
);

const tmp = new THREE.Vector3();
function distToBox(p: THREE.Vector3, b: Box): number {
  tmp.copy(p).clamp(b.min, b.max);
  return tmp.distanceTo(p);
}

/** Seeded so a failure reproduces. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('Entry hop into the dice tower', () => {
  const route = DICE_TOWER_STAGE.entryHop!;
  const origins: { pos: THREE.Vector3; inScoop: boolean }[] = [];
  for (let i = 0; i < 30; i++) origins.push({ pos: shelfSlotPositionInto(i, 30, new THREE.Vector3()), inScoop: false });
  // Dice poured from the scoop start inside it
  for (const dx of [-0.72, 0, 0.72]) {
    for (const dy of [0.55, 1.17]) {
      origins.push({ pos: new THREE.Vector3(L.scoopRestX + dx, L.scoopRestY + dy, L.scoopRestZ + 0.45), inScoop: true });
    }
  }
  const entryHalfX = L.shaftHalfW - 0.75;
  const targets: THREE.Vector3[] = [];
  for (const x of [-entryHalfX, 0, entryHalfX]) {
    for (const z of [L.shaftZBack + 0.7, L.shaftZFront - 0.7]) {
      for (const y of [L.hopperTopY - 0.2, L.hopperTopY + 1.0]) targets.push(new THREE.Vector3(x, y, z));
    }
  }

  it('keeps every die clear of the tower, its hopper rim and the scoop', () => {
    const rand = seededRandom(7);
    const style = drawEntryHopStyle();
    const plan = createEntryHopPlan();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    for (const origin of origins) {
      // The innermost shelf slots sit a hair closer than a d20's radius to the iron bands already
      const shaftClear = Math.min(DIE_R, distToBox(origin.pos, SHAFT)) - 0.02;
      for (const target of targets) {
        for (let k = 0; k < 6; k++) {
          drawEntryHopStyle(style, rand);
          const vel = new THREE.Vector3(0, -3.4 - 2.6 * rand(), 0);
          planEntryHop(origin.pos, target, vel, style, style.durationSec, route, plan);
          for (let i = 0; i <= 200; i++) {
            entryHopPoseInto(plan, plan.durationSec * (1 - i / 200), pos, quat);
            const where = `origin ${origin.pos.toArray()} target ${target.toArray()} step ${i} at ${pos.toArray()}`;
            expect(distToBox(pos, SHAFT), `shaft: ${where}`).toBeGreaterThan(shaftClear);
            const inMouth =
              Math.abs(pos.x) < MOUTH_HALF_X - DIE_R * 0.9 && Math.abs(pos.z - L.shaftCenterZ) < MOUTH_HALF_Z - DIE_R * 0.9;
            if (!inMouth) expect(distToBox(pos, HOPPER), `hopper: ${where}`).toBeGreaterThan(DIE_R);
            if (!origin.inScoop) expect(distToBox(pos, SCOOP), `scoop: ${where}`).toBeGreaterThan(DIE_R * 0.9);
          }
        }
      }
    }
  }, 60_000);

  it('starts at the origin and ends exactly in the sim entry pose', () => {
    const style = drawEntryHopStyle(undefined, seededRandom(3));
    const plan = createEntryHopPlan();
    const origin = origins[0]!.pos;
    const target = targets[0]!;
    planEntryHop(origin, target, new THREE.Vector3(0, -5, 0), style, ENTRY_HOP_MAX_SEC, route, plan);
    const pos = new THREE.Vector3();
    const start = new THREE.Quaternion(0.2, 0.3, 0.1, 0.9).normalize();
    const quat = start.clone();
    entryHopPoseInto(plan, ENTRY_HOP_MAX_SEC, pos, quat);
    expect(pos.distanceTo(origin)).toBeLessThan(1e-6);
    quat.copy(start);
    entryHopPoseInto(plan, 0, pos, quat);
    expect(pos.distanceTo(target)).toBeLessThan(1e-6);
    expect(Math.abs(quat.dot(start))).toBeCloseTo(1, 6);
  });

  it('gives each die its own speed, height and spin', () => {
    const rand = seededRandom(11);
    const styles = Array.from({ length: 12 }, () => drawEntryHopStyle(undefined, rand));
    const distinct = (f: (s: (typeof styles)[number]) => number) => new Set(styles.map((s) => f(s).toFixed(3))).size;
    expect(distinct((s) => s.durationSec)).toBeGreaterThan(8);
    expect(distinct((s) => s.lift)).toBeGreaterThan(8);
    expect(distinct((s) => s.spinAxis.x)).toBeGreaterThan(8);
    for (const s of styles) expect(s.durationSec).toBeLessThanOrEqual(ENTRY_HOP_MAX_SEC);
  });
});
