import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ShakerSimulator } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { PADEKLAS_SHAKER } from '../src/stages/openTable/trayStaging';
import type { CollisionImpactEvent, PhysicalDieKind } from '../src/types';

const KINDS: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

/** Shakes the tray side to side for `seconds` and collects every impact reported. */
function shake(diceCount: number, seconds: number, amplitude: number): CollisionImpactEvent[] {
  const sim = new ShakerSimulator();
  sim.start(
    Array.from({ length: diceCount }, (_, i) => ({
      id: `s-${i}`,
      kind: KINDS[i % KINDS.length]!,
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
    })),
    PADEKLAS_SHAKER
  );
  const impacts: CollisionImpactEvent[] = [];
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    // ~3 Hz side-to-side shake, like a hand rattling the tray
    const x = Math.sin(t * Math.PI * 2 * 3) * amplitude;
    sim.step(dt, x, x * 0.3, (ev) => impacts.push({ ...ev, time: t }));
  }
  sim.dispose();
  return impacts;
}

describe('shaker contacts (haptics)', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('reports dice striking the tray walls while it is shaken side to side', () => {
    const impacts = shake(4, 2, 0.9);
    const walls = impacts.filter((ev) => ev.contact === 'wall');
    expect(walls.length).toBeGreaterThan(3);
  });

  it('tells wall hits apart from dice clicking together or landing on the floor', () => {
    const impacts = shake(10, 2, 0.9);
    const kinds = new Set(impacts.map((ev) => ev.contact));
    expect(kinds.has('wall')).toBe(true);
    expect(kinds.has('die') || kinds.has('floor')).toBe(true);
  });

  it('feels nothing when the tray is held still', () => {
    const impacts = shake(4, 3, 0);
    // Dice tumble for a moment right after pick-up, then go quiet
    const late = impacts.filter((ev) => ev.time > 1.5);
    expect(late.length).toBe(0);
  });
});
