import * as THREE from 'three';
import { createBogOakPlankTextures, createElkLeatherTextures } from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { BACK_FENCE_H } from './catapultPhysics';
import { BUCKET_FLOOR_REST, CATAPULT_LAYOUT as L, FIELD_CENTER_X, FIELD_HALF_X, PIVOT } from './layout';

/** Half the gap between the catapult's two side frames (the arm and bucket swing between them). */
const FRAME_HALF_Z = L.bucketHalf + L.bucketWallT + 0.55;
/** Where the arm meets the crossbar, measured from the axle along the arm. */
const CROSSBAR_R = 3.0;
const ARM_THICK = 0.36;

interface Palette {
  timber: string;
  darkTimber: string;
  earth: string;
  grass: string;
  rope: string;
}

const PALETTES: Record<ThemeMode, Palette> = {
  light: { timber: '#b48a5e', darkTimber: '#6b4a30', earth: '#a88c63', grass: '#7d8f4e', rope: '#c9b48a' },
  dark: { timber: '#6e4c31', darkTimber: '#2a1b11', earth: '#3b2d1f', grass: '#1d2414', rope: '#8a7552' },
};

/**
 * The Katapulta at the back of a fenced earthen field: a timber frame on four wheels with a
 * rope-sprung axle, a padded crossbar and the throwing arm, whose iron-banded bucket holds the dice.
 * The arm is the staging group (origin on the axle), so it can be drawn back and swung.
 */
export function createCatapultVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  let currentTheme: ThemeMode = initialTheme;
  let currentMode: GraphicsMode = initialMode;
  const pal = (): Palette => PALETTES[currentTheme];

  const oak = () => createBogOakPlankTextures(currentTheme, currentMode);
  const timberMat = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.04 });
  const darkTimberMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.03 });
  const earthMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  const grassMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const ropeMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a3530'), roughness: 0.45, metalness: 0.85 });
  const leatherMat = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0.03 });

  const applyLook = (): void => {
    const p = pal();
    const tex = oak();
    const leather = createElkLeatherTextures(currentMode);
    const normals = currentMode === 'visuals';
    timberMat.map = tex.map;
    timberMat.normalMap = normals ? tex.normalMap : null;
    timberMat.color.set(p.timber);
    darkTimberMat.color.set(p.darkTimber);
    earthMat.color.set(p.earth);
    grassMat.color.set(p.grass);
    ropeMat.color.set(p.rope);
    leatherMat.map = leather.map;
    leatherMat.normalMap = normals ? leather.normalMap : null;
    for (const m of [timberMat, leatherMat]) m.needsUpdate = true;
  };
  applyLook();

  const arenaGroup = new THREE.Group();
  const add = (parent: THREE.Object3D, mesh: THREE.Mesh, shadows = true): THREE.Mesh => {
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---- Ground: meadow all round, packed earth inside the fence ----
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), grassMat);
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(FIELD_CENTER_X - 6, -0.01, 0);
  meadow.receiveShadow = true;
  arenaGroup.add(meadow);
  const field = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_HALF_X * 2, L.fieldHalfZ * 2), earthMat);
  field.rotation.x = -Math.PI / 2;
  field.position.set(FIELD_CENTER_X, 0.002, 0);
  field.receiveShadow = true;
  arenaGroup.add(field);
  // The trodden patch the catapult stands on
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(12, FRAME_HALF_Z * 2 + 3), earthMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(L.pivotX - 2.5, 0.001, 0);
  pad.receiveShadow = true;
  arenaGroup.add(pad);

  // ---- Wattle fence: posts with three rails along the sides and far end ----
  const postGeom = new THREE.CylinderGeometry(0.13, 0.15, L.fenceH + 0.2, 8);
  const placePost = (x: number, z: number): void => {
    const post = add(arenaGroup, new THREE.Mesh(postGeom, darkTimberMat));
    post.position.set(x, (L.fenceH + 0.2) * 0.5, z);
  };
  const railH = [0.3, 0.6, 0.88];
  const T = L.fenceT;
  for (const side of [-1, 1]) {
    const z = side * (L.fieldHalfZ + T * 0.5);
    for (const y of railH) {
      const rail = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(FIELD_HALF_X * 2 + T * 2, 0.1, 0.12), timberMat));
      rail.position.set(FIELD_CENTER_X, y, z);
    }
    for (let x = L.fieldMinX; x <= L.fieldMaxX + 0.01; x += (L.fieldMaxX - L.fieldMinX) / 14) placePost(x, z);
  }
  for (const y of railH) {
    const rail = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, L.fieldHalfZ * 2 + T * 2), timberMat));
    rail.position.set(L.fieldMaxX + T * 0.5, y, 0);
  }
  for (let z = -L.fieldHalfZ; z <= L.fieldHalfZ + 0.01; z += (L.fieldHalfZ * 2) / 6) placePost(L.fieldMaxX + T * 0.5, z);

  // Back palisade between the catapult and the field: a row of pointed stakes
  const stakeGeom = new THREE.CylinderGeometry(0.15, 0.15, BACK_FENCE_H, 7);
  const tipGeom = new THREE.ConeGeometry(0.15, 0.3, 7);
  const stakes = Math.round((L.fieldHalfZ * 2 + T * 2) / 0.32);
  for (let k = 0; k < stakes; k++) {
    const z = -L.fieldHalfZ - T + (k + 0.5) * ((L.fieldHalfZ * 2 + T * 2) / stakes);
    const stake = add(arenaGroup, new THREE.Mesh(stakeGeom, darkTimberMat));
    stake.position.set(L.fieldMinX - T * 0.5, BACK_FENCE_H * 0.5, z);
    const tip = add(arenaGroup, new THREE.Mesh(tipGeom, darkTimberMat), false);
    tip.position.set(L.fieldMinX - T * 0.5, BACK_FENCE_H + 0.15, z);
  }
  const binding = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, L.fieldHalfZ * 2 + T * 2), ropeMat), false);
  binding.position.set(L.fieldMinX - T * 0.5, BACK_FENCE_H * 0.72, 0);

  // ---- The catapult's frame (static) ----
  const frameMinX = L.pivotX - 6.6;
  const frameMaxX = L.pivotX + 2.0;
  const beamY = 0.75;
  for (const side of [-1, 1]) {
    const z = side * FRAME_HALF_Z;
    // Base beam on its wheels
    const base = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(frameMaxX - frameMinX, 0.42, 0.42), timberMat));
    base.position.set((frameMinX + frameMaxX) * 0.5, beamY, z);
    // Upright carrying the axle, braced fore and aft
    const upH = L.pivotY + 0.25 - beamY;
    const upright = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.4, upH, 0.4), timberMat));
    upright.position.set(L.pivotX, beamY + upH * 0.5, z);
    for (const dir of [-1, 1]) {
      const run = 1.6;
      const brace = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.22, Math.hypot(run, upH * 0.8), 0.22), darkTimberMat));
      brace.position.set(L.pivotX + dir * run * 0.5, beamY + upH * 0.4, z);
      brace.rotation.z = dir * Math.atan2(run, upH * 0.8);
    }
  }
  // Cross beams tying the two sides together
  for (const x of [frameMinX + 0.3, frameMaxX - 0.3]) {
    const tie = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, FRAME_HALF_Z * 2 + 0.42), timberMat));
    tie.position.set(x, beamY, 0);
  }
  // Wheels outside the base beams
  const wheelGeom = new THREE.CylinderGeometry(0.75, 0.75, 0.24, 18);
  const hubGeom = new THREE.CylinderGeometry(0.2, 0.2, 0.34, 10);
  for (const x of [frameMinX + 1.1, frameMaxX - 1.1]) {
    for (const side of [-1, 1]) {
      const wheel = add(arenaGroup, new THREE.Mesh(wheelGeom, darkTimberMat));
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.75, side * (FRAME_HALF_Z + 0.36));
      const hub = add(arenaGroup, new THREE.Mesh(hubGeom, ironMat), false);
      hub.rotation.x = Math.PI / 2;
      hub.position.copy(wheel.position);
    }
  }
  // Axle with the twisted rope skeins that spring the arm
  const axle = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, FRAME_HALF_Z * 2 + 0.6, 12), ironMat));
  axle.rotation.x = Math.PI / 2;
  axle.position.copy(PIVOT);
  for (const side of [-1, 1]) {
    const skein = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, FRAME_HALF_Z - 0.45, 14), ropeMat));
    skein.rotation.x = Math.PI / 2;
    skein.position.set(L.pivotX, L.pivotY, side * (FRAME_HALF_Z * 0.5 + 0.2));
  }

  // Crossbar the arm strikes, on two tall posts, with a leather cushion facing the arm
  const stopDir = new THREE.Vector3(-Math.cos(L.stopAngle), Math.sin(L.stopAngle), 0);
  const stopFace = new THREE.Vector3(Math.sin(L.stopAngle), Math.cos(L.stopAngle), 0);
  const barCenter = PIVOT.clone().addScaledVector(stopDir, CROSSBAR_R).addScaledVector(stopFace, ARM_THICK * 0.5 + 0.3);
  const bar = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, FRAME_HALF_Z * 2 + 0.42), timberMat));
  bar.position.copy(barCenter);
  const cushion = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.6, 12), leatherMat));
  cushion.rotation.x = Math.PI / 2;
  cushion.position.copy(barCenter).addScaledVector(stopFace, -0.24);
  for (const side of [-1, 1]) {
    const postH = barCenter.y + 0.22 - beamY;
    const post = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.36, postH, 0.36), timberMat));
    post.position.set(barCenter.x, beamY + postH * 0.5, side * FRAME_HALF_Z);
  }

  // ---- The throwing arm (staging group, origin on the axle), modelled at rest ----
  const armGroup = new THREE.Group();
  const armRestPos = PIVOT.clone();
  armGroup.position.copy(armRestPos);
  const along = new THREE.Vector3(-Math.cos(L.restAngle), Math.sin(L.restAngle), 0);

  const armStart = -0.5;
  const armEnd = L.armLength - L.bucketHalf;
  const beam = add(armGroup, new THREE.Mesh(new THREE.BoxGeometry(armEnd - armStart, ARM_THICK, ARM_THICK + 0.08), timberMat));
  beam.position.copy(along).multiplyScalar((armStart + armEnd) * 0.5);
  beam.rotation.z = Math.PI - L.restAngle;
  // Iron bands round the arm
  for (const r of [0.55, 2.0, armEnd - 0.2]) {
    const band = add(armGroup, new THREE.Mesh(new THREE.BoxGeometry(0.1, ARM_THICK + 0.06, ARM_THICK + 0.14), ironMat), false);
    band.position.copy(along).multiplyScalar(r);
    band.rotation.z = Math.PI - L.restAngle;
  }

  // Bucket: its frame's y axis points out of the bucket, its origin on the inner floor
  const bucket = new THREE.Group();
  bucket.position.copy(BUCKET_FLOOR_REST).sub(PIVOT);
  bucket.rotation.z = -L.restAngle;
  armGroup.add(bucket);
  const hb = L.bucketHalf;
  const wt = L.bucketWallT;
  const floorBox = add(bucket, new THREE.Mesh(new THREE.BoxGeometry((hb + wt) * 2, L.bucketFloorT, (hb + wt) * 2), timberMat));
  floorBox.position.y = -L.bucketFloorT * 0.5;
  const lining = add(bucket, new THREE.Mesh(new THREE.PlaneGeometry(hb * 2, hb * 2), leatherMat), false);
  lining.rotation.x = -Math.PI / 2;
  lining.position.y = 0.004;
  for (const side of [-1, 1]) {
    const wx = add(bucket, new THREE.Mesh(new THREE.BoxGeometry(wt, L.bucketWallH, (hb + wt) * 2), timberMat));
    wx.position.set(side * (hb + wt * 0.5), L.bucketWallH * 0.5, 0);
    const wz = add(bucket, new THREE.Mesh(new THREE.BoxGeometry(hb * 2, L.bucketWallH, wt), timberMat));
    wz.position.set(0, L.bucketWallH * 0.5, side * (hb + wt * 0.5));
  }
  // Iron rim round the top of the walls
  for (const side of [-1, 1]) {
    const rx = add(bucket, new THREE.Mesh(new THREE.BoxGeometry(wt + 0.06, 0.1, (hb + wt) * 2 + 0.06), ironMat), false);
    rx.position.set(side * (hb + wt * 0.5), L.bucketWallH, 0);
    const rz = add(bucket, new THREE.Mesh(new THREE.BoxGeometry(hb * 2, 0.1, wt + 0.06), ironMat), false);
    rz.position.set(0, L.bucketWallH, side * (hb + wt * 0.5));
  }

  return {
    arenaGroup,
    staging: { group: armGroup, restPos: armRestPos },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      applyLook();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyLook();
    },
    dispose() {
      disposeObjectTree(arenaGroup);
      disposeObjectTree(armGroup);
    },
  };
}
