import * as THREE from 'three';
import type { PhysicalDieKind } from '../types';

export type BaseShapeKind = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';

export interface PolyhedronFace {
  index: number;
  normal: THREE.Vector3;       // Outward unit normal
  center: THREE.Vector3;       // Centroid of this face's vertices
  vertexIndices: number[];     // Counter-clockwise indices into PolyhedronDef.vertices when viewed from outside
  tangentU: THREE.Vector3;     // In-plane unit "right" vector for upright numeral rendering
  tangentV: THREE.Vector3;     // In-plane unit "up" vector (towards primary/apex vertex) for numeral rendering
  inradius: number;            // Inscribed circle radius on the face (for sizing numerals cleanly)
}

export interface PolyhedronDef {
  shape: BaseShapeKind;
  sides: number;
  circumradius: number;
  vertices: THREE.Vector3[];
  hullFloat32: Float32Array;       // Packed [x,y,z,...] for Rapier convexHull
  faces: PolyhedronFace[];
  readingVectors: THREE.Vector3[]; // Unit vectors in local space: index k reads "up" when dot(worldQuat * readingVectors[k], +Y) is maximized
}

const PHI = (1 + Math.sqrt(5)) / 2;

export function getBaseShapeForKind(kind: PhysicalDieKind): BaseShapeKind {
  if (kind === 'd10' || kind === 'd10x' || kind === 'd10u') {
    return 'd10';
  }
  return kind;
}

/**
 * Sorts coplanar vertex indices counter-clockwise around outward `normal`
 * starting from the vertex furthest along a stable reference direction (apex/pole).
 */
function buildFace(
  index: number,
  normal: THREE.Vector3,
  vertices: THREE.Vector3[],
  memberIndices: number[],
  preferredUpHint?: THREE.Vector3
): PolyhedronFace {
  const n = normal.clone().normalize();
  const center = new THREE.Vector3();
  for (const idx of memberIndices) {
    center.add(vertices[idx]!);
  }
  center.multiplyScalar(1 / memberIndices.length);

  // Pick initial reference axis in plane to sort CCW
  const refA = new THREE.Vector3();
  if (Math.abs(n.y) < 0.9) {
    refA.set(0, 1, 0).addScaledVector(n, -n.y).normalize();
  } else {
    refA.set(0, 0, -1).addScaledVector(n, n.z).normalize();
  }
  const refB = new THREE.Vector3().crossVectors(n, refA).normalize();

  const sorted = [...memberIndices].sort((ia, ib) => {
    const da = vertices[ia]!.clone().sub(center);
    const db = vertices[ib]!.clone().sub(center);
    const angA = Math.atan2(da.dot(refB), da.dot(refA));
    const angB = Math.atan2(db.dot(refB), db.dot(refA));
    return angA - angB;
  });

  // Choose which vertex (or edge midpoint) defines "numeral UP" (tangentV)
  let tangentV = new THREE.Vector3();
  if (preferredUpHint) {
    const proj = preferredUpHint.clone().addScaledVector(n, -preferredUpHint.dot(n));
    if (proj.lengthSq() > 1e-6) {
      tangentV.copy(proj).normalize();
    }
  }
  if (tangentV.lengthSq() < 0.5) {
    // Point tangentV toward vertex 0 (or furthest vertex from center for kites)
    let bestIdx = sorted[0]!;
    let bestDist = -1;
    for (const idx of sorted) {
      const d = vertices[idx]!.distanceToSquared(center);
      if (d > bestDist + 1e-7) {
        bestDist = d;
        bestIdx = idx;
      }
    }
    // Rotate `sorted` so `bestIdx` is vertexIndices[0] while preserving CCW order
    const pos = sorted.indexOf(bestIdx);
    if (pos > 0) {
      sorted.push(...sorted.splice(0, pos));
    }
    tangentV.copy(vertices[sorted[0]!]!).sub(center).normalize();
  } else {
    // Also rotate `sorted` so vertexIndices[0] is the vertex most aligned with tangentV
    let bestPos = 0;
    let bestDot = -Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const dir = vertices[sorted[i]!]!.clone().sub(center).normalize();
      const d = dir.dot(tangentV);
      if (d > bestDot) {
        bestDot = d;
        bestPos = i;
      }
    }
    if (bestPos > 0) {
      sorted.push(...sorted.splice(0, bestPos));
    }
  }

  // Right-handed frame: tangentU x tangentV = normal => tangentU = tangentV x normal
  const tangentU = new THREE.Vector3().crossVectors(tangentV, n).normalize();
  tangentV.crossVectors(n, tangentU).normalize();

  // Compute inscribed circle radius (min distance from center to any polygon edge)
  let inradius = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const a = vertices[sorted[i]!]!.clone().sub(center);
    const b = vertices[sorted[(i + 1) % sorted.length]!]!.clone().sub(center);
    const edge = b.clone().sub(a);
    const edgeLen = edge.length();
    if (edgeLen > 1e-7) {
      const area2 = new THREE.Vector3().crossVectors(a, b).length();
      const dist = area2 / edgeLen;
      if (dist < inradius) {
        inradius = dist;
      }
    }
  }

  return {
    index,
    normal: n,
    center,
    vertexIndices: sorted,
    tangentU,
    tangentV,
    inradius,
  };
}

/**
 * Orders normals into opposite pairs [n_0, n_1, ..., n_{N/2-1}, -n_{N/2-1}, ..., -n_0]
 * so face `i` and face `N - 1 - i` are strictly opposite (standard D&D opposite sum = N + 1).
 */
function pairOppositeNormals(rawNormals: THREE.Vector3[]): THREE.Vector3[] {
  const used = new Array<boolean>(rawNormals.length).fill(false);
  const firstHalf: THREE.Vector3[] = [];
  const secondHalf: THREE.Vector3[] = [];

  for (let i = 0; i < rawNormals.length; i++) {
    if (used[i]) continue;
    const ni = rawNormals[i]!.clone().normalize();
    let oppIdx = -1;
    let minDot = 1;
    for (let j = i + 1; j < rawNormals.length; j++) {
      if (used[j]) continue;
      const d = ni.dot(rawNormals[j]!.clone().normalize());
      if (d < minDot) {
        minDot = d;
        oppIdx = j;
      }
    }
    if (oppIdx === -1 || minDot > -0.99) {
      throw new Error('Failed to pair opposite normals on centrosymmetric polyhedron.');
    }
    used[i] = true;
    used[oppIdx] = true;
    firstHalf.push(ni);
    secondHalf.unshift(rawNormals[oppIdx]!.clone().normalize());
  }

  return [...firstHalf, ...secondHalf];
}

function packHullVertices(vertices: THREE.Vector3[]): Float32Array {
  const arr = new Float32Array(vertices.length * 3);
  for (let i = 0; i < vertices.length; i++) {
    arr[i * 3] = vertices[i]!.x;
    arr[i * 3 + 1] = vertices[i]!.y;
    arr[i * 3 + 2] = vertices[i]!.z;
  }
  return arr;
}

function createD4(): PolyhedronDef {
  const R = 0.66;
  const raw = [
    new THREE.Vector3(1, 1, 1),
    new THREE.Vector3(1, -1, -1),
    new THREE.Vector3(-1, 1, -1),
    new THREE.Vector3(-1, -1, 1),
  ];
  const vertices = raw.map((v) => v.normalize().multiplyScalar(R));

  // Face k is opposite vertex k, so when face k rests on the table (-Y), apex vertex k points straight up (+Y)
  const faces: PolyhedronFace[] = [];
  const readingVectors: THREE.Vector3[] = [];
  for (let k = 0; k < 4; k++) {
    const apexDir = vertices[k]!.clone().normalize();
    readingVectors.push(apexDir);
    const normal = apexDir.clone().negate();
    const members = [0, 1, 2, 3].filter((idx) => idx !== k);
    faces.push(buildFace(k, normal, vertices, members));
  }

  return {
    shape: 'd4',
    sides: 4,
    circumradius: R,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors,
  };
}

function createD6(): PolyhedronDef {
  const a = 0.42;
  const vertices: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        vertices.push(new THREE.Vector3(sx * a, sy * a, sz * a));
      }
    }
  }
  const normals = pairOppositeNormals([
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, -1, 0),
  ]);

  const faces = normals.map((n, idx) => {
    const members: number[] = [];
    for (let v = 0; v < vertices.length; v++) {
      if (Math.abs(n.dot(vertices[v]!) - a) < 1e-5) {
        members.push(v);
      }
    }
    // Align cube numeral UP along an edge midpoint rather than a 45-degree corner!
    const upHint = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, -1);
    return buildFace(idx, n, vertices, members, upHint);
  });

  return {
    shape: 'd6',
    sides: 6,
    circumradius: Math.sqrt(3) * a,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors: faces.map((f) => f.normal.clone()),
  };
}

function createD8(): PolyhedronDef {
  const R = 0.62;
  const vertices = [
    new THREE.Vector3(R, 0, 0),
    new THREE.Vector3(-R, 0, 0),
    new THREE.Vector3(0, R, 0),
    new THREE.Vector3(0, -R, 0),
    new THREE.Vector3(0, 0, R),
    new THREE.Vector3(0, 0, -R),
  ];

  const rawNormals: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        rawNormals.push(new THREE.Vector3(sx, sy, sz).normalize());
      }
    }
  }
  const normals = pairOppositeNormals(rawNormals);
  const planeDist = R / Math.sqrt(3);

  const faces = normals.map((n, idx) => {
    const members: number[] = [];
    for (let v = 0; v < vertices.length; v++) {
      if (Math.abs(n.dot(vertices[v]!) - planeDist) < 1e-5) {
        members.push(v);
      }
    }
    return buildFace(idx, n, vertices, members);
  });

  return {
    shape: 'd8',
    sides: 8,
    circumradius: R,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors: faces.map((f) => f.normal.clone()),
  };
}

function createD10(): PolyhedronDef {
  // Exact coplanar pentagonal trapezohedron
  const alpha = (50 * Math.PI) / 180;
  const d = 0.41;
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const hPole = d / cosA;
  const tan18 = Math.tan(Math.PI / 10);
  const hRing = hPole * tan18 * tan18;
  const rRing = (2 * d) / (sinA * (1 + Math.cos(Math.PI / 5)));

  const vertices: THREE.Vector3[] = [
    new THREE.Vector3(0, 0, hPole),  // 0: North Pole
    new THREE.Vector3(0, 0, -hPole), // 1: South Pole
  ];

  // 5 even equatorial vertices (z = -hRing) and 5 odd equatorial vertices (z = +hRing)
  for (let m = 0; m < 5; m++) {
    const phiEven = (2 * Math.PI * m) / 5;
    vertices.push(new THREE.Vector3(rRing * Math.cos(phiEven), rRing * Math.sin(phiEven), -hRing));
    const phiOdd = phiEven + Math.PI / 5;
    vertices.push(new THREE.Vector3(rRing * Math.cos(phiOdd), rRing * Math.sin(phiOdd), hRing));
  }

  const rawNormals: THREE.Vector3[] = [];
  for (let m = 0; m < 5; m++) {
    const phi = (2 * Math.PI * m) / 5;
    rawNormals.push(new THREE.Vector3(sinA * Math.cos(phi), sinA * Math.sin(phi), cosA));
    const psi = phi + Math.PI / 5;
    rawNormals.push(new THREE.Vector3(sinA * Math.cos(psi), sinA * Math.sin(psi), -cosA));
  }
  const normals = pairOppositeNormals(rawNormals);

  const faces = normals.map((n, idx) => {
    const members: number[] = [];
    for (let v = 0; v < vertices.length; v++) {
      if (Math.abs(n.dot(vertices[v]!) - d) < 1e-5) {
        members.push(v);
      }
    }
    // Point numeral UP toward the pole vertex (0 for upper faces, 1 for lower faces)
    const poleVertex = n.z > 0 ? vertices[0]! : vertices[1]!;
    const fCenter = members.reduce((acc, vi) => acc.add(vertices[vi]!), new THREE.Vector3()).multiplyScalar(1 / members.length);
    const upHint = poleVertex.clone().sub(fCenter).normalize();
    return buildFace(idx, n, vertices, members, upHint);
  });

  const circumradius = Math.max(hPole, Math.hypot(rRing, hRing));

  return {
    shape: 'd10',
    sides: 10,
    circumradius,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors: faces.map((f) => f.normal.clone()),
  };
}

function createD12(): PolyhedronDef {
  const scale = 0.62 / Math.sqrt(3);
  const invPhi = 1 / PHI;
  const rawVerts: [number, number, number][] = [];

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        rawVerts.push([sx, sy, sz]);
      }
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      rawVerts.push([0, s1 * invPhi, s2 * PHI]);
      rawVerts.push([s1 * invPhi, s2 * PHI, 0]);
      rawVerts.push([s2 * PHI, 0, s1 * invPhi]);
    }
  }

  const vertices = rawVerts.map(([x, y, z]) => new THREE.Vector3(x * scale, y * scale, z * scale));

  const rawNormals: THREE.Vector3[] = [];
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      rawNormals.push(new THREE.Vector3(0, s1 * PHI, s2).normalize());
      rawNormals.push(new THREE.Vector3(s2, 0, s1 * PHI).normalize());
      rawNormals.push(new THREE.Vector3(s1 * PHI, s2, 0).normalize());
    }
  }
  const normals = pairOppositeNormals(rawNormals);
  const maxPlaneDot = (PHI * PHI * scale) / Math.hypot(1, PHI);

  const faces = normals.map((n, idx) => {
    const members: number[] = [];
    for (let v = 0; v < vertices.length; v++) {
      if (Math.abs(n.dot(vertices[v]!) - maxPlaneDot) < 1e-4) {
        members.push(v);
      }
    }
    return buildFace(idx, n, vertices, members);
  });

  return {
    shape: 'd12',
    sides: 12,
    circumradius: 0.62,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors: faces.map((f) => f.normal.clone()),
  };
}

function createD20(): PolyhedronDef {
  const R = 0.63;
  const normScale = R / Math.hypot(1, PHI);
  const rawVerts: [number, number, number][] = [];
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      rawVerts.push([0, s1 * PHI, s2]);
      rawVerts.push([s2, 0, s1 * PHI]);
      rawVerts.push([s1 * PHI, s2, 0]);
    }
  }
  const vertices = rawVerts.map(([x, y, z]) => new THREE.Vector3(x * normScale, y * normScale, z * normScale));

  const invPhi = 1 / PHI;
  const rawNormals: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        rawNormals.push(new THREE.Vector3(sx, sy, sz).normalize());
      }
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      rawNormals.push(new THREE.Vector3(0, s1 * invPhi, s2 * PHI).normalize());
      rawNormals.push(new THREE.Vector3(s1 * invPhi, s2 * PHI, 0).normalize());
      rawNormals.push(new THREE.Vector3(s2 * PHI, 0, s1 * invPhi).normalize());
    }
  }
  const normals = pairOppositeNormals(rawNormals);
  const maxPlaneDot = (PHI * PHI * normScale) / Math.sqrt(3);

  const faces = normals.map((n, idx) => {
    const members: number[] = [];
    for (let v = 0; v < vertices.length; v++) {
      if (Math.abs(n.dot(vertices[v]!) - maxPlaneDot) < 1e-4) {
        members.push(v);
      }
    }
    return buildFace(idx, n, vertices, members);
  });

  return {
    shape: 'd20',
    sides: 20,
    circumradius: R,
    vertices,
    hullFloat32: packHullVertices(vertices),
    faces,
    readingVectors: faces.map((f) => f.normal.clone()),
  };
}

const POLYHEDRA_CACHE: Record<BaseShapeKind, PolyhedronDef> = {
  d4: createD4(),
  d6: createD6(),
  d8: createD8(),
  d10: createD10(),
  d12: createD12(),
  d20: createD20(),
};

export function getPolyhedronDef(shapeOrKind: BaseShapeKind | PhysicalDieKind): PolyhedronDef {
  const shape = shapeOrKind === 'd10x' || shapeOrKind === 'd10u' ? 'd10' : shapeOrKind;
  return POLYHEDRA_CACHE[shape];
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const TEMP_VEC = new THREE.Vector3();

/**
 * Evaluates which reading index (0 .. sides-1) points most upward (+Y) under `worldQuat`,
 * along with its alignment cosine (`maxDot = 1.0` means dead-flat settle).
 */
export function evaluateTopReadingIndex(
  shapeOrKind: BaseShapeKind | PhysicalDieKind,
  worldQuat: THREE.Quaternion
): { topIndex: number; alignmentDot: number } {
  const def = getPolyhedronDef(shapeOrKind);
  let bestIndex = 0;
  let bestDot = -Infinity;
  for (let i = 0; i < def.readingVectors.length; i++) {
    TEMP_VEC.copy(def.readingVectors[i]!).applyQuaternion(worldQuat);
    const d = TEMP_VEC.dot(WORLD_UP);
    if (d > bestDot) {
      bestDot = d;
      bestIndex = i;
    }
  }
  return { topIndex: bestIndex, alignmentDot: bestDot };
}
