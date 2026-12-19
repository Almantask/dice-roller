import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { BaseShapeKind } from '../src/math/polyhedra';
import { simulateFairRollBatch } from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import { buildRoundedPolyhedronGeometry, getCoarseRaycastGeometry } from '../src/scene/diceMeshes';
import { getTraySlotWorldPosition, getTraySlotWorldPositionInto } from '../src/scene/tableAndTray';

const SHAPES: BaseShapeKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

describe('Performance & Graphics Modes Optimizations', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('builds indexed geometries for both visuals and performance modes with significant triangle reduction', () => {
    for (const shape of SHAPES) {
      const visGeom = buildRoundedPolyhedronGeometry(shape, 'visuals');
      const perfGeom = buildRoundedPolyhedronGeometry(shape, 'performance');
      const coarseGeom = getCoarseRaycastGeometry(shape);

      expect(visGeom.index).not.toBeNull();
      expect(perfGeom.index).not.toBeNull();
      expect(coarseGeom.index).not.toBeNull();

      const visTris = visGeom.index!.count / 3;
      const perfTris = perfGeom.index!.count / 3;
      const coarseTris = coarseGeom.index!.count / 3;

      // Performance mode's single chamfer step cuts geometry cost by > 5x compared to Best Visuals
      expect(perfTris).toBeLessThan(visTris * 0.2);
      // Coarse raycast proxy stays tiny (<= 36 triangles for d12 pentagons)
      expect(coarseTris).toBeLessThanOrEqual(36);

      // Indexed vertex count must be significantly smaller than unindexed triangle corners (count)
      expect(visGeom.getAttribute('position').count).toBeLessThan(visGeom.index!.count * 0.65);
      // (a single chamfer step shares fewer vertices, but the mesh is still far smaller overall)
      expect(perfGeom.getAttribute('position').count).toBeLessThan(perfGeom.index!.count * 0.9);
      expect(perfGeom.getAttribute('position').count).toBeLessThan(visGeom.getAttribute('position').count * 0.35);
    }
  });

  it('matches tray slot helper output with zero-allocation variant', () => {
    const scratch = new THREE.Vector3();
    for (const total of [1, 5, 12, 24]) {
      for (let slot = 0; slot < total; slot++) {
        const expected = getTraySlotWorldPosition(slot, total);
        const actual = getTraySlotWorldPositionInto(slot, total, scratch);
        expect(actual).toBe(scratch);
        expect(actual.distanceTo(expected)).toBeCloseTo(0, 6);
      }
    }
  });

  it('simulates a heavy 20-dice batch reliably without cocking or tunneling', () => {
    const specs = Array.from({ length: 20 }, (_, i) => ({
      id: `heavy-${i}`,
      kind: (['d20', 'd12', 'd10', 'd8', 'd6', 'd4'] as const)[i % 6]!,
      startPos: new THREE.Vector3(2.5 - Math.floor(i / 6) * 0.6, 1.85 + (i % 3) * 0.25, ((i % 6) - 2.5) * 0.8),
      startVisualQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 0.2, i * 0.5, i * 0.3)),
    }));

    const batch = simulateFairRollBatch(specs);
    expect(batch.tracks.length).toBe(20);
    for (const track of batch.tracks) {
      expect(track.finalPosition.y).toBeGreaterThan(0.05);
      expect(track.finalPosition.y).toBeLessThan(1.4);
      expect(track.totalAngularTravelRad).toBeGreaterThan(Math.PI);
    }
  }, 30_000);
});
