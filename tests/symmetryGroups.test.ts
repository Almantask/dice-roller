import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { type BaseShapeKind, evaluateTopReadingIndex, getPolyhedronDef } from '../src/math/polyhedra';
import { findSymmetryRotation, getSymmetryGroup } from '../src/math/symmetryGroups';

describe('Polyhedral Geometry & Proper SO(3) Symmetry Groups', () => {
  const expectedGroupOrders: Record<BaseShapeKind, number> = {
    d4: 12,
    d6: 24,
    d8: 24,
    d10: 10,
    d12: 60,
    d20: 60,
  };

  it('constructs exact coplanar faces and opposite-sum pairings', () => {
    const shapes: BaseShapeKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
    for (const shape of shapes) {
      const def = getPolyhedronDef(shape);
      expect(def.faces.length).toBe(def.sides);
      expect(def.readingVectors.length).toBe(def.sides);

      // Verify coplanarity of every polygon face
      for (const face of def.faces) {
        const d0 = face.normal.dot(def.vertices[face.vertexIndices[0]!]!);
        expect(d0).toBeGreaterThan(0.1);
        for (const vIdx of face.vertexIndices) {
          const d = face.normal.dot(def.vertices[vIdx]!);
          expect(Math.abs(d - d0)).toBeLessThan(1e-5);
        }
      }

      // Verify opposite faces sum to N + 1 on d6, d8, d10, d12, d20
      if (shape !== 'd4') {
        for (let i = 0; i < def.sides / 2; i++) {
          const nA = def.faces[i]!.normal;
          const nB = def.faces[def.sides - 1 - i]!.normal;
          expect(nA.dot(nB)).toBeCloseTo(-1, 5);
        }
      }
    }
  });

  it('discovers exact group orders |G|, det(g)=+1, hull invariance, and transitive face mapping', () => {
    const shapes: BaseShapeKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

    for (const shape of shapes) {
      const def = getPolyhedronDef(shape);
      const group = getSymmetryGroup(shape);
      expect(group.length).toBe(expectedGroupOrders[shape]);

      for (const el of group) {
        expect(el.matrix.determinant()).toBeCloseTo(1, 5);
      }

      // Test transitive mapping: for EVERY settled hull facet `dst` and EVERY desired outcome `src`,
      // applying Q_vis = Q_hull * g places readingVector[src] straight UP (+Y)!
      const worldUp = new THREE.Vector3(0, 1, 0);
      for (let dst = 0; dst < def.sides; dst++) {
        // Construct an arbitrary hull orientation where hull facet `dst` points straight UP (+Y)
        const qHull = new THREE.Quaternion().setFromUnitVectors(def.readingVectors[dst]!, worldUp);
        const yaw = new THREE.Quaternion().setFromAxisAngle(worldUp, 0.73);
        qHull.premultiply(yaw);

        const hullCheck = evaluateTopReadingIndex(shape, qHull);
        expect(hullCheck.topIndex).toBe(dst);
        expect(hullCheck.alignmentDot).toBeCloseTo(1, 5);

        for (let src = 0; src < def.sides; src++) {
          const g = findSymmetryRotation(shape, src, dst);
          const qVis = qHull.clone().multiply(g);
          const visCheck = evaluateTopReadingIndex(shape, qVis);
          expect(visCheck.topIndex).toBe(src);
          expect(visCheck.alignmentDot).toBeCloseTo(1, 5);
        }
      }
    }
  });
});
