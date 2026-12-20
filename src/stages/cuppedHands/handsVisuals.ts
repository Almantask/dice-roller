import * as THREE from 'three';
import { createBogOakPlankTextures } from '../../scene/proceduralTextures';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { addMesh, canvasTexture, linenTexture, simpleStageVisuals } from '../shared/visualKit';
import { HANDS_LAYOUT as L } from './layout';
import { gripPoseInto, throwPoseInto } from './handsMotion';
import { ELBOW_REST, type HandRig, buildHandRig, createHandPose, createSkinMaterial } from './handsRig';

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

/**
 * Builds Iš Saujos: a long oak table covered in linen with a low rail, a folded cloth for spare
 * dice, and the thrower's own cupped hands (linen sleeves with woven sash cuffs) that hold the
 * dice, close over them and rattle them in Shake Mode, and swing forward, fingers flung open, to
 * spill them.
 */
export function createHandsVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const oakTex = createBogOakPlankTextures(initialTheme, initialMode);
  const linenTex = linenTexture({ repeat: [3, 10], border: false });
  const clothTex = linenTexture();
  const sleeveTex = linenTexture({ repeat: [1, 1], border: false });
  const sashTex = sashTexture();

  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex.map, roughness: 0.7, metalness: 0.04 });
  const linenMat = new THREE.MeshStandardMaterial({ map: linenTex, roughness: 0.96 });
  const clothMat = new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.95 });
  const skinMat = createSkinMaterial();
  const sleeveMat = new THREE.MeshStandardMaterial({ map: sleeveTex, roughness: 0.93, side: THREE.DoubleSide });
  const sashMat = new THREE.MeshStandardMaterial({ map: sashTex, roughness: 0.85, side: THREE.DoubleSide });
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
  const hands = [-1, 1].map((side) => buildHandRig(side, skinMat, sleeveMat, sashMat));
  for (const h of hands) handsGroup.add(h.mesh);

  const driver = createHandsDriver(handsGroup, restPos, hands);

  const visuals = simpleStageVisuals(arena, { group: handsGroup, restPos }, {
    textures: [linenTex, clothTex, sleeveTex, sashTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      linenMat.color.set(light ? '#ffffff' : '#d8d0c0');
      sleeveMat.color.set(light ? '#ffffff' : '#e2dccd');
    },
    poseKinematics: driver.poseKinematics,
    onRollStart: driver.onRollStart,
  });
  const baseDispose = visuals.dispose;
  visuals.dispose = () => {
    for (const h of hands) {
      h.mesh.skeleton.dispose();
      for (const g of h.geometries) g.dispose();
    }
    baseDispose();
  };
  return visuals;
}

/**
 * Drives the fingers every frame, from the hands' own motion: cupped at rest, closed tight and
 * squeezing on every jolt while shaken, flung open on the throw (timed by the roll's clock) and
 * relaxing back afterwards. Purely visual: nothing here feeds the physics.
 */
function createHandsDriver(group: THREE.Group, restPos: THREE.Vector3, hands: HandRig[]) {
  const pose = createHandPose();
  const startPose = createHandPose();
  const elbowWorld = new THREE.Vector3();
  const elbowLocal = new THREE.Vector3();
  const invQuat = new THREE.Quaternion();
  const lastPos = restPos.clone();
  const lastVel = new THREE.Vector3();
  const vel = new THREE.Vector3();
  let lastMs = -1;
  let grip = 0;
  let squeeze = 0;
  /** -1: no roll; otherwise seconds into the current roll. */
  let rollT = -1;
  let rollStarting = false;
  let throwing = false;

  const baseUpdate = group.updateMatrixWorld.bind(group);
  group.updateMatrixWorld = (force?: boolean): void => {
    const now = performance.now();
    const dt = lastMs < 0 ? 1 / 60 : THREE.MathUtils.clamp((now - lastMs) / 1000, 1 / 240, 0.1);
    lastMs = now;

    // The hands' speed and jolts, smoothed a little
    vel.copy(group.position).sub(lastPos).divideScalar(dt);
    const jolt = vel.distanceTo(lastVel) / dt;
    lastPos.copy(group.position);
    lastVel.lerp(vel, 0.6);

    if (rollT >= 0 && throwing) {
      throwPoseInto(rollT, startPose, pose);
    } else {
      // Lifted to shake: close over the dice; each hard jolt squeezes them a little tighter
      const lift = THREE.MathUtils.clamp((group.position.y - restPos.y) / 0.9, 0, 1);
      grip += (lift - grip) * Math.min(1, dt * 10);
      squeeze = Math.max(squeeze * Math.exp(-dt * 7), THREE.MathUtils.clamp((jolt - 25) / 220, 0, 0.45) * lift);
      gripPoseInto(grip + squeeze, pose);
    }

    // The elbows stay by the thrower's sides: they follow the hands only part of the way
    elbowWorld.copy(group.position).sub(restPos).multiplyScalar(0.35).add(restPos);
    invQuat.copy(group.quaternion).invert();
    for (let i = 0; i < hands.length; i++) {
      const side = i === 0 ? -1 : 1;
      elbowLocal.set(side * ELBOW_REST.x, ELBOW_REST.y, ELBOW_REST.z).add(elbowWorld).sub(group.position).applyQuaternion(invQuat);
      hands[i]!.apply(pose, elbowLocal);
    }
    baseUpdate(force);
  };

  return {
    onRollStart(): void {
      rollStarting = true;
    },
    poseKinematics(tSec: number): void {
      if (tSec <= 0) {
        rollT = -1;
        throwing = false;
        return;
      }
      if (rollStarting || rollT < 0) {
        rollStarting = false;
        // Only a throw from the hands (cast or poured from Shake Mode) swings them; a die thrown
        // by hand from the table leaves them be
        throwing = group.position.distanceToSquared(restPos) > 1e-8 || Math.abs(group.quaternion.w) < 0.999999;
        gripPoseInto(grip + squeeze, startPose);
      }
      rollT = tSec;
    },
  };
}
