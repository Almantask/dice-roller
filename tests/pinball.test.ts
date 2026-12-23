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
  boardToWorldInto,
  launchSpeed,
  plungerPullAt,
  worldToBoardSH,
} from '../src/stages/pinball/layout';
import { elementSurfaceAt } from '../src/stages/pinball/pinballPhysics';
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
    // Each die leaves the arch at its own random point (archExitRange), so sample 24 single-die
    // shots across all 6 die shapes per power and measure only the initial pass through the arch
    // (before later bumper kicks back uphill).
    const shapes: readonly PhysicalDieKind[] = ['d20', 'd12', 'd10', 'd8', 'd6', 'd4'];
    const archStats = (power: number): { avgMinArchX: number; avgPeakS: number; bumperHits: number } => {
      let sumMinX = 0;
      let sumPeakS = 0;
      let bumperHits = 0;
      const samples = 24;
      for (let i = 0; i < samples; i++) {
        const batch = expectAllSettled(shotSpecs(1, { power, windUpSec: 0 }, [shapes[i % shapes.length]!]));
        const track = batch.tracks[0]!;
        let minX = Infinity;
        let peakS = -Infinity;
        let enteredArch = false;
        for (let f = 0; f < track.frameCount; f++) {
          const x = track.positions[f * 3]!;
          const y = track.positions[f * 3 + 1]!;
          const z = track.positions[f * 3 + 2]!;
          const { s } = worldToBoardSH(y, z);
          if (s > peakS) peakS = s;
          if (s > 13.5) {
            enteredArch = true;
            if (x < minX) minX = x;
          } else if (enteredArch && s < 12.0) {
            break;
          }
        }
        sumMinX += minX;
        sumPeakS += peakS;
        bumperHits += batch.impacts.filter((imp) => imp.surface === 'bumper').length;
      }
      return {
        avgMinArchX: sumMinX / samples,
        avgPeakS: sumPeakS / samples,
        bumperHits,
      };
    };

    const weak = archStats(launcher.minPower);
    const full = archStats(1.0);
    // Weak pull exits mostly on the right half of the arch; full power carries much further left
    expect(full.avgMinArchX).toBeLessThan(weak.avgMinArchX - 2.5);
    expect(full.avgMinArchX).toBeLessThan(-3.5);
    expect(full.avgPeakS).toBeGreaterThan(weak.avgPeakS + 0.3);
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

  it('kicks a die touching a pop bumper outward faster than it arrived, and fades out late in a roll', () => {
    const accel = stage.physics.accelerationAt!;
    const b = L.bumpers[0]!;
    // A die arriving slowly towards the right side of bumper 0
    const pos = boardToWorldInto(b.x + b.radius + 0.45, b.s, 0.5, new THREE.Vector3());
    const arrivingVel = new THREE.Vector3(-3, 0, 0);
    const out = new THREE.Vector3();
    expect(accel(pos, arrivingVel, 1.5, out)).toBe(true);
    // Outward kick along +x is strong enough to reverse and accelerate the die past its arrival speed
    const postVx = arrivingVel.x + out.x / 120;
    expect(postVx).toBeGreaterThan(10);
    expect(Math.abs(postVx)).toBeGreaterThan(Math.abs(arrivingVel.x));
    // Once kicks have faded out late in a roll, the bumper no longer kicks
    expect(accel(pos, arrivingVel, 15, out)).toBe(false);
  });

  it('sends equal shots down different paths instead of all round to the left wall', () => {
    for (const power of [0.55, 1]) {
      const entryX: number[] = [];
      for (let r = 0; r < 24; r++) {
        const track = simulateFairRollBatch(shotSpecs(1, { power, windUpSec: 0 }, ['d20']), [], stage.physics).tracks[0]!;
        let reachedArch = false;
        for (let f = 0; f < track.frameCount; f++) {
          const { s } = worldToBoardSH(track.positions[f * 3 + 1]!, track.positions[f * 3 + 2]!);
          if (s > 15) reachedArch = true;
          // Where it drops out of the arch towards the bumpers
          if (reachedArch && s < 13) {
            entryX.push(track.positions[f * 3]!);
            break;
          }
        }
      }
      expect(entryX.length).toBe(24);
      const mean = entryX.reduce((a, b) => a + b, 0) / entryX.length;
      const sd = Math.sqrt(entryX.reduce((a, x) => a + (x - mean) ** 2, 0) / entryX.length);
      // Every die used to come down within 0.1 of the same spot
      expect(sd).toBeGreaterThan(1);
    }
  }, 60_000);

  it('bounces dice off a bumper at varied angles and strengths, never back into it', () => {
    const accel = stage.physics.accelerationAt!;
    const b = L.bumpers[2]!;
    const pos = boardToWorldInto(b.x + b.radius + 0.45, b.s, 0.5, new THREE.Vector3());
    const vel = new THREE.Vector3(-3, 0, 0);
    const out = new THREE.Vector3();
    const dice = 60;
    for (let i = 0; i < dice; i++) stage.physics.entryKinematics(shotSpecs(1, launcher.defaultShot)[0]!, i, dice, 0);
    stage.physics.resetFieldState!(dice);
    const speeds: number[] = [];
    const angles: number[] = [];
    for (let i = 0; i < dice; i++) {
      expect(accel(pos, vel, 1.5, out, i)).toBe(true);
      const vx = vel.x + out.x / 120;
      const vs = worldToBoardSH(L.boardOriginY + out.y / 120, L.boardOriginZ + out.z / 120).s;
      expect(vx).toBeGreaterThan(0);
      speeds.push(Math.hypot(vx, vs));
      angles.push(Math.atan2(vs, vx));
    }
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.6);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(1);
  });

  it('classifies and preserves hits by element type (bumper, kicker, target, post)', () => {
    const b = L.bumpers[0]!;
    const bp = boardToWorldInto(b.x + b.radius + 0.4, b.s, 0.5, new THREE.Vector3());
    expect(elementSurfaceAt(bp.x, bp.y, bp.z)).toBe('bumper');

    const wedge = L.rails.find((r) => r.kind === 'wedge')!;
    const kp = boardToWorldInto((wedge.x1 + wedge.x2) * 0.5 + 0.35, (wedge.s1 + wedge.s2) * 0.5, 0.5, new THREE.Vector3());
    expect(elementSurfaceAt(kp.x, kp.y, kp.z)).toBe('kicker');

    const d = L.diamonds[0]!;
    const tp = boardToWorldInto(d.x + d.halfW + 0.3, d.s, 0.5, new THREE.Vector3());
    expect(elementSurfaceAt(tp.x, tp.y, tp.z)).toBe('target');

    const pin = L.pins[0]!;
    const pp = boardToWorldInto(pin.x + pin.radius + 0.35, pin.s, 0.5, new THREE.Vector3());
    expect(elementSurfaceAt(pp.x, pp.y, pp.z)).toBe('post');

    for (const surface of ['bumper', 'kicker', 'target', 'post'] as const) {
      expect(stage.physics.isPriorityImpact!(surface)).toBe(true);
    }
    expect(stage.physics.isPriorityImpact!('wood')).toBe(false);

    // A multiball roll records multiple distinct active element surface types
    const batch = expectAllSettled(shotSpecs(12, { power: 0.75, windUpSec: 0 }));
    const hitKinds = new Set(
      batch.impacts
        .map((imp) => imp.surface)
        .filter((s) => s === 'bumper' || s === 'kicker' || s === 'target' || s === 'post')
    );
    expect(hitKinds.size).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
