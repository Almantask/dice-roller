import * as THREE from 'three';
import { createBogOakPlankTextures } from '../../scene/proceduralTextures';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { addMesh, linenTexture, plankTexture, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import { FIELD_CENTER_Z, FIELD_HALF_Z, POUCH_REST, SLING_LAYOUT as L } from './layout';

const UP = new THREE.Vector3(0, 1, 0);

const BAND_REST_COLOR = new THREE.Color('#5c2414');
const BAND_TAUT_COLOR = new THREE.Color('#b8784a');

/**
 * A rubber band from a fixed fork tip to a point on the moving pouch, re-posed just before each
 * render: it thins as it stretches (keeping its volume) and pales as the rubber goes taut.
 */
function addBand(arena: THREE.Group, tip: THREE.Vector3, pouch: THREE.Group, attachLocal: THREE.Vector3): THREE.MeshStandardMaterial {
  const geom = new THREE.CylinderGeometry(1, 1, 1, 10);
  geom.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: BAND_REST_COLOR.clone(), roughness: 0.55 });
  const band = new THREE.Mesh(geom, mat);
  band.frustumCulled = false;
  band.castShadow = true;
  const attach = new THREE.Vector3();
  const d = new THREE.Vector3();
  const restLen = attach.copy(attachLocal).add(POUCH_REST).distanceTo(tip);
  const restRadius = 0.12;
  band.onBeforeRender = () => {
    attach.copy(attachLocal);
    pouch.localToWorld(attach);
    d.subVectors(attach, tip);
    const len = Math.max(0.01, d.length());
    const stretch = len / restLen;
    const r = Math.max(0.035, restRadius / Math.sqrt(Math.max(1, stretch)));
    band.position.copy(tip);
    band.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    band.scale.set(r, len, r);
    band.updateMatrixWorld();
    mat.color.lerpColors(BAND_REST_COLOR, BAND_TAUT_COLOR, THREE.MathUtils.smoothstep(stretch, 1.2, 9) * 0.7);
  };
  // Shadow passes render before the colour pass: keep the band posed for them too
  band.onBeforeShadow = band.onBeforeRender as unknown as THREE.Object3D['onBeforeShadow'];
  arena.add(band);
  return mat;
}

/**
 * Builds Laidynė: a carved oak slingshot with bronze-capped fork tips and rubber bands, a sandy
 * field between plank fences, and a linen backstop hung between two poles at the far end.
 */
export function createSlingshotVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const oakTex = createBogOakPlankTextures(initialTheme, initialMode);
  const sandTex = speckleTexture('#cdb48a', (r) => `rgba(${120 + r * 60},${95 + r * 50},${60 + r * 30},0.5)`, 5000, { repeat: [4, 7], seed: 3 });
  const grassTex = speckleTexture('#4a5e32', (r) => `rgba(${50 + r * 40},${80 + r * 50},${30 + r * 20},0.6)`, 4000, { repeat: [10, 10], seed: 9 });
  const linenTex = linenTexture({ repeat: [3, 1] });
  const fenceTex = plankTexture('#6b4a2e', '#3a2616', { repeat: [6, 1] });

  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex.map, roughness: 0.65 });
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.98 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.98 });
  const linenMat = new THREE.MeshStandardMaterial({ map: linenTex, roughness: 0.95, side: THREE.DoubleSide });
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, roughness: 0.8 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: '#d49b47', roughness: 0.3, metalness: 0.9 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#6e3f1f', roughness: 0.7, side: THREE.DoubleSide });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#77746c', roughness: 0.9, flatShading: true });

  const arena = new THREE.Group();

  // Ground: grass all round, sand in the field
  const grass = addMesh(arena, new THREE.PlaneGeometry(120, 120), grassMat, 0, -0.03, FIELD_CENTER_Z, { cast: false });
  grass.rotation.x = -Math.PI / 2;
  const sand = addMesh(arena, new THREE.PlaneGeometry(L.fieldHalfX * 2, FIELD_HALF_Z * 2), sandMat, 0, 0.002, FIELD_CENTER_Z, { cast: false });
  sand.rotation.x = -Math.PI / 2;

  // Plank fences on the sides and front
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(0.25, L.fenceH, FIELD_HALF_Z * 2), fenceMat, s * (L.fieldHalfX + 0.125), L.fenceH / 2, FIELD_CENTER_Z);
  }
  addMesh(arena, new THREE.BoxGeometry(L.fieldHalfX * 2 + 0.5, L.fenceH, 0.25), fenceMat, 0, L.fenceH / 2, L.fieldZFront + 0.125);

  // Linen backstop hanging between two poles, sagging slightly
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.CylinderGeometry(0.18, 0.22, L.backstopH + 0.8, 10), oakMat, s * (L.fieldHalfX + 0.3), (L.backstopH + 0.8) / 2, L.fieldZBack - 0.3);
  }
  addMesh(arena, new THREE.CylinderGeometry(0.12, 0.12, L.fieldHalfX * 2 + 0.8, 8), oakMat, 0, L.backstopH + 0.3, L.fieldZBack - 0.3, {
    rot: new THREE.Euler(0, 0, Math.PI / 2),
  });
  const sheetGeom = new THREE.PlaneGeometry(L.fieldHalfX * 2, L.backstopH, 24, 8);
  const pos = sheetGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const sag = (1 - (x / L.fieldHalfX) ** 2) * (0.5 - y / L.backstopH) * 0.6;
    pos.setZ(i, sag + Math.sin(x * 1.3) * 0.08);
  }
  sheetGeom.computeVertexNormals();
  addMesh(arena, sheetGeom, linenMat, 0, L.backstopH / 2 + 0.1, L.fieldZBack - 0.15);

  // The slingshot: stone base, oak stem, two arms, bronze caps
  addMesh(arena, new THREE.DodecahedronGeometry(0.9, 0), stoneMat, 0, 0.25, L.forkZ, { scale: new THREE.Vector3(1.3, 0.6, 1.1) });
  addMesh(arena, new THREE.CylinderGeometry(0.3, 0.42, L.forkJointY + 0.2, 12), oakMat, 0, (L.forkJointY + 0.2) / 2, L.forkZ);
  const joint = new THREE.Vector3(0, L.forkJointY, L.forkZ);
  const tips: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    const tip = new THREE.Vector3(s * L.forkHalfX, L.forkTipY, L.forkZ);
    tips.push(tip);
    const d = tip.clone().sub(joint);
    const arm = addMesh(arena, new THREE.CylinderGeometry(0.2, 0.28, d.length(), 10), oakMat, 0, 0, 0);
    arm.position.copy(joint).addScaledVector(d, 0.5);
    arm.quaternion.setFromUnitVectors(UP, d.clone().normalize());
    addMesh(arena, new THREE.SphereGeometry(0.26, 12, 10), bronzeMat, tip.x, tip.y, tip.z);
  }
  addMesh(arena, new THREE.SphereGeometry(0.36, 12, 10), oakMat, joint.x, joint.y, joint.z);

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
  tips.forEach((tip, k) => addBand(arena, tip, pouch, new THREE.Vector3((k === 0 ? -1 : 1) * 1.72, 0.38, 0)));

  return simpleStageVisuals(arena, { group: pouch, restPos: POUCH_REST.clone() }, {
    textures: [sandTex, grassTex, linenTex, fenceTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      grassMat.color.set(light ? '#ffffff' : '#b8c4a8');
      sandMat.color.set(light ? '#ffffff' : '#d8ccb4');
    },
  });
}
