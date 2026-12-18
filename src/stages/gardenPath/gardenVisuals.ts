import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, instanced, plankTexture, seeded, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import { bankX } from './gardenPhysics';
import {
  BASKET_CZ,
  BASKET_HALF_Z,
  CREEK_STONES,
  GARDEN_HOP_SEC,
  GARDEN_LAYOUT as L,
  GARDEN_STAGGER_SEC,
  creekX,
  lawnY,
} from './layout';

/** How high the grass stands above the creek bed beside the banks. */
const BANK_RISE = 0.55;

/** The lawn's height: the slope, raised outside the creek so the creek runs in a little gully. */
function groundY(x: number, z: number): number {
  // In front of the ledge's wall: the flat ground the basket stands on
  if (z > LEDGE_Z0 + 0.12) return 0;
  const zz = Math.min(z, L.zMouth);
  const d = Math.abs(x - creekX(zz)) - L.creekHalfX;
  const head = THREE.MathUtils.smoothstep(L.zTop - 0.1 - z, 0, 0.6);
  const bank = THREE.MathUtils.smoothstep(d, 0, 0.55);
  return lawnY(Math.min(zz, L.zMouth - 0.001)) + BANK_RISE * Math.max(bank, head);
}

/** The ledge's stone wall runs across the hill's foot from here to the creek's mouth. */
const LEDGE_Z0 = L.zMouth - 0.45;

/** The watering can tips to pour while the dice are tipped into the creek, then rights itself. */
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
    5200,
    { repeat: [6, 9], seed: 23 }
  );
}

function wickerTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    128,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#8a6334';
      ctx.fillRect(0, 0, w, h);
      // Over-under weave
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
      // A woven red and white band at the rim, a Baltic zig-zag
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

function waterTexture(): THREE.CanvasTexture {
  return canvasTexture(
    128,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#5c9fb8';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        ctx.strokeStyle = rnd() < 0.6 ? 'rgba(230,248,255,0.55)' : 'rgba(40,100,130,0.4)';
        ctx.lineWidth = 1 + rnd() * 1.5;
        const x = rnd() * w;
        const y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x - 8, y);
        ctx.quadraticCurveTo(x, y - 3 - rnd() * 3, x + 8, y);
        ctx.stroke();
      }
    },
    { repeat: [1, 6] }
  );
}

/** The lawn: a height field over the hillside, the creek's gully and the flat yard in front. */
function lawnGeometry(): THREE.BufferGeometry {
  const x0 = -13;
  const x1 = 13;
  const z0 = -23;
  const z1 = 15;
  const nx = 104;
  const nz = 152;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      pos.push(x, groundY(x, z), z);
      uv.push(i / nx, j / nz);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      // Leave a hole where the basket stands
      const zc = z0 + ((z1 - z0) * (j + 0.5)) / nz;
      const xc = x0 + ((x1 - x0) * (i + 0.5)) / nx;
      if (Math.abs(xc) < L.basketHalfX && zc > L.zMouth && zc < L.basketFrontZ) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}

/** The creek's water: a ribbon between the banks, just above the bed. */
function creekGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const steps = 120;
  const zA = L.zTop - 0.15;
  const zB = L.zMouth;
  for (let j = 0; j <= steps; j++) {
    const z = zA + ((zB - zA) * j) / steps;
    const y = lawnY(Math.min(z, L.zMouth - 0.001)) + 0.07;
    pos.push(bankX(z, -1) - 0.08, y, z, bankX(z, 1) + 0.08, y, z);
    uv.push(0, j / steps, 1, j / steps);
  }
  for (let j = 0; j < steps; j++) {
    const a = j * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}

/** A pumpkin: a squashed, ribbed sphere with a stalk. */
function pumpkinGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.5, 20, 12);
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
 * Builds Daržų Takelis: a garden hillside with a creek winding down it between stone banks, rows
 * of pumpkins and cabbages, a footbridge, a scarecrow, a seed tray and watering can on the
 * hilltop, and a wicker harvest basket with a Baltic band at the creek's foot.
 */
export function gardenVisuals(initialTheme: ThemeMode = 'light', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const grassTex = grassTexture();
  const wickerTex = wickerTexture();
  const hayTex = hayTexture();
  const waterTex = waterTexture();
  const woodTex = plankTexture('#8a6440', '#4a321c', { repeat: [1, 1], seed: 5 });

  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 });
  const bedMat = new THREE.MeshStandardMaterial({ color: '#7c6a4e', roughness: 0.95 });
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: '#9fd3e6',
    transparent: true,
    opacity: 0.55,
    roughness: 0.15,
    metalness: 0.1,
    depthWrite: false,
  });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#8d8a82', roughness: 0.9, flatShading: true });
  const mossMat = new THREE.MeshStandardMaterial({ color: '#5b6e45', roughness: 0.95, flatShading: true });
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
  const streamMat = new THREE.MeshStandardMaterial({ color: '#bfe6f2', transparent: true, opacity: 0.7, roughness: 0.1 });
  const fireflyMat = new THREE.PointsMaterial({ color: '#f6f08a', size: 0.16, transparent: true, opacity: 0.9, depthWrite: false });

  const arena = new THREE.Group();
  const rnd = seeded(31);
  let light = initialTheme === 'light';

  // The lawn and, under the water, the creek bed
  arena.add(Object.assign(new THREE.Mesh(lawnGeometry(), grassMat), { receiveShadow: true }));
  const bedGeom = creekGeometry();
  const bed = new THREE.Mesh(bedGeom.clone(), bedMat);
  bed.position.y = -0.065;
  bed.receiveShadow = true;
  arena.add(bed);
  const water = new THREE.Mesh(bedGeom, waterMat);
  water.renderOrder = 2;
  arena.add(water);
  let waterOn = initialMode === 'visuals';
  water.onBeforeRender = () => {
    if (waterOn) waterTex.offset.y = -((performance.now() / 1000) * 0.35) % 1;
  };

  // Stones along both banks, and the mossy ones in the bed
  const bankStones: { pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }[] = [];
  for (const side of [-1, 1]) {
    for (let z = L.zTop - 0.2; z < L.zMouth - 0.2; z += 0.55 + rnd() * 0.25) {
      const x = bankX(z, side) + side * (0.22 + rnd() * 0.12);
      const s = 0.28 + rnd() * 0.16;
      bankStones.push({
        pos: new THREE.Vector3(x, lawnY(z) + s * 0.45, z),
        rot: new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3),
        scale: new THREE.Vector3(s * 1.3, s, s * 1.1),
      });
    }
  }
  const stones = instanced(new THREE.IcosahedronGeometry(1, 0), stoneMat, bankStones);
  stones.castShadow = true;
  stones.receiveShadow = true;
  arena.add(stones);
  for (const s of CREEK_STONES) {
    addMesh(arena, new THREE.IcosahedronGeometry(s.r, 1), mossMat, creekX(s.z) + s.dx, lawnY(s.z) + s.rise - s.r, s.z, {
      scale: new THREE.Vector3(1.15, 1, 1.05),
    });
  }
  // The creek's head: a little stone spring
  addMesh(arena, new THREE.BoxGeometry(L.creekHalfX * 2 + 1.2, 0.9, 0.5), stoneMat, creekX(L.zTop), L.topY + 0.35, L.zTop - 0.25);

  // Rows of pumpkins and cabbages on both banks
  const pumpkins: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  const cabbages: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  for (let z = L.zTop + 0.6; z < L.zMouth - 1.0; z += 1.45) {
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        const x = bankX(z, side) + side * (1.25 + row * 1.35 + rnd() * 0.3);
        if (Math.abs(x) > 11.5) continue;
        const pz = z + (rnd() - 0.5) * 0.4;
        const isPumpkin = (row + (side > 0 ? 1 : 0)) % 2 === 0;
        const s = isPumpkin ? 0.75 + rnd() * 0.4 : 0.7 + rnd() * 0.25;
        (isPumpkin ? pumpkins : cabbages).push({
          pos: new THREE.Vector3(x, groundY(x, pz) + (isPumpkin ? 0.28 * s : 0.32 * s), pz),
          rot: new THREE.Euler((rnd() - 0.5) * 0.3, rnd() * 6, (rnd() - 0.5) * 0.3),
          scale: s,
        });
      }
    }
  }
  const pumpkinMesh = instanced(pumpkinGeometry(), pumpkinMat, pumpkins);
  pumpkinMesh.castShadow = true;
  arena.add(pumpkinMesh);
  const stalks = instanced(
    new THREE.CylinderGeometry(0.05, 0.07, 0.22, 6),
    stalkMat,
    pumpkins.map((p) => ({ pos: p.pos.clone().add(new THREE.Vector3(0, 0.38 * p.scale, 0)), scale: p.scale }))
  );
  arena.add(stalks);
  const cabbageMesh = instanced(new THREE.IcosahedronGeometry(0.42, 1), cabbageMat, cabbages);
  cabbageMesh.castShadow = true;
  arena.add(cabbageMesh);
  const leaves: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  for (const c of cabbages) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + c.rot.y;
      leaves.push({
        pos: c.pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.32 * c.scale, -0.12 * c.scale, Math.sin(a) * 0.32 * c.scale)),
        rot: new THREE.Euler(-1.1, -a + Math.PI / 2, 0, 'YXZ'),
        scale: c.scale,
      });
    }
  }
  arena.add(instanced(new THREE.CircleGeometry(0.34, 8), leafMat, leaves));

  // The footbridge: an arched plank deck on posts, high over the creek
  const bz = L.bridgeZ;
  const bedY = lawnY(bz);
  const bridge = new THREE.Group();
  bridge.position.set(creekX(bz), bedY, bz);
  const span = L.creekHalfX * 2 + 1.6;
  for (let k = 0; k < 9; k++) {
    const u = k / 8 - 0.5;
    const x = u * span;
    const y = 2.35 + 0.35 * Math.cos(u * Math.PI);
    addMesh(bridge, new THREE.BoxGeometry(span / 9 + 0.02, 0.12, 1.5), woodMat, x, y, 0, {
      rot: new THREE.Euler(0, 0, -Math.sin(u * Math.PI) * 0.35),
    });
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(bridge, new THREE.CylinderGeometry(0.1, 0.12, 3.0, 8), woodMat, sx * (span / 2 - 0.15), 1.3, sz * 0.7);
      addMesh(bridge, new THREE.BoxGeometry(0.08, 0.08, 1.0), woodMat, sx * (span / 2 - 0.15), 2.95, sz * 0.7, {
        rot: new THREE.Euler(0, Math.PI / 2, 0),
      });
    }
    // Hand rails
  }
  for (const sz of [-1, 1]) {
    addMesh(bridge, new THREE.TorusGeometry(span / 2, 0.05, 6, 24, Math.PI), woodMat, 0, 2.55, sz * 0.72, {
      scale: new THREE.Vector3(1, 0.55, 1),
    });
  }
  arena.add(bridge);

  // The harvest basket: hay floor and wicker walls with a red-and-white band, open where the creek runs in
  const bw = L.basketHalfX * 2;
  const bd = BASKET_HALF_Z * 2;
  const hay = addMesh(arena, new THREE.PlaneGeometry(bw, bd), hayMat, 0, 0.004, BASKET_CZ, { cast: false });
  hay.rotation.x = -Math.PI / 2;
  // The ledge: a dry-stone wall across the hill's foot, the creek spilling over it in a little fall
  const ledgeTop = L.mouthY + BANK_RISE;
  const ledgeD = L.zMouth - LEDGE_Z0 + 0.1;
  addMesh(arena, new THREE.BoxGeometry(26, L.mouthY, ledgeD), stoneMat, 0, L.mouthY / 2, LEDGE_Z0 + ledgeD / 2 - 0.05);
  for (const side of [-1, 1]) {
    const w = 13 - L.creekHalfX;
    addMesh(arena, new THREE.BoxGeometry(w, ledgeTop - L.mouthY + 0.02, ledgeD), stoneMat, side * (L.creekHalfX + w / 2), (L.mouthY + ledgeTop) / 2, LEDGE_Z0 + ledgeD / 2 - 0.05);
  }
  const fall = addMesh(arena, new THREE.PlaneGeometry(L.creekHalfX * 2 + 0.1, L.mouthY + 0.05), waterMat, 0, L.mouthY / 2, L.zMouth + 0.03, { cast: false });
  fall.renderOrder = 2;

  const wallH = L.basketWallH;
  const wallT = 0.22;
  const wall = (w: number, x: number, z: number, rotY = 0) => {
    const g = new THREE.BoxGeometry(w, wallH, wallT);
    const m = addMesh(arena, g, wickerMat, x, wallH / 2, z, { rot: new THREE.Euler(0, rotY, 0) });
    const rim = addMesh(arena, new THREE.CylinderGeometry(0.13, 0.13, w + 0.2, 10), wickerMat, x, wallH, z, {
      rot: new THREE.Euler(0, rotY, Math.PI / 2),
    });
    return [m, rim];
  };
  wall(bw + wallT * 2, 0, L.basketFrontZ + wallT / 2);
  wall(bd + wallT, -L.basketHalfX - wallT / 2, BASKET_CZ, Math.PI / 2);
  wall(bd + wallT, L.basketHalfX + wallT / 2, BASKET_CZ, Math.PI / 2);
  // A carrying handle arching over the basket's front corner
  addMesh(arena, new THREE.TorusGeometry(1.4, 0.1, 8, 24, Math.PI), wickerMat, L.basketHalfX + 0.1, wallH, BASKET_CZ + 0.6, {
    rot: new THREE.Euler(0, Math.PI / 2, 0),
  });

  // The scarecrow, watching over the basket
  const crow = new THREE.Group();
  crow.position.set(-L.basketHalfX - 2.0, 0, BASKET_CZ - 1.6);
  addMesh(crow, new THREE.CylinderGeometry(0.08, 0.1, 4.6, 8), woodMat, 0, 2.3, 0);
  addMesh(crow, new THREE.CylinderGeometry(0.07, 0.07, 3.0, 8), woodMat, 0, 3.4, 0, { rot: new THREE.Euler(0, 0, Math.PI / 2) });
  addMesh(crow, new THREE.CylinderGeometry(0.42, 0.62, 1.5, 10), clothMat, 0, 3.0, 0);
  addMesh(crow, new THREE.SphereGeometry(0.4, 12, 10), linenMat, 0, 4.15, 0);
  addMesh(crow, new THREE.ConeGeometry(0.85, 0.75, 14), strawMat, 0, 4.7, 0);
  addMesh(crow, new THREE.CylinderGeometry(0.95, 0.95, 0.06, 16), strawMat, 0, 4.36, 0);
  for (const sx of [-1, 1]) {
    addMesh(crow, new THREE.ConeGeometry(0.16, 0.5, 6), strawMat, sx * 1.55, 3.4, 0, { rot: new THREE.Euler(0, 0, sx * Math.PI / 2) });
  }
  crow.rotation.y = 0.5;
  arena.add(crow);

  // The seed tray on the hilltop, where the dice wait
  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3(0, L.trayTopY, L.trayZ);
  stagingGroup.position.copy(stagingRest);
  const tw = L.trayCols * L.trayStep + 0.5;
  const td = L.trayRows * L.trayStep + 0.5;
  const trayCenterZ = L.trayStep * -1; // rows run from +1 to -3 steps around trayZ
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.14, td), woodMat, 0, -0.07, trayCenterZ);
  for (const sx of [-1, 1]) addMesh(stagingGroup, new THREE.BoxGeometry(0.12, 0.34, td), woodMat, sx * (tw / 2 - 0.06), 0.1, trayCenterZ);
  for (const sz of [-1, 1]) addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.34, 0.12), woodMat, 0, 0.1, trayCenterZ + sz * (td / 2 - 0.06));
  // Legs down to the hilltop
  const legH = L.trayTopY - (L.topY + BANK_RISE);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(stagingGroup, new THREE.BoxGeometry(0.16, legH + 0.1, 0.16), woodMat, sx * (tw / 2 - 0.2), -legH / 2 - 0.1, trayCenterZ + sz * (td / 2 - 0.2));
    }
  }

  // The watering can beside the spring; it tips to pour as the dice go in
  const can = new THREE.Group();
  const pivot = new THREE.Vector3(creekX(L.zTop) - L.creekHalfX - 1.15, L.topY + BANK_RISE, L.zTop - 0.2);
  can.position.copy(pivot);
  // The can tips about the front edge of its base
  const tipper = new THREE.Group();
  tipper.position.x = 0.6;
  can.add(tipper);
  const body = new THREE.Group();
  body.position.x = -0.6;
  tipper.add(body);
  addMesh(body, new THREE.CylinderGeometry(0.55, 0.62, 1.2, 18), tinMat, 0, 0.6, 0);
  addMesh(body, new THREE.TorusGeometry(0.42, 0.06, 6, 18, Math.PI), tinMat, -0.1, 1.25, 0, { rot: new THREE.Euler(0, Math.PI / 2, 0) });
  addMesh(body, new THREE.CylinderGeometry(0.06, 0.1, 1.5, 8), tinMat, 0.85, 0.9, 0, { rot: new THREE.Euler(0, 0, -0.95) });
  addMesh(body, new THREE.CylinderGeometry(0.17, 0.08, 0.16, 10), tinMat, 1.43, 1.32, 0, { rot: new THREE.Euler(0, 0, -0.95) });
  // Water falling from the spout's rose while the can is tipped
  const stream = addMesh(can, new THREE.CylinderGeometry(0.05, 0.12, 1.0, 8, 1, true), streamMat, 2.13, -0.1, 0, { cast: false });
  stream.visible = false;
  // Aim the spout at the spring
  can.rotation.y = Math.atan2(-(L.zTop + 0.6 - pivot.z), creekX(L.zTop) - pivot.x);
  arena.add(can);

  // Fireflies over the garden (visuals mode)
  const flyCount = 46;
  const flyBase: number[] = [];
  for (let i = 0; i < flyCount; i++) {
    const z = -14 + rnd() * 22;
    const x = (rnd() - 0.5) * 22;
    flyBase.push(x, groundY(x, z) + 0.6 + rnd() * 2.2, z);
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
    textures: [grassTex, wickerTex, hayTex, waterTex, woodTex],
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
