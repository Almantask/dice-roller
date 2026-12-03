import * as THREE from 'three';
import { type BaseShapeKind, type PolyhedronDef, getBaseShapeForKind, getPolyhedronDef } from './polyhedra';
import type { PhysicalDieKind } from '../types';

export interface SymmetryElement {
  index: number;
  quat: THREE.Quaternion;
  matrix: THREE.Matrix4;
  readingPermutation: number[]; // readingPermutation[src] = dst index where quat * r_src == r_dst
}

function isVertexSetInvariant(def: PolyhedronDef, mat: THREE.Matrix4, epsSq = 1e-8): boolean {
  const transformed = new THREE.Vector3();
  for (const v of def.vertices) {
    transformed.copy(v).applyMatrix4(mat);
    let found = false;
    for (const target of def.vertices) {
      if (transformed.distanceToSquared(target) < epsSq) {
        found = true;
        break;
      }
    }
    if (!found) {
      return false;
    }
  }
  return true;
}

function buildOrthonormalBasis(normal: THREE.Vector3, inPlaneDir: THREE.Vector3): THREE.Matrix4 {
  const z = normal.clone().normalize();
  const x = inPlaneDir.clone().addScaledVector(z, -inPlaneDir.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  return new THREE.Matrix4().makeBasis(x, y, z);
}

/**
 * Discovers and verifies the complete finite group G subset SO(3) of proper rotations (det = +1)
 * that leave the polyhedron's convex hull invariant.
 */
function computeSymmetryGroup(shape: BaseShapeKind): SymmetryElement[] {
  const def = getPolyhedronDef(shape);
  const f0 = def.faces[0]!;
  const dir0 = def.vertices[f0.vertexIndices[0]!]!.clone().sub(f0.center).normalize();
  const basis0Inv = buildOrthonormalBasis(f0.normal, dir0).transpose();

  const elements: SymmetryElement[] = [];

  for (const fk of def.faces) {
    for (const vIdx of fk.vertexIndices) {
      const dirK = def.vertices[vIdx]!.clone().sub(fk.center).normalize();
      const basisK = buildOrthonormalBasis(fk.normal, dirK);
      const candidate = new THREE.Matrix4().multiplyMatrices(basisK, basis0Inv);

      // Verify det == +1 (proper rotation in SO(3))
      if (Math.abs(candidate.determinant() - 1) > 1e-5) {
        continue;
      }
      if (!isVertexSetInvariant(def, candidate)) {
        continue;
      }

      const quat = new THREE.Quaternion().setFromRotationMatrix(candidate).normalize();

      // Deduplicate up to q ~ -q equivalence in SO(3)
      const duplicate = elements.some((existing) => Math.abs(existing.quat.dot(quat)) > 0.9999);
      if (duplicate) {
        continue;
      }

      // Build exact reading vector permutation table
      const perm: number[] = [];
      const temp = new THREE.Vector3();
      for (let src = 0; src < def.readingVectors.length; src++) {
        temp.copy(def.readingVectors[src]!).applyQuaternion(quat);
        let dstBest = -1;
        let maxDot = -Infinity;
        for (let dst = 0; dst < def.readingVectors.length; dst++) {
          const d = temp.dot(def.readingVectors[dst]!);
          if (d > maxDot) {
            maxDot = d;
            dstBest = dst;
          }
        }
        if (maxDot < 0.999) {
          throw new Error(`Symmetry element failed to permute reading vectors cleanly on ${shape}`);
        }
        perm.push(dstBest);
      }

      elements.push({
        index: elements.length,
        quat,
        matrix: candidate,
        readingPermutation: perm,
      });
    }
  }

  return elements;
}

const SYMMETRY_CACHE: Record<BaseShapeKind, SymmetryElement[]> = {
  d4: computeSymmetryGroup('d4'),
  d6: computeSymmetryGroup('d6'),
  d8: computeSymmetryGroup('d8'),
  d10: computeSymmetryGroup('d10'),
  d12: computeSymmetryGroup('d12'),
  d20: computeSymmetryGroup('d20'),
};

export function getSymmetryGroup(shapeOrKind: BaseShapeKind | PhysicalDieKind): SymmetryElement[] {
  const shape = typeof shapeOrKind === 'string' && (shapeOrKind === 'd10x' || shapeOrKind === 'd10u')
    ? 'd10'
    : (shapeOrKind as BaseShapeKind);
  return SYMMETRY_CACHE[shape];
}

/**
 * Finds the proper hull-preserving rotation g in G subset SO(3) that maps
 * canonical reading vector `desiredFaceIndex` onto `settledHullFacetIndex`,
 * choosing the group element closest in angular distance to `referenceOffsetQuat`
 * so airborne visual blending is minimal and smooth.
 */
export function findSymmetryRotation(
  kind: PhysicalDieKind | BaseShapeKind,
  desiredFaceIndex: number,
  settledHullFacetIndex: number,
  referenceOffsetQuat?: THREE.Quaternion,
  tieBreakIndex = 0
): THREE.Quaternion {
  const shape = kind === 'd10x' || kind === 'd10u' ? 'd10' : getBaseShapeForKind(kind as PhysicalDieKind);
  const group = SYMMETRY_CACHE[shape];
  const matches = group.filter((el) => el.readingPermutation[desiredFaceIndex] === settledHullFacetIndex);

  if (matches.length === 0) {
    throw new Error(
      `No symmetry rotation in ${shape} maps face ${desiredFaceIndex} -> hull facet ${settledHullFacetIndex}`
    );
  }

  if (!referenceOffsetQuat) {
    return matches[tieBreakIndex % matches.length]!.quat.clone();
  }

  let bestQuat = matches[0]!.quat;
  let bestAbsDot = Math.abs(bestQuat.dot(referenceOffsetQuat));
  for (let i = 1; i < matches.length; i++) {
    const q = matches[i]!.quat;
    const absDot = Math.abs(q.dot(referenceOffsetQuat));
    if (absDot > bestAbsDot) {
      bestAbsDot = absDot;
      bestQuat = q;
    }
  }

  // Ensure shortest-path quaternion hemisphere relative to referenceOffsetQuat for slerp
  const result = bestQuat.clone();
  if (result.dot(referenceOffsetQuat) < 0) {
    result.set(-result.x, -result.y, -result.z, -result.w);
  }
  return result;
}
