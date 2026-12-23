import * as THREE from 'three';
import { type BaseShapeKind, getBaseShapeForKind, getPolyhedronDef } from '../math/polyhedra';
import type { DiceMaterialSkin, GraphicsMode, PhysicalDieKind } from '../types';
import {
  ATLAS_COLS,
  ATLAS_TOTAL_ROWS,
  getContactShadowTexture,
  getDiePbrTextures,
  getSpillLightTexture,
} from './proceduralTextures';
import { createMythicMaterial, getSkinSpill, isMythicSkin } from './mythicSkins';

const GEOMETRY_CACHE = new Map<string, THREE.BufferGeometry>();
const COARSE_HULL_CACHE = new Map<BaseShapeKind, THREE.BufferGeometry>();

/**
 * Builds a minimal un-filleted polyhedron geometry (4..36 triangles) strictly for
 * ultra-fast CPU raycasting (50x-100x faster than raycasting the filleted visual mesh).
 */
export function getCoarseRaycastGeometry(shape: BaseShapeKind): THREE.BufferGeometry {
  const cached = COARSE_HULL_CACHE.get(shape);
  if (cached) return cached;

  const def = getPolyhedronDef(shape);
  const positions: number[] = [];
  const indices: number[] = [];

  for (const v of def.vertices) {
    positions.push(v.x, v.y, v.z);
  }
  for (const face of def.faces) {
    const v0 = face.vertexIndices[0]!;
    for (let i = 1; i < face.vertexIndices.length - 1; i++) {
      indices.push(v0, face.vertexIndices[i]!, face.vertexIndices[i + 1]!);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  COARSE_HULL_CACHE.set(shape, geom);
  return geom;
}

/**
 * Builds a watertight, indexed C1-smooth Minkowski sphere-swept rounded-fillet polyhedron geometry:
 * - Flat numbered faces sit on the EXACT Rapier collider support planes (zero floating/sinking)
 * - Indexed cylindrical fillets & spherical corner domes (~3x fewer vertices than unindexed soup)
 * - Adapts fillet tessellation by GraphicsMode (4 steps in Best Visuals, a single chamfer step in Performance)
 * - Row 4 (bottom strip of the 5x5 PBR atlas) provides edge wear & grain on all fillets/corners
 */
export function buildRoundedPolyhedronGeometry(
  shape: BaseShapeKind,
  mode: GraphicsMode = 'visuals'
): THREE.BufferGeometry {
  const cacheKey = `${shape}:${mode}`;
  const cached = GEOMETRY_CACHE.get(cacheKey);
  if (cached) return cached;

  const def = getPolyhedronDef(shape);
  const bevelFraction = shape === 'd4' ? 0.105 : shape === 'd6' ? 0.115 : 0.108;
  const FILLET_STEPS = mode === 'performance' ? 1 : 4;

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
  const indices: number[] = [];
  let vertexCount = 0;

  const pushVertex = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number => {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uvs.push(u, v);
    return vertexCount++;
  };

  // 1. Flat numbered polygon islands mapped into Rows 0..3 of the 5x5 PBR atlas (indexed fan)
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

    const baseIdx = vertexCount;
    for (const q of insetRow) {
      const rel = q.clone().sub(face.center);
      const du = (rel.dot(face.tangentU) / (maxProj || 1)) * (uvRadiusFactor / ATLAS_COLS);
      const dv = (rel.dot(face.tangentV) / (maxProj || 1)) * (uvRadiusFactor / ATLAS_TOTAL_ROWS);
      pushVertex(q, face.normal, cellUCenter + du, cellVCenter + dv);
    }

    for (let i = 1; i < insetRow.length - 1; i++) {
      indices.push(baseIdx, baseIdx + i, baseIdx + i + 1);
    }
  }

  // Row 4 (bottom fifth of atlas: v in [0.025, 0.175]) is the seamless Bevel & Corner Trim Strip
  const bevelVMin = 0.03;
  const bevelVMax = 0.17;

  // 2. Smooth indexed cylindrical edge fillets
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

        const baseIdx = vertexCount;
        for (let k = 0; k <= FILLET_STEPS; k++) {
          const t = k / FILLET_STEPS;
          const n = faceA.normal
            .clone()
            .multiplyScalar(1 - t)
            .addScaledVector(faceB.normal, t)
            .normalize();
          const vTex = THREE.MathUtils.lerp(bevelVMin, bevelVMax, t);
          const pU = coreU.clone().addScaledVector(n, filletRadius);
          const pV = coreV.clone().addScaledVector(n, filletRadius);
          pushVertex(pU, n, uSpanStart, vTex);
          pushVertex(pV, n, uSpanEnd, vTex);
        }

        for (let k = 0; k < FILLET_STEPS; k++) {
          const u0 = baseIdx + k * 2;
          const v0 = u0 + 1;
          const u1 = u0 + 2;
          const v1 = u0 + 3;
          // Outward CCW winding: (u0, u1, v1) and (u0, v1, v0)
          indices.push(u0, u1, v1, u0, v1, v0);
        }
      }
    }
  }

  // 3. Smooth indexed spherical dome corner patches at every hull vertex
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

      const gridIdx: number[][] = [];
      for (let i = 0; i <= FILLET_STEPS; i++) {
        const rowI: number[] = [];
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

          const idx = pushVertex(
            p,
            n,
            uCenter + n.dot(refX) * 0.06,
            THREE.MathUtils.clamp(vCenter + n.dot(refY) * 0.055, bevelVMin, bevelVMax)
          );
          rowI.push(idx);
        }
        gridIdx.push(rowI);
      }

      for (let i = 0; i < FILLET_STEPS; i++) {
        for (let j = 0; j < FILLET_STEPS - i; j++) {
          indices.push(gridIdx[i]![j]!, gridIdx[i + 1]![j]!, gridIdx[i]![j + 1]!);
          if (i + j + 2 <= FILLET_STEPS) {
            indices.push(gridIdx[i + 1]![j]!, gridIdx[i + 1]![j + 1]!, gridIdx[i]![j + 1]!);
          }
        }
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();

  GEOMETRY_CACHE.set(cacheKey, geom);
  return geom;
}

const MATERIAL_CACHE = new Map<string, THREE.MeshStandardMaterial>();

export function getDieMaterial(
  kind: PhysicalDieKind,
  skin: DiceMaterialSkin,
  mode: GraphicsMode = 'visuals'
): THREE.MeshStandardMaterial {
  const key = `${kind}:${skin}:${mode}`;
  const cached = MATERIAL_CACHE.get(key);
  if (cached) return cached;

  const pbr = getDiePbrTextures(kind, skin, mode);

  if (isMythicSkin(skin)) {
    const mythic = createMythicMaterial(
      skin,
      { map: pbr.albedoMap, normalMap: pbr.normalMap, ormMap: pbr.ormMap },
      mode
    );
    MATERIAL_CACHE.set(key, mythic);
    return mythic;
  }

  // Performance Mode: fast single-pass MeshStandardMaterial (no clearcoat, sheen, or transmission 2nd pass!)
  if (mode === 'performance') {
    const isAmber = skin === 'amber';
    const isWhiteAmber = skin === 'white_amber';
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.albedoMap,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(
        skin === 'iron' || skin === 'silver' || skin === 'oak' ? 1.05 : 0.88,
        skin === 'iron' || skin === 'silver' || skin === 'oak' ? 1.05 : 0.88
      ),
      roughnessMap: pbr.ormMap,
      metalnessMap: pbr.ormMap,
      roughness: 1.0,
      metalness: 1.0,
      emissive: isAmber ? new THREE.Color('#6b2803') : isWhiteAmber ? new THREE.Color('#52320d') : new THREE.Color('#000000'),
      emissiveIntensity: isAmber ? 0.28 : isWhiteAmber ? 0.14 : 0.0,
      envMapIntensity:
        skin === 'silver'
          ? 1.45
          : skin === 'iron' || skin === 'amber'
            ? 1.35
            : skin === 'jade_stone' || skin === 'white_amber'
              ? 1.25
              : 1.05,
    });
    MATERIAL_CACHE.set(key, mat);
    return mat;
  }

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
 * Merges multiple transformed copies of a base BufferGeometry into one static indexed BufferGeometry.
 */
function mergeTransformedGeometry(
  base: THREE.BufferGeometry,
  matrices: THREE.Matrix4[]
): THREE.BufferGeometry {
  const nonIndexed = base.index ? base.toNonIndexed() : base;
  const srcPos = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const srcNorm = nonIndexed.getAttribute('normal') as THREE.BufferAttribute;
  const vertsPerCopy = srcPos.count;

  const outPos = new Float32Array(vertsPerCopy * matrices.length * 3);
  const outNorm = new Float32Array(vertsPerCopy * matrices.length * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normMat = new THREE.Matrix3();

  for (let mIdx = 0; mIdx < matrices.length; mIdx++) {
    const mat = matrices[mIdx]!;
    normMat.getNormalMatrix(mat);
    const baseOff = mIdx * vertsPerCopy * 3;
    for (let i = 0; i < vertsPerCopy; i++) {
      v.fromBufferAttribute(srcPos, i).applyMatrix4(mat);
      n.fromBufferAttribute(srcNorm, i).applyMatrix3(normMat).normalize();
      const o = baseOff + i * 3;
      outPos[o] = v.x;
      outPos[o + 1] = v.y;
      outPos[o + 2] = v.z;
      outNorm[o] = n.x;
      outNorm[o + 1] = n.y;
      outNorm[o + 2] = n.z;
    }
  }

  if (nonIndexed !== base) nonIndexed.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  merged.computeBoundingSphere();
  return merged;
}

interface SharedAmberInclusionsAssets {
  barkGeom: THREE.BufferGeometry;
  bubbleGeom: THREE.BufferGeometry;
  barkMat: THREE.MeshStandardMaterial;
  bubbleMat: THREE.MeshStandardMaterial;
}

let SHARED_AMBER_ASSETS: SharedAmberInclusionsAssets | null = null;

function getSharedAmberInclusionsAssets(): SharedAmberInclusionsAssets {
  if (SHARED_AMBER_ASSETS) return SHARED_AMBER_ASSETS;

  const speckBase = new THREE.DodecahedronGeometry(0.024, 0);
  const bubbleBase = new THREE.SphereGeometry(0.018, 7, 5);

  const barkMatrices: THREE.Matrix4[] = [];
  const bubbleMatrices: THREE.Matrix4[] = [];
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  for (let i = 0; i < 12; i++) {
    const isBubble = i % 3 === 0;
    const r = 0.04 + ((i * 37) % 13) * 0.01;
    const theta = i * 2.39996;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / 12);
    pos.set(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    );
    euler.set(i * 0.7, i * 1.3, i * 0.4);
    quat.setFromEuler(euler);
    const sc = 0.55 + ((i * 19) % 7) * 0.12;
    scale.set(sc, sc * 0.7, sc * 1.2);

    const mat = new THREE.Matrix4().compose(pos, quat, scale);
    if (isBubble) bubbleMatrices.push(mat);
    else barkMatrices.push(mat);
  }

  const barkGeom = mergeTransformedGeometry(speckBase, barkMatrices);
  const bubbleGeom = mergeTransformedGeometry(bubbleBase, bubbleMatrices);
  speckBase.dispose();
  bubbleBase.dispose();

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

  SHARED_AMBER_ASSETS = { barkGeom, bubbleGeom, barkMat, bubbleMat };
  return SHARED_AMBER_ASSETS;
}

/**
 * Builds suspended prehistoric pine-bark specks & trapped golden air micro-bubbles
 * using 2 globally cached merged geometries + 2 shared materials (6x fewer draw calls, zero leaks).
 */
function createAmberInclusionsGroup(): THREE.Group {
  const assets = getSharedAmberInclusionsAssets();
  const group = new THREE.Group();
  const barkMesh = new THREE.Mesh(assets.barkGeom, assets.barkMat);
  const bubbleMesh = new THREE.Mesh(assets.bubbleGeom, assets.bubbleMat);
  group.add(barkMesh, bubbleMesh);
  return group;
}

export interface DieVisualInstance {
  id: string;
  kind: PhysicalDieKind;
  shape: BaseShapeKind;
  circumradius: number;
  root: THREE.Group;
  mesh: THREE.Mesh;
  amberInclusions: THREE.Group;
  contactShadow: THREE.Mesh;
  /** Pool of light a glowing skin casts on the table; strength 0 for skins that do not glow. */
  spillLight: THREE.Mesh;
  spillStrength: number;
  hoverRing: THREE.Mesh;
}

const CONTACT_PLANE_GEOM = new THREE.PlaneGeometry(1.38, 1.38);
CONTACT_PLANE_GEOM.rotateX(-Math.PI / 2);

const SPILL_PLANE_GEOM = new THREE.PlaneGeometry(2.7, 2.7);
SPILL_PLANE_GEOM.rotateX(-Math.PI / 2);

const RING_GEOM = new THREE.RingGeometry(0.64, 0.77, 32);
RING_GEOM.rotateX(-Math.PI / 2);

export function createDieVisualInstance(
  id: string,
  kind: PhysicalDieKind,
  skin: DiceMaterialSkin,
  mode: GraphicsMode = 'visuals'
): DieVisualInstance {
  const shape = getBaseShapeForKind(kind);
  const def = getPolyhedronDef(shape);
  const geom = buildRoundedPolyhedronGeometry(shape, mode);
  const mat = getDieMaterial(kind, skin, mode);

  const root = new THREE.Group();
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = mode === 'visuals';
  mesh.userData = { dieId: id, kind, shape, circumradius: def.circumradius };

  const amberInclusions = createAmberInclusionsGroup();
  amberInclusions.visible = mode === 'visuals' && skin === 'amber';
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

  const spillMat = new THREE.MeshBasicMaterial({
    map: getSpillLightTexture(),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spillLight = new THREE.Mesh(SPILL_PLANE_GEOM, spillMat);
  spillLight.visible = false;
  root.add(spillLight);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe6a23c,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const hoverRing = new THREE.Mesh(RING_GEOM, ringMat);
  hoverRing.position.y = -0.36;
  hoverRing.visible = false;
  root.add(hoverRing);

  const instance: DieVisualInstance = {
    id,
    kind,
    shape,
    circumradius: def.circumradius,
    root,
    mesh,
    amberInclusions,
    contactShadow,
    spillLight,
    spillStrength: 0,
    hoverRing,
  };
  applySpillLight(instance, skin);
  return instance;
}

function applySpillLight(instance: DieVisualInstance, skin: DiceMaterialSkin): void {
  const spill = getSkinSpill(skin);
  instance.spillStrength = spill?.strength ?? 0;
  if (spill) (instance.spillLight.material as THREE.MeshBasicMaterial).color.set(spill.color);
}

export function updateDieVisualSkin(
  instance: DieVisualInstance,
  skin: DiceMaterialSkin,
  mode: GraphicsMode = 'visuals'
): void {
  instance.mesh.material = getDieMaterial(instance.kind, skin, mode);
  instance.amberInclusions.visible = mode === 'visuals' && skin === 'amber';
  applySpillLight(instance, skin);
}

export function updateDieVisualQuality(
  instance: DieVisualInstance,
  skin: DiceMaterialSkin,
  mode: GraphicsMode
): void {
  const nextGeom = buildRoundedPolyhedronGeometry(instance.shape, mode);
  if (instance.mesh.geometry !== nextGeom) {
    instance.mesh.geometry = nextGeom;
  }
  instance.mesh.material = getDieMaterial(instance.kind, skin, mode);
  instance.mesh.receiveShadow = mode === 'visuals';
  instance.amberInclusions.visible = mode === 'visuals' && skin === 'amber';
}

export function disposeDieVisualInstance(instance: DieVisualInstance): void {
  (instance.contactShadow.material as THREE.Material).dispose();
  (instance.spillLight.material as THREE.Material).dispose();
  (instance.hoverRing.material as THREE.Material).dispose();
}
