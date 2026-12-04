import * as THREE from 'three';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import { createOakTableVisuals } from '../oakTable/oakTableVisuals';
import type { StageVisuals } from '../stageTypes';
import { CUP_REST_POS, HORN_LAYOUT as L } from './layout';

/** Polished horn: translucent-looking amber brown, darkening towards the tip. */
function createHornTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#e2b26a');
  g.addColorStop(0.45, '#a8692e');
  g.addColorStop(1, '#3a2210');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Growth striations
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = `rgba(40, 22, 8, ${0.04 + ((y * 37) % 11) * 0.008})`;
    ctx.fillRect(0, y, w, 1 + ((y * 13) % 2));
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Ragų Taurė stage: the oak table (its Gelda trough is not used), a carved antler rack
 * with pegged slots, and the horn cup on an iron bracket over the table's right edge. The cup is
 * the staging group: Shake Mode moves it by mouse, and playback follows the physics script.
 */
export function createHornVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const table = createOakTableVisuals(initialTheme, initialMode);
  const arenaGroup = table.arenaGroup;
  let currentMode = initialMode;

  const hornTex = createHornTexture();
  const hornMat = new THREE.MeshStandardMaterial({ map: hornTex, roughness: 0.32, metalness: 0.05, side: THREE.DoubleSide });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d49b47'), roughness: 0.26, metalness: 0.92 });
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#272b31'), roughness: 0.4, metalness: 0.85 });
  const antlerMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d8c7a6'), roughness: 0.62, metalness: 0.02 });
  const rackWoodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#6e4a2c'), roughness: 0.7, metalness: 0.03 });

  const extras = new THREE.Group();
  arenaGroup.add(extras);
  const detail: THREE.Mesh[] = [];

  // --- Antler rack: an oak board on antler legs, with antler-tine pegs between the slots ---
  const colMin = L.rackCols[0]!;
  const colMax = L.rackCols[L.rackCols.length - 1]!;
  const rackLen = L.rackRows * L.rackSlotStepZ + 0.4;
  const board = new THREE.Mesh(new THREE.BoxGeometry(colMax - colMin + 1.1, 0.14, rackLen), rackWoodMat);
  board.position.set((colMin + colMax) * 0.5, L.rackTopY - 0.07, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  extras.add(board);
  const legGeom = new THREE.CylinderGeometry(0.08, 0.13, L.rackTopY + 0.4, 7);
  for (const x of [colMin - 0.35, colMax + 0.35]) {
    for (const z of [-rackLen * 0.42, 0, rackLen * 0.42]) {
      const leg = new THREE.Mesh(legGeom, antlerMat);
      leg.position.set(x, (L.rackTopY - 0.4) * 0.5, z);
      leg.rotation.z = x < colMin ? 0.18 : -0.18;
      leg.castShadow = true;
      extras.add(leg);
    }
  }
  const pegGeom = new THREE.ConeGeometry(0.06, 0.32, 6);
  const pegCount = (L.rackCols.length + 1) * (L.rackRows + 1);
  const pegs = new THREE.InstancedMesh(pegGeom, antlerMat, pegCount);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  let pi = 0;
  for (let c = 0; c <= L.rackCols.length; c++) {
    for (let r = 0; r <= L.rackRows; r++) {
      p.set(colMin - 0.475 + c * 0.95, L.rackTopY + 0.16, (r - L.rackRows * 0.5) * L.rackSlotStepZ);
      pegs.setMatrixAt(pi++, m.compose(p, q, one));
    }
  }
  pegs.castShadow = true;
  extras.add(pegs);
  detail.push(pegs);

  // --- Iron bracket and post holding the horn beside the table ---
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, L.pivotY + 1.2, 0.22), ironMat);
  post.position.set(CUP_REST_POS.x + 2.3, (L.pivotY + 1.2) * 0.5 - 0.1, -2.4);
  post.castShadow = true;
  extras.add(post);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.3), ironMat);
  arm.position.set(CUP_REST_POS.x + 2.3, L.pivotY + 0.4, -1.25);
  extras.add(arm);

  // --- The horn cup (staging group; origin at the cup's inner floor centre) ---
  const hornGroup = new THREE.Group();
  hornGroup.position.copy(CUP_REST_POS);
  const H = L.cupInnerH;
  const rTop = L.cupInnerHalf + L.cupWall + 0.2;
  const rBot = L.cupInnerHalf + 0.12;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, H + 0.2, 40, 1, true), hornMat);
  cup.position.y = (H + 0.2) * 0.5 - 0.2;
  cup.castShadow = true;
  cup.receiveShadow = true;
  hornGroup.add(cup);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(rBot, 40), hornMat);
  bottom.rotation.x = Math.PI / 2;
  bottom.position.y = -0.2;
  hornGroup.add(bottom);
  const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(rBot, 40), hornMat);
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = 0.002;
  hornGroup.add(floorDisc);
  // Bronze rim and bands
  for (const [y, r] of [
    [H, rTop],
    [H * 0.45, (rTop + rBot) * 0.5 + 0.02],
  ] as const) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 8, 48), bronzeMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    hornGroup.add(band);
    detail.push(band);
  }
  // The curling horn tip below the cup
  const tipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.1, 0),
    new THREE.Vector3(0.5, -1.0, 0.1),
    new THREE.Vector3(1.4, -1.5, 0.2),
    new THREE.Vector3(2.2, -1.2, 0.25),
  ]);
  const tipGeom = new THREE.TubeGeometry(tipCurve, 24, 0.55, 14, false);
  // Taper the tube towards its end
  const pos = tipGeom.attributes.position as THREE.BufferAttribute;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  const rings = 25;
  const perRing = pos.count / rings;
  for (let i = 0; i < pos.count; i++) {
    const ring = Math.floor(i / perRing);
    const t = ring / (rings - 1);
    tipCurve.getPointAt(t, centre);
    v.fromBufferAttribute(pos, i).sub(centre).multiplyScalar(1 - t * 0.82).add(centre);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  tipGeom.computeVertexNormals();
  const tip = new THREE.Mesh(tipGeom, hornMat);
  tip.castShadow = true;
  hornGroup.add(tip);
  const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), bronzeMat);
  tipCap.position.copy(tipCurve.getPointAt(1));
  hornGroup.add(tipCap);

  const applyMode = (): void => {
    for (const mesh of detail) mesh.castShadow = currentMode === 'visuals';
  };
  applyMode();

  return {
    arenaGroup,
    staging: { group: hornGroup, restPos: CUP_REST_POS.clone() },
    setTheme(theme) {
      table.setTheme(theme);
    },
    setGraphicsMode(mode) {
      currentMode = mode;
      table.setGraphicsMode(mode);
      applyMode();
    },
    dispose() {
      // Disposes the table, its unused Gelda trough and the rack (added to the arena group)
      table.dispose();
      disposeObjectTree(hornGroup);
      hornTex.dispose();
    },
  };
}
