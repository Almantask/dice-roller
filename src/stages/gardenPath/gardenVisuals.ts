import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, instanced, plankTexture, seeded, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import {
  BASKET_CZ,
  BASKET_HALF_Z,
  BEND_OUTER_R,
  COURSE_HALF_X,
  GARDEN_HOP_SEC,
  GARDEN_LAYOUT as L,
  GARDEN_STAGGER_SEC,
  HEAD_Y,
  LAST_BANK_Z,
  LEDGE_FRONT_Z,
  NOSE_R,
  TERRACES,
  TRAY_TOP_Y,
  WEIR_X0,
  WEIR_X1,
  bedY,
  bendCX,
  lipZ,
  rimY,
  rowZ,
  straightRun,
  terraceDir,
} from './layout';

const HALF_W = L.streamW * 0.5;
const HILL_HALF_X = 13.5;

/** The watering can tips to pour while the dice are tipped into the spring, then rights itself. */
function canTiltAt(t: number, n: number): number {
  if (t <= 0) return 0;
  const lastEntry = GARDEN_HOP_SEC + Math.max(0, n - 1) * GARDEN_STAGGER_SEC;
  const up = THREE.MathUtils.smoothstep(t, 0, 0.35);
  const down = 1 - THREE.MathUtils.smoothstep(t, lastEntry + 0.25, lastEntry + 0.9);
  return up * down;
}

function grassTexture(): THREE.CanvasTexture {
  return speckleTexture(
    '#5f8a3c',
    (r) => (r < 0.45 ? '#4c7530' : r < 0.8 ? '#6f9c48' : r < 0.93 ? '#86ad57' : '#b8c46a'),
    4800,
    { repeat: [5, 7], seed: 23 }
  );
}

function wickerTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    128,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#8a6334';
      ctx.fillRect(0, 0, w, h);
      const cell = 16;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const over = ((x + y) / cell) % 2 === 0;
          ctx.fillStyle = over ? '#c2954f' : '#a97a3d';
          ctx.fillRect(x + 1, y + 2, cell - 2, cell - 4);
          ctx.fillStyle = 'rgba(60,35,10,0.35)';
          ctx.fillRect(x, y + (over ? 0 : cell - 2), cell, 2);
          ctx.globalAlpha = 0.2 + rnd() * 0.2;
          ctx.fillStyle = '#e6c37a';
          ctx.fillRect(x + 3, y + 5, cell - 6, 2);
          ctx.globalAlpha = 1;
        }
      }
      // Baltic zig-zag band at the rim
      ctx.fillStyle = '#efe5cf';
      ctx.fillRect(0, 6, w, 22);
      ctx.strokeStyle = '#a3242b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) ctx.lineTo(x, x % 24 === 0 ? 10 : 24);
      ctx.stroke();
    },
    { repeat: [3, 1] }
  );
}

function hayTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#c9a85a';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const a = rnd() * Math.PI;
        const len = 8 + rnd() * 22;
        ctx.strokeStyle = rnd() < 0.5 ? '#e2c578' : rnd() < 0.5 ? '#a8843d' : '#f0d998';
        ctx.globalAlpha = 0.5 + rnd() * 0.4;
        ctx.lineWidth = 1 + rnd();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    { repeat: [2.5, 1.5] }
  );
}

/** Stream water texture flowing along +U (left-to-right on UV), with ripples and white glints. */
function streamWaterTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    128,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#5298b3';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 85; i++) {
        ctx.strokeStyle = rnd() < 0.6 ? 'rgba(232,249,255,0.58)' : 'rgba(36,92,122,0.42)';
        ctx.lineWidth = 1 + rnd() * 1.6;
        const x = rnd() * w;
        const y = rnd() * h;
        const len = 10 + rnd() * 18;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + len * 0.5, y + (rnd() - 0.5) * 6, x + len, y);
        ctx.stroke();
      }
    },
    { repeat: [1, 1] }
  );
}

/** Falling water texture with vertical foam streaks for the terrace waterfalls. */
function fallWaterTexture(): THREE.CanvasTexture {
  return canvasTexture(
    128,
    128,
    (ctx, rnd, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#78bdd4');
      g.addColorStop(0.5, '#9ed6e8');
      g.addColorStop(1, '#dcf4fc');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 65; i++) {
        ctx.fillStyle = rnd() < 0.7 ? 'rgba(255,255,255,0.62)' : 'rgba(65,135,165,0.35)';
        ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 14 + rnd() * 28);
      }
    },
    { repeat: [1, 1] }
  );
}

/** Builds a curved horizontal ribbon in a bend (angular span `a0..a1`) on terrace `k` at `yOffset` above the bed. */
function bendRibbonGeometry(
  cx: number,
  cz: number,
  dir: number,
  rInner: number,
  rOuter: number,
  a0: number,
  a1: number,
  k: number,
  yOffset: number,
  segs = 10
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const arcLen = Math.abs(a1 - a0) * ((rInner + rOuter) * 0.5);
  for (let s = 0; s <= segs; s++) {
    const u = s / segs;
    const a = a0 + (a1 - a0) * u;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const xi = cx + dir * ca * rInner;
    const zi = cz + sa * rInner;
    const xo = cx + dir * ca * rOuter;
    const zo = cz + sa * rOuter;
    pos.push(xi, bedY(k, xi) + yOffset, zi, xo, bedY(k, xo) + yOffset, zo);
    uv.push((u * arcLen) / 3.5, 0, (u * arcLen) / 3.5, 1);
  }
  for (let s = 0; s < segs; s++) {
    const i = s * 2;
    if (dir > 0) idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    else idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}

/** Builds a straight stream strip on terrace `k` from `x0` to `x1`, UV flowing in `terraceDir(k)`. */
function straightRibbonGeometry(x0: number, x1: number, z: number, halfW: number, k: number, yOffset: number): THREE.BufferGeometry {
  const dir = terraceDir(k);
  const len = x1 - x0;
  const uMax = len / 3.5;
  const y0 = bedY(k, x0) + yOffset;
  const y1 = bedY(k, x1) + yOffset;
  const u0 = dir > 0 ? 0 : uMax;
  const u1 = dir > 0 ? uMax : 0;
  const pos = [
    x0, y0, z - halfW,
    x1, y1, z - halfW,
    x0, y0, z + halfW,
    x1, y1, z + halfW,
  ];
  const uv = [u0, 0, u1, 0, u0, 1, u1, 1];
  const idx = [0, 2, 1, 1, 2, 3];
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}

/** Builds the curved outer bank wall (grass-topped stone berm) around bend `b`. */
function outerBermGeometry(b: number): { top: THREE.BufferGeometry; wall: THREE.BufferGeometry } {
  const cx = bendCX(b);
  const cz = lipZ(b);
  const dir = terraceDir(b);
  const segs = 12;
  const rIn = BEND_OUTER_R;
  const outerX = dir * HILL_HALF_X;

  const topPos: number[] = [];
  const topUv: number[] = [];
  const topIdx: number[] = [];
  const wallPos: number[] = [];
  const wallUv: number[] = [];
  const wallIdx: number[] = [];

  for (let s = 0; s <= segs; s++) {
    const u = s / segs;
    const a = -Math.PI / 2 + Math.PI * u;
    const xIn = cx + dir * Math.cos(a) * rIn;
    const zIn = cz + Math.sin(a) * rIn;
    const topY = rimY(b, xIn);
    const botY = bedY(b + 1, xIn) - 0.15;

    topPos.push(xIn, topY, zIn, outerX, topY, zIn);
    topUv.push((xIn + HILL_HALF_X) / 8, (zIn + 20) / 8, (outerX + HILL_HALF_X) / 8, (zIn + 20) / 8);

    wallPos.push(xIn, botY, zIn, xIn, topY, zIn);
    wallUv.push(u * 4, 0, u * 4, 1);
  }
  for (let s = 0; s < segs; s++) {
    const i = s * 2;
    if (dir > 0) {
      topIdx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      wallIdx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    } else {
      topIdx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      wallIdx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const make = (p: number[], u: number[], ix: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  };
  return { top: make(topPos, topUv, topIdx), wall: make(wallPos, wallUv, wallIdx) };
}

/** A pumpkin: a squashed, ribbed sphere with a stalk. */
function pumpkinGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.46, 16, 10);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const rib = 1 - 0.07 * Math.abs(Math.sin(a * 5));
    p.setXYZ(i, v.x * rib, v.y * 0.68, v.z * rib);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Builds Daržų Takelis: a terraced garden hillside with a stream winding back and forth over five
 * terraces and dropping down little waterfalls at each bend into a wicker harvest basket.
 */
export function gardenVisuals(initialTheme: ThemeMode = 'light', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const grassTex = grassTexture();
  const wickerTex = wickerTexture();
  const hayTex = hayTexture();
  const waterTex = streamWaterTexture();
  const fallTex = fallWaterTexture();
  const woodTex = plankTexture('#8a6440', '#4a321c', { repeat: [1, 1], seed: 5 });

  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 });
  const bedMat = new THREE.MeshStandardMaterial({ color: '#786548', roughness: 0.96 });
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: '#9bd2e6',
    transparent: true,
    opacity: 0.58,
    roughness: 0.14,
    metalness: 0.1,
    depthWrite: false,
  });
  const fallMat = new THREE.MeshStandardMaterial({
    map: fallTex,
    color: '#d4f2fc',
    transparent: true,
    opacity: 0.78,
    roughness: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    color: '#eef9ff',
    transparent: true,
    opacity: 0.68,
    roughness: 0.4,
    depthWrite: false,
  });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#8d8a82', roughness: 0.9, flatShading: true });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#7e7a70', roughness: 0.92, side: THREE.DoubleSide });
  const wickerMat = new THREE.MeshStandardMaterial({ map: wickerTex, roughness: 0.85 });
  const hayMat = new THREE.MeshStandardMaterial({ map: hayTex, roughness: 0.95 });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.8 });
  const pumpkinMat = new THREE.MeshStandardMaterial({ color: '#e07b25', roughness: 0.6 });
  const stalkMat = new THREE.MeshStandardMaterial({ color: '#5b4a24', roughness: 0.9 });
  const cabbageMat = new THREE.MeshStandardMaterial({ color: '#8fbf6a', roughness: 0.75 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#4f8a3a', roughness: 0.8, side: THREE.DoubleSide });
  const tinMat = new THREE.MeshStandardMaterial({ color: '#7f9a95', roughness: 0.35, metalness: 0.8 });
  const clothMat = new THREE.MeshStandardMaterial({ color: '#a3242b', roughness: 0.9 });
  const linenMat = new THREE.MeshStandardMaterial({ color: '#e6dcc4', roughness: 0.9 });
  const strawMat = new THREE.MeshStandardMaterial({ color: '#d8b75e', roughness: 0.95 });
  const streamMat = new THREE.MeshStandardMaterial({ color: '#bfe6f2', transparent: true, opacity: 0.72, roughness: 0.1 });
  const fireflyMat = new THREE.PointsMaterial({ color: '#f6f08a', size: 0.16, transparent: true, opacity: 0.9, depthWrite: false });

  const arena = new THREE.Group();
  const rnd = seeded(31);
  let light = initialTheme === 'light';

  // ---- Flat meadow around the hill and basket ----
  const yard = addMesh(arena, new THREE.PlaneGeometry(42, 46), grassMat, 0, -0.04, -3, { cast: false });
  yard.rotation.x = -Math.PI / 2;

  // ---- Terraced hillside body, stream beds, water ribbons and waterfalls ----
  const waterMeshes: THREE.Mesh[] = [];
  const addWater = (geom: THREE.BufferGeometry, mat: THREE.Material = waterMat) => {
    const m = new THREE.Mesh(geom, mat);
    m.renderOrder = 2;
    arena.add(m);
    waterMeshes.push(m);
    return m;
  };

  // Hilltop lawn behind terrace 0, plus solid hillside core beneath it
  const hillBackZ = -22.5;
  const bank0BackZ = rowZ(0) - HALF_W;
  const topLawnY = rimY(0, 0);
  addMesh(arena, new THREE.BoxGeometry(HILL_HALF_X * 2, topLawnY + 0.2, bank0BackZ - hillBackZ), grassMat, 0, (topLawnY - 0.2) * 0.5, (hillBackZ + bank0BackZ) * 0.5, { cast: false });
  // Left hilltop flank beside the spring (x from -HILL_HALF_X to headEndX)
  const springW = L.headEndX + HILL_HALF_X;
  addMesh(arena, new THREE.BoxGeometry(springW, topLawnY + 0.2, L.streamW + 0.4), grassMat, -HILL_HALF_X + springW * 0.5, (topLawnY - 0.2) * 0.5, rowZ(0), { cast: false });
  // Stone headwall of the spring
  addMesh(arena, new THREE.BoxGeometry(0.42, L.bankH + 0.35, L.streamW + 0.6), stoneMat, L.headEndX - 0.2, HEAD_Y + (L.bankH + 0.15) * 0.5, rowZ(0));

  for (let k = 0; k < TERRACES; k++) {
    const { x0, x1 } = straightRun(k);
    const z = rowZ(k);

    // Solid earth/stone terrace foundation strictly below the lowest point of the sloped stream bed
    const zStart = k === 0 ? bank0BackZ : lipZ(k - 1);
    const zEnd = k === TERRACES - 1 ? LAST_BANK_Z : lipZ(k);
    const bedLowY = Math.min(bedY(k, -COURSE_HALF_X), bedY(k, COURSE_HALF_X)) - 0.12;
    addMesh(arena, new THREE.BoxGeometry(HILL_HALF_X * 2, Math.max(0.4, bedLowY), zEnd - zStart), wallMat, 0, bedLowY * 0.5, (zStart + zEnd) * 0.5, { cast: false });
    // Grass flank lawns outside the stream on the non-bend side of each terrace
    if (k > 0) {
      const prevDir = terraceDir(k - 1);
      // On the side opposite bend k-1, grass covers the flank from the outer hillside to the bend of terrace k (if any)
      const flankSide = -prevDir;
      const flankInner = flankSide > 0 ? Math.max(x1, bendCX(k - 1)) : Math.min(x0, bendCX(k - 1));
      if (k < TERRACES - 1) {
        // Flank outside bend k's outer berm is already covered by outerBermGeometry; cover the strip between bend k-1's zEnd and bend k's zStart
        const fx0 = prevDir > 0 ? -HILL_HALF_X : COURSE_HALF_X;
        const fx1 = prevDir > 0 ? -COURSE_HALF_X : HILL_HALF_X;
        const fw = fx1 - fx0;
        const fcx = (fx0 + fx1) * 0.5;
        const fy = rimY(k, fcx);
        addMesh(arena, new THREE.BoxGeometry(fw, fy, zEnd - zStart), wallMat, fcx, fy * 0.5, (zStart + zEnd) * 0.5, { cast: false });
        addMesh(arena, new THREE.BoxGeometry(fw, 0.16, zEnd - zStart), grassMat, fcx, fy - 0.04, (zStart + zEnd) * 0.5, { cast: false });
      }
      void flankInner;
    }

    // Stream bed and flowing water ribbon along the straight run
    const bedStraight = straightRibbonGeometry(x0, x1, z, HALF_W + 0.08, k, 0.005);
    const bedM = new THREE.Mesh(bedStraight, bedMat);
    bedM.receiveShadow = true;
    arena.add(bedM);
    addWater(straightRibbonGeometry(x0, x1, z, HALF_W + 0.04, k, 0.065));

    if (k < TERRACES - 1) {
      const dir = terraceDir(k);
      const cx = bendCX(k);
      const cz = lipZ(k);

      // Garden strip separating terrace k from terrace k+1, with a rounded grassy nose
      const stripX0 = dir > 0 ? -HILL_HALF_X : cx;
      const stripX1 = dir > 0 ? cx : HILL_HALF_X;
      const stripW = stripX1 - stripX0;
      const stripCx = (stripX0 + stripX1) * 0.5;
      const stripTop = rimY(k, stripCx);
      const stripBot = bedY(k + 1, stripCx) - 0.15;
      addMesh(arena, new THREE.BoxGeometry(stripW, stripTop - stripBot, L.stripW), wallMat, stripCx, (stripTop + stripBot) * 0.5, cz);
      const stripLawn = addMesh(arena, new THREE.BoxGeometry(stripW, 0.16, L.stripW), grassMat, stripCx, stripTop - 0.06, cz, { cast: false });
      stripLawn.receiveShadow = true;

      // Rounded nose cap at (cx, cz)
      const noseTop = rimY(k, cx);
      const noseBot = bedY(k + 1, cx) - 0.15;
      addMesh(arena, new THREE.CylinderGeometry(NOSE_R, NOSE_R, noseTop - noseBot, 16), wallMat, cx, (noseTop + noseBot) * 0.5, cz);
      addMesh(arena, new THREE.CylinderGeometry(NOSE_R, NOSE_R, 0.16, 16), grassMat, cx, noseTop - 0.06, cz, { cast: false });

      // Curved bend bed & water: upper half on terrace k, lower half on terrace k+1
      const upperBed = new THREE.Mesh(bendRibbonGeometry(cx, cz, dir, NOSE_R - 0.04, BEND_OUTER_R + 0.06, -Math.PI / 2, 0, k, 0.005), bedMat);
      upperBed.receiveShadow = true;
      arena.add(upperBed);
      addWater(bendRibbonGeometry(cx, cz, dir, NOSE_R - 0.02, BEND_OUTER_R + 0.04, -Math.PI / 2, 0, k, 0.065));

      const lowerBed = new THREE.Mesh(bendRibbonGeometry(cx, cz, dir, NOSE_R - 0.04, BEND_OUTER_R + 0.06, 0, Math.PI / 2, k + 1, 0.005), bedMat);
      lowerBed.receiveShadow = true;
      arena.add(lowerBed);
      addWater(bendRibbonGeometry(cx, cz, dir, NOSE_R - 0.02, BEND_OUTER_R + 0.04, 0, Math.PI / 2, k + 1, 0.065));

      // Outer curved berm and flank lawn wrapping the bend (covers full terrace z span to hide step edges)
      const berm = outerBermGeometry(k);
      addMesh(arena, berm.top, grassMat, 0, 0, 0, { cast: false });
      addMesh(arena, berm.wall, wallMat, 0, 0, 0, { cast: false });
      // Fill solid wall + grass on the bend's far flank from bend outer radius to HILL_HALF_X
      const sideX0 = dir > 0 ? cx + BEND_OUTER_R : -HILL_HALF_X;
      const sideX1 = dir > 0 ? HILL_HALF_X : cx - BEND_OUTER_R;
      const sideW = sideX1 - sideX0;
      const sideCx = (sideX0 + sideX1) * 0.5;
      const sideTop = rimY(k, cx + dir * BEND_OUTER_R);
      const sideZ0 = rowZ(k) - HALF_W;
      const sideZ1 = rowZ(k + 1) + HALF_W;
      addMesh(arena, new THREE.BoxGeometry(sideW, sideTop, sideZ1 - sideZ0), wallMat, sideCx, sideTop * 0.5, (sideZ0 + sideZ1) * 0.5, { cast: false });
      addMesh(arena, new THREE.BoxGeometry(sideW, 0.16, sideZ1 - sideZ0), grassMat, sideCx, sideTop - 0.04, (sideZ0 + sideZ1) * 0.5, { cast: false });

      // Little waterfall dropping from terrace k to terrace k+1 at z = cz
      const fallMidX = cx + dir * (NOSE_R + HALF_W);
      const yHigh = bedY(k, fallMidX) + 0.065;
      const yLow = bedY(k + 1, fallMidX) + 0.04;
      const fallH = yHigh - yLow;
      const fallSheet = addMesh(arena, new THREE.PlaneGeometry(L.streamW + 0.04, fallH), fallMat, fallMidX, (yHigh + yLow) * 0.5, cz + 0.04, { cast: false });
      fallSheet.renderOrder = 3;
      // White splash foam at the foot of the waterfall
      const foam = addMesh(arena, new THREE.PlaneGeometry(L.streamW - 0.1, 0.55), foamMat, fallMidX, yLow + 0.03, cz + 0.34, { cast: false });
      foam.rotation.x = -Math.PI / 2;
      foam.renderOrder = 3;
    }
  }

  // Front stone ledge across the hill's foot (open along the weir WEIR_X0..WEIR_X1)
  const kLast = TERRACES - 1;
  const ledgeMidZ = (LAST_BANK_Z + LEDGE_FRONT_Z) * 0.5;
  const weirBedY = bedY(kLast, 0);
  // Base wall below the weir down to y = 0
  addMesh(arena, new THREE.BoxGeometry(HILL_HALF_X * 2, weirBedY, L.ledgeT + 0.06), stoneMat, 0, weirBedY * 0.5, ledgeMidZ);
  // Left closed wing of the ledge (-HILL_HALF_X .. WEIR_X0)
  const leftWingW = WEIR_X0 + HILL_HALF_X;
  const leftWingTop = rimY(kLast, -HILL_HALF_X + leftWingW * 0.5);
  addMesh(arena, new THREE.BoxGeometry(leftWingW, leftWingTop - weirBedY + 0.08, L.ledgeT + 0.08), stoneMat, -HILL_HALF_X + leftWingW * 0.5, (weirBedY + leftWingTop) * 0.5, ledgeMidZ);
  addMesh(arena, new THREE.BoxGeometry(leftWingW, 0.14, L.ledgeT + 0.1), grassMat, -HILL_HALF_X + leftWingW * 0.5, leftWingTop + 0.02, ledgeMidZ, { cast: false });
  // Right closed block at the end of terrace 4 (WEIR_X1 .. HILL_HALF_X)
  const rightBlockW = HILL_HALF_X - WEIR_X1;
  const rightBlockZ0 = rowZ(kLast) - HALF_W;
  const rightBlockTop = rimY(kLast, WEIR_X1 + rightBlockW * 0.5);
  addMesh(arena, new THREE.BoxGeometry(rightBlockW, rightBlockTop + 0.1, LEDGE_FRONT_Z - rightBlockZ0), wallMat, WEIR_X1 + rightBlockW * 0.5, rightBlockTop * 0.5, (rightBlockZ0 + LEDGE_FRONT_Z) * 0.5);
  addMesh(arena, new THREE.BoxGeometry(rightBlockW, 0.16, LEDGE_FRONT_Z - rightBlockZ0), grassMat, WEIR_X1 + rightBlockW * 0.5, rightBlockTop - 0.02, (rightBlockZ0 + LEDGE_FRONT_Z) * 0.5, { cast: false });

  // Waterfall spilling over the broad weir into the harvest basket
  const weirW = WEIR_X1 - WEIR_X0;
  const weirCx = (WEIR_X0 + WEIR_X1) * 0.5;
  addWater(straightRibbonGeometry(WEIR_X0, WEIR_X1, LAST_BANK_Z + L.ledgeT * 0.5, L.ledgeT * 0.52, kLast, 0.06));
  const weirFall = addMesh(arena, new THREE.PlaneGeometry(weirW, weirBedY + 0.06), fallMat, weirCx, (weirBedY + 0.04) * 0.5, LEDGE_FRONT_Z + 0.05, { cast: false });
  weirFall.renderOrder = 3;
  const weirFoam = addMesh(arena, new THREE.PlaneGeometry(weirW - 0.1, 0.7), foamMat, weirCx, 0.025, LEDGE_FRONT_Z + 0.38, { cast: false });
  weirFoam.rotation.x = -Math.PI / 2;
  weirFoam.renderOrder = 3;

  // Animate water flow (lightweight UV scroll)
  let waterOn = initialMode === 'visuals';
  waterMeshes[0]!.onBeforeRender = () => {
    if (!waterOn) return;
    const t = performance.now() / 1000;
    waterTex.offset.x = -((t * 1.15) % 1);
    fallTex.offset.y = (t * 1.65) % 1;
  };

  // ---- Bank stones lining the terraces and bends (single instanced mesh) ----
  const bankStones: { pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }[] = [];
  const pushStone = (x: number, y: number, z: number, sizeScale = 1) => {
    const s = (0.24 + rnd() * 0.13) * sizeScale;
    bankStones.push({
      pos: new THREE.Vector3(x, y + s * 0.42, z),
      rot: new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3),
      scale: new THREE.Vector3(s * 1.28, s * 0.9, s * 1.08),
    });
  };
  for (let k = 0; k < TERRACES; k++) {
    const { x0, x1 } = straightRun(k);
    const zBack = rowZ(k) - HALF_W;
    const zFront = rowZ(k) + HALF_W;
    for (let x = x0 + 0.3; x <= x1 - 0.3; x += 0.8 + rnd() * 0.35) {
      pushStone(x, rimY(k, x) - 0.08, zBack - 0.14);
      // Skip front bank stones along the open weir on the last terrace
      if (k < TERRACES - 1 || x < WEIR_X0 - 0.2) {
        pushStone(x, rimY(k, x) - 0.08, zFront + 0.14);
      }
    }
    if (k < TERRACES - 1) {
      const dir = terraceDir(k);
      const cx = bendCX(k);
      const cz = lipZ(k);
      for (let s = 0; s <= 7; s++) {
        const a = -Math.PI / 2 + (Math.PI * s) / 7;
        const x = cx + dir * Math.cos(a) * (BEND_OUTER_R + 0.16);
        const z = cz + Math.sin(a) * (BEND_OUTER_R + 0.16);
        pushStone(x, rimY(k, x) - 0.08, z);
      }
      for (let s = 0; s <= 3; s++) {
        const a = -Math.PI / 2 + (Math.PI * s) / 3;
        const x = cx + dir * Math.cos(a) * Math.max(0.2, NOSE_R - 0.12);
        const z = cz + Math.sin(a) * Math.max(0.2, NOSE_R - 0.12);
        pushStone(x, rimY(k, x) - 0.04, z, 0.85);
      }
    }
  }
  const stones = instanced(new THREE.IcosahedronGeometry(1, 0), stoneMat, bankStones);
  stones.castShadow = true;
  stones.receiveShadow = true;
  arena.add(stones);

  // ---- Pumpkins and cabbages on the terrace strips, flanks and hilltop ----
  const pumpkins: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  const cabbages: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  const addCrop = (x: number, y: number, z: number, isPumpkin: boolean, scaleMul = 1) => {
    const s = (isPumpkin ? 0.68 + rnd() * 0.28 : 0.64 + rnd() * 0.22) * scaleMul;
    (isPumpkin ? pumpkins : cabbages).push({
      pos: new THREE.Vector3(x, y + (isPumpkin ? 0.26 * s : 0.28 * s), z),
      rot: new THREE.Euler((rnd() - 0.5) * 0.25, rnd() * 6, (rnd() - 0.5) * 0.25),
      scale: s,
    });
  };
  // Along the narrow garden strips between terraces
  for (let k = 0; k < TERRACES - 1; k++) {
    const dir = terraceDir(k);
    const cz = lipZ(k);
    const xStart = dir > 0 ? -9.5 : bendCX(k) + 1.2;
    const xEnd = dir > 0 ? bendCX(k) - 1.2 : 9.5;
    let idx = k;
    for (let x = xStart; x <= xEnd; x += 1.65 + rnd() * 0.4) {
      // Leave room for the footbridge posts around x = 0 on terraces 1 & 2
      if ((k === 1 || k === 2) && Math.abs(x) < 1.5) continue;
      addCrop(x, rimY(k, x), cz + (rnd() - 0.5) * 0.2, idx % 2 === 0, 0.85);
      idx++;
    }
    // Outer flanks beyond each bend
    for (let row = 0; row < 2; row++) {
      const fx = dir * (COURSE_HALF_X + 1.3 + row * 1.6 + rnd() * 0.35);
      addCrop(fx, rimY(k, dir * COURSE_HALF_X), cz - 1.0 + row * 1.4, (k + row) % 2 === 0, 1.0);
      addCrop(fx, rimY(k, dir * COURSE_HALF_X), cz + 1.1 - row * 0.6, (k + row + 1) % 2 === 0, 0.95);
    }
  }
  // Hilltop beside the seed tray & spring, and beside the last terrace
  for (let x = 3.2; x <= 10.2; x += 1.8) {
    addCrop(x, topLawnY, rowZ(0) - HALF_W - 1.6 - rnd() * 1.2, Math.floor(x) % 2 === 0, 1.05);
  }
  for (let x = -10.0; x <= -5.2; x += 1.7) {
    addCrop(x, topLawnY, rowZ(0) - 0.4 + rnd() * 0.8, Math.floor(Math.abs(x)) % 2 === 1, 1.0);
  }
  for (let x = WEIR_X1 + 1.3; x <= 9.6; x += 1.7) {
    addCrop(x, rimY(kLast, x), rowZ(kLast) + (rnd() - 0.5) * 0.8, Math.floor(x) % 2 === 0, 1.0);
  }

  const pumpkinMesh = instanced(pumpkinGeometry(), pumpkinMat, pumpkins);
  pumpkinMesh.castShadow = true;
  arena.add(pumpkinMesh);
  const stalks = instanced(
    new THREE.CylinderGeometry(0.045, 0.065, 0.2, 6),
    stalkMat,
    pumpkins.map((p) => ({ pos: p.pos.clone().add(new THREE.Vector3(0, 0.34 * p.scale, 0)), scale: p.scale }))
  );
  arena.add(stalks);
  const cabbageMesh = instanced(new THREE.IcosahedronGeometry(0.4, 1), cabbageMat, cabbages);
  cabbageMesh.castShadow = true;
  arena.add(cabbageMesh);
  const leaves: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  for (const c of cabbages) {
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + c.rot.y;
      leaves.push({
        pos: c.pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.3 * c.scale, -0.1 * c.scale, Math.sin(a) * 0.3 * c.scale)),
        rot: new THREE.Euler(-1.1, -a + Math.PI / 2, 0, 'YXZ'),
        scale: c.scale,
      });
    }
  }
  arena.add(instanced(new THREE.CircleGeometry(0.32, 8), leafMat, leaves));

  // ---- Footbridge arching across the middle terrace (terrace 2, spanning z) ----
  const bridgeK = 2;
  const bridge = new THREE.Group();
  bridge.position.set(0, bedY(bridgeK, 0), rowZ(bridgeK));
  bridge.rotation.y = Math.PI / 2;
  const span = L.streamW + 1.4;
  for (let i = 0; i < 9; i++) {
    const u = i / 8 - 0.5;
    const x = u * span;
    const y = 2.15 + 0.35 * Math.cos(u * Math.PI);
    addMesh(bridge, new THREE.BoxGeometry(span / 9 + 0.02, 0.11, 1.35), woodMat, x, y, 0, {
      rot: new THREE.Euler(0, 0, -Math.sin(u * Math.PI) * 0.32),
    });
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(bridge, new THREE.CylinderGeometry(0.09, 0.11, 2.7, 8), woodMat, sx * (span / 2 - 0.12), 1.25, sz * 0.62);
    }
  }
  for (const sz of [-1, 1]) {
    addMesh(bridge, new THREE.TorusGeometry(span / 2, 0.045, 6, 20, Math.PI), woodMat, 0, 2.35, sz * 0.64, {
      scale: new THREE.Vector3(1, 0.52, 1),
    });
  }
  arena.add(bridge);

  // ---- Wicker harvest basket at the hill's foot ----
  const bw = L.basketHalfX * 2;
  const bd = BASKET_HALF_Z * 2;
  const hay = addMesh(arena, new THREE.PlaneGeometry(bw, bd), hayMat, 0, 0.004, BASKET_CZ, { cast: false });
  hay.rotation.x = -Math.PI / 2;

  const wallH = L.basketWallH;
  const wallT = 0.22;
  const basketWall = (w: number, x: number, z: number, rotY = 0) => {
    addMesh(arena, new THREE.BoxGeometry(w, wallH, wallT), wickerMat, x, wallH / 2, z, { rot: new THREE.Euler(0, rotY, 0) });
    addMesh(arena, new THREE.CylinderGeometry(0.13, 0.13, w + 0.2, 10), wickerMat, x, wallH, z, {
      rot: new THREE.Euler(0, rotY, Math.PI / 2),
    });
  };
  basketWall(bw + wallT * 2, 0, L.basketFrontZ + wallT / 2);
  basketWall(bd + wallT, -L.basketHalfX - wallT / 2, BASKET_CZ, Math.PI / 2);
  basketWall(bd + wallT, L.basketHalfX + wallT / 2, BASKET_CZ, Math.PI / 2);
  addMesh(arena, new THREE.TorusGeometry(1.4, 0.1, 8, 20, Math.PI), wickerMat, L.basketHalfX + 0.1, wallH, BASKET_CZ + 0.6, {
    rot: new THREE.Euler(0, Math.PI / 2, 0),
  });

  // ---- Scarecrow beside the harvest basket ----
  const crow = new THREE.Group();
  crow.position.set(-L.basketHalfX - 2.0, 0, BASKET_CZ - 1.2);
  addMesh(crow, new THREE.CylinderGeometry(0.08, 0.1, 4.4, 8), woodMat, 0, 2.2, 0);
  addMesh(crow, new THREE.CylinderGeometry(0.07, 0.07, 2.9, 8), woodMat, 0, 3.3, 0, { rot: new THREE.Euler(0, 0, Math.PI / 2) });
  addMesh(crow, new THREE.CylinderGeometry(0.42, 0.62, 1.45, 10), clothMat, 0, 2.9, 0);
  addMesh(crow, new THREE.SphereGeometry(0.38, 12, 10), linenMat, 0, 4.0, 0);
  addMesh(crow, new THREE.ConeGeometry(0.82, 0.72, 14), strawMat, 0, 4.55, 0);
  addMesh(crow, new THREE.CylinderGeometry(0.92, 0.92, 0.06, 16), strawMat, 0, 4.22, 0);
  for (const sx of [-1, 1]) {
    addMesh(crow, new THREE.ConeGeometry(0.16, 0.48, 6), strawMat, sx * 1.5, 3.3, 0, { rot: new THREE.Euler(0, 0, sx * Math.PI / 2) });
  }
  crow.rotation.y = 0.5;
  arena.add(crow);

  // ---- Seed tray on the hilltop behind the spring ----
  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3(L.trayX, TRAY_TOP_Y, L.trayZ);
  stagingGroup.position.copy(stagingRest);
  const tw = L.trayCols * L.trayStep + 0.5;
  const td = L.trayRows * L.trayStep + 0.5;
  const trayCenterZ = L.trayStep * -1; // rows run from +1 to -3 steps around trayZ
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.14, td), woodMat, 0, -0.07, trayCenterZ);
  for (const sx of [-1, 1]) addMesh(stagingGroup, new THREE.BoxGeometry(0.12, 0.34, td), woodMat, sx * (tw / 2 - 0.06), 0.1, trayCenterZ);
  for (const sz of [-1, 1]) addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.34, 0.12), woodMat, 0, 0.1, trayCenterZ + sz * (td / 2 - 0.06));
  const legH = TRAY_TOP_Y - rimY(0, L.trayX);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(stagingGroup, new THREE.BoxGeometry(0.16, legH + 0.14, 0.16), woodMat, sx * (tw / 2 - 0.2), -legH / 2 - 0.08, trayCenterZ + sz * (td / 2 - 0.2));
    }
  }

  // ---- Watering can beside the spring; tips to pour as the dice go in ----
  const can = new THREE.Group();
  const pivot = new THREE.Vector3(L.headEndX - 1.15, rimY(0, L.headEndX), rowZ(0));
  can.position.copy(pivot);
  const tipper = new THREE.Group();
  tipper.position.x = 0.6;
  can.add(tipper);
  const body = new THREE.Group();
  body.position.x = -0.6;
  tipper.add(body);
  addMesh(body, new THREE.CylinderGeometry(0.55, 0.62, 1.2, 16), tinMat, 0, 0.6, 0);
  addMesh(body, new THREE.TorusGeometry(0.42, 0.06, 6, 16, Math.PI), tinMat, -0.1, 1.25, 0, { rot: new THREE.Euler(0, Math.PI / 2, 0) });
  addMesh(body, new THREE.CylinderGeometry(0.06, 0.1, 1.5, 8), tinMat, 0.85, 0.9, 0, { rot: new THREE.Euler(0, 0, -0.95) });
  addMesh(body, new THREE.CylinderGeometry(0.17, 0.08, 0.16, 10), tinMat, 1.43, 1.32, 0, { rot: new THREE.Euler(0, 0, -0.95) });
  const stream = addMesh(can, new THREE.CylinderGeometry(0.05, 0.12, 1.0, 8, 1, true), streamMat, 2.13, -0.1, 0, { cast: false });
  stream.visible = false;
  can.rotation.y = 0; // faces straight +x into the spring
  arena.add(can);

  // ---- Fireflies over the terraced garden (dark visuals mode) ----
  const flyCount = 40;
  const flyBase: number[] = [];
  for (let i = 0; i < flyCount; i++) {
    const z = -15 + rnd() * 24;
    const x = (rnd() - 0.5) * 20;
    const k = Math.max(0, Math.min(TERRACES - 1, Math.floor((z - rowZ(0) + 2) / 4)));
    const baseY = z > LEDGE_FRONT_Z ? 0.5 : rimY(k, x);
    flyBase.push(x, baseY + 0.7 + rnd() * 2.0, z);
  }
  const flyGeom = new THREE.BufferGeometry();
  flyGeom.setAttribute('position', new THREE.Float32BufferAttribute(flyBase.slice(), 3));
  const flies = new THREE.Points(flyGeom, fireflyMat);
  flies.onBeforeRender = () => {
    const t = performance.now() / 1000;
    const p = flyGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < flyCount; i++) {
      p.setXYZ(
        i,
        flyBase[i * 3]! + Math.sin(t * 0.7 + i * 1.7) * 0.35,
        flyBase[i * 3 + 1]! + Math.sin(t * 1.1 + i) * 0.25,
        flyBase[i * 3 + 2]! + Math.cos(t * 0.6 + i * 2.3) * 0.35
      );
    }
    p.needsUpdate = true;
    fireflyMat.opacity = 0.55 + 0.35 * Math.sin(t * 3 + 1);
  };
  arena.add(flies);

  return simpleStageVisuals(arena, { group: stagingGroup, restPos: stagingRest }, {
    textures: [grassTex, wickerTex, hayTex, waterTex, fallTex, woodTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (isLight) => {
      light = isLight;
      grassMat.color.set(light ? '#ffffff' : '#9fb59a');
      flies.visible = !light && waterOn;
    },
    onMode: (visuals) => {
      waterOn = visuals;
      flies.visible = visuals && !light;
    },
    poseKinematics(t, n) {
      const tilt = canTiltAt(t, n);
      tipper.rotation.z = -tilt * 0.75;
      stream.visible = tilt > 0.6;
    },
  });
}
