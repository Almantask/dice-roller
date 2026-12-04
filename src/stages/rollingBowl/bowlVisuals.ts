import * as THREE from 'three';
import { createBogOakPlankTextures } from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { BOWL_LAYOUT as L, CLOTH_TOP_Y } from './layout';

const LATHE_SEGMENTS_VISUALS = 96;
const LATHE_SEGMENTS_PERFORMANCE = 48;

/** Turned-maple grain: concentric growth rings around the bowl's axis, plus a carved sun rosette. */
function createMapleBaseTexture(theme: ThemeMode): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  ctx.fillStyle = theme === 'light' ? '#e2c39b' : '#c49a6c';
  ctx.fillRect(0, 0, size, size);
  // Growth rings
  for (let r = 6; r < c * 1.45; r += 5 + ((r * 7919) % 5)) {
    ctx.strokeStyle = `rgba(110, 66, 30, ${0.05 + ((r * 31) % 7) * 0.012})`;
    ctx.lineWidth = 1 + ((r * 13) % 3);
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Carved Saulutė: an eight-rayed sun in a double ring, lightly stained
  ctx.strokeStyle = 'rgba(92, 50, 20, 0.42)';
  ctx.lineWidth = 3;
  for (const rr of [c * 0.34, c * 0.38]) {
    ctx.beginPath();
    ctx.arc(c, c, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const rr = k % 2 === 0 ? c * 0.3 : c * 0.12;
    const x = c + Math.cos(a) * rr;
    const y = c + Math.sin(a) * rr;
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, c * 0.05, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Bleached linen with a woven red geometric border (rhombus chain), as on a rankšluostis. */
function createLinenTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ece3cf';
  ctx.fillRect(0, 0, w, h);
  // Plain weave
  ctx.fillStyle = 'rgba(120, 100, 70, 0.07)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
  // Red border bands with a rhombus chain between them
  const band = 26;
  const red = '#a3242b';
  ctx.fillStyle = red;
  for (const inset of [8, band + 4]) {
    ctx.fillRect(inset, inset, w - inset * 2, 3);
    ctx.fillRect(inset, h - inset - 3, w - inset * 2, 3);
    ctx.fillRect(inset, inset, 3, h - inset * 2);
    ctx.fillRect(w - inset - 3, inset, 3, h - inset * 2);
  }
  const mid = (8 + band + 4) / 2 + 1;
  const step = 14;
  const rhombus = (x: number, y: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x + 6, y);
    ctx.lineTo(x, y + 6);
    ctx.lineTo(x - 6, y);
    ctx.closePath();
    ctx.fill();
  };
  for (let x = mid + step; x < w - mid - step / 2; x += step) {
    rhombus(x, mid);
    rhombus(x, h - mid);
  }
  for (let y = mid + step; y < h - mid - step / 2; y += step) {
    rhombus(mid, y);
    rhombus(w - mid, y);
  }
  // Corner stars
  for (const [x, y] of [
    [mid, mid],
    [w - mid, mid],
    [mid, h - mid],
    [w - mid, h - mid],
  ] as const) {
    ctx.fillRect(x - 7, y - 2, 14, 4);
    ctx.fillRect(x - 2, y - 7, 4, 14);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Birch bark: creamy white with dark horizontal lenticels. */
function createBirchBarkTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#efe7d8';
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(40, 32, 26, ${0.35 + rnd() * 0.45})`;
    ctx.fillRect(rnd() * w, rnd() * h, 4 + rnd() * 22, 1 + rnd() * 2.2);
  }
  ctx.fillStyle = 'rgba(190, 150, 110, 0.18)';
  for (let i = 0; i < 12; i++) ctx.fillRect(0, rnd() * h, w, 2 + rnd() * 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Lathe outline of the bowl (radius, height), from the floor centre out along the base, up the
 * inner wall (matching the physics profile), over the lip and down the outside to the foot.
 */
function bowlOutline(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.001, 0)];
  // Inner wall along the physics profile (its segments are what the dice touch)
  for (const v of L.wallProfile) pts.push(new THREE.Vector2(v.r, v.y));
  // Rolled lip: in under the overhang, over the top, then out to the lip's edge
  const lipOut = L.rimRadius + L.lipWidth;
  pts.push(new THREE.Vector2(L.rimRadius - 0.02, L.rimTopY - 0.32));
  pts.push(new THREE.Vector2(L.rimRadius - L.lipOverhang, L.rimTopY - 0.24));
  pts.push(new THREE.Vector2(L.rimRadius - L.lipOverhang - 0.04, L.rimTopY - 0.1));
  pts.push(new THREE.Vector2(L.rimRadius - L.lipOverhang + 0.04, L.rimTopY - 0.03));
  pts.push(new THREE.Vector2(lipOut - 0.08, L.rimTopY + 0.12));
  pts.push(new THREE.Vector2(lipOut, L.rimTopY - 0.05));
  pts.push(new THREE.Vector2(lipOut - 0.05, 1.1));
  pts.push(new THREE.Vector2(L.baseRadius + 1.0, 0.0));
  pts.push(new THREE.Vector2(L.baseRadius + 0.2, L.tableTopY + 0.12));
  pts.push(new THREE.Vector2(L.baseRadius - 0.3, L.tableTopY));
  pts.push(new THREE.Vector2(0.001, L.tableTopY));
  return pts;
}

/**
 * Builds the Medinis Dubuo: a lathe-turned maple bowl with a carved sun-rosette base and rim, on an
 * oak table beside the linen rankšluostis and the birch-bark tošinė.
 */
export function createBowlVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  let currentTheme = initialTheme;
  let currentMode = initialMode;

  const oakTex = createBogOakPlankTextures(currentTheme, currentMode);
  const useNormalMaps = (): boolean => currentMode === 'visuals';
  let baseTex = createMapleBaseTexture(currentTheme);
  const linenTex = createLinenTexture();
  const barkTex = createBirchBarkTexture();

  const tableMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    normalMap: useNormalMaps() ? oakTex.normalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.72,
    metalness: 0.04,
  });
  const mapleColor = (t: ThemeMode) => (t === 'light' ? '#e7c9a2' : '#c99c6a');
  const mapleMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    color: new THREE.Color(mapleColor(currentTheme)),
    roughness: 0.42,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const baseMat = new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.45, metalness: 0.04 });
  const linenMat = new THREE.MeshStandardMaterial({ map: linenTex, roughness: 0.95, metalness: 0 });
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.8, metalness: 0.02 });
  const barkInnerMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#b8743f'), roughness: 0.75 });
  const stitchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4a2f1c'), roughness: 0.7 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d49b47'), roughness: 0.28, metalness: 0.9 });

  const arenaGroup = new THREE.Group();
  const detailMeshes: THREE.Mesh[] = [];

  // --- Oak table ---
  const table = new THREE.Mesh(new THREE.BoxGeometry(30, 0.9, 19), tableMat);
  table.position.set(3.4, L.tableTopY - 0.45, -0.6);
  table.receiveShadow = true;
  arenaGroup.add(table);

  // --- The bowl ---
  const lathe = new THREE.Mesh(new THREE.LatheGeometry(bowlOutline(), LATHE_SEGMENTS_VISUALS), mapleMat);
  lathe.position.set(L.centerX, 0, L.centerZ);
  lathe.castShadow = true;
  lathe.receiveShadow = true;
  arenaGroup.add(lathe);
  const latheLow = new THREE.Mesh(new THREE.LatheGeometry(bowlOutline(), LATHE_SEGMENTS_PERFORMANCE), mapleMat);
  latheLow.position.copy(lathe.position);
  latheLow.castShadow = true;
  latheLow.receiveShadow = true;
  arenaGroup.add(latheLow);

  // Flat base with the carved rosette, just above the lathe's floor
  const base = new THREE.Mesh(new THREE.CircleGeometry(L.baseRadius + 0.02, 64), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.set(L.centerX, 0.004, L.centerZ);
  base.receiveShadow = true;
  arenaGroup.add(base);

  // Carved rim: a bronze-inlaid ring with sun bosses round the lip
  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(L.rimRadius + L.lipWidth * 0.5, 0.05, 6, 96), bronzeMat);
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.set(L.centerX, L.rimTopY + 0.1, L.centerZ);
  arenaGroup.add(rimRing);
  const bossCount = 24;
  const bosses = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 12), bronzeMat, bossCount);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  const lipMid = L.rimRadius + L.lipWidth * 0.5;
  for (let k = 0; k < bossCount; k++) {
    const a = ((k + 0.5) / bossCount) * Math.PI * 2;
    p.set(L.centerX + Math.cos(a) * lipMid, L.rimTopY + 0.1, L.centerZ + Math.sin(a) * lipMid);
    bosses.setMatrixAt(k, m.compose(p, q, one));
  }
  arenaGroup.add(bosses);
  detailMeshes.push(rimRing, bosses);

  // --- Linen rankšluostis ---
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(L.clothHalfW * 2, L.clothHalfD * 2), linenMat);
  cloth.rotation.x = -Math.PI / 2;
  cloth.position.set(L.clothCenterX, CLOTH_TOP_Y, L.clothCenterZ);
  cloth.receiveShadow = true;
  arenaGroup.add(cloth);
  // Fringe along both short ends
  const fringeGeom = new THREE.BoxGeometry(0.035, 0.01, 0.3);
  const fringeCount = 30;
  const fringe = new THREE.InstancedMesh(fringeGeom, linenMat, fringeCount * 2);
  let fi = 0;
  for (const side of [-1, 1]) {
    for (let k = 0; k < fringeCount; k++) {
      p.set(
        L.clothCenterX - L.clothHalfW + ((k + 0.5) / fringeCount) * L.clothHalfW * 2,
        CLOTH_TOP_Y + 0.003,
        L.clothCenterZ + side * (L.clothHalfD + 0.15)
      );
      fringe.setMatrixAt(fi++, m.compose(p, q, one));
    }
  }
  arenaGroup.add(fringe);
  detailMeshes.push(fringe);

  // --- Birch-bark tošinė (staging group: moves in Shake Mode and tips when pouring) ---
  const boxGroup = new THREE.Group();
  const boxRestPos = new THREE.Vector3(L.boxRestX, L.tableTopY + 0.12, L.boxRestZ);
  boxGroup.position.copy(boxRestPos);
  const bw = 0.12;
  const bh = L.boxWallH;
  const addPanel = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    boxGroup.add(mesh);
    return mesh;
  };
  addPanel(barkInnerMat, (L.boxHalfW + bw) * 2, 0.12, (L.boxHalfD + bw) * 2, 0, -0.06, 0);
  for (const side of [-1, 1]) {
    addPanel(barkMat, bw, bh, (L.boxHalfD + bw) * 2, side * (L.boxHalfW + bw * 0.5), bh * 0.5, 0);
    addPanel(barkMat, L.boxHalfW * 2, bh, bw, 0, bh * 0.5, side * (L.boxHalfD + bw * 0.5));
  }
  // Stitched rim band (root lacing)
  const band = new THREE.Mesh(
    new THREE.BoxGeometry((L.boxHalfW + bw) * 2 + 0.03, 0.09, (L.boxHalfD + bw) * 2 + 0.03),
    stitchMat
  );
  band.position.set(0, bh - 0.06, 0);
  boxGroup.add(band);
  detailMeshes.push(band);

  const applyMode = (): void => {
    const visuals = currentMode === 'visuals';
    lathe.visible = visuals;
    latheLow.visible = !visuals;
    for (const mesh of detailMeshes) mesh.castShadow = visuals;
  };

  const applyTextures = (): void => {
    const nextOak = createBogOakPlankTextures(currentTheme, currentMode);
    tableMat.map = nextOak.map;
    tableMat.normalMap = useNormalMaps() ? nextOak.normalMap : null;
    mapleMat.map = nextOak.map;
    mapleMat.color.set(mapleColor(currentTheme));
    tableMat.needsUpdate = true;
    mapleMat.needsUpdate = true;
    applyMode();
  };
  applyMode();

  return {
    arenaGroup,
    staging: { group: boxGroup, restPos: boxRestPos },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      const old = baseTex;
      baseTex = createMapleBaseTexture(theme);
      baseMat.map = baseTex;
      baseMat.needsUpdate = true;
      old.dispose();
      applyTextures();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyTextures();
    },
    dispose() {
      disposeObjectTree(arenaGroup);
      disposeObjectTree(boxGroup);
      // These canvas textures are built per stage (not cached like the oak/mat ones)
      baseTex.dispose();
      linenTex.dispose();
      barkTex.dispose();
    },
  };
}
