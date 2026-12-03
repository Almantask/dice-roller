import * as THREE from 'three';
import { type BaseShapeKind, getBaseShapeForKind, getPolyhedronDef } from '../math/polyhedra';
import type { DiceMaterialSkin, PhysicalDieKind } from '../types';
import {
  ATLAS_COLS,
  ATLAS_TOTAL_ROWS,
  getContactShadowTexture,
  getDiePbrTextures,
} from './proceduralTextures';

const GEOMETRY_CACHE = new Map<BaseShapeKind, THREE.BufferGeometry>();

/**
 * Builds a watertight, C1-smooth Minkowski sphere-swept rounded-fillet polyhedron geometry:
 * - Flat numbered faces sit on the EXACT Rapier collider support planes (zero floating/sinking)
 * - 5-segment cylindrical fillets smoothly round every edge
 * - 5x5 spherical dome patches smoothly round every corner
 * - Row 4 (bottom strip of the 5x5 PBR atlas) provides high-DPI edge wear & grain on all fillets/corners
 */
function buildRoundedPolyhedronGeometry(shape: BaseShapeKind): THREE.BufferGeometry {
  const cached = GEOMETRY_CACHE.get(shape);
  if (cached) return cached;

  const def = getPolyhedronDef(shape);
  const bevelFraction = shape === 'd4' ? 0.105 : shape === 'd6' ? 0.115 : 0.108;
  const FILLET_STEPS = 5;

  // All isohedral solids share a constant face support distance d0 = n_f . P_v
  const f0 = def.faces[0]!;
  const d0 = f0.normal.dot(def.vertices[f0.vertexIndices[0]!]!);
  const coreScale = 1 - bevelFraction;
  const filletRadius = bevelFraction * d0;

  const coreVertices = def.vertices.map((v) => v.clone().multiplyScalar(coreScale));

  // Precompute inset face corners Q[f][li] = coreVertices[vIdx] + filletRadius * face.normal
  const faceInsetVerts: THREE.Vector3[][] = [];
  for (let f = 0; f < def.faces.length; f++) {
    const face = def.faces[f]!;
    const row = face.vertexIndices.map((vIdx) =>
      coreVertices[vIdx]!.clone().addScaledVector(face.normal, filletRadius)
    );
    faceInsetVerts.push(row);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    na: THREE.Vector3,
    nb: THREE.Vector3,
    nc: THREE.Vector3,
    uva: [number, number],
    uvb: [number, number],
    uvc: [number, number]
  ) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
    uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
  };

  // 1. Flat numbered polygon islands mapped into Rows 0..3 of the 5x5 PBR atlas
  for (let f = 0; f < def.faces.length; f++) {
    const face = def.faces[f]!;
    const insetRow = faceInsetVerts[f]!;
    const col = f % ATLAS_COLS;
    const rowFromTop = Math.floor(f / ATLAS_COLS); // 0..3

    const cellUCenter = (col + 0.5) / ATLAS_COLS;
    const cellVCenter = 1 - (rowFromTop + 0.5) / ATLAS_TOTAL_ROWS;

    let maxProj = 0;
    for (const q of insetRow) {
      const rel = q.clone().sub(face.center);
      const r = Math.hypot(rel.dot(face.tangentU), rel.dot(face.tangentV));
      if (r > maxProj) maxProj = r;
    }
    const uvRadiusFactor = shape === 'd4' ? 0.44 : shape === 'd6' ? 0.43 : 0.42;

    const faceUVs: [number, number][] = insetRow.map((q) => {
      const rel = q.clone().sub(face.center);
      const du = (rel.dot(face.tangentU) / (maxProj || 1)) * (uvRadiusFactor / ATLAS_COLS);
      const dv = (rel.dot(face.tangentV) / (maxProj || 1)) * (uvRadiusFactor / ATLAS_TOTAL_ROWS);
      return [cellUCenter + du, cellVCenter + dv];
    });

    for (let i = 1; i < insetRow.length - 1; i++) {
      pushTri(
        insetRow[0]!,
        insetRow[i]!,
        insetRow[i + 1]!,
        face.normal,
        face.normal,
        face.normal,
        faceUVs[0]!,
        faceUVs[i]!,
        faceUVs[i + 1]!
      );
    }
  }

  // Row 4 (bottom fifth of atlas: v in [0.025, 0.175]) is the seamless Bevel & Corner Trim Strip
  const bevelVMin = 0.03;
  const bevelVMax = 0.17;

  // 2. Smooth 5-segment cylindrical edge fillets
  const processedEdges = new Set<string>();
  let edgeCounter = 0;
  for (let fA = 0; fA < def.faces.length; fA++) {
    const faceA = def.faces[fA]!;
    const vertsA = faceA.vertexIndices;
    for (let i = 0; i < vertsA.length; i++) {
      const u = vertsA[i]!;
      const v = vertsA[(i + 1) % vertsA.length]!;
      const edgeKey = u < v ? `${u}-${v}` : `${v}-${u}`;
      if (processedEdges.has(edgeKey)) continue;

      let fB = -1;
      for (let cand = 0; cand < def.faces.length; cand++) {
        if (cand === fA) continue;
        const cv = def.faces[cand]!.vertexIndices;
        for (let j = 0; j < cv.length; j++) {
          if (cv[j] === v && cv[(j + 1) % cv.length] === u) {
            fB = cand;
            break;
          }
        }
        if (fB !== -1) break;
      }

      if (fB !== -1) {
        processedEdges.add(edgeKey);
        const faceB = def.faces[fB]!;
        const coreU = coreVertices[u]!;
        const coreV = coreVertices[v]!;

        const uSpanStart = 0.06 + ((edgeCounter * 0.19) % 0.65);
        const uSpanEnd = uSpanStart + 0.22;
        edgeCounter += 1;

        const arcNormals: THREE.Vector3[] = [];
        for (let k = 0; k <= FILLET_STEPS; k++) {
          const t = k / FILLET_STEPS;
          const n = faceA.normal
            .clone()
            .multiplyScalar(1 - t)
            .addScaledVector(faceB.normal, t)
            .normalize();
          arcNormals.push(n);
        }

        for (let k = 0; k < FILLET_STEPS; k++) {
          const n0 = arcNormals[k]!;
          const n1 = arcNormals[k + 1]!;
          const u0 = coreU.clone().addScaledVector(n0, filletRadius);
          const u1 = coreU.clone().addScaledVector(n1, filletRadius);
          const v0 = coreV.clone().addScaledVector(n0, filletRadius);
          const v1 = coreV.clone().addScaledVector(n1, filletRadius);

          const vTex0 = THREE.MathUtils.lerp(bevelVMin, bevelVMax, k / FILLET_STEPS);
          const vTex1 = THREE.MathUtils.lerp(bevelVMin, bevelVMax, (k + 1) / FILLET_STEPS);

          const uvU0: [number, number] = [uSpanStart, vTex0];
          const uvU1: [number, number] = [uSpanStart, vTex1];
          const uvV1: [number, number] = [uSpanEnd, vTex1];
          const uvV0: [number, number] = [uSpanEnd, vTex0];

          // Outward CCW winding verified: (u0, u1, v1) and (u0, v1, v0)
          pushTri(u0, u1, v1, n0, n1, n1, uvU0, uvU1, uvV1);
          pushTri(u0, v1, v0, n0, n1, n0, uvU0, uvV1, uvV0);
        }
      }
    }
  }

  // 3. Smooth 5x5 spherical dome corner patches at every hull vertex
  for (let vIdx = 0; vIdx < def.vertices.length; vIdx++) {
    const coreV = coreVertices[vIdx]!;
    const incidentNormals: THREE.Vector3[] = [];
    for (let f = 0; f < def.faces.length; f++) {
      if (def.faces[f]!.vertexIndices.includes(vIdx)) {
        incidentNormals.push(def.faces[f]!.normal);
      }
    }

    const apexNormal = new THREE.Vector3();
    for (const n of incidentNormals) apexNormal.add(n);
    apexNormal.normalize();

    // Tangent basis orthogonal to apexNormal: refX x refY == +apexNormal
    const refX =
      Math.abs(apexNormal.y) < 0.9
        ? new THREE.Vector3(0, 1, 0).cross(apexNormal).normalize()
        : new THREE.Vector3(1, 0, 0).cross(apexNormal).normalize();
    const refY = new THREE.Vector3().crossVectors(apexNormal, refX).normalize();

    const sortedNormals = [...incidentNormals].sort((na, nb) => {
      return Math.atan2(na.dot(refY), na.dot(refX)) - Math.atan2(nb.dot(refY), nb.dot(refX));
    });

    const uCenter = 0.12 + ((vIdx * 0.13) % 0.75);
    const vCenter = (bevelVMin + bevelVMax) * 0.5;

    for (let s = 0; s < sortedNormals.length; s++) {
      const nA = sortedNormals[s]!;
      const nB = sortedNormals[(s + 1) % sortedNormals.length]!;

      // Build triangular barycentric grid[i][j] for i >= 0, j >= 0, i + j <= FILLET_STEPS
      const gridPos: THREE.Vector3[][] = [];
      const gridNorm: THREE.Vector3[][] = [];
      const gridUV: [number, number][][] = [];

      for (let i = 0; i <= FILLET_STEPS; i++) {
        const rowP: THREE.Vector3[] = [];
        const rowN: THREE.Vector3[] = [];
        const rowUV: [number, number][] = [];
        for (let j = 0; j <= FILLET_STEPS - i; j++) {
          const wA = i / FILLET_STEPS;
          const wB = j / FILLET_STEPS;
          const wApex = Math.max(0, 1 - wA - wB);

          const n = apexNormal
            .clone()
            .multiplyScalar(wApex)
            .addScaledVector(nA, wA)
            .addScaledVector(nB, wB)
            .normalize();
          const p = coreV.clone().addScaledVector(n, filletRadius);

          rowN.push(n);
          rowP.push(p);
          rowUV.push([
            uCenter + n.dot(refX) * 0.06,
            THREE.MathUtils.clamp(vCenter + n.dot(refY) * 0.055, bevelVMin, bevelVMax),
          ]);
        }
        gridPos.push(rowP);
        gridNorm.push(rowN);
        gridUV.push(rowUV);
      }

      for (let i = 0; i < FILLET_STEPS; i++) {
        for (let j = 0; j < FILLET_STEPS - i; j++) {
          pushTri(
            gridPos[i]![j]!,
            gridPos[i + 1]![j]!,
            gridPos[i]![j + 1]!,
            gridNorm[i]![j]!,
            gridNorm[i + 1]![j]!,
            gridNorm[i]![j + 1]!,
            gridUV[i]![j]!,
            gridUV[i + 1]![j]!,
            gridUV[i]![j + 1]!
          );

          if (i + j + 2 <= FILLET_STEPS) {
            pushTri(
              gridPos[i + 1]![j]!,
              gridPos[i + 1]![j + 1]!,
              gridPos[i]![j + 1]!,
              gridNorm[i + 1]![j]!,
              gridNorm[i + 1]![j + 1]!,
              gridNorm[i]![j + 1]!,
              gridUV[i + 1]![j]!,
              gridUV[i + 1]![j + 1]!,
              gridUV[i]![j + 1]!
            );
          }
        }
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeBoundingSphere();

  GEOMETRY_CACHE.set(shape, geom);
  return geom;
}

const MATERIAL_CACHE = new Map<string, THREE.MeshPhysicalMaterial>();

export function getDieMaterial(kind: PhysicalDieKind, skin: DiceMaterialSkin): THREE.MeshPhysicalMaterial {
  const key = `${kind}:${skin}`;
  const cached = MATERIAL_CACHE.get(key);
  if (cached) return cached;

  const pbr = getDiePbrTextures(kind, skin);

  let mat: THREE.MeshPhysicalMaterial;

  if (skin === 'amber') {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      transmission: 0.84,
      transmissionMap: pbr.transmissionMap,
      ior: 1.54,
      thickness: 1.25,
      attenuationColor: new THREE.Color('#b83e04'),
      attenuationDistance: 0.78,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
    });
  } else if (skin === 'white_amber') {
    // Semi-translucent milky Royal Baltic White/Butterscotch Amber
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      transmission: 0.34,
      transmissionMap: pbr.transmissionMap,
      ior: 1.54,
      thickness: 1.1,
      attenuationColor: new THREE.Color('#e08a24'),
      attenuationDistance: 0.65,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      sheen: 0.25,
      sheenColor: new THREE.Color('#fff7e0'),
      envMapIntensity: 1.25,
    });
  } else if (skin === 'bone') {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.24,
      clearcoatRoughness: 0.34,
      sheen: 0.28,
      sheenRoughness: 0.48,
      sheenColor: new THREE.Color('#fff2d6'),
      envMapIntensity: 1.0,
    });
  } else if (skin === 'iron' || skin === 'silver') {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.12, 1.12),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.32,
      envMapIntensity: skin === 'silver' ? 1.5 : 1.4,
    });
  } else if (skin === 'jade_stone') {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.72,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.3,
    });
  } else if (skin === 'crimson_horn') {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.58,
      clearcoatRoughness: 0.16,
      sheen: 0.3,
      sheenColor: new THREE.Color('#ff8a7a'),
      envMapIntensity: 1.2,
    });
  } else {
    mat = new THREE.MeshPhysicalMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.2,
      clearcoatRoughness: 0.42,
      envMapIntensity: 1.15,
    });
  }

  MATERIAL_CACHE.set(key, mat);
  return mat;
}

/**
 * Builds suspended prehistoric pine-bark specks & trapped golden air micro-bubbles
 * inside the core volume of translucent Baltic Amber dice for real 3D refractive parallax.
 */
function createAmberInclusionsGroup(): THREE.Group {
  const group = new THREE.Group();
  const speckGeom = new THREE.DodecahedronGeometry(0.024, 0);
  const bubbleGeom = new THREE.SphereGeometry(0.018, 8, 6);

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x290c02,
    roughness: 0.9,
    metalness: 0.0,
  });
  const bubbleMat = new THREE.MeshStandardMaterial({
    color: 0xffe49c,
    emissive: 0x6e3400,
    emissiveIntensity: 0.5,
    roughness: 0.1,
    metalness: 0.2,
  });

  for (let i = 0; i < 12; i++) {
    const isBubble = i % 3 === 0;
    const m = new THREE.Mesh(isBubble ? bubbleGeom : speckGeom, isBubble ? bubbleMat : barkMat);
    // Keep strictly inside core inradius (< 0.18) so inclusions never poke outside d4/d10 faces!
    const r = 0.04 + ((i * 37) % 13) * 0.01;
    const theta = i * 2.39996;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / 12);
    m.position.set(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    );
    m.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    const sc = 0.55 + ((i * 19) % 7) * 0.12;
    m.scale.set(sc, sc * 0.7, sc * 1.2);
    group.add(m);
  }
  return group;
}

export interface DieVisualInstance {
  id: string;
  kind: PhysicalDieKind;
  root: THREE.Group;
  mesh: THREE.Mesh;
  amberInclusions: THREE.Group;
  contactShadow: THREE.Mesh;
  selectionRing: THREE.Mesh;
  critPillar: THREE.Mesh;
}

const CONTACT_PLANE_GEOM = new THREE.PlaneGeometry(1.38, 1.38);
CONTACT_PLANE_GEOM.rotateX(-Math.PI / 2);

const RING_GEOM = new THREE.RingGeometry(0.64, 0.77, 40);
RING_GEOM.rotateX(-Math.PI / 2);

const PILLAR_GEOM = new THREE.CylinderGeometry(0.68, 0.76, 1.8, 24, 1, true);

export function createDieVisualInstance(
  id: string,
  kind: PhysicalDieKind,
  skin: DiceMaterialSkin
): DieVisualInstance {
  const shape = getBaseShapeForKind(kind);
  const geom = buildRoundedPolyhedronGeometry(shape);
  const mat = getDieMaterial(kind, skin);

  const root = new THREE.Group();
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { dieId: id, kind };

  const amberInclusions = createAmberInclusionsGroup();
  amberInclusions.visible = skin === 'amber';
  mesh.add(amberInclusions);
  root.add(mesh);

  const contactMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(CONTACT_PLANE_GEOM, contactMat);
  contactShadow.position.y = -0.36;
  root.add(contactShadow);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe6a23c,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const selectionRing = new THREE.Mesh(RING_GEOM, ringMat);
  selectionRing.position.y = -0.36;
  root.add(selectionRing);

  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const critPillar = new THREE.Mesh(PILLAR_GEOM, pillarMat);
  critPillar.position.y = 0.7;
  root.add(critPillar);

  return {
    id,
    kind,
    root,
    mesh,
    amberInclusions,
    contactShadow,
    selectionRing,
    critPillar,
  };
}

export function updateDieVisualSkin(instance: DieVisualInstance, skin: DiceMaterialSkin): void {
  instance.mesh.material = getDieMaterial(instance.kind, skin);
  instance.amberInclusions.visible = skin === 'amber';
}
