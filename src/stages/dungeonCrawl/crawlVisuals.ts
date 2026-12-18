import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { buildTorch, flagstoneTexture, flicker, stoneBlockTexture } from '../dungeonKit/dungeonTextures';
import { buildPendulumMesh, pendulumPoseInto } from '../dungeonKit/pendulum';
import { addMesh, instanced, plankTexture, simpleStageVisuals, tiltedSlabMesh } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import {
  CHUTE2_CEILING,
  CRAWL_CZ,
  CRAWL_HALF_D,
  CRAWL_LAYOUT as L,
  CRAWL_RAM,
  CRAWL_ROOM_CX,
  CRAWL_ROOM_HALF_W,
  CRAWL_SWING,
  PIT_CX,
  PIT_HALF_W,
  PIT_SIDE_SLOPE,
  RUBBLE,
  YARD_CX,
  TREASURE_CZ,
  chestOpenAt,
  doorOpenAt,
  pitFloorYAt,
  slabYAt,
} from './layout';

const ZB = L.zBack;
const ZF = L.zFront;
const DEPTH = ZF - ZB;

/** A block of rock in the dungeon's cross-section: a polygon in x-y extruded through its depth. */
function rock(points: [number, number][], mat: THREE.Material, z0 = ZB, z1 = ZF + 0.15): THREE.Mesh {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geom = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  geom.translate(0, 0, z0);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A slab mesh whose top runs from (x1, y1) to (x2, y2) across the rooms' depth. */
function slabMesh(x1: number, y1: number, x2: number, y2: number, thick: number, mat: THREE.Material): THREE.Mesh {
  if (x2 < x1) [x1, y1, x2, y2] = [x2, y2, x1, y1];
  const len = Math.hypot(x2 - x1, y2 - y1);
  const a = Math.atan2(y2 - y1, x2 - x1);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, thick, DEPTH), mat);
  mesh.position.set((x1 + x2) / 2 + Math.sin(a) * thick * 0.5, (y1 + y2) / 2 - Math.cos(a) * thick * 0.5, (ZB + ZF) / 2);
  mesh.rotation.z = a;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds Požemių Žygis: rock in cross-section round the rooms, the ram, the door, the rubble ramp,
 * the treasure room with its chest in an alcove, torches, and the roof terrace with its hopper.
 */
export function crawlVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const rockTex = stoneBlockTexture({ repeat: [0.32, 0.5], seed: 41, base: '#6f675d' });
  const backTex = stoneBlockTexture({ repeat: [4, 5], seed: 7 });
  const floorTex = flagstoneTexture({ repeat: [3, 1.5], seed: 13 });
  const oakTex = plankTexture('#5a3c22', '#2e1c0e', { repeat: [1, 1] });

  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.95 });
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.95 });
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.88 });
  const slabMat = new THREE.MeshStandardMaterial({ color: '#7a7268', roughness: 0.92 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3b3a38', roughness: 0.55, metalness: 0.75 });
  const rustMat = new THREE.MeshStandardMaterial({ color: '#6b3d22', roughness: 0.8, metalness: 0.4 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.75 });
  const boulderMat = new THREE.MeshStandardMaterial({ color: '#6e675e', roughness: 0.95, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e8b33c', roughness: 0.3, metalness: 0.95, emissive: '#3a2400' });
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9 });
  const voidMat = new THREE.MeshStandardMaterial({ color: '#1a1714', roughness: 1 });

  const arena = new THREE.Group();
  const top = L.shaftTopY;

  // Back wall of every room, and the ground the dungeon is dug into
  addMesh(arena, new THREE.PlaneGeometry(L.rightX * 2 + 0.8, top), backMat, 0, top / 2, ZB, { cast: false });
  const ground = addMesh(arena, new THREE.PlaneGeometry(60, 40), voidMat, 0, -0.02, 6, { cast: false });
  ground.rotation.x = -Math.PI / 2;

  // Side walls of the dungeon (seen edge-on in the cut-away)
  addMesh(arena, new THREE.BoxGeometry(0.4, top, DEPTH + 0.2), rockMat, L.leftX - 0.2, top / 2, (ZB + ZF) / 2);
  addMesh(arena, new THREE.BoxGeometry(0.4, top, DEPTH + 0.2), rockMat, L.rightX + 0.2, top / 2, (ZB + ZF) / 2);

  // Rock above chute 1, up to the roof terrace
  const ceilRightY = slabYAt(L.roomRightX, L.roomFloorRightY, L.chute1EndX, L.chute1EndY, L.rightX) + L.chuteHeadroom;
  arena.add(
    rock(
      [
        [L.roomRightX, L.doorTopY],
        [L.roomRightX, L.roomFloorRightY + L.chuteHeadroom],
        [L.rightX, ceilRightY],
        [L.rightX, top],
        [L.roomRightX, top],
      ],
      rockMat
    )
  );
  // Solid stone across the top of the drop room's front: the dice's entry happens behind it
  addMesh(arena, new THREE.BoxGeometry(CRAWL_ROOM_HALF_W * 2 + 0.4, top - L.solidFrontY, 0.4), rockMat, CRAWL_ROOM_CX, (top + L.solidFrontY) / 2, ZF + 0.2);
  addMesh(arena, new THREE.BoxGeometry(CRAWL_ROOM_HALF_W * 2 + 0.6, 0.3, 0.6), slabMat, CRAWL_ROOM_CX, L.solidFrontY - 0.05, ZF + 0.2);

  // Rock between the upper floors and the ramp's ceiling and the pit's ceiling
  const c1Under = (x: number) => slabYAt(L.roomRightX, L.roomFloorRightY, L.chute1EndX, L.chute1EndY, x) - L.slabThick;
  const c = CHUTE2_CEILING;
  arena.add(
    rock(
      [
        [L.leftX, slabYAt(L.roomLeftX, L.roomFloorLeftY, L.roomRightX, L.roomFloorRightY, L.leftX) - L.slabThick],
        [L.roomRightX, L.roomFloorRightY - L.slabThick],
        [c.x1, c1Under(c.x1)],
        [c.x1, c.y1],
        [c.x2, c.y2],
        [L.leftX, L.pitCeilY],
      ],
      rockMat
    )
  );
  // Rock under the ramp, with the chest's niche cut into its front
  const underRamp: [number, number][] = [
    [L.chute2LipX, 0],
    [L.rightX, 0],
    [L.rightX, L.chute2RightY - L.slabThick],
    [L.chute2LipX, L.chute2LipY - L.slabThick],
  ];
  const nicheZ = ZF - 1.3;
  arena.add(rock(underRamp, rockMat, ZB, nicheZ));
  const front = new THREE.Shape(underRamp.map(([x, y]) => new THREE.Vector2(x, y)));
  const hole = new THREE.Path();
  // The chest's niche opens at floor level, where the apron runs out under the yard
  const nicheY = Math.max(0.02, pitFloorYAt(L.chestX, ZF));
  hole.moveTo(L.chestX - 1.25, nicheY);
  hole.lineTo(L.chestX + 1.25, nicheY);
  hole.lineTo(L.chestX + 1.25, nicheY + 1.6);
  hole.absarc(L.chestX, nicheY + 1.6, 1.25, 0, Math.PI, false);
  hole.lineTo(L.chestX - 1.25, nicheY);
  front.holes.push(hole);
  const frontGeom = new THREE.ExtrudeGeometry(front, { depth: ZF + 0.15 - nicheZ, bevelEnabled: false });
  frontGeom.translate(0, 0, nicheZ);
  const frontMesh = new THREE.Mesh(frontGeom, rockMat);
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = true;
  arena.add(frontMesh);
  const nicheFloor = addMesh(arena, new THREE.PlaneGeometry(2.5, 1.45), voidMat, L.chestX, nicheY + 0.003, nicheZ + 0.72, { cast: false });
  nicheFloor.rotation.x = -Math.PI / 2;

  // The floors the dice run along
  arena.add(slabMesh(L.roomLeftX, L.roomFloorLeftY, L.roomRightX, L.roomFloorRightY, L.slabThick, slabMat));
  arena.add(slabMesh(L.roomRightX, L.roomFloorRightY, L.chute1EndX, L.chute1EndY, L.slabThick, slabMat));
  arena.add(slabMesh(L.rightX, L.chute2RightY, L.chute2LipX, L.chute2LipY, L.slabThick, slabMat));

  // The pit's floor tilting down to the gate, the apron, and a stone lintel over the gate
  const pitDz = -(L.pitFloorBackY - L.pitFloorFrontY) / DEPTH;
  const pitCz = (ZB + ZF) / 2;
  tiltedSlabMesh(arena, slabMat, PIT_CX, pitFloorYAt(PIT_CX, pitCz), pitCz, PIT_SIDE_SLOPE, pitDz, PIT_HALF_W, DEPTH / 2);
  const apronRun = L.apronFrontZ - ZF;
  const apronDz = -L.pitFloorFrontY / apronRun;
  const apronCz = ZF + apronRun / 2 + 0.15;
  tiltedSlabMesh(arena, floorMat, YARD_CX, pitFloorYAt(YARD_CX, ZF) + apronDz * (apronCz - ZF), apronCz, PIT_SIDE_SLOPE, apronDz, (L.rightX - L.yardLeftX) / 2, apronRun / 2 + 0.15);
  // The pit's springy left wall: an iron plate with rivets
  const plate = addMesh(arena, new THREE.BoxGeometry(0.08, L.pitCeilY - 0.6, DEPTH - 0.2), ironMat, L.leftX + 0.04, (L.pitCeilY + 0.6) / 2, (ZB + ZF) / 2);
  plate.castShadow = false;
  for (const y of [1.3, 2.6, 3.9]) {
    for (const z of [ZB + 0.5, (ZB + ZF) / 2, ZF - 0.5]) addMesh(arena, new THREE.SphereGeometry(0.07, 6, 4), ironMat, L.leftX + 0.09, y, z, { cast: false });
  }
  addMesh(arena, new THREE.BoxGeometry(PIT_HALF_W * 2 + 0.4, L.pitCeilY - L.gateTopY, 0.45), slabMat, PIT_CX, (L.pitCeilY + L.gateTopY) / 2, ZF + 0.2);

  // Rubble on the ramp: the boulders the dice hit, and loose stones along the back
  const boulderGeom = new THREE.IcosahedronGeometry(1, 1);
  for (const r of RUBBLE) {
    const floorY = slabYAt(L.rightX, L.chute2RightY, L.chute2LipX, L.chute2LipY, r.x);
    addMesh(arena, boulderGeom, boulderMat, r.x, floorY + r.rise - r.r, r.z, { scale: new THREE.Vector3(r.r, r.r, r.r) });
  }
  const pebbles = [];
  for (let k = 0; k < 14; k++) {
    const x = L.chute2LipX + 0.5 + k * 0.7;
    const s = 0.12 + ((k * 37) % 10) * 0.018;
    pebbles.push({ pos: new THREE.Vector3(x, slabYAt(L.rightX, L.chute2RightY, L.chute2LipX, L.chute2LipY, x) + s * 0.4, ZB + 0.25), scale: s });
  }
  arena.add(instanced(boulderGeom, boulderMat, pebbles));

  // Hopper on the drop room's roof
  const hopperH = L.hopperTopY - top + 0.2;
  const flare = Math.atan2(L.hopperFlare, hopperH);
  const sH = Math.hypot(hopperH, L.hopperFlare);
  const midY = top - 0.1 + hopperH / 2;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(0.4, sH, DEPTH + 0.8 + L.hopperFlare * 2), rockMat, CRAWL_ROOM_CX + s * (CRAWL_ROOM_HALF_W + 0.2 + L.hopperFlare / 2), midY, CRAWL_CZ, {
      rot: new THREE.Euler(0, 0, -s * flare),
    });
    addMesh(arena, new THREE.BoxGeometry(CRAWL_ROOM_HALF_W * 2 + 0.8 + L.hopperFlare * 2, sH, 0.4), rockMat, CRAWL_ROOM_CX, midY, (s < 0 ? ZB - 0.2 : ZF + 0.2) + (s * L.hopperFlare) / 2, {
      rot: new THREE.Euler(s * flare, 0, 0),
    });
  }
  const rimHW = CRAWL_ROOM_HALF_W + 0.5 + L.hopperFlare;
  const rimHD = CRAWL_HALF_D + 0.5 + L.hopperFlare;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(rimHW * 2, 0.14, 0.18), rustMat, CRAWL_ROOM_CX, L.hopperTopY + 0.1, CRAWL_CZ + s * rimHD);
    addMesh(arena, new THREE.BoxGeometry(0.18, 0.14, rimHD * 2), rustMat, CRAWL_ROOM_CX + s * rimHW, L.hopperTopY + 0.1, CRAWL_CZ);
  }

  // Roof terrace where the dice wait
  const terraceZ1 = L.terraceZ0 + (L.slotRows - 1) * L.slotStep + 0.7;
  addMesh(arena, new THREE.BoxGeometry(L.rightX - L.roomRightX + 0.6, 0.35, terraceZ1 - ZB), slabMat, (L.roomRightX + L.rightX) / 2 + 0.2, L.terraceY - 0.175, (ZB + terraceZ1) / 2);

  // The ram on its chains
  const ram = buildPendulumMesh(CRAWL_RAM, { iron: ironMat, wood: oakMat }, initialMode === 'visuals');
  arena.add(ram);

  // The door between the drop room and chute 1, hinged at its top
  const door = new THREE.Group();
  door.position.set(L.roomRightX + 0.05, L.doorTopY, CRAWL_CZ);
  const doorH = L.doorTopY - L.roomFloorRightY - 0.15;
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.14, doorH, DEPTH - 0.1), oakMat);
  plank.position.y = -doorH / 2;
  plank.castShadow = true;
  door.add(plank);
  for (const y of [-0.4, -doorH + 0.4]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, DEPTH - 0.2), ironMat);
    strap.position.y = y;
    door.add(strap);
  }
  arena.add(door);

  // The treasure yard: flagstones and low walls
  const yardW = L.rightX - L.yardLeftX;
  const floor = addMesh(arena, new THREE.PlaneGeometry(yardW, L.roomFrontZ - ZF), floorMat, YARD_CX, 0.002, TREASURE_CZ, { cast: false });
  floor.rotation.x = -Math.PI / 2;
  const yh = 0.9;
  addMesh(arena, new THREE.BoxGeometry(yardW + 0.7, yh, 0.35), rockMat, YARD_CX, yh / 2, L.roomFrontZ + 0.175);
  addMesh(arena, new THREE.BoxGeometry(0.35, yh, L.roomFrontZ - ZF), rockMat, L.yardLeftX - 0.175, yh / 2, TREASURE_CZ);
  addMesh(arena, new THREE.BoxGeometry(0.35, yh, L.roomFrontZ - ZF), rockMat, L.rightX + 0.175, yh / 2, TREASURE_CZ);
  addMesh(arena, new THREE.BoxGeometry(L.leftX - L.yardLeftX, yh, 0.35), rockMat, (L.leftX + L.yardLeftX) / 2, yh / 2, ZF - 0.175);
  const chest = new THREE.Group();
  chest.position.set(L.chestX, nicheY, nicheZ + 0.75);
  const chestBody = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.85, 0.8), oakMat);
  chestBody.position.y = 0.425;
  chest.add(chestBody);
  const coins = [];
  for (let k = 0; k < 18; k++) {
    coins.push({ pos: new THREE.Vector3(-0.7 + (k % 6) * 0.28, 0.83 + Math.floor(k / 6) * 0.02, -0.25 + Math.floor(k / 6) * 0.22), rot: new THREE.Euler(0.2 * (k % 3), 0, 0.15 * (k % 4)) });
  }
  chest.add(instanced(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12), goldMat, coins));
  const lid = new THREE.Group();
  lid.position.set(0, 0.85, -0.4);
  const lidMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.7, 14, 1, false, 0, Math.PI), oakMat);
  lidMesh.rotation.z = Math.PI / 2;
  lidMesh.rotation.y = Math.PI / 2;
  lidMesh.position.z = 0.4;
  lid.add(lidMesh);
  chest.add(lid);
  for (const x of [-0.6, 0.6]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.87, 0.84), ironMat);
    band.position.set(x, 0.43, 0);
    chest.add(band);
  }
  const glow = new THREE.PointLight('#ffcc55', 0, 5, 1.5);
  glow.position.set(0, 1.4, 0.4);
  chest.add(glow);
  chest.traverse((o) => {
    o.castShadow = true;
  });
  arena.add(chest);

  const torches = [
    { x: L.chestX - 2.0, y: 3.2, z: ZF + 0.2 },
    { x: L.chestX + 2.1, y: 3.2, z: ZF + 0.2 },
    { x: 2.0, y: 9.0, z: ZB + 0.3 },
  ].map((p, k) => {
    const t = buildTorch({ iron: ironMat, wood: oakMat }, flameMat);
    t.group.position.set(p.x, p.y, p.z);
    t.light.intensity = 12 * flicker(0, k);
    arena.add(t.group);
    return t;
  });

  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3((L.roomRightX + L.rightX) / 2, L.terraceY, CRAWL_CZ);
  stagingGroup.position.copy(stagingRest);

  const tmpPos = new THREE.Vector3();
  let flickerOn = initialMode === 'visuals';

  return simpleStageVisuals(arena, { group: stagingGroup, restPos: stagingRest }, {
    textures: [rockTex, backTex, floorTex, oakTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      backMat.color.set(light ? '#ffffff' : '#b9b1a6');
      floorMat.color.set(light ? '#ffffff' : '#c9c2b8');
    },
    onMode: (visuals) => {
      flickerOn = visuals;
      torches[2]!.light.visible = visuals;
    },
    poseKinematics(t, n) {
      pendulumPoseInto(CRAWL_RAM, CRAWL_SWING, t, n, tmpPos, ram.quaternion);
      door.rotation.z = doorOpenAt(t, n) * 1.35;
      const open = chestOpenAt(t, n);
      lid.rotation.x = -open * 1.15;
      glow.intensity = open * 9;
      torches.forEach((torch, k) => {
        const f = flickerOn ? flicker(t, k) : 1;
        torch.light.intensity = 12 * f;
        torch.flame.scale.set(1, f, 1);
      });
    },
  });
}
