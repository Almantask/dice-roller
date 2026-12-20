import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, plankTexture, simpleStageVisuals } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import { type RecordedRigTrack, sampleRigPoseAtTime } from '../../physics/fairPhysicsEngine';
import { railRodEnds } from './chainRig';
import {
  BALL_R,
  BOLT_HALF,
  CHAIN_LAYOUT as L,
  DOMINO_COUNT,
  DOMINO_DEPTH,
  DOMINO_H,
  DOMINO_SHELF_Y,
  DOMINO_THICK,
  FELT_CX,
  FELT_HALF_X,
  FLAPS,
  FLAP_LEN,
  FLAP_TAB_DEPTH,
  FLAP_TAB_LEN,
  FLAP_THICK,
  HOPPER_CX,
  LEVER_ARM_DOWN,
  LEVER_PIVOT,
  RAIL_ROD_R,
  RAIL_TOP,
  SEESAW_HALF,
  SEESAW_PIVOT,
  SHELF_X0,
  SHELF_X1,
  STRIKER_H,
  STRIKER_LIP_H,
  STRIKER_LIP_X,
  STRIKER_X,
  T,
  rigRestPoseInto,
} from './layout';

const FLOOR_Y = -1.0;
const WALL_Z = -6.0;
const ROLLER_R = 0.42;
const BELT_TILE = 1.2; // world units per repeat of the belt's leather

/** The blueprint pinned behind the machine: the contraption drawn in chalk on blue. */
function blueprintTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 740, (ctx, rnd, w, h) => {
    ctx.fillStyle = '#143a66';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(190, 215, 255, 0.13)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(232, 242, 255, 0.85)';
    ctx.fillStyle = 'rgba(232, 242, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    // The machine, sketched: rail, ball, seesaw, dominoes, lever, hopper and belt
    const line = (pts: [number, number][]) => {
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    };
    line([[80, 150], [250, 270]]);
    ctx.beginPath();
    ctx.arc(110, 140, 22, 0, Math.PI * 2);
    ctx.stroke();
    line([[240, 330], [420, 290]]);
    line([[320, 312], [300, 360], [345, 360], [325, 311]]);
    for (let k = 0; k < 6; k++) ctx.strokeRect(450 + k * 46, 230 - (k > 3 ? 0 : 0), 14, 70);
    line([[740, 300], [740, 200]]);
    ctx.beginPath();
    ctx.arc(740, 300, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.setLineDash([10, 8]);
    line([[740, 310], [700, 430]]);
    ctx.setLineDash([]);
    ctx.strokeRect(470, 420, 250, 150);
    line([[470, 570], [595, 600], [720, 570]]);
    line([[420, 650], [900, 650]]);
    for (const x of [440, 880]) {
      ctx.beginPath();
      ctx.arc(x, 664, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Dimension arrows and scribbled notes
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 9; k++) {
      const x = 60 + rnd() * (w - 200);
      const y = 420 + rnd() * 180;
      if (x > 430 && x < 760) continue;
      line([[x, y], [x + 60 + rnd() * 60, y]]);
      line([[x, y - 6], [x, y + 6]]);
    }
    ctx.font = 'bold 46px Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText('GRANDININĖ REAKCIJA', w - 50, 84);
    ctx.font = 'italic 26px Georgia, serif';
    ctx.fillText('brėž. Nr. 7  ·  mastelis 1:4', w - 50, 122);
    // A saulutė in the title block's corner
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w - 110, h - 110, 34, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      line([
        [w - 110 + Math.cos(a) * 42, h - 110 + Math.sin(a) * 42],
        [w - 110 + Math.cos(a) * 58, h - 110 + Math.sin(a) * 58],
      ]);
    }
  });
}

/** The belt's leather: dark hide with stitched seams and cross ribs, tiled along the belt. */
function leatherTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#3b2416';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '120,80,50'}, ${0.08 + rnd() * 0.12})`;
        ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
      }
      // Cross ribs, so the belt is seen to run
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, 18, h);
      ctx.fillStyle = 'rgba(255, 220, 170, 0.12)';
      ctx.fillRect(18, 0, 5, h);
      // Stitching along both edges
      ctx.strokeStyle = 'rgba(230, 200, 150, 0.6)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      for (const y of [12, h - 12]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    },
    { repeat: [(L.beltX1 - L.beltX0) / BELT_TILE, 1] }
  );
}

/** A spur gear, `r` to its tooth tips, lying in the xy plane and centred on its depth. */
function gearGeometry(r: number, teeth: number, depth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const steps = teeth * 4;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = i % 4 < 2 ? r : r - 0.14;
    if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, r * 0.22, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geom = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  geom.translate(0, 0, -depth / 2);
  return geom;
}

/** A plank standing on edge between two points in the xz plane, its foot at `y0`. */
function railBetween(parent: THREE.Object3D, mat: THREE.Material, x0: number, z0: number, x1: number, z1: number, y0: number, h: number, thick = 0.12): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const mesh = addMesh(parent, new THREE.BoxGeometry(len, h, thick), mat, (x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2);
  mesh.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
}

const Y_UP = new THREE.Vector3(0, 1, 0);

/** Stretches a unit-height cylinder from `a` to `b`. */
function poseRod(rod: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const d = new THREE.Vector3().subVectors(b, a);
  rod.position.copy(a).addScaledVector(d, 0.5);
  rod.scale.set(1, d.length(), 1);
  rod.quaternion.setFromUnitVectors(Y_UP, d.normalize());
}

export function chainVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const arena = new THREE.Group();

  const floorTex = plankTexture('#3a2a1e', '#1a120b', { repeat: [8, 5], seed: 31 });
  const wallTex = plankTexture('#4a3524', '#21160d', { repeat: [5, 3], seed: 32 });
  const oakTex = plankTexture('#8d5d2f', '#3e2611', { repeat: [1, 1], seed: 33 });
  const waxTex = plankTexture('#b47c40', '#5e3c1a', { repeat: [3, 2.5], seed: 34 });
  const blueprintTex = blueprintTexture();
  const leatherTex = leatherTexture();

  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9 });
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.7 });
  const waxMat = new THREE.MeshStandardMaterial({ map: waxTex, roughness: 0.32, metalness: 0.05 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a04a', metalness: 0.85, roughness: 0.3 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3a3c42', metalness: 0.65, roughness: 0.45 });
  const leatherMat = new THREE.MeshStandardMaterial({ map: leatherTex, roughness: 0.75 });
  const ivoryMat = new THREE.MeshStandardMaterial({ color: '#efe3c8', roughness: 0.45 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#d7eef5',
    roughness: 0.05,
    metalness: 0,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const printMat = new THREE.MeshStandardMaterial({ map: blueprintTex, roughness: 0.85 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff1c8', emissive: '#ffcf7a', emissiveIntensity: 2.2 });

  // ---- The workshop: floor, back wall and the blueprint ----
  addMesh(arena, new THREE.BoxGeometry(60, 0.4, 36), floorMat, 0, FLOOR_Y - 0.2, 4, { cast: false });
  addMesh(arena, new THREE.BoxGeometry(60, 18, 0.4), wallMat, 0, FLOOR_Y + 9, WALL_Z - 0.2, { cast: false });
  addMesh(arena, new THREE.PlaneGeometry(14.4, 10.4), printMat, -9.8, 8.4, WALL_Z + 0.02, { cast: false });
  for (const [x, y, len, vertical] of [
    [-9.8, 13.7, 14.9, false],
    [-9.8, 3.1, 14.9, false],
    [-17.1, 8.4, 10.9, true],
    [-2.5, 8.4, 10.9, true],
  ] as const) {
    addMesh(arena, new THREE.BoxGeometry(vertical ? 0.25 : len, vertical ? len : 0.25, 0.12), oakMat, x, y, WALL_Z + 0.06);
  }

  // ---- The landing: waxed oak, low walls ----
  addMesh(arena, new THREE.BoxGeometry(FELT_HALF_X * 2, 0.4, L.feltHalfZ * 2), waxMat, FELT_CX, -0.2, 0);
  for (const s of [-1, 1]) railBetween(arena, oakMat, L.chuteFootX, s * (L.feltHalfZ + 0.12), L.feltX1 + 0.25, s * (L.feltHalfZ + 0.12), -0.4, 1.0, 0.24);
  railBetween(arena, oakMat, L.feltX1 + 0.12, -L.feltHalfZ - 0.25, L.feltX1 + 0.12, L.feltHalfZ + 0.25, -0.4, 1.0, 0.24);
  addMesh(arena, new THREE.BoxGeometry(FELT_HALF_X * 2 + 0.6, 0.6, L.feltHalfZ * 2 + 0.6), oakMat, FELT_CX, -0.7, 0);

  // ---- The chute: a trapezoid fanning from the belt's width to the landing's ----
  const run = L.chuteFootX - L.chuteTopX;
  const drop = L.chuteTopY - 0.02;
  const slope = Math.hypot(run, drop);
  const chuteShape = new THREE.Shape();
  chuteShape.moveTo(0, -L.beltHalfZ);
  chuteShape.lineTo(slope, -L.feltHalfZ);
  chuteShape.lineTo(slope, L.feltHalfZ);
  chuteShape.lineTo(0, L.beltHalfZ);
  chuteShape.closePath();
  const chuteGeom = new THREE.ExtrudeGeometry(chuteShape, { depth: 0.16, bevelEnabled: false });
  chuteGeom.rotateX(Math.PI / 2);
  const chute = addMesh(arena, chuteGeom, waxMat, L.chuteTopX, L.chuteTopY, 0);
  chute.rotation.z = -Math.atan2(drop, run);
  for (const s of [-1, 1]) {
    // Each flared guard: a sloped plank on edge along the chute's side
    const flare = L.feltHalfZ - L.beltHalfZ;
    const len = Math.hypot(run, flare);
    const sideShape = new THREE.Shape();
    sideShape.moveTo(0, L.chuteTopY - 0.2);
    sideShape.lineTo(len, -0.2);
    sideShape.lineTo(len, 0.6);
    sideShape.lineTo(0, L.chuteTopY + 0.55);
    sideShape.closePath();
    const sideGeom = new THREE.ExtrudeGeometry(sideShape, { depth: 0.12, bevelEnabled: false });
    sideGeom.translate(0, 0, -0.06);
    const side = addMesh(arena, sideGeom, oakMat, L.chuteTopX, 0, s * (L.beltHalfZ + 0.06));
    side.rotation.y = -Math.atan2(s * flare, run);
  }
  for (const s of [-1, 1]) addMesh(arena, new THREE.BoxGeometry(0.16, L.chuteTopY - FLOOR_Y, 0.16), ironMat, L.chuteTopX + 0.4, (L.chuteTopY + FLOOR_Y) / 2 - 0.1, s * (L.beltHalfZ - 0.3));

  // ---- The belt: leather over two rollers on an iron frame ----
  const beltLen = L.beltX1 - L.beltX0;
  const beltCx = (L.beltX0 + L.beltX1) / 2;
  addMesh(arena, new THREE.BoxGeometry(beltLen, 0.1, L.beltHalfZ * 2), leatherMat, beltCx, L.beltTopY - 0.05, 0);
  addMesh(arena, new THREE.BoxGeometry(beltLen - ROLLER_R * 2, 0.08, L.beltHalfZ * 2), leatherMat, beltCx, L.beltTopY - ROLLER_R * 2 + 0.04, 0);
  const rollers: THREE.Mesh[] = [];
  for (const x of [L.beltX0 + ROLLER_R, L.beltX1 - ROLLER_R]) {
    const roller = addMesh(arena, new THREE.CylinderGeometry(ROLLER_R - 0.04, ROLLER_R - 0.04, L.beltHalfZ * 2 + 0.3, 14), ironMat, x, L.beltTopY - ROLLER_R, 0);
    roller.rotation.x = Math.PI / 2;
    rollers.push(roller);
  }
  for (const s of [-1, 1]) {
    // Side rails above the belt and the frame beside it
    railBetween(arena, oakMat, L.beltX0 - 0.25, s * (L.beltHalfZ + 0.08), L.beltX1, s * (L.beltHalfZ + 0.08), L.beltTopY - 0.9, 1.2, 0.16);
    for (const x of [L.beltX0 + 0.6, beltCx, L.beltX1 - 1.0]) {
      addMesh(arena, new THREE.BoxGeometry(0.2, L.beltTopY - 0.9 - FLOOR_Y, 0.2), ironMat, x, (L.beltTopY - 0.9 + FLOOR_Y) / 2, s * (L.beltHalfZ + 0.08));
    }
  }
  railBetween(arena, oakMat, L.beltX0 - 0.12, -L.beltHalfZ - 0.15, L.beltX0 - 0.12, L.beltHalfZ + 0.15, L.beltTopY - 0.9, 1.6, 0.24);

  // The drive gears on the belt's back, turning with it
  const gearA = addMesh(arena, gearGeometry(0.85, 14, 0.16), brassMat, L.beltX1 - ROLLER_R, L.beltTopY - ROLLER_R, -L.beltHalfZ - 0.35);
  const gearBPos = new THREE.Vector3(L.beltX1 - ROLLER_R - 0.95, L.beltTopY - ROLLER_R + 1.12, -L.beltHalfZ - 0.35);
  const gearB = addMesh(arena, gearGeometry(0.62, 10, 0.16), brassMat, gearBPos.x, gearBPos.y, gearBPos.z);

  // ---- The hopper's stand: oak posts outside the belt's guards ----
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = HOPPER_CX + sx * 2.2;
      addMesh(arena, new THREE.BoxGeometry(0.3, L.hopperTopY + 0.5 - FLOOR_Y, 0.3), oakMat, x, (L.hopperTopY + 0.5 + FLOOR_Y) / 2, sz * 3.25);
      addMesh(arena, new THREE.BoxGeometry(0.18, 0.18, 3.25 - L.hopperHalfZ - 0.2), brassMat, x, L.hopperFloorY + 1.4, sz * (L.hopperHalfZ + 0.2 + (3.25 - L.hopperHalfZ - 0.2) / 2));
    }
    addMesh(arena, new THREE.BoxGeometry(0.34, 0.3, 6.8), oakMat, HOPPER_CX + sx * 2.2, L.hopperTopY + 0.6, 0);
  }

  // ---- The trapdoor's flaps ----
  const flapGroups = FLAPS.map((flap) => {
    const g = new THREE.Group();
    addMesh(g, new THREE.BoxGeometry(FLAP_LEN, FLAP_THICK, L.hopperHalfZ * 2), oakMat, (flap.dir * FLAP_LEN) / 2, -FLAP_THICK / 2, 0);
    // The tab past the back wall that rests on the bolt
    addMesh(g, new THREE.BoxGeometry(FLAP_TAB_LEN, FLAP_THICK, FLAP_TAB_DEPTH), brassMat, flap.dir * (FLAP_LEN - FLAP_TAB_LEN / 2), -FLAP_THICK / 2, -L.hopperHalfZ - FLAP_TAB_DEPTH / 2);
    const hinge = addMesh(g, new THREE.CylinderGeometry(0.09, 0.09, L.hopperHalfZ * 2 + 0.2, 10), brassMat, 0, -0.02, 0);
    hinge.rotation.x = Math.PI / 2;
    arena.add(g);
    return g;
  });

  // ---- The machine along the back ----
  const mz = L.machineZ;
  // The rail: two brass rods from the top to the seesaw
  for (const side of [-1, 1] as const) {
    const rod = addMesh(arena, new THREE.CylinderGeometry(RAIL_ROD_R, RAIL_ROD_R, 1, 8), brassMat, 0, 0, 0);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    railRodEnds(side, a, b);
    poseRod(rod, a, b);
  }
  addMesh(arena, new THREE.BoxGeometry(0.3, RAIL_TOP.y - FLOOR_Y, 0.3), oakMat, RAIL_TOP.x - 0.5, (RAIL_TOP.y + FLOOR_Y) / 2, mz - 0.45);
  // The ball, with a dark band so it is seen to roll
  const ball = addMesh(arena, new THREE.SphereGeometry(BALL_R, 20, 14), brassMat, RAIL_TOP.x, RAIL_TOP.y, mz);
  addMesh(ball, new THREE.TorusGeometry(BALL_R * 0.99, 0.035, 6, 24), ironMat, 0, 0, 0);
  // The seesaw on its fulcrum
  const fulcrum = new THREE.Shape();
  fulcrum.moveTo(-0.35, -0.55);
  fulcrum.lineTo(0.35, -0.55);
  fulcrum.lineTo(0, 0);
  fulcrum.closePath();
  const fulcrumGeom = new THREE.ExtrudeGeometry(fulcrum, { depth: 0.5, bevelEnabled: false });
  fulcrumGeom.translate(0, 0, -0.25);
  addMesh(arena, fulcrumGeom, ironMat, SEESAW_PIVOT.x, SEESAW_PIVOT.y - 0.06, mz);
  addMesh(arena, new THREE.BoxGeometry(1.6, 0.16, 0.9), oakMat, SEESAW_PIVOT.x, SEESAW_PIVOT.y - 0.68, mz - 0.1);
  addMesh(arena, new THREE.BoxGeometry(0.14, 0.14, mz - WALL_Z), ironMat, SEESAW_PIVOT.x, SEESAW_PIVOT.y - 0.7, (mz + WALL_Z) / 2);
  const seesaw = new THREE.Group();
  seesaw.position.copy(SEESAW_PIVOT);
  addMesh(seesaw, new THREE.BoxGeometry(SEESAW_HALF * 2, 0.12, 0.62), oakMat, 0, 0.02, 0);
  addMesh(seesaw, new THREE.BoxGeometry(0.12, STRIKER_H, 0.4), brassMat, STRIKER_X, 0.08 + STRIKER_H / 2, 0);
  addMesh(seesaw, new THREE.BoxGeometry(0.1, STRIKER_LIP_H, 0.4), oakMat, STRIKER_LIP_X, 0.08 + STRIKER_LIP_H / 2, 0);
  addMesh(seesaw, new THREE.BoxGeometry(0.44, 0.24, 0.4), ironMat, -SEESAW_HALF + 0.3, -0.16, 0);
  arena.add(seesaw);
  // The dominoes on their shelf
  const shelfX0 = SHELF_X0;
  const shelfX1 = SHELF_X1;
  addMesh(arena, new THREE.BoxGeometry(shelfX1 - shelfX0, 0.14, 1.0), oakMat, (shelfX0 + shelfX1) / 2, DOMINO_SHELF_Y - 0.07, mz);
  for (const x of [shelfX0 + 0.3, shelfX1 - 0.3]) addMesh(arena, new THREE.BoxGeometry(0.12, 0.5, mz - WALL_Z), ironMat, x, DOMINO_SHELF_Y - 0.35, (mz + WALL_Z) / 2);
  const dominoGeom = new THREE.BoxGeometry(DOMINO_THICK, DOMINO_H, DOMINO_DEPTH);
  dominoGeom.translate(-DOMINO_THICK / 2, DOMINO_H / 2, 0);
  const dominoes = Array.from({ length: DOMINO_COUNT }, () => addMesh(arena, dominoGeom, ivoryMat, 0, DOMINO_SHELF_Y, mz));
  // The lever, and the pull rod from it down to the bolt under the trapdoor's tabs
  const lever = new THREE.Group();
  lever.position.copy(LEVER_PIVOT);
  addMesh(lever, new THREE.BoxGeometry(0.12, 1.9, 0.16), ironMat, 0, 0.25, 0);
  addMesh(lever, new THREE.SphereGeometry(0.13, 10, 8), brassMat, 0, 1.22, 0);
  arena.add(lever);
  addMesh(arena, new THREE.CylinderGeometry(0.11, 0.11, 0.3, 10), brassMat, LEVER_PIVOT.x, LEVER_PIVOT.y, mz - 0.2).rotation.x = Math.PI / 2;
  const pullRod = addMesh(arena, new THREE.CylinderGeometry(0.04, 0.04, 1, 6), brassMat, 0, 0, 0);
  const bolt = addMesh(arena, new THREE.BoxGeometry(BOLT_HALF.x * 2, BOLT_HALF.y * 2, BOLT_HALF.z * 2), ironMat, 0, 0, 0);
  // The bolt's guide, fixed behind the hopper
  addMesh(arena, new THREE.BoxGeometry(BOLT_HALF.x * 2 + 0.2, 0.06, 0.9), brassMat, HOPPER_CX, L.hopperFloorY - FLAP_THICK - 0.15, -L.hopperHalfZ - FLAP_TAB_DEPTH - 0.25);

  // ---- The lamp over the landing ----
  const lampPos = new THREE.Vector3(FELT_CX - 0.5, 10.5, 0.5);
  addMesh(arena, new THREE.CylinderGeometry(0.03, 0.03, 8, 6), ironMat, lampPos.x, lampPos.y + 4.4, lampPos.z, { cast: false });
  addMesh(arena, new THREE.ConeGeometry(0.9, 0.7, 20, 1, true), brassMat, lampPos.x, lampPos.y + 0.2, lampPos.z, { cast: false }).material = new THREE.MeshStandardMaterial({
    color: '#2f4a3a',
    metalness: 0.4,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  addMesh(arena, new THREE.SphereGeometry(0.22, 12, 10), bulbMat, lampPos.x, lampPos.y - 0.12, lampPos.z, { cast: false });
  const lamp = new THREE.PointLight('#ffd49a', 70, 0, 2);
  lamp.position.set(lampPos.x, lampPos.y - 0.4, lampPos.z);
  arena.add(lamp);

  // ---- The hopper itself, where the dice wait: glass on a brass frame ----
  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3(HOPPER_CX, L.hopperFloorY, 0);
  stagingGroup.position.copy(stagingRest);
  const hw = L.hopperX1 - L.hopperX0;
  const hh = L.hopperTopY + 0.4 - L.hopperFloorY;
  const hd = L.hopperHalfZ * 2;
  for (const s of [-1, 1]) {
    addMesh(stagingGroup, new THREE.PlaneGeometry(hd, hh), glassMat, s * (hw / 2), hh / 2, 0, { rot: new THREE.Euler(0, Math.PI / 2, 0), cast: false, receive: false });
    addMesh(stagingGroup, new THREE.PlaneGeometry(hw, hh), glassMat, 0, hh / 2, s * L.hopperHalfZ, { cast: false, receive: false });
  }
  addMesh(stagingGroup, new THREE.BoxGeometry(hw + 0.3, 0.18, hd + 0.3), oakMat, 0, hh + 0.09, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addMesh(stagingGroup, new THREE.BoxGeometry(0.1, hh, 0.1), brassMat, (sx * hw) / 2, hh / 2, (sz * hd) / 2);
    addMesh(stagingGroup, new THREE.BoxGeometry(0.1, 0.1, hd), brassMat, (sx * hw) / 2, 0, 0);
    addMesh(stagingGroup, new THREE.BoxGeometry(hw, 0.1, 0.1), brassMat, 0, 0, (sx * hd) / 2);
  }

  // ---- Posing every moving part from the roll's clock ----
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const leverEnd = new THREE.Vector3();
  const boltEnd = new THREE.Vector3();
  /** The rig's recorded poses of the roll being played (none: everything at rest). */
  let rig: RecordedRigTrack | undefined;
  const rigParts: THREE.Object3D[] = [ball, seesaw, ...dominoes, lever, bolt, ...flapGroups];
  const beltDistAt = (t: number) => {
    // Runs up to speed over a third of a second, then at the belt's speed until the dice are settled
    const s = Math.max(0, t - T.beltStart);
    return L.beltSpeed * (s > 0.33 ? s - 0.165 : (s * s) / 0.66);
  };
  const poseAll = (t: number) => {
    rigParts.forEach((part, i) => {
      if (rig) sampleRigPoseAtTime(rig, i, t, tmpPos, tmpQuat);
      else rigRestPoseInto(i, tmpPos, tmpQuat);
      part.position.copy(tmpPos);
      part.quaternion.copy(tmpQuat);
    });
    leverEnd.set(0, -LEVER_ARM_DOWN, 0).applyQuaternion(lever.quaternion).add(lever.position);
    boltEnd.copy(bolt.position).setZ(bolt.position.z - BOLT_HALF.z);
    poseRod(pullRod, leverEnd, boltEnd);
    const d = beltDistAt(t);
    leatherTex.offset.x = -((d / BELT_TILE) % 1);
    for (const r of rollers) r.rotation.y = -d / ROLLER_R;
    gearA.rotation.z = -d / ROLLER_R;
    gearB.rotation.z = ((d / ROLLER_R) * 0.85) / 0.62 + 0.18;
  };
  poseAll(0);

  const visuals = simpleStageVisuals(arena, { group: stagingGroup, restPos: stagingRest }, {
    textures: [floorTex, wallTex, oakTex, waxTex, blueprintTex, leatherTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (lightTheme) => {
      wallMat.color.set(lightTheme ? '#d8c8b4' : '#ffffff');
      lamp.intensity = lightTheme ? 35 : 70;
    },
    poseKinematics(t) {
      poseAll(t);
    },
  });
  return {
    ...visuals,
    // Each roll replays the machine exactly as the pre-sim ran it
    onRollStart(_tracks, recorded) {
      rig = recorded;
    },
  };
}
