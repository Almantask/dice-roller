import * as THREE from 'three';
import { createBogOakPlankTextures } from '../../scene/proceduralTextures';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { addMesh, linenTexture, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import { BANK_START, POUCH_REST, SLING_LAYOUT as L, sandHeightAt } from './layout';

const UP = new THREE.Vector3(0, 1, 0);

const BAND_REST_COLOR = new THREE.Color('#5c2414');
const BAND_TAUT_COLOR = new THREE.Color('#b8784a');

/**
 * Builds the round sandy yard: flat in the middle, then gently banking up towards the linen curtains
 * to match `sandHeightAt(r)`.
 */
function buildSandYardGeometry(): THREE.BufferGeometry {
  const segs = 64;
  const radii = [
    0,
    BANK_START,
    BANK_START + L.bankWidth * 0.35,
    BANK_START + L.bankWidth * 0.7,
    L.yardRadius + 0.25,
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const invSpan = 1 / (L.yardRadius * 2);

  for (let ri = 0; ri < radii.length; ri++) {
    const r = radii[ri]!;
    const y = sandHeightAt(r) + 0.002;
    for (let si = 0; si <= segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions.push(x, y, z);
      uvs.push(x * invSpan + 0.5, z * invSpan + 0.5);
    }
  }

  const stride = segs + 1;
  for (let ri = 0; ri < radii.length - 1; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = ri * stride + si;
      const b = a + 1;
      const c = (ri + 1) * stride + si;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the ring of hanging linen curtains around the yard, slightly scalloped and billowing
 * between `postCount` oak posts.
 */
function buildCurtainRingGeometry(postCount: number): THREE.BufferGeometry {
  const segs = postCount * 6;
  const hSegs = 6;
  const rBase = L.yardRadius + 0.06;
  const yBottom = L.bankH - 0.12;
  const yTop = L.bankH + L.curtainH + 0.15;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let hi = 0; hi <= hSegs; hi++) {
    const v = hi / hSegs;
    const y = THREE.MathUtils.lerp(yBottom, yTop, v);
    for (let si = 0; si <= segs; si++) {
      const u = si / segs;
      const a = u * Math.PI * 2;
      // Gentle catenary drape between posts and subtle fabric ripples
      const betweenPosts = Math.abs(Math.sin(a * postCount * 0.5));
      const sagOut = betweenPosts * (1 - v) * 0.22;
      const ripple = Math.sin(a * postCount * 3) * 0.045 * (1 - v * 0.5);
      const r = rBase + sagOut + ripple;
      const topScallop = v > 0.8 ? -betweenPosts * 0.14 * ((v - 0.8) / 0.2) : 0;
      positions.push(Math.cos(a) * r, y + topScallop, Math.sin(a) * r);
      uvs.push(u * 26, v);
    }
  }

  const stride = segs + 1;
  for (let hi = 0; hi < hSegs; hi++) {
    for (let si = 0; si < segs; si++) {
      const a = hi * stride + si;
      const b = a + 1;
      const c = (hi + 1) * stride + si;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * A rubber band from a swivelling fork tip to a point on the moving pouch, re-posed just before
 * each render: it thins as it stretches (keeping its volume) and pales as the rubber goes taut.
 */
function addBand(
  arena: THREE.Group,
  forkHead: THREE.Group,
  tipLocal: THREE.Vector3,
  pouch: THREE.Group,
  attachLocal: THREE.Vector3,
  syncFork: () => void
): THREE.MeshStandardMaterial {
  const geom = new THREE.CylinderGeometry(1, 1, 1, 10);
  geom.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: BAND_REST_COLOR.clone(), roughness: 0.55 });
  const band = new THREE.Mesh(geom, mat);
  band.frustumCulled = false;
  band.castShadow = true;
  const tipWorld = new THREE.Vector3();
  const attachWorld = new THREE.Vector3();
  const d = new THREE.Vector3();
  const restLen = attachWorld.copy(attachLocal).add(POUCH_REST).distanceTo(tipLocal);
  const restRadius = 0.12;
  const pose = () => {
    syncFork();
    tipWorld.copy(tipLocal);
    forkHead.localToWorld(tipWorld);
    attachWorld.copy(attachLocal);
    pouch.localToWorld(attachWorld);
    d.subVectors(attachWorld, tipWorld);
    const len = Math.max(0.01, d.length());
    const stretch = len / restLen;
    const r = Math.max(0.035, restRadius / Math.sqrt(Math.max(1, stretch)));
    band.position.copy(tipWorld);
    band.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    band.scale.set(r, len, r);
    band.updateMatrixWorld();
    mat.color.lerpColors(BAND_REST_COLOR, BAND_TAUT_COLOR, THREE.MathUtils.smoothstep(stretch, 1.2, 9) * 0.7);
  };
  band.onBeforeRender = pose;
  // Shadow passes render before the colour pass: keep the band posed for them too
  band.onBeforeShadow = pose as unknown as THREE.Object3D['onBeforeShadow'];
  arena.add(band);
  return mat;
}

/**
 * Builds Laidynė: a carved oak slingshot on a central swivel with bronze-capped fork tips and
 * stretching rubber bands, standing in a round banked sandy yard ringed by linen curtains.
 */
export function createSlingshotVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const oakTex = createBogOakPlankTextures(initialTheme, initialMode);
  const sandTex = speckleTexture('#cdb48a', (r) => `rgba(${120 + r * 60},${95 + r * 50},${60 + r * 30},0.5)`, 5000, { repeat: [13, 13], seed: 3 });
  const grassTex = speckleTexture('#4a5e32', (r) => `rgba(${50 + r * 40},${80 + r * 50},${30 + r * 20},0.6)`, 4000, { repeat: [24, 24], seed: 9 });
  const linenTex = linenTexture({ repeat: [1, 1] });

  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex.map, roughness: 0.65 });
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.98 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.98 });
  const linenMat = new THREE.MeshStandardMaterial({ map: linenTex, roughness: 0.95, side: THREE.DoubleSide });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: '#d49b47', roughness: 0.3, metalness: 0.9 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#6e3f1f', roughness: 0.7, side: THREE.DoubleSide });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#77746c', roughness: 0.9, flatShading: true });

  const arena = new THREE.Group();

  // Ground: grass all round, banked circular sandy yard in the middle
  const grass = addMesh(arena, new THREE.PlaneGeometry(320, 320), grassMat, 0, -0.04, 0, { cast: false });
  grass.rotation.x = -Math.PI / 2;
  addMesh(arena, buildSandYardGeometry(), sandMat, 0, 0, 0, { cast: false });

  // Ring of oak posts, top rail and hanging linen curtains around the yard
  const postCount = 32;
  const postR = L.yardRadius + 0.28;
  const postH = L.bankH + L.curtainH + 0.55;
  const railY = L.bankH + L.curtainH + 0.22;
  const postGeom = new THREE.CylinderGeometry(0.16, 0.21, postH, 8);
  const capGeom = new THREE.SphereGeometry(0.19, 8, 6);
  const segLen = 2 * postR * Math.sin(Math.PI / postCount) + 0.1;
  const railGeom = new THREE.CylinderGeometry(0.09, 0.09, segLen, 6);

  for (let k = 0; k < postCount; k++) {
    const a = (k / postCount) * Math.PI * 2;
    const px = Math.cos(a) * postR;
    const pz = Math.sin(a) * postR;
    addMesh(arena, postGeom, oakMat, px, postH * 0.5 - 0.05, pz);
    addMesh(arena, capGeom, bronzeMat, px, postH - 0.02, pz);

    const aNext = ((k + 1) / postCount) * Math.PI * 2;
    const midA = (a + aNext) * 0.5;
    const railR = postR * Math.cos(Math.PI / postCount);
    const rail = addMesh(arena, railGeom, oakMat, Math.cos(midA) * railR, railY, Math.sin(midA) * railR);
    rail.rotation.order = 'YXZ';
    rail.rotation.y = -midA;
    rail.rotation.x = Math.PI / 2;
  }
  addMesh(arena, buildCurtainRingGeometry(postCount), linenMat, 0, 0, 0);

  // The slingshot's fixed stone footing and lower stem at the yard's centre
  addMesh(arena, new THREE.CylinderGeometry(L.stoneRadius * 0.9, L.stoneRadius, L.stoneH, 10), stoneMat, 0, L.stoneH * 0.5, 0);
  addMesh(arena, new THREE.CylinderGeometry(L.stemRadius * 1.32, L.stemRadius * 1.42, 0.22, 14), bronzeMat, 0, L.stoneH + 0.08, 0);
  addMesh(arena, new THREE.CylinderGeometry(L.stemRadius * 0.82, L.stemRadius, L.forkJointY - L.stoneH + 0.35, 12), oakMat, 0, L.stoneH + (L.forkJointY - L.stoneH + 0.15) * 0.5, 0);

  // The swivelling fork head: rotates around Y to match the pouch's aim
  const forkHead = new THREE.Group();
  arena.add(forkHead);
  const joint = new THREE.Vector3(0, L.forkJointY, 0);
  const forkMeshes: THREE.Mesh[] = [];
  forkMeshes.push(addMesh(forkHead, new THREE.SphereGeometry(0.38, 12, 10), oakMat, joint.x, joint.y, joint.z));
  forkMeshes.push(addMesh(forkHead, new THREE.TorusGeometry(0.4, 0.07, 8, 16), bronzeMat, 0, L.forkJointY - 0.32, 0, { rot: new THREE.Euler(Math.PI / 2, 0, 0) }));
  const tips: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    const tip = new THREE.Vector3(s * L.forkHalfX, L.forkTipY, 0);
    tips.push(tip);
    const d = tip.clone().sub(joint);
    const arm = addMesh(forkHead, new THREE.CylinderGeometry(0.2, 0.28, d.length(), 10), oakMat, 0, 0, 0);
    arm.position.copy(joint).addScaledVector(d, 0.5);
    arm.quaternion.setFromUnitVectors(UP, d.clone().normalize());
    forkMeshes.push(arm);
    forkMeshes.push(addMesh(forkHead, new THREE.SphereGeometry(0.26, 12, 10), bronzeMat, tip.x, tip.y, tip.z));
  }

  // The leather pouch (staging group): a shallow scooped sling
  const pouch = new THREE.Group();
  pouch.position.copy(POUCH_REST);
  const sling = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), leatherMat);
  sling.scale.set(1.75, 0.34, 1.45);
  sling.position.y = 0.36;
  sling.castShadow = true;
  sling.receiveShadow = true;
  pouch.add(sling);
  for (const s of [-1, 1]) {
    const lug = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 6, 12), bronzeMat);
    lug.position.set(s * 1.72, 0.38, 0);
    lug.rotation.y = Math.PI / 2;
    pouch.add(lug);
  }

  const syncFork = () => {
    forkHead.quaternion.copy(pouch.quaternion);
    forkHead.updateMatrixWorld(true);
  };
  for (const m of forkMeshes) {
    m.onBeforeRender = syncFork;
    m.onBeforeShadow = syncFork as unknown as THREE.Object3D['onBeforeShadow'];
  }
  tips.forEach((tip, k) => addBand(arena, forkHead, tip, pouch, new THREE.Vector3((k === 0 ? -1 : 1) * 1.72, 0.38, 0), syncFork));

  return simpleStageVisuals(arena, { group: pouch, restPos: POUCH_REST.clone() }, {
    textures: [sandTex, grassTex, linenTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      grassMat.color.set(light ? '#ffffff' : '#b8c4a8');
      sandMat.color.set(light ? '#ffffff' : '#d8ccb4');
    },
  });
}
