import * as THREE from 'three';
import { createBogOakPlankTextures, createSamogitianMatTextures } from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { TOWER_LAYOUT as L, TOWER_YARD_CENTER_Z, TOWER_YARD_HALF_D, baffleLength, baffleTransform } from './layout';

const SLAT_W = 0.12;
const SLAT_GAP = 0.35; // narrower than the smallest die, so the lattice reads as solid to the dice
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Alpha-tested lattice texture for Performance mode: the whole front in one draw call. */
function createLatticeTexture(widthU: number, heightU: number): THREE.CanvasTexture {
  const pxPerU = 64;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthU * pxPerU);
  canvas.height = Math.round(heightU * pxPerU);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const pitch = (SLAT_W + SLAT_GAP) * pxPerU;
  ctx.fillStyle = '#6b4a2e';
  for (let x = 0; x <= canvas.width; x += pitch) {
    ctx.fillRect(x, 0, SLAT_W * pxPerU, canvas.height);
  }
  ctx.strokeStyle = '#5a3c24';
  ctx.lineWidth = SLAT_W * pxPerU * 0.9;
  const band = canvas.width;
  for (let y = -band; y < canvas.height + band; y += band) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y + band);
    ctx.moveTo(canvas.width, y);
    ctx.lineTo(0, y + band);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Pilies Bokštas: a log watchtower with a flared hopper, iron bands, an open oak lattice
 * below the solid upper shaft, a torch-lit gate onto a walled yard, stepped oak shelves on its flanks
 * and the carved kaušas hanging beside the hopper.
 */
export function createTowerVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  let currentTheme = initialTheme;
  let currentMode = initialMode;

  const oakTex = createBogOakPlankTextures(currentTheme, currentMode);
  const matTex = createSamogitianMatTextures(currentTheme, currentMode);
  // Performance mode drops the wood and yard normal maps (flat shading, cheaper fragment shader)
  const useNormalMaps = (): boolean => currentMode === 'visuals';

  const logMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    normalMap: useNormalMaps() ? oakTex.normalMap : null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.7,
    metalness: 0.04,
  });
  const ashColor = (t: ThemeMode) => (t === 'light' ? '#d9bc9c' : '#ad8462');
  const ashMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    normalMap: useNormalMaps() ? oakTex.normalMap : null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: new THREE.Color(ashColor(currentTheme)),
    roughness: 0.58,
    metalness: 0.04,
  });
  const slatMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#7a5434'), roughness: 0.72, metalness: 0.03 });
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#272b31'), roughness: 0.38, metalness: 0.86 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d49b47'), roughness: 0.26, metalness: 0.92 });
  const yardMat = new THREE.MeshStandardMaterial({
    map: matTex.map,
    normalMap: useNormalMaps() ? matTex.normalMap : null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.86,
    metalness: 0.02,
  });
  const flameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffb347'),
    emissive: new THREE.Color('#ff8a1f'),
    emissiveIntensity: 2.4,
    roughness: 1,
  });

  const arenaGroup = new THREE.Group();
  const detailShadowCasters: THREE.Mesh[] = [];

  const addBox = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    opts: { cast?: boolean; receive?: boolean; rot?: THREE.Quaternion; detail?: boolean } = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    if (opts.rot) mesh.quaternion.copy(opts.rot);
    mesh.castShadow = opts.cast ?? true;
    mesh.receiveShadow = opts.receive ?? true;
    if (opts.detail) detailShadowCasters.push(mesh);
    parent.add(mesh);
    return mesh;
  };

  const W = L.shaftHalfW;
  const T = L.wallT;
  const outerW = W + T;
  const czShaft = L.shaftCenterZ;
  const outerD = L.shaftHalfD + T;
  const frontZ = L.shaftZFront + T * 0.5;

  // --- Ground & yard ---
  const ground = addBox(arenaGroup, logMat, 26, 0.9, 20, 0, -0.48, -0.5, { cast: false });
  ground.receiveShadow = true;

  const yardDepth = TOWER_YARD_HALF_D * 2;
  const yardPlane = new THREE.Mesh(new THREE.PlaneGeometry(L.yardHalfW * 2, yardDepth), yardMat);
  yardPlane.rotation.x = -Math.PI / 2;
  yardPlane.position.set(L.yardCenterX, 0.002, TOWER_YARD_CENTER_Z);
  yardPlane.receiveShadow = true;
  arenaGroup.add(yardPlane);

  const ywt = L.yardWallT;
  const ywh = L.yardWallH;
  for (const side of [-1, 1]) {
    addBox(arenaGroup, logMat, ywt, ywh, yardDepth + ywt * 2, side * (L.yardHalfW + ywt * 0.5), ywh * 0.5, TOWER_YARD_CENTER_Z);
    const backW = L.yardHalfW - outerW;
    addBox(arenaGroup, logMat, backW + ywt, ywh, ywt, side * (outerW + backW * 0.5 + ywt * 0.5), ywh * 0.5, L.yardZBack - ywt * 0.5);
  }
  addBox(arenaGroup, logMat, L.yardHalfW * 2 + ywt * 2, ywh, ywt, 0, ywh * 0.5, L.yardZFront + ywt * 0.5);

  // --- Tower shell ---
  const shaftH = L.shaftTopY;
  for (const side of [-1, 1]) {
    addBox(arenaGroup, logMat, T, shaftH, outerD * 2, side * (W + T * 0.5), shaftH * 0.5, czShaft);
  }
  addBox(arenaGroup, logMat, outerW * 2, shaftH, T, 0, shaftH * 0.5, L.shaftZBack - T * 0.5);
  // Opaque planks over the hopper end of the shaft (hides the symmetry blend, fairness invariant 3)
  const solidH = shaftH - L.latticeTopY;
  addBox(arenaGroup, logMat, outerW * 2, solidH, T, 0, L.latticeTopY + solidH * 0.5, frontZ);
  // Gate lintel and posts
  addBox(arenaGroup, logMat, outerW * 2, 0.34, T + 0.08, 0, L.gateTopY + 0.17, frontZ);
  for (const side of [-1, 1]) {
    addBox(arenaGroup, logMat, 0.26, L.latticeTopY - L.gateTopY, T + 0.06, side * (W + 0.08), (L.latticeTopY + L.gateTopY) * 0.5, frontZ);
  }

  // Iron bands around the tower
  for (const y of [0.3, L.gateTopY + 0.17, L.latticeTopY, shaftH - 0.18]) {
    const bandH = 0.16;
    addBox(arenaGroup, ironMat, outerW * 2 + 0.06, bandH, 0.06, 0, y, frontZ + T * 0.5 + 0.03, { detail: true });
    addBox(arenaGroup, ironMat, outerW * 2 + 0.06, bandH, 0.06, 0, y, L.shaftZBack - T - 0.03, { detail: true });
    for (const side of [-1, 1]) {
      addBox(arenaGroup, ironMat, 0.06, bandH, outerD * 2 + 0.06, side * (outerW + 0.03), y, czShaft, { detail: true });
    }
  }

  // Hopper: four boards flaring outwards above the shaft
  const hopperH = L.hopperTopY - L.shaftTopY + 0.2;
  const flareAngle = Math.atan2(L.hopperFlare, hopperH);
  const boardH = Math.hypot(hopperH, L.hopperFlare);
  const midY = L.shaftTopY - 0.1 + hopperH * 0.5;
  const rot = new THREE.Quaternion();
  for (const side of [-1, 1]) {
    rot.setFromAxisAngle(Z_AXIS, -side * flareAngle);
    addBox(arenaGroup, logMat, T * 0.8, boardH, (outerD + L.hopperFlare) * 2, side * (W + T * 0.5 + L.hopperFlare * 0.5), midY, czShaft, { rot });
    rot.setFromAxisAngle(X_AXIS, side * flareAngle);
    const zWall = side < 0 ? L.shaftZBack - T * 0.5 : L.shaftZFront + T * 0.5;
    addBox(arenaGroup, logMat, (outerW + L.hopperFlare) * 2, boardH, T * 0.8, 0, midY, zWall + side * L.hopperFlare * 0.5, { rot });
  }
  // Bronze rim on the hopper mouth
  const rimGeomW = new THREE.BoxGeometry((outerW + L.hopperFlare) * 2 + 0.2, 0.1, 0.14);
  const rimGeomD = new THREE.BoxGeometry(0.14, 0.1, (outerD + L.hopperFlare) * 2 + 0.2);
  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(rimGeomW, bronzeMat);
    rw.position.set(0, L.hopperTopY + 0.12, czShaft + side * (outerD + L.hopperFlare));
    arenaGroup.add(rw);
    const rd = new THREE.Mesh(rimGeomD, bronzeMat);
    rd.position.set(side * (outerW + L.hopperFlare), L.hopperTopY + 0.12, czShaft);
    arenaGroup.add(rd);
  }

  // --- Inside the shaft: baffles, chute, apron (seen through the lattice) ---
  for (const b of L.baffles) {
    const t = baffleTransform(b);
    rot.setFromAxisAngle(Z_AXIS, t.rotZ);
    addBox(arenaGroup, ashMat, baffleLength(), L.baffleThick, L.shaftHalfD * 2, t.x, t.y, czShaft, { rot });
  }
  const rampRun = L.rampFrontZ - L.shaftZBack;
  const rampDrop = L.rampBackY - L.rampFrontY;
  const rampAngle = Math.atan2(rampDrop, rampRun);
  rot.setFromAxisAngle(X_AXIS, rampAngle);
  addBox(arenaGroup, ashMat, W * 2, 0.2, Math.hypot(rampRun, rampDrop), 0, (L.rampBackY + L.rampFrontY) * 0.5 - 0.1, L.shaftZBack + rampRun * 0.5, { rot });
  const apronRun = L.apronFrontZ - L.rampFrontZ;
  const apronAngle = Math.atan2(L.rampFrontY, apronRun);
  rot.setFromAxisAngle(X_AXIS, apronAngle);
  addBox(arenaGroup, ashMat, W * 2, 0.2, Math.hypot(apronRun, L.rampFrontY), 0, L.rampFrontY * 0.5 - 0.1, L.rampFrontZ + apronRun * 0.5, { rot });

  // Warm light inside the shaft so falling dice glow through the slats (Best Visuals only)
  const shaftLight = new THREE.PointLight(0xffa24a, 9, 9, 1.6);
  shaftLight.position.set(0, (L.gateTopY + L.latticeTopY) * 0.5, czShaft + 0.3);
  arenaGroup.add(shaftLight);

  // --- Open lattice front (visual only: physics uses one solid cuboid) ---
  const latticeH = L.latticeTopY - L.gateTopY - 0.34;
  const latticeMidY = L.gateTopY + 0.34 + latticeH * 0.5;
  const latticeW = W * 2;
  const slatGroup = new THREE.Group();
  const slatGeom = new THREE.BoxGeometry(SLAT_W, latticeH, 0.1);
  const pitch = SLAT_W + SLAT_GAP;
  const slatCount = Math.floor(latticeW / pitch);
  const slatStart = -((slatCount - 1) * pitch) * 0.5;
  for (let i = 0; i < slatCount; i++) {
    const slat = new THREE.Mesh(slatGeom, slatMat);
    slat.position.set(slatStart + i * pitch, latticeMidY, frontZ);
    slat.castShadow = true;
    slat.receiveShadow = true;
    slatGroup.add(slat);
  }
  // Vijtinė juosta: rows of X cross-braces, alternately woven in front of and behind the slats
  const cell = latticeW * 0.5;
  const braceGeom = new THREE.BoxGeometry(SLAT_W * 0.9, Math.hypot(cell, cell), 0.07);
  const rows = Math.floor(latticeH / cell);
  const rowsBottom = latticeMidY - (rows * cell) * 0.5 + cell * 0.5;
  let woven = 0;
  for (let r = 0; r < rows; r++) {
    for (const cx of [-cell * 0.5, cell * 0.5]) {
      for (const dir of [-1, 1]) {
        const brace = new THREE.Mesh(braceGeom, slatMat);
        brace.position.set(cx, rowsBottom + r * cell, frontZ + (woven++ % 2 === 0 ? 0.09 : -0.09));
        brace.rotation.z = (dir * Math.PI) / 4;
        brace.castShadow = true;
        slatGroup.add(brace);
      }
      woven++;
    }
  }
  arenaGroup.add(slatGroup);

  const latticeTex = createLatticeTexture(latticeW, latticeH);
  const latticePlaneMat = new THREE.MeshStandardMaterial({
    map: latticeTex,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.75,
  });
  const latticePlane = new THREE.Mesh(new THREE.PlaneGeometry(latticeW, latticeH), latticePlaneMat);
  latticePlane.position.set(0, latticeMidY, frontZ + 0.05);
  arenaGroup.add(latticePlane);

  // --- Torch-lit gate ---
  const torchGeom = new THREE.CylinderGeometry(0.07, 0.05, 0.8, 8);
  const flameGeom = new THREE.ConeGeometry(0.13, 0.36, 10);
  for (const side of [-1, 1]) {
    const torch = new THREE.Mesh(torchGeom, ironMat);
    torch.position.set(side * (outerW + 0.25), 2.1, frontZ + 0.3);
    torch.rotation.z = side * -0.25;
    arenaGroup.add(torch);
    const flame = new THREE.Mesh(flameGeom, flameMat);
    flame.position.set(side * (outerW + 0.36), 2.62, frontZ + 0.3);
    arenaGroup.add(flame);
  }
  const gateLight = new THREE.PointLight(0xff9a3c, 7, 8, 1.7);
  gateLight.position.set(0, 2.9, frontZ + 1.2);
  arenaGroup.add(gateLight);

  // --- Stepped oak shelves with carved cups (ten per tier) ---
  const slotsPerSide = L.shelfSlotsPerSide;
  const shelfLen = (slotsPerSide - 1) * L.shelfSlotStep + 1.1;
  const cupGeom = new THREE.TorusGeometry(0.4, 0.05, 6, 20);
  const cups = new THREE.InstancedMesh(cupGeom, bronzeMat, slotsPerSide * 2 * L.shelfTiers.length);
  const cupMatrix = new THREE.Matrix4();
  const cupQuat = new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2);
  const cupScale = new THREE.Vector3(1, 1, 1);
  const cupPos = new THREE.Vector3();
  let cupIdx = 0;
  for (const tier of L.shelfTiers) {
    for (const side of [-1, 1]) {
      const cx = side * (L.shelfInnerX + (slotsPerSide - 1) * L.shelfSlotStep * 0.5);
      addBox(arenaGroup, ashMat, shelfLen, tier.topY, L.shelfDepth, cx, tier.topY * 0.5, tier.z);
      for (let k = 0; k < slotsPerSide; k++) {
        cupPos.set(side * (L.shelfInnerX + k * L.shelfSlotStep), tier.topY + 0.02, tier.z);
        cups.setMatrixAt(cupIdx++, cupMatrix.compose(cupPos, cupQuat, cupScale));
      }
    }
  }
  cups.receiveShadow = true;
  arenaGroup.add(cups);

  // Iron bracket the kaušas hangs from
  const scoopSide = Math.sign(L.scoopRestX);
  const bracketLen = Math.abs(L.scoopRestX) - outerW - L.scoopHalfW + 0.2;
  addBox(arenaGroup, ironMat, bracketLen, 0.12, 0.12, scoopSide * (outerW + bracketLen * 0.5), L.scoopRestY - 0.32, L.scoopRestZ);

  // --- Kaušas (staging group: moves in Shake Mode and tips on release) ---
  const scoopGroup = new THREE.Group();
  const scoopRestPos = new THREE.Vector3(L.scoopRestX, L.scoopRestY, L.scoopRestZ);
  scoopGroup.position.copy(scoopRestPos);
  const sw = 0.22;
  const sh = 0.95;
  const shx = L.scoopHalfW;
  const shz = L.scoopHalfD;
  addBox(scoopGroup, ashMat, (shx + sw) * 2, 0.24, (shz + sw) * 2, 0, -0.12, 0);
  for (const side of [-1, 1]) {
    addBox(scoopGroup, ashMat, sw, sh, (shz + sw) * 2, side * (shx + sw * 0.5), sh * 0.5, 0);
    addBox(scoopGroup, ashMat, shx * 2, sh, sw, 0, sh * 0.5, side * (shz + sw * 0.5));
  }
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 10), ashMat);
  // The handle points away from the tower
  handle.rotation.z = scoopSide * (Math.PI / 2 - 0.35);
  handle.position.set(scoopSide * (shx + sw + 0.65), sh * 0.75, 0);
  handle.castShadow = true;
  scoopGroup.add(handle);
  const scoopBand = new THREE.Mesh(new THREE.BoxGeometry((shx + sw) * 2 + 0.04, 0.1, (shz + sw) * 2 + 0.04), ironMat);
  scoopBand.position.set(0, sh - 0.12, 0);
  scoopGroup.add(scoopBand);

  const applyMode = (): void => {
    const visuals = currentMode === 'visuals';
    slatGroup.visible = visuals;
    latticePlane.visible = !visuals;
    shaftLight.visible = visuals;
    gateLight.visible = visuals;
    for (const m of detailShadowCasters) m.castShadow = visuals;
  };

  const applyTextures = (): void => {
    const nextOak = createBogOakPlankTextures(currentTheme, currentMode);
    const nextMat = createSamogitianMatTextures(currentTheme, currentMode);
    const normals = useNormalMaps();
    logMat.map = nextOak.map;
    logMat.normalMap = normals ? nextOak.normalMap : null;
    ashMat.map = nextOak.map;
    ashMat.normalMap = normals ? nextOak.normalMap : null;
    ashMat.color.set(ashColor(currentTheme));
    yardMat.map = nextMat.map;
    yardMat.normalMap = normals ? nextMat.normalMap : null;
    logMat.needsUpdate = true;
    ashMat.needsUpdate = true;
    yardMat.needsUpdate = true;
    applyMode();
  };
  applyMode();

  return {
    arenaGroup,
    staging: { group: scoopGroup, restPos: scoopRestPos },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      applyTextures();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyTextures();
    },
    dispose() {
      disposeObjectTree(arenaGroup);
      disposeObjectTree(scoopGroup);
      latticeTex.dispose(); // Not cached, unlike the procedural oak/mat textures
    },
  };
}
