import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { flagstoneTexture, buildTorch, flicker, stoneBlockTexture } from '../dungeonKit/dungeonTextures';
import { buildPendulumMesh, pendulumPoseInto } from '../dungeonKit/pendulum';
import { addMesh, instanced, plankTexture, simpleStageVisuals } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import {
  OUB_LAYOUT as L,
  OUB_PENDULUMS,
  OUB_SWING,
  OUB_YARD_CENTER_Z,
  OUB_YARD_HALF_D,
  grateLength,
  grateTransform,
  lastEntrySec,
} from './layout';

const W = L.shaftHalfW;
const CZ = L.shaftCenterZ;
const OUTER_HALF_Z = L.shaftHalfD + L.wallT;

/** The trapdoor's leaves: shut at rest, swung open before the first die arrives, shut after the last. */
function trapdoorOpenAt(t: number, n: number): number {
  if (t <= 0) return 0;
  const close = lastEntrySec(n) + 0.5;
  return THREE.MathUtils.smoothstep(t, 0.05, 0.35) * (1 - THREE.MathUtils.smoothstep(t, close, close + 0.45));
}

/**
 * Builds Požemio Šulinys: a cut-away stone shaft with an iron-barred front over torch-lit
 * flagstones, the rams on their chains, the grates, the trapdoor, the ledges and the lever.
 */
export function createOublietteVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const wallTex = stoneBlockTexture({ repeat: [1.5, 4] });
  const wallTexWide = stoneBlockTexture({ repeat: [10, 4], seed: 21 });
  const yardWallTex = stoneBlockTexture({ repeat: [5, 0.5], seed: 31 });
  const floorTex = flagstoneTexture({ repeat: [9, 7] });
  const oakTex = plankTexture('#5a3c22', '#2e1c0e', { repeat: [2, 1] });

  const stoneMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 });
  const stoneWideMat = new THREE.MeshStandardMaterial({ map: wallTexWide, roughness: 0.92 });
  const yardWallMat = new THREE.MeshStandardMaterial({ map: yardWallTex, roughness: 0.92 });
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.88 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3b3a38', roughness: 0.55, metalness: 0.75 });
  const rustMat = new THREE.MeshStandardMaterial({ color: '#6b3d22', roughness: 0.8, metalness: 0.4 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.75 });
  const slabMat = new THREE.MeshStandardMaterial({ color: '#77706a', roughness: 0.95 });
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9 });

  const arena = new THREE.Group();

  // Dungeon floor and a dark back wall framing the scene
  const floor = addMesh(arena, new THREE.PlaneGeometry(40, 30), floorMat, 0, 0.001, 3, { cast: false });
  floor.rotation.x = -Math.PI / 2;
  addMesh(arena, new THREE.BoxGeometry(40, 20, 0.6), stoneWideMat, 0, 10, -6.2, { cast: false });

  // Shaft walls
  const top = L.hopperTopY;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(L.wallT, L.shaftTopY, OUTER_HALF_Z * 2), stoneMat, s * (W + L.wallT / 2), L.shaftTopY / 2, CZ);
  }
  addMesh(arena, new THREE.BoxGeometry(W * 2 + L.wallT * 2, L.shaftTopY, L.wallT), stoneMat, 0, L.shaftTopY / 2, L.shaftZBack - L.wallT / 2);
  // Solid stone front above the bars (hides the dice's entry), with a carved lintel
  const solidH = L.shaftTopY - L.latticeTopY;
  addMesh(arena, new THREE.BoxGeometry(W * 2 + L.wallT * 2, solidH, L.wallT), stoneMat, 0, L.latticeTopY + solidH / 2, L.shaftZFront + L.wallT / 2);
  addMesh(arena, new THREE.BoxGeometry(W * 2 + L.wallT * 2 + 0.3, 0.35, L.wallT + 0.25), slabMat, 0, L.latticeTopY - 0.1, L.shaftZFront + L.wallT / 2);

  // Iron bars between the gate and the solid stone
  const barH = L.latticeTopY - L.gateTopY;
  const barPoses = [];
  for (let x = -W + 0.2; x <= W - 0.15; x += 0.42) {
    barPoses.push({ pos: new THREE.Vector3(x, L.gateTopY + barH / 2, L.shaftZFront + L.wallT * 0.75) });
  }
  arena.add(instanced(new THREE.CylinderGeometry(0.045, 0.045, barH, 6), ironMat, barPoses));
  for (const y of [L.gateTopY + 0.15, L.gateTopY + barH * 0.5, L.latticeTopY - 0.35]) {
    addMesh(arena, new THREE.BoxGeometry(W * 2, 0.1, 0.08), ironMat, 0, y, L.shaftZFront + L.wallT * 0.75);
  }
  // Arched gate: two pillars and a lintel of dressed stone
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(0.45, L.gateTopY, L.wallT + 0.2), slabMat, s * (W + 0.05), L.gateTopY / 2, L.shaftZFront + L.wallT / 2);
  }

  // Hopper: four flaring stone slabs with an iron rim
  const hopperH = top - L.shaftTopY + 0.2;
  const flare = Math.atan2(L.hopperFlare, hopperH);
  const slabH = Math.hypot(hopperH, L.hopperFlare);
  const midY = L.shaftTopY - 0.1 + hopperH * 0.5;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(L.wallT, slabH, OUTER_HALF_Z * 2 + L.hopperFlare * 2), stoneMat, s * (W + L.wallT / 2 + L.hopperFlare / 2), midY, CZ, {
      rot: new THREE.Euler(0, 0, -s * flare),
    });
    const zWall = s < 0 ? L.shaftZBack - L.wallT / 2 : L.shaftZFront + L.wallT / 2;
    addMesh(arena, new THREE.BoxGeometry(W * 2 + L.wallT * 2 + L.hopperFlare * 2, slabH, L.wallT), stoneMat, 0, midY, zWall + (s * L.hopperFlare) / 2, {
      rot: new THREE.Euler(s * flare, 0, 0),
    });
  }
  const rimW = W + L.wallT + L.hopperFlare + 0.1;
  const rimD = OUTER_HALF_Z + L.hopperFlare + 0.1;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(rimW * 2, 0.14, 0.18), rustMat, 0, top + 0.1, CZ + s * rimD);
    addMesh(arena, new THREE.BoxGeometry(0.18, 0.14, rimD * 2), rustMat, s * rimW, top + 0.1, CZ);
  }

  // Trapdoor: two oak leaves hinged on the side walls at the top of the shaft
  const leaves: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(s * W, L.shaftTopY, CZ);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, L.shaftHalfD * 2 - 0.04), oakMat);
    leaf.position.x = -s * (W / 2);
    leaf.castShadow = true;
    hinge.add(leaf);
    for (const z of [-0.6, 0.6]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.14, 0.12), ironMat);
      strap.position.set(-s * (W * 0.45), 0.02, z);
      hinge.add(strap);
    }
    hinge.userData.side = s;
    leaves.push(hinge);
    arena.add(hinge);
  }

  // Iron grates: a frame of bars matching each sloping slab
  const gLen = grateLength();
  for (const g of L.grates) {
    const t = grateTransform(g);
    const grate = new THREE.Group();
    grate.position.set(t.x, t.y, CZ);
    grate.rotation.z = t.rotZ;
    const bars = [];
    for (let z = -L.shaftHalfD + 0.12; z <= L.shaftHalfD - 0.1; z += 0.26) {
      bars.push({ pos: new THREE.Vector3(0, 0.04, z), rot: new THREE.Euler(0, 0, Math.PI / 2) });
    }
    grate.add(instanced(new THREE.CylinderGeometry(0.06, 0.06, gLen, 6), rustMat, bars));
    for (const x of [-gLen / 2 + 0.1, 0, gLen / 2 - 0.08]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.1, L.grateThick, L.shaftHalfD * 2), ironMat);
      cross.position.x = x;
      grate.add(cross);
    }
    arena.add(grate);
  }

  // The rams on their chains
  const rams = OUB_PENDULUMS.map((p) => {
    const g = buildPendulumMesh(p, { iron: ironMat, wood: oakMat }, initialMode === 'visuals');
    arena.add(g);
    return g;
  });

  // Exit chute and apron
  const rampRun = L.rampFrontZ - L.shaftZBack;
  const rampAngle = Math.atan2(L.rampBackY - L.rampFrontY, rampRun);
  addMesh(arena, new THREE.BoxGeometry(W * 2, 0.2, Math.hypot(rampRun, L.rampBackY - L.rampFrontY)), slabMat, 0, (L.rampBackY + L.rampFrontY) / 2 - 0.1, L.shaftZBack + rampRun / 2, {
    rot: new THREE.Euler(rampAngle, 0, 0),
  });
  const apronRun = L.apronFrontZ - L.rampFrontZ;
  addMesh(arena, new THREE.BoxGeometry(W * 2, 0.2, Math.hypot(apronRun, L.rampFrontY)), slabMat, 0, L.rampFrontY / 2 - 0.1, L.rampFrontZ + apronRun / 2, {
    rot: new THREE.Euler(Math.atan2(L.rampFrontY, apronRun), 0, 0),
  });

  // Low stone walls round the yard
  const wt = L.yardWallT;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(wt, L.yardWallH, OUB_YARD_HALF_D * 2 + wt), yardWallMat, s * (L.yardHalfW + wt / 2), L.yardWallH / 2, OUB_YARD_CENTER_Z);
    const backHalfW = (L.yardHalfW - W - L.wallT) / 2;
    addMesh(arena, new THREE.BoxGeometry(backHalfW * 2 + wt, L.yardWallH, wt), yardWallMat, s * (W + L.wallT + backHalfW), L.yardWallH / 2, L.yardZBack - wt / 2);
  }
  addMesh(arena, new THREE.BoxGeometry(L.yardHalfW * 2 + wt * 2, L.yardWallH, wt), yardWallMat, 0, L.yardWallH / 2, L.yardZFront + wt / 2);

  // Stone ledges on both flanks, stepping up and back
  const ledgeLen = L.ledgeSlotStep * L.ledgeSlotsPerSide + 0.5;
  for (const tier of L.ledgeTiers) {
    for (const s of [-1, 1]) {
      const x = s * (L.ledgeInnerX - 0.45 + ledgeLen / 2);
      addMesh(arena, new THREE.BoxGeometry(ledgeLen, tier.topY, L.ledgeDepth), slabMat, x, tier.topY / 2, tier.z);
    }
  }

  // Torches flanking the gate
  const torches = [-1, 1].map((s, k) => {
    const torch = buildTorch({ iron: ironMat, wood: oakMat }, flameMat);
    torch.group.position.set(s * (W + L.wallT + 0.9), 4.2, L.yardZBack + 0.02);
    torch.light.intensity = 14 * flicker(0, k);
    arena.add(torch.group);
    return torch;
  });

  // The rusty lever (staging group) on the shaft's right wall
  const lever = new THREE.Group();
  lever.position.copy(L.leverPivot);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.7), ironMat);
  lever.add(plate);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), rustMat);
  handle.position.set(0.18, 0.8, 0);
  lever.add(handle);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), ironMat);
  knob.position.set(0.18, 1.6, 0);
  lever.add(knob);
  lever.rotation.x = 0;
  lever.traverse((o) => {
    o.castShadow = true;
  });
  // The lever's chain runs up the wall to the trapdoor
  addMesh(arena, new THREE.CylinderGeometry(0.03, 0.03, L.shaftTopY - L.leverPivot.y, 5), ironMat, L.leverPivot.x + 0.02, (L.shaftTopY + L.leverPivot.y) / 2, L.leverPivot.z - 0.4);

  // A dim lantern deep in the shaft, so the rams can be seen through the bars
  const shaftLight = new THREE.PointLight('#ffb070', 9, 9, 1.4);
  shaftLight.position.set(0, 8.6, L.shaftZFront - 0.3);
  arena.add(shaftLight);

  const tmpPos = new THREE.Vector3();
  let flickerOn = initialMode === 'visuals';

  return simpleStageVisuals(arena, { group: lever, restPos: L.leverPivot.clone() }, {
    textures: [wallTex, wallTexWide, yardWallTex, floorTex, oakTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      floorMat.color.set(light ? '#ffffff' : '#c9c2b8');
      stoneMat.color.set(light ? '#ffffff' : '#bdb5aa');
    },
    onMode: (visuals) => {
      flickerOn = visuals;
      // Performance mode: one torch light
      torches[1]!.light.visible = visuals;
      shaftLight.visible = visuals;
    },
    poseKinematics(t, n) {
      OUB_PENDULUMS.forEach((p, i) => pendulumPoseInto(p, OUB_SWING, t, n, tmpPos, rams[i]!.quaternion));
      const open = trapdoorOpenAt(t, n);
      for (const leaf of leaves) leaf.rotation.z = (leaf.userData.side as number) * open * 1.45;
      torches.forEach((torch, k) => {
        const f = flickerOn ? flicker(t, k) : 1;
        torch.light.intensity = 14 * f;
        torch.flame.scale.set(1, f, 1);
      });
    },
  });
}
