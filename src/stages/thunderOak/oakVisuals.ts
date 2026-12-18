import * as THREE from 'three';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { OAK_LAYOUT as L, boughGeometry } from './layout';

const X_AXIS = new THREE.Vector3(1, 0, 0);
const CANOPY_CLUMPS = 64;
const CANOPY_CLUMPS_PERFORMANCE = 34;
/** Trunk radius at the foot and at the fork. */
const TRUNK_FOOT_R = L.trunkRadius + 0.35;
const TRUNK_FORK_R = L.trunkRadius - 0.35;

/** Small deterministic PRNG so the oak grows the same every time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Deeply furrowed oak bark: dark vertical ridges with lichen flecks. */
function createBarkTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4a3a2c';
  ctx.fillRect(0, 0, w, h);
  const rnd = seeded(11);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * w;
    ctx.strokeStyle = `rgba(${18 + rnd() * 20}, ${14 + rnd() * 14}, 10, ${0.5 + rnd() * 0.4})`;
    ctx.lineWidth = 2 + rnd() * 5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) ctx.lineTo(x + Math.sin(y * 0.04 + i) * 6 + (rnd() - 0.5) * 6, y);
    ctx.stroke();
  }
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(${120 + rnd() * 50}, ${130 + rnd() * 40}, ${80 + rnd() * 30}, ${0.12 + rnd() * 0.2})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 7, 2 + rnd() * 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Moss over dark earth, with fallen oak leaves; lighter in the light theme. */
function createMossTexture(theme: ThemeMode): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = theme === 'light' ? '#6f8a4a' : '#3d5230';
  ctx.fillRect(0, 0, size, size);
  const rnd = seeded(29);
  for (let i = 0; i < 2600; i++) {
    const g = theme === 'light' ? 120 + rnd() * 60 : 70 + rnd() * 50;
    ctx.fillStyle = `rgba(${g * 0.55}, ${g}, ${g * 0.35}, ${0.25 + rnd() * 0.35})`;
    ctx.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 4, 2 + rnd() * 4);
  }
  // Fallen leaves
  for (let i = 0; i < 46; i++) {
    ctx.save();
    ctx.translate(rnd() * size, rnd() * size);
    ctx.rotate(rnd() * Math.PI * 2);
    ctx.fillStyle = `rgba(${140 + rnd() * 50}, ${80 + rnd() * 40}, 30, 0.75)`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

/** Trunk radius at height y (the cylinder tapers from foot to fork). */
function trunkRadiusAt(y: number): number {
  return THREE.MathUtils.lerp(TRUNK_FOOT_R, TRUNK_FORK_R, THREE.MathUtils.clamp(y / L.trunkTopY, 0, 1));
}

/**
 * Builds Perkūno Ąžuolas: a broad oak with a lightning scar down its trunk, round boughs reaching
 * towards the camera, a dense crown that hides where the dice come in, a mossy clearing ringed by
 * field stones, flat offering stones on both flanks, and the thunder-stone on the right-hand altar.
 */
export function createOakVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  let currentTheme = initialTheme;
  let currentMode = initialMode;

  const barkTex = createBarkTexture();
  let mossTex = createMossTexture(currentTheme);

  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.92, metalness: 0 });
  const boughMat = new THREE.MeshStandardMaterial({ map: barkTex, color: new THREE.Color('#bfae98'), roughness: 0.8 });
  const mossMat = new THREE.MeshStandardMaterial({ map: mossTex, roughness: 0.97, metalness: 0 });
  const leafMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffffff'), roughness: 0.85, flatShading: true });
  const stoneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#7b7a72'), roughness: 0.9, flatShading: true });
  const altarMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#8d877a'), roughness: 0.82, flatShading: true });
  const scarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2b1a0e'),
    emissive: new THREE.Color('#ffb347'),
    emissiveIntensity: 0.85,
    roughness: 0.6,
  });
  const fossilMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#a5662c'), roughness: 0.3, metalness: 0.1 });

  const arenaGroup = new THREE.Group();
  const shadowCasters: THREE.Object3D[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const e = new THREE.Euler();

  // --- Ground: a wide forest floor, the clearing a slightly raised moss bed ---
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), mossMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, 0);
  ground.receiveShadow = true;
  arenaGroup.add(ground);

  // --- Trunk, with flaring roots ---
  const trunkH = L.trunkTopY + 1.5;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(TRUNK_FORK_R, TRUNK_FOOT_R, trunkH, 28, 6), barkMat);
  trunk.position.set(L.trunkX, trunkH * 0.5, L.trunkZ);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  arenaGroup.add(trunk);
  // Low buttress roots spreading out over the moss
  const rootGeom = new THREE.SphereGeometry(1, 10, 6);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    const root = new THREE.Mesh(rootGeom, barkMat);
    root.position.set(L.trunkX + Math.cos(a) * (TRUNK_FOOT_R + 0.5), 0.05, L.trunkZ + Math.sin(a) * (TRUNK_FOOT_R + 0.5));
    root.rotation.y = Math.PI / 2 - a;
    root.scale.set(0.55, 0.5, 1.9);
    root.castShadow = true;
    root.receiveShadow = true;
    arenaGroup.add(root);
  }

  // Forked limbs above the crown line (hidden mostly by leaves)
  const limbGeom = new THREE.CylinderGeometry(0.45, 0.9, 6, 10);
  for (const [rx, rz] of [
    [0.55, -0.1],
    [-0.5, 0.15],
    [0.1, 0.5],
  ] as const) {
    const limb = new THREE.Mesh(limbGeom, barkMat);
    limb.position.set(L.trunkX + rz * 4, L.trunkTopY + 2.2, L.trunkZ + rx * 1.5);
    limb.rotation.set(rx, 0, rz);
    arenaGroup.add(limb);
  }

  // Lightning scar: a glowing zigzag burnt down the front of the trunk
  const scarPts: THREE.Vector3[] = [];
  const zig = [
    [0.0, 11.0],
    [-0.45, 9.6],
    [0.3, 8.9],
    [-0.35, 7.2],
    [0.4, 6.4],
    [-0.15, 4.6],
    [0.3, 3.7],
    [0.05, 2.0],
  ] as const;
  for (const [ang, y] of zig) {
    const r = trunkRadiusAt(y) + 0.02;
    scarPts.push(new THREE.Vector3(L.trunkX + Math.sin(ang) * r, y, L.trunkZ + Math.cos(ang) * r));
  }
  const scar = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(scarPts, false, 'catmullrom', 0.1), 64, 0.07, 5, false),
    scarMat
  );
  arenaGroup.add(scar);

  // --- Boughs: the same capsules the dice hit ---
  const { length, dipRad, centerZ } = boughGeometry();
  const boughGeom = new THREE.CapsuleGeometry(L.boughRadius, length, 4, 12);
  q.setFromAxisAngle(X_AXIS, Math.PI / 2 + dipRad);
  for (const b of L.boughs) {
    const bough = new THREE.Mesh(boughGeom, boughMat);
    bough.position.set(b.x, b.y - L.boughDip * 0.5, centerZ);
    bough.quaternion.copy(q);
    bough.castShadow = true;
    bough.receiveShadow = true;
    arenaGroup.add(bough);
  }

  // --- The crown: dense leaf clumps hiding where the dice enter ---
  const clumpGeom = new THREE.IcosahedronGeometry(1, 1);
  const canopy = new THREE.InstancedMesh(clumpGeom, leafMat, CANOPY_CLUMPS);
  const rnd = seeded(97);
  const color = new THREE.Color();
  for (let k = 0; k < CANOPY_CLUMPS; k++) {
    // The first clumps form the front wall of leaves the camera sees (kept in Performance mode)
    const front = k < 22;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd());
    const x = front ? (k / 21 - 0.5) * 12.5 + (rnd() - 0.5) * 0.8 : Math.cos(a) * rr * 7.2;
    const z = front ? 2.4 + rnd() * 1.6 : -1.6 + Math.sin(a) * rr * 4.6;
    const y = front
      ? 12.7 + rnd() * 2.2 - Math.abs(x) * 0.12
      : 13.2 + rnd() * 3.0 - (Math.abs(x) / 7.2) * 1.2;
    const r = front ? 1.7 + rnd() * 0.7 : 1.9 + rnd() * 1.0;
    e.set(rnd() * 3, rnd() * 3, rnd() * 3);
    q.setFromEuler(e);
    p.set(x, y, z);
    s.set(r * (1.1 + rnd() * 0.3), r * (0.8 + rnd() * 0.2), r);
    canopy.setMatrixAt(k, m.compose(p, q, s));
    color.setHSL(0.24 + rnd() * 0.07, 0.42 + rnd() * 0.15, 0.2 + rnd() * 0.1);
    canopy.setColorAt(k, color);
  }
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  arenaGroup.add(canopy);

  // --- Field-stone ring round the clearing ---
  const ringStoneGeom = new THREE.DodecahedronGeometry(0.55, 0);
  const ringSpots: [number, number][] = [];
  const outX = L.clearingHalfW + 0.5;
  const outZ = L.clearingZFront + 0.5;
  for (let z = L.clearingZBack + 0.2; z <= outZ; z += 0.95) {
    ringSpots.push([-outX, z], [outX, z]);
  }
  for (let x = -outX + 0.95; x < outX - 0.5; x += 0.95) ringSpots.push([x, outZ]);
  const ringStones = new THREE.InstancedMesh(ringStoneGeom, stoneMat, ringSpots.length);
  const rndStone = seeded(41);
  ringSpots.forEach(([x, z], k) => {
    e.set(rndStone() * 3, rndStone() * 3, rndStone() * 3);
    q.setFromEuler(e);
    p.set(x, L.ringStoneH * 0.35, z);
    s.set(0.85 + rndStone() * 0.4, 0.75 + rndStone() * 0.45, 0.85 + rndStone() * 0.35);
    ringStones.setMatrixAt(k, m.compose(p, q, s));
    color.setHSL(0.1, 0.04 + rndStone() * 0.05, 0.38 + rndStone() * 0.14);
    ringStones.setColorAt(k, color);
  });
  ringStones.castShadow = true;
  ringStones.receiveShadow = true;
  arenaGroup.add(ringStones);

  // --- Offering stones on both flanks, where the dice wait ---
  const altarW = L.altarSlotStep * (L.altarSlotsPerSide - 1) + 1.5;
  const altarD = L.altarRows[0]! - L.altarRows[L.altarRows.length - 1]! + 1.5;
  const altarZ = (L.altarRows[0]! + L.altarRows[L.altarRows.length - 1]!) * 0.5;
  for (const side of [-1, 1]) {
    const cx = side * (L.altarInnerX + (L.altarSlotStep * (L.altarSlotsPerSide - 1)) * 0.5);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(altarW, L.altarTopY + 0.2, altarD), altarMat);
    slab.position.set(cx, (L.altarTopY - 0.2) * 0.5, altarZ);
    slab.castShadow = true;
    slab.receiveShadow = true;
    arenaGroup.add(slab);
    // A second, higher stone behind each slab
    const back = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1, 0), altarMat);
    back.position.set(cx + side * 0.6, 0.5, L.thunderStoneZ - 0.6);
    back.scale.set(1.5, 0.9, 0.9);
    back.castShadow = true;
    back.receiveShadow = true;
    arenaGroup.add(back);
  }

  // --- Perkūno kulka: the thunder-stone (a bullet-shaped fossil), the stage's staging group ---
  const stoneGroup = new THREE.Group();
  const stoneRestPos = new THREE.Vector3(L.thunderStoneX, 0.5 + 0.88, L.thunderStoneZ - 0.6);
  stoneGroup.position.copy(stoneRestPos);
  const bullet = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.9, 14), fossilMat);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 14), fossilMat);
  tip.position.y = 0.72;
  const butt = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), fossilMat);
  butt.position.y = -0.45;
  bullet.add(shaft, tip, butt);
  bullet.rotation.set(0, 0.5, Math.PI / 2);
  bullet.position.y = 0.22;
  for (const mesh of [shaft, tip, butt]) mesh.castShadow = true;
  stoneGroup.add(bullet);

  shadowCasters.push(ringStones);

  const applyMode = (): void => {
    const visuals = currentMode === 'visuals';
    canopy.count = visuals ? CANOPY_CLUMPS : CANOPY_CLUMPS_PERFORMANCE;
    for (const o of shadowCasters) o.castShadow = visuals;
    scarMat.emissiveIntensity = visuals ? 0.85 : 0.6;
  };
  const applyTheme = (): void => {
    const light = currentTheme === 'light';
    leafMat.color.set(light ? '#ffffff' : '#d8e0c8');
    stoneMat.color.set(light ? '#8d8b82' : '#6f6e68');
    altarMat.color.set(light ? '#9e978a' : '#827c70');
  };
  applyMode();
  applyTheme();

  return {
    arenaGroup,
    staging: { group: stoneGroup, restPos: stoneRestPos },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      const old = mossTex;
      mossTex = createMossTexture(theme);
      mossMat.map = mossTex;
      mossMat.needsUpdate = true;
      old.dispose();
      applyTheme();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyMode();
    },
    dispose() {
      disposeObjectTree(arenaGroup);
      disposeObjectTree(stoneGroup);
      barkTex.dispose();
      mossTex.dispose();
    },
  };
}
