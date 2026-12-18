import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex } from '../src/math/polyhedra';
import { type DieThrowSpec, simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { MAX_PHYSICAL_DICE } from '../src/rules/dndEvaluator';
import { PINBALL_STAGE } from '../src/stages/pinball';
import {
  DIE0_REST_POS,
  MULTIBALL_STAGGER_SEC,
  PINBALL_LAYOUT as L,
  PLUNGER_KNOB_REST_POS,
  PLUNGER_REST_POS,
  launchSpeed,
  plungerPullAt,
  worldToBoardSH,
} from '../src/stages/pinball/layout';
import type { LaunchShot } from '../src/stages/stageTypes';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const stage = PINBALL_STAGE;
const launcher = stage.launcher!;

function shotSpecs(n: number, shot: LaunchShot, kinds: readonly PhysicalDieKind[] = KINDS): DieThrowSpec[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `pin-${i}`,
    kind: kinds[i % kinds.length]!,
    startPos: DIE0_REST_POS.clone(),
    startVisualQuat: new THREE.Quaternion(),
    launch: shot,
  }));
}

function expectAllSettled(specs: DieThrowSpec[]) {
  const batch = simulateFairRollBatch(specs, [], stage.physics);
  for (const track of batch.tracks) {
    const hull = evaluateTopReadingIndex(track.kind, track.finalHullQuat);
    expect(stage.physics.isValidRest(track.finalPosition, hull.alignmentDot)).toBe(true);
    expect(evaluateTopReadingIndex(track.kind, track.finalVisualQuat).topIndex).toBe(track.proof.faceIndex);
  }
  return batch;
}

describe('Pinball', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it.each([0.12, 0.55, 1])('pulls back, snaps to release and settles back to rest for power %s', (power) => {
    const shot: LaunchShot = { power, windUpSec: 0 };
    expect(plungerPullAt(0, shot)).toBeCloseTo(power * L.plungerMaxPull, 6);
    expect(plungerPullAt(launcher.releaseSec(shot), shot)).toBeCloseTo(0, 6);
    expect(plungerPullAt(launcher.shotDurationSec(shot) + 0.01, shot)).toBeCloseTo(0, 6);
    // Harder pull snaps faster and launches faster
    expect(launcher.releaseSec({ power: 1, windUpSec: 0 })).toBeLessThan(
      launcher.releaseSec({ power: 0.2, windUpSec: 0 })
    );
    expect(launchSpeed(1)).toBeGreaterThan(launchSpeed(0.55));
    expect(launchSpeed(0.55)).toBeGreaterThan(launchSpeed(0.12));
  });

  it('maps a pull back toward the viewer to plunger power and targets only the shooter side', () => {
    const start = new THREE.Vector3(L.laneCenterX, 1.5, 6.5);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(L.laneCenterX, 1.5, 5.0))).toBe(0);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(L.laneCenterX, 1.5, 8.8))).toBeCloseTo(0.5, 2);
    expect(launcher.powerFromDrag(start, new THREE.Vector3(L.laneCenterX, 1.5, 20.0))).toBe(1);

    // Grab ray hits the knob and shooter die, but never steals clicks over the flat landing tray
    const rayKnob = new THREE.Ray(new THREE.Vector3(L.laneCenterX, 12, PLUNGER_KNOB_REST_POS.z), new THREE.Vector3(0, -1, 0));
    const rayDie0 = new THREE.Ray(new THREE.Vector3(L.laneCenterX, 12, DIE0_REST_POS.z), new THREE.Vector3(0, -1, 0));
    const rayTray = new THREE.Ray(new THREE.Vector3(0, 12, 10.2), new THREE.Vector3(0, -1, 0));
    expect(launcher.isGrabHit!(rayKnob)).toBe(true);
    expect(launcher.isGrabHit!(rayDie0)).toBe(true);
    expect(launcher.isGrabHit!(rayTray)).toBe(false);

    // Only slot 0 rides the plunger; extra multiball dice stay on the feeder shelf
    expect(launcher.slotRidesLauncher!(0)).toBe(true);
    expect(launcher.slotRidesLauncher!(1)).toBe(false);

    // Drawn pose moves linearly backward along the 18° shooter lane
    const drawnPos = new THREE.Vector3();
    const drawnQuat = new THREE.Quaternion();
    launcher.drawnPoseInto(1, drawnPos, drawnQuat);
    expect(drawnPos.z).toBeGreaterThan(PLUNGER_REST_POS.z + 2.5);
    expect(drawnPos.y).toBeLessThan(PLUNGER_REST_POS.y - 0.8);
  });

  it('shoots dice UP the lane around the top arch and DOWN into the landing tray with staggered multiball', () => {
    const shot: LaunchShot = { power: 0.65, windUpSec: 0 };
    const batch = expectAllSettled(shotSpecs(6, shot));
    for (let i = 0; i < batch.tracks.length; i++) {
      const track = batch.tracks[i]!;
      expect(track.entryDelaySec).toBeCloseTo(launcher.releaseSec(shot) + i * MULTIBALL_STAGGER_SEC, 1);

      let peakS = -Infinity;
      let peakY = -Infinity;
      for (let f = 0; f < track.frameCount; f++) {
        const y = track.positions[f * 3 + 1]!;
        const z = track.positions[f * 3 + 2]!;
        const { s } = worldToBoardSH(y, z);
        if (s > peakS) peakS = s;
        if (y > peakY) peakY = y;
      }
      // Climbs up into the top arch (s > 14, y > 6) before coming back down to the y = 0 tray
      expect(peakS).toBeGreaterThan(14.0);
      expect(peakY).toBeGreaterThan(6.0);
      expect(track.finalPosition.y).toBeLessThan(1.35);
    }
  }, 60_000);

  it('drives full-power shots much further around the top arch to the left than weak shots', () => {
    const archStats = (power: number): { avgMinArchX: number; avgPeakS: number; bumperHits: number } => {
      const batch = expectAllSettled(shotSpecs(6, { power, windUpSec: 0 }, ['d20', 'd12', 'd10', 'd8', 'd6', 'd4']));
      let sumMinX = 0;
      let sumPeakS = 0;
      for (const track of batch.tracks) {
        let minX = Infinity;
        let peakS = -Infinity;
        for (let f = 0; f < track.frameCount; f++) {
          const x = track.positions[f * 3]!;
          const y = track.positions[f * 3 + 1]!;
          const z = track.positions[f * 3 + 2]!;
          const { s } = worldToBoardSH(y, z);
          if (s > peakS) peakS = s;
          if (s > 13.5 && x < minX) minX = x;
        }
        sumMinX += minX;
        sumPeakS += peakS;
      }
      const bumperHits = batch.impacts.filter((imp) => imp.surface === 'bumper').length;
      return {
        avgMinArchX: sumMinX / batch.tracks.length,
        avgPeakS: sumPeakS / batch.tracks.length,
        bumperHits,
      };
    };

    const weak = archStats(launcher.minPower);
    const full = archStats(1.0);
    // Weak pull barely crests the right bend of the arch; full power rockets all the way around to the left
    expect(full.avgMinArchX).toBeLessThan(weak.avgMinArchX - 2.5);
    expect(full.avgMinArchX).toBeLessThan(-3.5);
    expect(full.avgPeakS).toBeGreaterThan(weak.avgPeakS + 0.5);
    expect(full.bumperHits + weak.bumperHits).toBeGreaterThan(0);
  }, 60_000);

  it.each([
    ['the weakest draw', { power: launcher.minPower, windUpSec: 0 }],
    ['a Cast', launcher.defaultShot],
    ['a full draw', { power: 1, windUpSec: 0 }],
  ] as const)('settles all 6 die shapes and a full 30-die multiball from %s cleanly in the tray', (_name, shot) => {
    expectAllSettled(shotSpecs(MAX_PHYSICAL_DICE, shot));
  }, 90_000);

  it('has a complex flipperless obstacle body with generous clearances between all bumpers and pins', () => {
    // 5 amber pop bumpers, upper rollover fins, 4 side-wall deflector wedges, central diamond island, and lower pins
    expect(L.bumpers.length).toBeGreaterThanOrEqual(5);
    expect(L.diamonds.length).toBeGreaterThanOrEqual(1);
    expect(L.rails.some((r) => r.kind === 'rollover')).toBe(true);
    expect(L.rails.some((r) => r.kind === 'wedge')).toBe(true);
    expect(L.rails.every((r) => r.kind === 'rollover' || r.kind === 'wedge')).toBe(true);

    // Every pair of circular obstacles (bumpers & pins) keeps >= 2.0 units clear gap (> 1.32 max die diameter)
    const circles = [...L.bumpers, ...L.pins];
    for (let a = 0; a < circles.length; a++) {
      const ca = circles[a]!;
      expect(ca.x - ca.radius - L.leftWallX).toBeGreaterThanOrEqual(2.0);
      expect(L.playfieldRightX - (ca.x + ca.radius)).toBeGreaterThanOrEqual(2.0);
      for (let b = a + 1; b < circles.length; b++) {
        const cb = circles[b]!;
        const gap = Math.hypot(ca.x - cb.x, ca.s - cb.s) - ca.radius - cb.radius;
        expect(gap).toBeGreaterThanOrEqual(2.0);
      }
    }
  });

  it('settles a single die flicked inside the landing tray (no plunger shot)', () => {
    expectAllSettled([
      {
        id: 'pin-flick',
        kind: 'd20',
        startPos: new THREE.Vector3(-1, 1.7, 10.0),
        startVisualQuat: new THREE.Quaternion(),
        preferredVelocity: new THREE.Vector3(5, 0.5, -2),
      },
    ]);
  });
});
