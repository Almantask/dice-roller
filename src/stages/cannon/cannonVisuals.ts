import * as THREE from 'three';
import type { SimulatedDieTrack } from '../../physics/fairPhysicsEngine';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { addMesh, canvasTexture, plankTexture, seeded, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import { CANNON_LAYOUT as L, FIELD_CENTER_X, FUSE_SEC, PIVOT } from './layout';

const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Where the fuse leaves the touch-hole (barrel frame), the way it sticks out and its length. */
const TOUCH_HOLE = new THREE.Vector3(-1.55, L.chamberR + 0.04, 0);
const FUSE_DIR = new THREE.Vector3(-0.45, 1, 0.3).normalize();
const FUSE_LEN = 0.9;

/** Effect timings (s after the shot fires). */
const FLASH_SEC = 0.28;
const FIREBALL_SEC = 0.75;
const SHOCK_SEC = 0.6;
const SMOKE_LIFE = 3.4;
const MUZZLE_SPARK_LIFE = 1.3;
const FUSE_SPARK_LIFE = 0.32;
/** The camera jolt: peak offset (world units) and how fast it dies away (s). */
const SHAKE_AMP = 0.95;
const SHAKE_FADE_SEC = 0.2;

const SMOKE_COUNT = 110;
/** Of the smoke, this many are dust rolling out along the ground from under the muzzle. */
const DUST_COUNT = 40;
const MUZZLE_SPARKS = 170;
const FUSE_SPARKS = 40;
const FIREBALLS = 16;

/** A soft round puff (white, alpha falling off to the edge). */
function puffTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (ctx, _rnd, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** A hot glow: white core, orange rim. */
function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (ctx, _rnd, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,235,1)');
    g.addColorStop(0.25, 'rgba(255,214,120,0.9)');
    g.addColorStop(0.6, 'rgba(255,120,30,0.35)');
    g.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

interface Look {
  earth: string;
  grass: string;
  stone: string;
  oak: string;
  stake: string;
  smoke: string;
}

const LOOKS: Record<ThemeMode, Look> = {
  light: { earth: '#ffffff', grass: '#ffffff', stone: '#ffffff', oak: '#ffffff', stake: '#8a6a48', smoke: '#e9e4da' },
  dark: { earth: '#a89c88', grass: '#a6b096', stone: '#a49e94', oak: '#b0a090', stake: '#4a3624', smoke: '#9c968c' },
};

/**
 * Builds Patranka: a short, fat, hoop-bound iron bombard strapped into an oak trough that tilts on
 * an iron axle between the posts of a heavy oak sledge, on a cobbled emplacement behind a low
 * palisade, firing into a courtyard of trodden earth walled with pointed stakes. The barrel and
 * trough are the staging group (origin on the axle, the dice loaded in the muzzle); the sledge
 * turns with the aim but stays level however the barrel is raised. The fuse, muzzle flash, sparks
 * and smoke are cheap sprites and points played from the roll clock.
 */
export function createCannonVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const earthTex = speckleTexture('#8a7356', (r) => `rgba(${70 + r * 60},${55 + r * 45},${35 + r * 30},0.55)`, 5200, { repeat: [8, 6], seed: 5 });
  const grassTex = speckleTexture('#4f6234', (r) => `rgba(${50 + r * 40},${80 + r * 50},${30 + r * 20},0.6)`, 4000, { repeat: [24, 24], seed: 9 });
  const cobbleTex = canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#4a463f';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const v = 105 + Math.floor(rnd() * 50);
          ctx.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
          ctx.beginPath();
          ctx.ellipse((x + 0.5 + (y % 2) * 0.5) * (w / 8), (y + 0.5) * (h / 8), 13 + rnd() * 3, 12 + rnd() * 3, rnd() * 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    { repeat: [3, 3], seed: 4 }
  );
  const oakTex = plankTexture('#7a5634', '#3a2616', { repeat: [1, 1], seed: 11 });
  const puffTex = puffTexture();
  const glowTex = glowTexture();

  const earthMat = new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.98 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
  const cobbleMat = new THREE.MeshStandardMaterial({ map: cobbleTex, roughness: 0.92 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.75 });
  const stakeMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3b3632', roughness: 0.55, metalness: 0.75 });
  const hoopMat = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.5, metalness: 0.8 });
  const boreMat = new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.9, metalness: 0.3, side: THREE.BackSide });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#8a7552', roughness: 0.9 });
  const fuseMat = new THREE.MeshStandardMaterial({ color: '#5e4a2e', roughness: 0.9 });
  const ballMat = new THREE.MeshStandardMaterial({ color: '#8d877c', roughness: 0.9, flatShading: true });

  const arena = new THREE.Group();

  // ---- Ground: meadow all round, trodden earth in the yard, cobbles under the bombard ----
  const meadow = addMesh(arena, new THREE.PlaneGeometry(260, 200), grassMat, FIELD_CENTER_X - 10, -0.02, 0, { cast: false });
  meadow.rotation.x = -Math.PI / 2;
  const yardLen = L.fieldMaxX - L.yardBackX;
  const yard = addMesh(arena, new THREE.PlaneGeometry(yardLen, L.fieldHalfZ * 2), earthMat, (L.fieldMaxX + L.yardBackX) / 2, 0.002, 0, { cast: false });
  yard.rotation.x = -Math.PI / 2;
  const apron = addMesh(arena, new THREE.PlaneGeometry(14, 11), cobbleMat, PIVOT.x - 0.5, 0.006, 0, { cast: false });
  apron.rotation.x = -Math.PI / 2;

  // ---- Palisades: one instanced mesh of stakes and one of their points ----
  const stakeGeom = new THREE.CylinderGeometry(0.17, 0.19, 1, 7);
  stakeGeom.translate(0, 0.5, 0);
  const tipGeom = new THREE.ConeGeometry(0.18, 0.42, 7);
  const rnd = seeded(23);
  const stakePoses: { x: number; z: number; h: number }[] = [];
  const row = (x0: number, z0: number, x1: number, z1: number, h: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const count = Math.max(1, Math.round(len / 0.4));
    for (let k = 0; k <= count; k++) {
      const u = k / count;
      stakePoses.push({ x: x0 + (x1 - x0) * u, z: z0 + (z1 - z0) * u, h: h * (0.9 + rnd() * 0.18) });
    }
  };
  const zOut = L.fieldHalfZ + 0.3;
  // Tall stakes along the far (-z) side, the far end and behind the gun; a low one along the near
  // side, so the camera sees over it into the yard; and the low palisade the dice fly over
  row(L.yardBackX - 0.3, -zOut, L.fieldMaxX + 0.3, -zOut, L.fenceH);
  row(L.fieldMaxX + 0.3, -zOut, L.fieldMaxX + 0.3, zOut, L.fenceH);
  row(L.yardBackX - 0.3, -zOut, L.yardBackX - 0.3, zOut, L.fenceH);
  row(L.yardBackX - 0.3, zOut, L.fieldMaxX + 0.3, zOut, 0.9);
  row(L.fieldMinX - 0.2, -L.fieldHalfZ, L.fieldMinX - 0.2, L.fieldHalfZ, L.nearFenceH);
  const stakes = new THREE.InstancedMesh(stakeGeom, stakeMat, stakePoses.length);
  const tips = new THREE.InstancedMesh(tipGeom, stakeMat, stakePoses.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  stakePoses.forEach((sp, k) => {
    q.setFromAxisAngle(UP, k * 1.7);
    stakes.setMatrixAt(k, m.compose(p.set(sp.x, 0, sp.z), q, s.set(1, sp.h, 1)));
    tips.setMatrixAt(k, m.compose(p.set(sp.x, sp.h + 0.2, sp.z), q, s.set(1, 1, 1)));
  });
  stakes.castShadow = true;
  stakes.receiveShadow = true;
  tips.castShadow = true;
  arena.add(stakes, tips);
  // A binding rail along the tall palisades and the low one
  addMesh(arena, new THREE.BoxGeometry(yardLen + 0.6, 0.14, 0.16), ropeMat, (L.fieldMaxX + L.yardBackX) / 2, L.fenceH * 0.7, -zOut + 0.22, { cast: false });
  addMesh(arena, new THREE.BoxGeometry(0.16, 0.14, L.fieldHalfZ * 2), ropeMat, L.fieldMinX + 0.02, L.nearFenceH * 0.65, 0, { cast: false });

  // A pile of stone shot and a powder keg beside the emplacement (props only)
  const ballGeom = new THREE.IcosahedronGeometry(0.42, 1);
  const pile = [
    [0, 0.4, 0],
    [0.82, 0.4, 0.1],
    [0.4, 0.4, 0.75],
    [0.42, 1.05, 0.3],
    [-0.4, 0.4, 0.7],
  ];
  for (const [x, y, z] of pile) addMesh(arena, ballGeom, ballMat, PIVOT.x - 3.2 + x!, y!, 4.6 + z!);
  addMesh(arena, new THREE.CylinderGeometry(0.55, 0.55, 1.2, 14), oakMat, PIVOT.x - 5.6, 0.6, 3.6);
  for (const y of [0.15, 1.05]) addMesh(arena, new THREE.TorusGeometry(0.56, 0.05, 6, 16), hoopMat, PIVOT.x - 5.6, y, 3.6, { rot: new THREE.Euler(Math.PI / 2, 0, 0), cast: false });

  // ---- The bombard (staging group, origin on the axle) ----
  const mount = new THREE.Group();
  mount.position.copy(PIVOT);
  // The barrel's own frame: x along the bore, as it lies at rest
  const barrel = new THREE.Group();
  barrel.rotation.z = L.restElevation;
  mount.add(barrel);

  const alongX = (mesh: THREE.Mesh, x: number): THREE.Mesh => {
    mesh.rotation.z = -Math.PI / 2;
    mesh.position.x = x;
    return mesh;
  };
  const addTo = <T extends THREE.Object3D>(parent: THREE.Object3D, o: T, cast = true): T => {
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
      }
    });
    parent.add(o);
    return o;
  };

  const flightLen = L.muzzle - L.chamberJoint;
  const flightX = (L.muzzle + L.chamberJoint) / 2;
  addTo(barrel, alongX(new THREE.Mesh(new THREE.CylinderGeometry(L.outerR, L.outerR, flightLen, 28, 1, true), ironMat), flightX));
  // The bore (seen through the mouth) and its floor
  const boreDepth = flightLen - 0.05;
  addTo(barrel, alongX(new THREE.Mesh(new THREE.CylinderGeometry(L.boreR, L.boreR, boreDepth, 28, 1, true), boreMat), L.muzzle - boreDepth / 2), false);
  const boreFloor = addTo(barrel, new THREE.Mesh(new THREE.CircleGeometry(L.boreR, 28), new THREE.MeshStandardMaterial({ color: '#0c0b0a', roughness: 1 })), false);
  boreFloor.rotation.y = Math.PI / 2;
  boreFloor.position.x = L.muzzle - boreDepth;
  // The mouth: a thick iron lip
  const lip = addTo(barrel, new THREE.Mesh(new THREE.RingGeometry(L.boreR, L.outerR + 0.16, 28), ironMat));
  lip.rotation.y = Math.PI / 2;
  lip.position.x = L.muzzle;
  // Shoulder from the flight down to the powder chamber, the chamber and the breech
  addTo(barrel, alongX(new THREE.Mesh(new THREE.CylinderGeometry(L.outerR, L.chamberR, 0.5, 28), ironMat), L.chamberJoint - 0.25));
  const chamberLen = L.chamberJoint - 0.5 - L.breech;
  addTo(barrel, alongX(new THREE.Mesh(new THREE.CylinderGeometry(L.chamberR, L.chamberR, chamberLen, 24), ironMat), L.breech + chamberLen / 2));
  const breechCap = addTo(barrel, new THREE.Mesh(new THREE.SphereGeometry(L.chamberR, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), ironMat));
  breechCap.rotation.z = Math.PI / 2;
  breechCap.scale.set(0.45, 1, 1);
  breechCap.position.x = L.breech;
  // Forged hoops round the flight and the chamber
  const hoopGeom = new THREE.CylinderGeometry(L.outerR + 0.1, L.outerR + 0.1, 0.26, 28);
  for (const x of [L.muzzle - 0.25, L.muzzle - 1.0, 1.1, 0.3, L.chamberJoint + 0.15]) addTo(barrel, alongX(new THREE.Mesh(hoopGeom, hoopMat), x));
  const chamberHoop = new THREE.CylinderGeometry(L.chamberR + 0.1, L.chamberR + 0.1, 0.24, 24);
  for (const x of [L.breech + 0.25, L.breech + 0.95]) addTo(barrel, alongX(new THREE.Mesh(chamberHoop, hoopMat), x));
  // Lifting rings on top
  for (const x of [1.7, -0.1]) {
    const ring = addTo(barrel, new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 6, 12), hoopMat));
    ring.position.set(x, L.outerR + 0.3, 0);
  }

  // The oak trough under the flight, its iron straps, and the axle through its cheeks
  const troughX0 = L.chamberJoint - 0.4;
  const troughX1 = L.muzzle - 0.5;
  const troughLen = troughX1 - troughX0;
  const troughMid = (troughX0 + troughX1) / 2;
  const bedY = -L.outerR - 0.2;
  addTo(barrel, new THREE.Mesh(new THREE.BoxGeometry(troughLen, 0.42, L.outerR * 2 + 0.3), oakMat)).position.set(troughMid, bedY, 0);
  for (const side of [-1, 1]) {
    addTo(barrel, new THREE.Mesh(new THREE.BoxGeometry(troughLen, L.outerR + 0.3, 0.32), oakMat)).position.set(troughMid, bedY + (L.outerR + 0.3) / 2 - 0.2, side * (L.outerR + 0.16));
  }
  for (const x of [troughX0 + 0.5, troughX1 - 0.5]) {
    addTo(barrel, alongX(new THREE.Mesh(new THREE.CylinderGeometry(L.outerR + 0.14, L.outerR + 0.14, 0.18, 28, 1, true), hoopMat), x));
  }
  const axle = addTo(barrel, new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, (L.outerR + 0.95) * 2, 12), hoopMat));
  axle.rotation.x = Math.PI / 2;

  // The fuse from the touch-hole (it burns down to the hole before the shot)
  const fuseGeom = new THREE.CylinderGeometry(0.045, 0.05, 1, 6);
  fuseGeom.translate(0, 0.5, 0);
  const fuse = addTo(barrel, new THREE.Mesh(fuseGeom, fuseMat), false);
  fuse.position.copy(TOUCH_HOLE);
  fuse.quaternion.setFromUnitVectors(UP, FUSE_DIR);
  fuse.scale.set(1, FUSE_LEN, 1);
  const vent = addTo(barrel, new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.12, 10), hoopMat), false);
  vent.position.copy(TOUCH_HOLE);
  const ember = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTex, color: '#ffb760', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  ember.scale.setScalar(0.55);
  ember.visible = false;
  barrel.add(ember);

  // ---- The oak sledge: turns with the aim, stays level ----
  const sledge = new THREE.Group();
  mount.add(sledge);
  const baseUpdate = sledge.updateMatrixWorld.bind(sledge);
  const fwd = new THREE.Vector3();
  sledge.updateMatrixWorld = (force?: boolean): void => {
    // Undo the barrel's raise (its turn about the axle), keeping only the slew
    fwd.set(Math.cos(L.restElevation), Math.sin(L.restElevation), 0).applyQuaternion(mount.quaternion);
    const raise = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1)) - L.restElevation;
    sledge.quaternion.setFromAxisAngle(Z_AXIS, -raise);
    baseUpdate(force);
  };
  const groundY = -PIVOT.y;
  const postZ = L.outerR + 0.75;
  for (const side of [-1, 1]) {
    addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.5, 0.6), oakMat)).position.set(0.6, groundY + 0.25, side * postZ);
    // Upright post under the axle, with braces fore and aft
    const postH = -groundY + 0.15;
    addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(0.55, postH, 0.5), oakMat)).position.set(0, groundY + postH / 2, side * postZ);
    for (const dir of [-1, 1]) {
      const a = new THREE.Vector3(dir * 1.9, groundY + 0.45, side * postZ);
      const b = new THREE.Vector3(0, -0.9, side * postZ);
      const d = b.clone().sub(a);
      const brace = addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(0.3, d.length(), 0.32), oakMat));
      brace.position.copy(a).addScaledVector(d, 0.5);
      brace.quaternion.setFromUnitVectors(UP, d.normalize());
    }
    // Iron saddle the axle rests in
    addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.6), hoopMat)).position.set(0, 0.05 - 0.3, side * postZ);
  }
  for (const x of [-1.9, 3.2]) addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, postZ * 2 + 0.6), oakMat)).position.set(x, groundY + 0.21, 0);
  // Wedges under the front of the trough's travel (look only)
  addTo(sledge, new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 1.4), oakMat)).position.set(2.6, groundY + 0.65, 0);

  // ---- Effects ----
  // Muzzle flash: a hot glow and a tongue of fire out of the mouth (barrel frame)
  const flashGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTex, color: '#fff0c8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  flashGlow.position.set(L.muzzle + 0.8, 0, 0);
  flashGlow.visible = false;
  barrel.add(flashGlow);
  const tongueGeom = new THREE.ConeGeometry(1.5, 4.5, 16, 1, true);
  tongueGeom.translate(0, -2.25, 0);
  const tongueMat = new THREE.MeshBasicMaterial({ color: '#ffb14a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const tongue = new THREE.Mesh(tongueGeom, tongueMat);
  // The cone's tip is at its origin after the translate: turn it so its base sits at the mouth and the tip points out
  tongue.rotation.z = -Math.PI / 2;
  tongue.position.set(L.muzzle + 4.5, 0, 0);
  tongue.visible = false;
  barrel.add(tongue);

  // Fireball: a knot of fire bursting out of the mouth and rolling on (world frame)
  const fireballs = Array.from({ length: FIREBALLS }, () => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    sprite.visible = false;
    arena.add(sprite);
    return sprite;
  });
  const fireHot = new THREE.Color('#fff2c4');
  const fireMid = new THREE.Color('#ff8a1e');
  const fireCold = new THREE.Color('#8a1c06');

  // Shockwave: a ring racing out over the ground, and one bursting out round the mouth
  const shockGeom = new THREE.RingGeometry(0.87, 1, 48);
  const shockRing = (): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> => {
    const ring = new THREE.Mesh(
      shockGeom,
      new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
    );
    ring.visible = false;
    arena.add(ring);
    return ring;
  };
  const groundShock = shockRing();
  groundShock.rotation.x = -Math.PI / 2;
  const mouthShock = shockRing();

  // The blast lights the yard. Always in the scene (dark until it fires), so no shader recompiles
  const blastLight = new THREE.PointLight('#ffae55', 0, 60, 1.6);
  arena.add(blastLight);

  // Fuse sparks (barrel frame), drawn additively; a black spark is invisible
  const fuseSparkPos = new Float32Array(FUSE_SPARKS * 3);
  const fuseSparkCol = new Float32Array(FUSE_SPARKS * 3);
  const fuseSparkGeom = new THREE.BufferGeometry();
  fuseSparkGeom.setAttribute('position', new THREE.BufferAttribute(fuseSparkPos, 3));
  fuseSparkGeom.setAttribute('color', new THREE.BufferAttribute(fuseSparkCol, 3));
  const fuseSparks = new THREE.Points(
    fuseSparkGeom,
    new THREE.PointsMaterial({ map: glowTex, size: 0.22, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  fuseSparks.frustumCulled = false;
  fuseSparks.visible = false;
  barrel.add(fuseSparks);

  // Muzzle sparks and smoke (world frame, launched from where the muzzle was when it fired)
  const sparkPos = new Float32Array(MUZZLE_SPARKS * 3);
  const sparkCol = new Float32Array(MUZZLE_SPARKS * 3);
  const sparkGeom = new THREE.BufferGeometry();
  sparkGeom.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeom.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparks = new THREE.Points(
    sparkGeom,
    new THREE.PointsMaterial({ map: glowTex, size: 0.45, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  sparks.frustumCulled = false;
  sparks.visible = false;
  arena.add(sparks);

  const smokePos = new Float32Array(SMOKE_COUNT * 3);
  const smokeCol = new Float32Array(SMOKE_COUNT * 4);
  const smokeGeom = new THREE.BufferGeometry();
  smokeGeom.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeom.setAttribute('color', new THREE.BufferAttribute(smokeCol, 4));
  const smokeMat = new THREE.PointsMaterial({ map: puffTex, size: 1.5, vertexColors: true, transparent: true, depthWrite: false });
  const smoke = new THREE.Points(smokeGeom, smokeMat);
  smoke.frustumCulled = false;
  smoke.visible = false;
  smoke.renderOrder = 2;
  arena.add(smoke);

  // Fixed per-particle randomness (cosmetic only)
  const fx = seeded(77);
  const smokeSeed = Array.from({ length: SMOKE_COUNT }, (_, k) => ({
    // The first few puff out of the touch-hole, the last are ground dust; the rest billow out of the mouth
    vent: k < 6,
    dust: k >= SMOKE_COUNT - DUST_COUNT,
    ring: ((k - (SMOKE_COUNT - DUST_COUNT)) / DUST_COUNT) * Math.PI * 2 + fx() * 0.2,
    speed: 4 + fx() * 16,
    spread: new THREE.Vector3(fx() - 0.5, fx() - 0.3, fx() - 0.5).multiplyScalar(4.6),
    delay: fx() * 0.14,
    shade: 0.62 + fx() * 0.38,
  }));
  const sparkSeed = Array.from({ length: MUZZLE_SPARKS }, () => ({
    speed: 9 + fx() * 30,
    spread: new THREE.Vector3(fx() - 0.5, fx() - 0.5, fx() - 0.5).multiplyScalar(1.7),
    life: MUZZLE_SPARK_LIFE * (0.3 + fx() * 0.7),
  }));
  const fireSeed = Array.from({ length: FIREBALLS }, (_, k) => ({
    speed: k === 0 ? 0 : 3 + fx() * 11,
    spread: new THREE.Vector3(fx() - 0.5, fx() - 0.4, fx() - 0.5).multiplyScalar(k === 0 ? 0 : 3.6),
    size: k === 0 ? 8 : 2.6 + fx() * 3.4,
    life: FIREBALL_SEC * (0.55 + fx() * 0.45),
  }));
  const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shake = new THREE.Vector3();
  const fuseSeed = Array.from({ length: FUSE_SPARKS }, () => ({
    vel: new THREE.Vector3(fx() - 0.5, 0.6 + fx(), fx() - 0.5).multiplyScalar(2.6),
    life: FUSE_SPARK_LIFE * (0.5 + fx() * 0.5),
  }));

  /** When this roll's bombard fires (s), or null for a roll without a shot (a die flicked by hand). */
  let fireSec: number | null = null;
  /** The muzzle and the barrel's direction (world) as it fired, captured on the first frame after. */
  let fired = false;
  const muzzleWorld = new THREE.Vector3();
  const ventWorld = new THREE.Vector3();
  const shotDir = new THREE.Vector3();
  const smokeTint = new THREE.Color(LOOKS[initialTheme].smoke);
  const gravityLocal = new THREE.Vector3(-Math.sin(L.restElevation), -Math.cos(L.restElevation), 0).multiplyScalar(6);
  const tmp = new THREE.Vector3();
  const barrelQuat = new THREE.Quaternion();
  const restBarrelQuat = new THREE.Quaternion().setFromAxisAngle(Z_AXIS, L.restElevation);

  const hideEffects = (): void => {
    ember.visible = false;
    flashGlow.visible = false;
    tongue.visible = false;
    fuseSparks.visible = false;
    sparks.visible = false;
    smoke.visible = false;
    hideBlast();
    fuse.visible = true;
    fuse.scale.set(1, FUSE_LEN, 1);
    fired = false;
  };

  const hideBlast = (): void => {
    for (const f of fireballs) f.visible = false;
    groundShock.visible = false;
    mouthShock.visible = false;
    blastLight.intensity = 0;
    shake.set(0, 0, 0);
  };

  const onRollStart = (tracks: readonly SimulatedDieTrack[]): void => {
    let first = Infinity;
    for (const t of tracks) first = Math.min(first, t.entryDelaySec);
    // Every shot fires after the fuse has burnt: an earlier start is a die flicked by hand
    fireSec = Number.isFinite(first) && first >= FUSE_SEC - 1e-3 ? first : null;
    hideEffects();
  };

  const poseKinematics = (tSec: number): void => {
    if (fireSec === null || tSec <= 0) {
      hideEffects();
      return;
    }
    const lit = fireSec - FUSE_SEC;

    // The fuse: burns down to the touch-hole, fizzing sparks from its glowing end
    if (tSec < lit) {
      fuse.visible = true;
      fuse.scale.set(1, FUSE_LEN, 1);
      ember.visible = false;
      fuseSparks.visible = false;
    } else {
      const u = Math.min(1, (tSec - lit) / FUSE_SEC);
      const left = FUSE_LEN * (1 - u);
      fuse.visible = left > 0.02;
      fuse.scale.set(1, Math.max(0.001, left), 1);
      ember.visible = u < 1;
      ember.position.copy(TOUCH_HOLE).addScaledVector(FUSE_DIR, left);
      ember.scale.setScalar(0.45 + 0.15 * Math.sin(tSec * 60));
      let any = false;
      for (let k = 0; k < FUSE_SPARKS; k++) {
        const sd = fuseSeed[k]!;
        // Sparks are thrown off one after another while the fuse burns (and a few as it ends)
        const born = lit + (k / FUSE_SPARKS) * FUSE_SEC;
        const age = tSec - born;
        const o = k * 3;
        if (age < 0 || age > sd.life) {
          fuseSparkCol[o] = fuseSparkCol[o + 1] = fuseSparkCol[o + 2] = 0;
          continue;
        }
        any = true;
        const at = FUSE_LEN * (1 - Math.min(1, (born - lit) / FUSE_SEC));
        tmp.copy(TOUCH_HOLE).addScaledVector(FUSE_DIR, at).addScaledVector(sd.vel, age).addScaledVector(gravityLocal, 0.5 * age * age);
        fuseSparkPos[o] = tmp.x;
        fuseSparkPos[o + 1] = tmp.y;
        fuseSparkPos[o + 2] = tmp.z;
        const f = 1 - age / sd.life;
        fuseSparkCol[o] = f;
        fuseSparkCol[o + 1] = 0.75 * f;
        fuseSparkCol[o + 2] = 0.3 * f * f;
      }
      fuseSparks.visible = any;
      fuseSparkGeom.attributes.position!.needsUpdate = true;
      fuseSparkGeom.attributes.color!.needsUpdate = true;
    }

    if (tSec < fireSec) {
      flashGlow.visible = false;
      tongue.visible = false;
      sparks.visible = false;
      smoke.visible = false;
      hideBlast();
      return;
    }
    const a = tSec - fireSec;
    if (!fired) {
      fired = true;
      // Where the muzzle was as it fired (less the first instant of the recoil)
      barrelQuat.multiplyQuaternions(mount.quaternion, restBarrelQuat);
      shotDir.set(1, 0, 0).applyQuaternion(barrelQuat);
      muzzleWorld.set(L.muzzle + 0.3, 0, 0).applyQuaternion(barrelQuat).add(mount.position);
      ventWorld.copy(TOUCH_HOLE).applyQuaternion(barrelQuat).add(mount.position);
      const back = PIVOT.distanceTo(tmp.set(mount.position.x, PIVOT.y, mount.position.z));
      muzzleWorld.addScaledVector(tmp.set(shotDir.x, 0, shotDir.z).normalize(), back);
      ventWorld.addScaledVector(tmp, back);
    }

    // Flash
    const flashOn = a < FLASH_SEC;
    flashGlow.visible = flashOn;
    tongue.visible = flashOn;
    if (flashOn) {
      const f = 1 - a / FLASH_SEC;
      flashGlow.scale.setScalar(11 + 11 * (1 - f));
      flashGlow.material.opacity = f;
      tongue.scale.set(1.1 + 0.9 * (1 - f), 1 + 1.1 * (1 - f), 1.1 + 0.9 * (1 - f));
      tongueMat.opacity = f;
    }

    // Fireball: bursts out, swells and cools from white through orange to a dull red
    for (let k = 0; k < FIREBALLS; k++) {
      const sd = fireSeed[k]!;
      const sprite = fireballs[k]!;
      const u = a / sd.life;
      sprite.visible = u < 1;
      if (u >= 1) continue;
      const out = sd.speed * (1 - Math.exp(-5 * a)) / 5;
      const burst = 1 - Math.exp(-9 * a);
      sprite.position.copy(muzzleWorld).addScaledVector(shotDir, out).addScaledVector(sd.spread, burst * 0.6);
      sprite.position.y += 1.6 * a;
      sprite.scale.setScalar(sd.size * (0.4 + 0.8 * burst + 0.4 * u));
      if (u < 0.35) sprite.material.color.copy(fireHot).lerp(fireMid, u / 0.35);
      else sprite.material.color.copy(fireMid).lerp(fireCold, (u - 0.35) / 0.65);
      sprite.material.opacity = Math.pow(1 - u, 1.3);
    }

    // Shockwaves
    const shocking = a < SHOCK_SEC;
    groundShock.visible = shocking;
    mouthShock.visible = shocking && a < SHOCK_SEC * 0.6;
    if (shocking) {
      const u = a / SHOCK_SEC;
      const grow = 1 - Math.pow(1 - u, 3);
      groundShock.position.set(muzzleWorld.x, 0.05, muzzleWorld.z);
      groundShock.scale.setScalar(1 + 15 * grow);
      groundShock.material.opacity = 0.5 * (1 - u);
      mouthShock.position.copy(muzzleWorld);
      mouthShock.quaternion.setFromUnitVectors(Z_AXIS, shotDir);
      mouthShock.scale.setScalar(1.5 + 7 * grow);
      mouthShock.material.opacity = 0.35 * Math.max(0, 1 - u / 0.6);
    }

    blastLight.position.copy(muzzleWorld);
    blastLight.intensity = a < 0.8 ? 900 * Math.exp(-a / 0.16) * (1 - a / 0.8) : 0;

    // The ground kicks: a hard jolt that rings out fast (read by the camera)
    const jolt = calm || a > 1 ? 0 : SHAKE_AMP * Math.exp(-a / SHAKE_FADE_SEC) * (1 - a);
    shake.set(Math.sin(a * 83) * jolt, Math.sin(a * 67 + 1.6) * jolt, Math.sin(a * 59 + 0.7) * jolt * 0.5);

    // Sparks out of the mouth
    let anySpark = false;
    for (let k = 0; k < MUZZLE_SPARKS; k++) {
      const sd = sparkSeed[k]!;
      const o = k * 3;
      if (a > sd.life) {
        sparkCol[o] = sparkCol[o + 1] = sparkCol[o + 2] = 0;
        continue;
      }
      anySpark = true;
      tmp.copy(shotDir).add(sd.spread).normalize().multiplyScalar(sd.speed);
      const drag = (1 - Math.exp(-2.2 * a)) / 2.2;
      sparkPos[o] = muzzleWorld.x + tmp.x * drag;
      sparkPos[o + 1] = muzzleWorld.y + tmp.y * drag - 6 * a * a;
      sparkPos[o + 2] = muzzleWorld.z + tmp.z * drag;
      const f = 1 - a / sd.life;
      sparkCol[o] = f;
      sparkCol[o + 1] = 0.6 * f;
      sparkCol[o + 2] = 0.2 * f * f;
    }
    sparks.visible = anySpark;
    sparkGeom.attributes.position!.needsUpdate = true;
    sparkGeom.attributes.color!.needsUpdate = true;

    // Smoke: billows out of the mouth, slows, swells, rises and thins away
    if (a < SMOKE_LIFE) {
      smoke.visible = true;
      smokeMat.size = 2 + 4.6 * Math.sqrt(a / SMOKE_LIFE);
      for (let k = 0; k < SMOKE_COUNT; k++) {
        const sd = smokeSeed[k]!;
        const age = a - sd.delay;
        const o3 = k * 3;
        const o4 = k * 4;
        if (age <= 0) {
          smokeCol[o4 + 3] = 0;
          continue;
        }
        const puff = 1 - Math.exp(-1.8 * age);
        if (sd.dust) {
          const reach = (4 + sd.speed * 0.45) * (1 - Math.exp(-3 * age));
          smokePos[o3] = muzzleWorld.x + Math.cos(sd.ring) * reach;
          smokePos[o3 + 1] = 0.5 + 0.7 * age * sd.shade;
          smokePos[o3 + 2] = muzzleWorld.z + Math.sin(sd.ring) * reach;
        } else {
          const from = sd.vent ? ventWorld : muzzleWorld;
          const out = (sd.vent ? 0.4 : sd.speed) * (1 - Math.exp(-2.6 * age)) / 2.6;
          smokePos[o3] = from.x + shotDir.x * out + sd.spread.x * puff;
          smokePos[o3 + 1] = from.y + shotDir.y * out + sd.spread.y * puff + 0.55 * age;
          smokePos[o3 + 2] = from.z + shotDir.z * out + sd.spread.z * puff;
        }
        smokeCol[o4] = smokeTint.r * sd.shade;
        smokeCol[o4 + 1] = smokeTint.g * sd.shade;
        smokeCol[o4 + 2] = smokeTint.b * sd.shade;
        const life = age / (SMOKE_LIFE - sd.delay);
        smokeCol[o4 + 3] = (sd.dust ? 0.45 : 0.66) * Math.pow(Math.max(0, 1 - life), 1.4) * Math.min(1, age / 0.04);
      }
      smokeGeom.attributes.position!.needsUpdate = true;
      smokeGeom.attributes.color!.needsUpdate = true;
    } else {
      smoke.visible = false;
    }
  };

  return simpleStageVisuals(arena, { group: mount, restPos: PIVOT.clone() }, {
    textures: [earthTex, grassTex, cobbleTex, oakTex, puffTex, glowTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      const look = LOOKS[light ? 'light' : 'dark'];
      earthMat.color.set(look.earth);
      grassMat.color.set(look.grass);
      cobbleMat.color.set(look.stone);
      oakMat.color.set(look.oak);
      stakeMat.color.set(look.stake);
      smokeTint.set(look.smoke);
    },
    poseKinematics,
    onRollStart,
    cameraShake: () => shake,
  });
}
