import * as THREE from 'three';
import { createBogOakPlankTextures, createElkLeatherTextures } from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { BACK_FENCE_H } from './trebuchetPhysics';
import { FIELD_CENTER_X, FIELD_HALF_X, PIVOT, POUCH_FLOOR_REST, TREBUCHET_LAYOUT as L, armDirectionInto } from './layout';

/** Half the gap between the two A-frames (the arm, sling pouch and counterweight swing between them). */
const FRAME_HALF_Z = L.pouchHalf + L.pouchWallT + 0.55;
/** How far fore and aft of the axle each A-frame's legs stand. */
const LEG_SPREAD = 3.5;
const BASE_Y = 0.45;
const ARM_THICK = 0.44;

interface Palette {
  timber: string;
  darkTimber: string;
  earth: string;
  grass: string;
  rope: string;
  stone: string;
}

const PALETTES: Record<ThemeMode, Palette> = {
  light: { timber: '#b48a5e', darkTimber: '#6b4a30', earth: '#a88c63', grass: '#7d8f4e', rope: '#c9b48a', stone: '#8d8678' },
  dark: { timber: '#6e4c31', darkTimber: '#2a1b11', earth: '#3b2d1f', grass: '#1d2414', rope: '#8a7552', stone: '#4a453d' },
};

/** A box whose long (y) side runs from `a` to `b` in the xy plane, at depth `z`. */
function strut(geomW: number, geomD: number, a: THREE.Vector2, b: THREE.Vector2, z: number, mat: THREE.Material): THREE.Mesh {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(geomW, Math.hypot(dx, dy), geomD), mat);
  mesh.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, z);
  mesh.rotation.z = -Math.atan2(dx, dy);
  return mesh;
}

/** A rope (thin cylinder) between two points. */
function rope(a: THREE.Vector3, b: THREE.Vector3, mat: THREE.Material): THREE.Mesh {
  const d = b.clone().sub(a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, d.length(), 6), mat);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return mesh;
}

/**
 * The Trebušetas at the back of a fenced earthen field: two tall timber A-frames carrying an iron
 * axle, the long throwing arm with its sling and leather pouch (where the dice wait), a stone-filled
 * counterweight box hanging from the short end, and the winch that winds the arm down.
 * The arm is the staging group (origin on the axle), so it can be wound back and swung; the
 * counterweight hangs from its hinge and stays upright whatever the arm does.
 */
export function createTrebuchetVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  let currentTheme: ThemeMode = initialTheme;
  let currentMode: GraphicsMode = initialMode;
  const pal = (): Palette => PALETTES[currentTheme];

  const timberMat = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.04 });
  const darkTimberMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.03 });
  const earthMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  const grassMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const ropeMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const stoneMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a3530'), roughness: 0.45, metalness: 0.85 });
  const leatherMat = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0.03 });

  const applyLook = (): void => {
    const p = pal();
    const tex = createBogOakPlankTextures(currentTheme, currentMode);
    const leather = createElkLeatherTextures(currentMode);
    const normals = currentMode === 'visuals';
    timberMat.map = tex.map;
    timberMat.normalMap = normals ? tex.normalMap : null;
    timberMat.color.set(p.timber);
    darkTimberMat.color.set(p.darkTimber);
    earthMat.color.set(p.earth);
    grassMat.color.set(p.grass);
    ropeMat.color.set(p.rope);
    stoneMat.color.set(p.stone);
    leatherMat.map = leather.map;
    leatherMat.normalMap = normals ? leather.normalMap : null;
    for (const m of [timberMat, leatherMat]) m.needsUpdate = true;
  };
  applyLook();

  const arenaGroup = new THREE.Group();
  const add = <T extends THREE.Mesh>(parent: THREE.Object3D, mesh: T, shadows = true): T => {
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---- Ground: meadow all round, packed earth inside the fence and under the trebuchet ----
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), grassMat);
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(FIELD_CENTER_X - 10, -0.01, 0);
  meadow.receiveShadow = true;
  arenaGroup.add(meadow);
  const field = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_HALF_X * 2, L.fieldHalfZ * 2), earthMat);
  field.rotation.x = -Math.PI / 2;
  field.position.set(FIELD_CENTER_X, 0.002, 0);
  field.receiveShadow = true;
  arenaGroup.add(field);
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(15, FRAME_HALF_Z * 2 + 4), earthMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(L.pivotX - 3, 0.001, 0);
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
    for (let x = L.fieldMinX; x <= L.fieldMaxX + 0.01; x += (L.fieldMaxX - L.fieldMinX) / Math.round((L.fieldMaxX - L.fieldMinX) / 1.7)) placePost(x, z);
  }
  for (const y of railH) {
    const rail = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, L.fieldHalfZ * 2 + T * 2), timberMat));
    rail.position.set(L.fieldMaxX + T * 0.5, y, 0);
  }
  for (let z = -L.fieldHalfZ; z <= L.fieldHalfZ + 0.01; z += (L.fieldHalfZ * 2) / Math.round((L.fieldHalfZ * 2) / 1.7)) placePost(L.fieldMaxX + T * 0.5, z);

  // Back palisade between the trebuchet and the field: a row of pointed stakes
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

  // ---- The two A-frames on their base beams, and the axle on top (static) ----
  const apex = new THREE.Vector2(L.pivotX, L.pivotY - 0.1);
  const footBack = new THREE.Vector2(L.pivotX - LEG_SPREAD, BASE_Y);
  const footFront = new THREE.Vector2(L.pivotX + LEG_SPREAD, BASE_Y);
  const baseMinX = footBack.x - 1.4;
  const baseMaxX = footFront.x + 0.15; // stays behind the palisade
  const braceY = 3.4;
  const braceT = (braceY - BASE_Y) / (apex.y - BASE_Y);
  for (const side of [-1, 1]) {
    const z = side * FRAME_HALF_Z;
    const base = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(baseMaxX - baseMinX, 0.5, 0.5), timberMat));
    base.position.set((baseMinX + baseMaxX) * 0.5, BASE_Y * 0.5 + 0.02, z);
    for (const foot of [footBack, footFront]) add(arenaGroup, strut(0.44, 0.44, foot, apex, z, timberMat));
    // Upright under the axle and a cross brace across the legs
    add(arenaGroup, strut(0.36, 0.36, new THREE.Vector2(L.pivotX, BASE_Y), apex, z, darkTimberMat));
    const braceHalf = LEG_SPREAD * (1 - braceT);
    const brace = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(braceHalf * 2 + 0.4, 0.3, 0.3), darkTimberMat));
    brace.position.set(L.pivotX, braceY, z);
    // Diagonal props from outside, keeping the frame from toppling sideways
    const prop = add(
      arenaGroup,
      strut(0.26, 0.26, new THREE.Vector2(0, 0), new THREE.Vector2(0, Math.hypot(1.9, 5.2)), 0, darkTimberMat)
    );
    prop.position.set(L.pivotX, BASE_Y + 2.5, side * (FRAME_HALF_Z + 0.95));
    prop.rotation.set(-side * Math.atan2(1.9, 5.2), 0, 0);
  }
  // Ties between the frames at ground level (the pouch swings above them)
  for (const x of [baseMinX + 0.3, baseMaxX - 0.3]) {
    const tie = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, FRAME_HALF_Z * 2 + 0.5), timberMat));
    tie.position.set(x, BASE_Y * 0.5 + 0.02, 0);
  }
  const axle = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, FRAME_HALF_Z * 2 + 0.9, 14), ironMat));
  axle.rotation.x = Math.PI / 2;
  axle.position.copy(PIVOT);

  // ---- The winch at the back that winds the arm down ----
  const winchX = L.pivotX - 2.0; // under the arm, clear of the pouch's path
  const winchY = 1.15;
  const drum = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, FRAME_HALF_Z * 2 - 0.6, 14), darkTimberMat));
  drum.rotation.x = Math.PI / 2;
  drum.position.set(winchX, winchY, 0);
  const coil = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.4, 14), ropeMat), false);
  coil.rotation.x = Math.PI / 2;
  coil.position.set(winchX, winchY, 0);
  for (const side of [-1, 1]) {
    const cheek = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.3, winchY + 0.3, 0.3), timberMat));
    cheek.position.set(winchX, (winchY + 0.3) * 0.5, side * (FRAME_HALF_Z - 0.25));
    // Spoked capstan wheels to turn it
    for (let k = 0; k < 4; k++) {
      const spoke = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), darkTimberMat), false);
      spoke.position.set(winchX, winchY, side * (FRAME_HALF_Z + 0.55));
      spoke.rotation.z = (k * Math.PI) / 4;
    }
  }

  // ---- The arm (staging group, origin on the axle), modelled at rest ----
  const armGroup = new THREE.Group();
  const armRestPos = PIVOT.clone();
  armGroup.position.copy(armRestPos);
  const along = armDirectionInto(L.restAngle, new THREE.Vector3());
  const armRot = Math.PI - L.restAngle;

  const armStart = -L.shortArm - 0.35;
  const armEnd = L.longArm + 0.2;
  const beam = add(armGroup, new THREE.Mesh(new THREE.BoxGeometry(armEnd - armStart, ARM_THICK, ARM_THICK + 0.1), timberMat));
  beam.position.copy(along).multiplyScalar((armStart + armEnd) * 0.5);
  beam.rotation.z = armRot;
  // Thick hub round the axle and iron bands along the arm
  const hub = add(armGroup, new THREE.Mesh(new THREE.BoxGeometry(1.2, ARM_THICK + 0.24, ARM_THICK + 0.3), darkTimberMat));
  hub.rotation.z = armRot;
  for (const r of [-L.shortArm + 0.25, 1.3, 3.4, L.longArm - 0.3]) {
    const band = add(armGroup, new THREE.Mesh(new THREE.BoxGeometry(0.1, ARM_THICK + 0.06, ARM_THICK + 0.16), ironMat), false);
    band.position.copy(along).multiplyScalar(r);
    band.rotation.z = armRot;
  }
  // Hinge pin on the short end
  const hingePos = along.clone().multiplyScalar(-L.shortArm);
  const pin = add(armGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.9, 10), ironMat), false);
  pin.rotation.x = Math.PI / 2;
  pin.position.copy(hingePos);

  // The counterweight hangs from the pin and stays upright however the arm turns
  const hang = new THREE.Group();
  hang.position.copy(hingePos);
  armGroup.add(hang);
  const baseUpdate = hang.updateMatrixWorld.bind(hang);
  hang.updateMatrixWorld = (force?: boolean): void => {
    hang.quaternion.copy(armGroup.quaternion).invert();
    baseUpdate(force);
  };
  const cwW = 1.9;
  const cwH = 1.7;
  const cwD = 2.6;
  const cwTop = -0.7;
  for (const side of [-1, 1]) {
    const strap = add(hang, new THREE.Mesh(new THREE.BoxGeometry(0.12, -cwTop + 0.2, 0.12), ironMat), false);
    strap.position.set(0, cwTop * 0.5, side * (cwD * 0.5 - 0.3));
  }
  const box = add(hang, new THREE.Mesh(new THREE.BoxGeometry(cwW, cwH, cwD), timberMat));
  box.position.y = cwTop - cwH * 0.5;
  for (const y of [cwTop - 0.2, cwTop - cwH + 0.2]) {
    const ring = add(hang, new THREE.Mesh(new THREE.BoxGeometry(cwW + 0.08, 0.12, cwD + 0.08), ironMat), false);
    ring.position.y = y;
  }
  // Stones heaped above the rim
  const stoneGeom = new THREE.IcosahedronGeometry(0.34, 0);
  for (let k = 0; k < 6; k++) {
    const stone = add(hang, new THREE.Mesh(stoneGeom, stoneMat), false);
    stone.position.set(((k % 3) - 1) * 0.55, cwTop + 0.08, (Math.floor(k / 3) - 0.5) * 0.9);
    stone.rotation.set(k * 0.7, k * 1.3, 0);
  }

  // Sling pouch: level at rest, its frame's y axis up, its origin on the inner floor
  const pouch = new THREE.Group();
  pouch.position.copy(POUCH_FLOOR_REST).sub(PIVOT);
  armGroup.add(pouch);
  const hp = L.pouchHalf;
  const wt = L.pouchWallT;
  const floorBox = add(pouch, new THREE.Mesh(new THREE.BoxGeometry((hp + wt) * 2, L.pouchFloorT, (hp + wt) * 2), leatherMat));
  floorBox.position.y = -L.pouchFloorT * 0.5;
  for (const side of [-1, 1]) {
    const wx = add(pouch, new THREE.Mesh(new THREE.BoxGeometry(wt, L.pouchWallH, (hp + wt) * 2), leatherMat));
    wx.position.set(side * (hp + wt * 0.5), L.pouchWallH * 0.5, 0);
    const wz = add(pouch, new THREE.Mesh(new THREE.BoxGeometry(hp * 2, L.pouchWallH, wt), leatherMat));
    wz.position.set(0, L.pouchWallH * 0.5, side * (hp + wt * 0.5));
  }
  // Sling ropes from the tip of the long arm to the pouch's four corners
  const tip = along.clone().multiplyScalar(L.longArm);
  const pouchLocal = pouch.position;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Vector3(pouchLocal.x + sx * (hp + wt), pouchLocal.y + L.pouchWallH, sz * (hp + wt));
      add(armGroup, rope(tip, corner, ropeMat), false);
    }
  }
  const hook = add(armGroup, new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.05, 6, 12), ironMat), false);
  hook.position.copy(tip);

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
