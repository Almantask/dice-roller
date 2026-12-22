import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ShakerSimulator } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { STAGES } from '../src/stages/registry';
import type { StagingShaker } from '../src/stages/stageTypes';
import type { PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const SHAKERS = STAGES.flatMap((s) => (s.staging.shaker ? [[s.id, s.staging.shaker] as const] : []));

/** Shakes `count` dice for 4 s; per die: how far it rose and fell, and its mean turning speed (rad/s). */
function shakeMotion(shaker: StagingShaker, count: number, amplitude: number) {
  const sim = new ShakerSimulator();
  sim.start(
    Array.from({ length: count }, (_, i) => ({
      id: `m-${i}`,
      kind: KINDS[i % KINDS.length]!,
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
    })),
    shaker
  );
  const dice = Array.from({ length: count }, () => ({ min: Infinity, max: -Infinity, turned: 0, last: new THREE.Quaternion() }));
  const local = new THREE.Vector3();
  const inv = new THREE.Quaternion();
  let escaped = 0;
  const dt = 1 / 60;
  const settle = 90; // ignore the pick-up toss
  const frames = 240;
  for (let f = 0; f < settle + frames; f++) {
    const x = Math.sin(f * dt * Math.PI * 2 * 3) * amplitude;
    const state = sim.step(dt, x, x * 0.3);
    inv.copy(state.trayWorldQuat).invert();
    dice.forEach((d, i) => {
      const pose = state.dicePoses.get(`m-${i}`)!;
      local.copy(pose.pos).sub(state.trayWorldPos).applyQuaternion(inv);
      if (local.y < 0 || local.y > 4 || Math.abs(local.x) > 4 || Math.abs(local.z) > 4) escaped += 1;
      if (f >= settle) {
        d.min = Math.min(d.min, local.y);
        d.max = Math.max(d.max, local.y);
        d.turned += d.last.angleTo(pose.quat);
      }
      d.last.copy(pose.quat);
    });
  }
  sim.dispose();
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return {
    escaped,
    rise: mean(dice.map((d) => d.max - d.min)),
    minRise: Math.min(...dice.map((d) => d.max - d.min)),
    spin: mean(dice.map((d) => d.turned / (frames * dt))),
  };
}

describe('dice visibly tumble while shaken', () => {
  beforeAll(async () => {
    await initRapier();
  });

  for (const [id, shaker] of SHAKERS) {
    for (const count of [1, 6, Math.min(30, shaker.maxDice ?? 30)]) {
      it(`${id}: ${count} dice leap and spin, and stay in the container`, () => {
        const m = shakeMotion(shaker, count, 0.5);
        if (process.env.SHAKE_LOG) process.stderr.write(`${id} ${count} ${JSON.stringify(m)}\n`);
        expect(m.escaped).toBe(0);
        // In a full container a die can stay wedged for a while: there the pile as a whole must leap
        if (count > 6) expect(m.rise).toBeGreaterThan(0.6);
        else expect(m.minRise).toBeGreaterThan(0.35);
        expect(m.spin).toBeGreaterThan(3);
      });
    }

    it(`${id}: dice lie still when the container is not shaken`, () => {
      const m = shakeMotion(shaker, 4, 0);
      expect(m.rise).toBeLessThan(0.3);
      expect(m.spin).toBeLessThan(0.5);
    });
  }
});
