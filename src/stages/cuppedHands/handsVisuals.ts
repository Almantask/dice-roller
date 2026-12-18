import * as THREE from 'three';
import { createBogOakPlankTextures } from '../../scene/proceduralTextures';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { addMesh, canvasTexture, linenTexture, simpleStageVisuals } from '../shared/visualKit';
import { HANDS_LAYOUT as L, cupRiseAt } from './layout';

const FINGER_R = 0.21;

/** Linden-wood grain for the carved hands: soft, warm, with fine long fibres. */
function lindenTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, rnd, w, h) => {
    ctx.fillStyle = '#d4a06a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(120, 70, 30, ${0.08 + rnd() * 0.14})`;
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      const y = rnd() * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 24) ctx.lineTo(x, y + Math.sin(x * 0.04 + i) * 3);
      ctx.stroke();
    }
  });
}

/** Woven sash band (juosta) with a red and white rhombus pattern, for the bracelet. */
function sashTexture(): THREE.CanvasTexture {
  return canvasTexture(
    128,
    32,
    (ctx, _rnd, w, h) => {
      ctx.fillStyle = '#9d1f27';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#efe4cc';
      for (let x = 0; x < w; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x + 8, 4);
        ctx.lineTo(x + 14, h / 2);
        ctx.lineTo(x + 8, h - 4);
        ctx.lineTo(x + 2, h / 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(0, 1, w, 2);
      ctx.fillRect(0, h - 3, w, 2);
    },
    { repeat: [4, 1] }
  );
}

/** A point on the cup's outer surface (local to the cup's floor centre), pushed out by `off`. */
function shellPoint(dx: number, dz: number, off: number): THREE.Vector3 {
  const y = cupRiseAt(dx, dz);
  // Outward normal of the ellipsoid at that point (approximate: away from the cup's centre)
  const n = new THREE.Vector3(dx / (L.cupRX * L.cupRX), (y - L.cupRY) / (L.cupRY * L.cupRY), dz / (L.cupRZ * L.cupRZ)).normalize();
  return new THREE.Vector3(dx, y, dz).addScaledVector(n, off);
}

/** One carved hand (side -1 left, +1 right) in the cup's local frame. */
function buildHand(side: number, wood: THREE.Material, sash: THREE.Material | null): THREE.Group {
  const hand = new THREE.Group();
  const seg = 28;

  // The palm: half of the cup's shell, with a thin gap between the two hands
  const phiStart = side < 0 ? -Math.PI / 2 : Math.PI / 2;
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2, phiStart, Math.PI, Math.PI / 2, Math.PI / 2), wood);
  palm.scale.set(L.cupRX, L.cupRY, L.cupRZ);
  palm.position.set(side * 0.05, L.cupRY, 0);
  palm.castShadow = true;
  palm.receiveShadow = true;
  hand.add(palm);

  // Four fingers following the far curve of the cup, curling up and in at the tips
  const fingerXs = [0.42, 0.95, 1.45, 1.9];
  const fingerLens = [0.92, 1.0, 1.0, 0.95];
  fingerXs.forEach((ax, k) => {
    const x = side * ax;
    const rimZ = L.cupRZ * Math.sqrt(Math.max(0.05, 1 - (ax / L.cupRX) ** 2)) * 0.97;
    const len = fingerLens[k]!;
    const pts = [
      shellPoint(x, -rimZ * 0.15, FINGER_R * 0.6),
      shellPoint(x, -rimZ * 0.5, FINGER_R * 0.8),
      shellPoint(x, -rimZ * 0.82 * len, FINGER_R),
      new THREE.Vector3(x, L.cupRY * 0.92 + 0.05, -rimZ * 0.98),
      new THREE.Vector3(x * 0.98, L.cupRY + 0.2, -rimZ * (0.86 - (1 - len) * 0.5)),
    ];
    const finger = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, FINGER_R * (k === 3 ? 0.92 : 1), 10, false),
      wood
    );
    finger.castShadow = true;
    hand.add(finger);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(FINGER_R * (k === 3 ? 0.92 : 1), 10, 8), wood);
    tip.position.copy(pts[pts.length - 1]!);
    hand.add(tip);
  });

  // Thumb along the outer side, pointing forward over the rim
  const thumbPts = [
    new THREE.Vector3(side * L.cupRX * 0.88, L.cupRY * 0.55, 0.9),
    new THREE.Vector3(side * L.cupRX * 1.0, L.cupRY * 0.95, 0.2),
    new THREE.Vector3(side * L.cupRX * 0.9, L.cupRY + 0.18, -0.45),
    new THREE.Vector3(side * L.cupRX * 0.74, L.cupRY + 0.24, -0.95),
  ];
  const thumb = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(thumbPts), 16, 0.27, 10, false), wood);
  thumb.castShadow = true;
  hand.add(thumb);
  const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), wood);
  thumbTip.position.copy(thumbPts[thumbPts.length - 1]!);
  hand.add(thumbTip);

  // Heel of the hand and a short wrist dipping away towards the thrower
  const heel = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), wood);
  heel.scale.set(1.0, 0.55, 0.9);
  heel.position.set(side * 1.15, L.cupRY * 0.55, L.cupRZ * 0.62);
  heel.castShadow = true;
  hand.add(heel);
  // A short rounded wrist rising back towards the thrower
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 0.9, 6, 14), wood);
  wrist.position.set(side * 1.15, L.cupRY * 0.55 + 0.25, L.cupRZ + 0.55);
  wrist.rotation.x = Math.PI / 2 + 0.45;
  wrist.castShadow = true;
  hand.add(wrist);
  if (sash) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.11, 8, 24), sash);
    band.position.set(side * 1.15, L.cupRY * 0.55 + 0.12, L.cupRZ + 0.3);
    band.rotation.x = 0.45;
    hand.add(band);
  }
  return hand;
}

/**
 * Builds Iš Saujos: a long oak table covered in linen with a low rail, a folded cloth for spare
 * dice, and a pair of cupped hands carved from linden wood (a woven sash round one wrist) that
 * hold the dice, rattle them in Shake Mode and swing forward to spill them.
 */
export function createHandsVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const oakTex = createBogOakPlankTextures(initialTheme, initialMode);
  const linenTex = linenTexture({ repeat: [3, 10], border: false });
  const clothTex = linenTexture();
  const lindenTex = lindenTexture();
  const sashTex = sashTexture();

  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex.map, roughness: 0.7, metalness: 0.04 });
  const linenMat = new THREE.MeshStandardMaterial({ map: linenTex, roughness: 0.96 });
  const clothMat = new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.95 });
  const woodMat = new THREE.MeshStandardMaterial({ map: lindenTex, roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide });
  const sashMat = new THREE.MeshStandardMaterial({ map: sashTex, roughness: 0.85 });
  const floorMat = new THREE.MeshStandardMaterial({ color: '#2a1f17', roughness: 0.95 });

  const arena = new THREE.Group();

  // Table: oak body, linen top, oak rail
  addMesh(arena, new THREE.BoxGeometry(L.tableHalfW * 2 + 0.6, 0.9, L.tableHalfD * 2 + 0.6), oakMat, L.tableCenterX, -0.47, L.tableCenterZ);
  const top = addMesh(arena, new THREE.PlaneGeometry(L.tableHalfW * 2 - 0.5, L.tableHalfD * 2 - 0.5), linenMat, L.tableCenterX, 0.005, L.tableCenterZ, {
    cast: false,
  });
  top.rotation.x = -Math.PI / 2;
  const rh = L.railH;
  for (const side of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(L.railT, rh, L.tableHalfD * 2), oakMat, side * (L.tableHalfW - L.railT / 2), rh / 2, L.tableCenterZ);
    addMesh(arena, new THREE.BoxGeometry(L.tableHalfW * 2, rh, L.railT), oakMat, L.tableCenterX, rh / 2, L.tableCenterZ + side * (L.tableHalfD - L.railT / 2));
  }
  // Legs and the room floor below
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(arena, new THREE.BoxGeometry(0.8, 8, 0.8), oakMat, sx * (L.tableHalfW - 0.8), -4.4, L.tableCenterZ + sz * (L.tableHalfD - 0.8));
    }
  }
  const floor = addMesh(arena, new THREE.PlaneGeometry(90, 90), floorMat, 0, L.floorY, L.tableCenterZ, { cast: false });
  floor.rotation.x = -Math.PI / 2;

  // Folded cloth for spare dice
  const clothW = (L.clothCols - 1) * L.clothStepX + 1.2;
  const clothD = (L.clothRows - 1) * L.clothStepZ + 1.2;
  addMesh(arena, new THREE.BoxGeometry(clothW, 0.06, clothD), clothMat, L.clothX, L.clothTopY - 0.03, L.clothZ, { cast: false });

  // The cupped hands (staging group)
  const handsGroup = new THREE.Group();
  const restPos = new THREE.Vector3(L.handsX, L.handsFloorY, L.handsZ);
  handsGroup.position.copy(restPos);
  handsGroup.add(buildHand(-1, woodMat, null), buildHand(1, woodMat, sashMat));

  return simpleStageVisuals(arena, { group: handsGroup, restPos }, {
    textures: [linenTex, clothTex, lindenTex, sashTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      linenMat.color.set(light ? '#ffffff' : '#d8d0c0');
      woodMat.color.set(light ? '#ffffff' : '#e6d2bb');
    },
  });
}
