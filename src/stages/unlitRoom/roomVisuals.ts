import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, seeded, simpleStageVisuals } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import {
  BOARD_HALF_THICK,
  ROOM_BOARDS,
  ROOM_CZ,
  ROOM_HALF_Z,
  ROOM_LAYOUT as L,
  boardPoseInto,
  gravityDirInto,
  roomLightAt,
} from './layout';

const CHALK = 'rgba(214, 228, 255, 0.92)';

/** The floor: slate with a chalk tumbling-blocks pattern (cubes that flip as you look at them). */
function floorTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 906, (ctx, rnd, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    const s = 64; // cube edge in px
    const dx = s * Math.sqrt(3);
    ctx.lineWidth = 2;
    for (let row = -1; row * s * 1.5 < h + s; row++) {
      for (let col = -1; col * dx < w + dx; col++) {
        const cx = col * dx + (row % 2 ? dx / 2 : 0);
        const cy = row * s * 1.5;
        const top = [cx, cy - s] as const;
        const r = [cx + dx / 2, cy - s / 2] as const;
        const br = [cx + dx / 2, cy + s / 2] as const;
        const bot = [cx, cy + s] as const;
        const bl = [cx - dx / 2, cy + s / 2] as const;
        const l = [cx - dx / 2, cy - s / 2] as const;
        // The cube's top face is faintly filled, so the pattern reads as blocks
        ctx.fillStyle = `rgba(214, 228, 255, ${0.05 + rnd() * 0.05})`;
        ctx.beginPath();
        ctx.moveTo(...top);
        ctx.lineTo(...r);
        ctx.lineTo(cx, cy);
        ctx.lineTo(...l);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(214, 228, 255, ${0.35 + rnd() * 0.3})`;
        ctx.beginPath();
        ctx.moveTo(...top);
        ctx.lineTo(...r);
        ctx.lineTo(...br);
        ctx.lineTo(...bot);
        ctx.lineTo(...bl);
        ctx.lineTo(...l);
        ctx.closePath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(...l);
        ctx.moveTo(cx, cy);
        ctx.lineTo(...r);
        ctx.moveTo(cx, cy);
        ctx.lineTo(...bot);
        ctx.stroke();
      }
    }
  });
}

/** A flight of chalk stairs from (x, y), `n` steps of size `s`, climbing towards `angle`. */
function stairs(ctx: CanvasRenderingContext2D, x: number, y: number, n: number, s: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let k = 0; k < n; k++) {
    ctx.lineTo(k * s, -(k + 1) * s);
    ctx.lineTo((k + 1) * s, -(k + 1) * s);
  }
  ctx.lineTo((n + 0.6) * s, 0);
  ctx.closePath();
  ctx.stroke();
  // A rail along it
  ctx.beginPath();
  ctx.moveTo(-0.2 * s, -1.6 * s);
  ctx.lineTo((n - 0.2) * s, -(n + 1.6) * s);
  ctx.stroke();
  ctx.restore();
}

/** An arched doorway outline. */
function door(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, angle = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h + w / 2);
  ctx.arc(0, -h + w / 2, w / 2, Math.PI, 0);
  ctx.lineTo(w / 2, 0);
  ctx.stroke();
  ctx.restore();
}

/** A wall's chalk mural: stairs and doors at every angle, as if each wall were someone's floor. */
function wallTexture(seed: number): THREE.CanvasTexture {
  return canvasTexture(1024, 768, (ctx, rnd, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 3;
    const r = seeded(seed);
    const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    for (let k = 0; k < 7; k++) {
      stairs(ctx, 90 + r() * (w - 260), 160 + r() * (h - 220), 4 + Math.floor(r() * 4), 22 + r() * 16, angles[k % 4]! + (r() - 0.5) * 0.2);
    }
    for (let k = 0; k < 4; k++) door(ctx, 80 + r() * (w - 160), 120 + r() * (h - 140), 60 + r() * 30, 110 + r() * 40, angles[(k + seed) % 4]!);
    // Arrows that disagree about which way is down
    ctx.lineWidth = 4;
    for (let k = 0; k < 5; k++) {
      const x = 80 + r() * (w - 160);
      const y = 80 + r() * (h - 160);
      const a = r() * Math.PI * 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -40);
      ctx.lineTo(0, 40);
      ctx.moveTo(-16, 22);
      ctx.lineTo(0, 40);
      ctx.lineTo(16, 22);
      ctx.stroke();
      ctx.restore();
    }
    // Chalk dust
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(214, 228, 255, ${rnd() * 0.12})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
  });
}

/** A board's faces: chalk stairs running along it. */
function boardTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 192, (ctx, _rnd, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 3;
    stairs(ctx, 24, h - 22, 9, 17, 0);
    ctx.strokeRect(6, 6, w - 12, h - 12);
  });
}

/**
 * Builds Tamsus Kambarys: the dark room with its chalk-drawn walls and floor, glass roof and front,
 * the turning boards, a plumb bob that always hangs the way gravity pulls, and a cold moonlight
 * that fades while gravity wanders and comes back as the dice settle.
 */
export function roomVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const floorTex = floorTexture();
  const wallTexA = wallTexture(3);
  const wallTexB = wallTexture(7);
  const wallTexC = wallTexture(11);
  const boardTex = boardTexture();

  const chalkGlow = (tex: THREE.Texture, base: string) =>
    new THREE.MeshStandardMaterial({ color: base, roughness: 0.92, emissive: '#bcd2ff', emissiveMap: tex, emissiveIntensity: 0.55 });
  const floorMat = chalkGlow(floorTex, '#202330');
  const wallMats = [chalkGlow(wallTexA, '#1a1c26'), chalkGlow(wallTexB, '#1a1c26'), chalkGlow(wallTexC, '#1a1c26')];
  const boardMat = chalkGlow(boardTex, '#241c18');
  const shellMat = new THREE.MeshStandardMaterial({ color: '#0e0f14', roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#8fa8d0', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#0b0d12', emissive: '#9fc0ff', emissiveIntensity: 0.9, roughness: 0.6 });
  const lineMat = new THREE.LineBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.85 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#2b2b30', roughness: 0.55, metalness: 0.8 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a052', roughness: 0.3, metalness: 0.9, emissive: '#3a2a08', emissiveIntensity: 0.6 });
  const chalkMats = [floorMat, ...wallMats, boardMat];

  const arena = new THREE.Group();
  const W = L.halfX * 2;
  const D = ROOM_HALF_Z * 2;
  const H = L.ceilingY;
  const t = 0.3;

  // The shell: a plinth, the floor, three walls with their murals on the inside
  addMesh(arena, new THREE.BoxGeometry(W + 2 * t + 0.6, 0.5, D + 2 * t + 0.6), shellMat, 0, -0.25, ROOM_CZ);
  const floor = addMesh(arena, new THREE.PlaneGeometry(W, D), floorMat, 0, 0.003, ROOM_CZ, { cast: false });
  floor.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(t, H, D + 2 * t), shellMat, s * (L.halfX + t / 2), H / 2, ROOM_CZ);
    const mural = addMesh(arena, new THREE.PlaneGeometry(D, H), wallMats[s < 0 ? 0 : 1]!, s * (L.halfX - 0.003), H / 2, ROOM_CZ, { cast: false });
    mural.rotation.y = -s * (Math.PI / 2);
  }
  addMesh(arena, new THREE.BoxGeometry(W + 2 * t, H, t), shellMat, 0, H / 2, L.backZ - t / 2);
  addMesh(arena, new THREE.PlaneGeometry(W, H), wallMats[2]!, 0, H / 2, L.backZ + 0.003, { cast: false });

  // The glass roof (with the hatch) and the glass front, edged with faint light
  const roof = addMesh(arena, new THREE.PlaneGeometry(W, D), glassMat, 0, H, ROOM_CZ, { cast: false });
  roof.rotation.x = -Math.PI / 2;
  addMesh(arena, new THREE.PlaneGeometry(W, H), glassMat, 0, H / 2, L.frontZ, { cast: false });
  const edge = (len: number, x: number, y: number, z: number, rot: THREE.Euler) =>
    addMesh(arena, new THREE.BoxGeometry(0.08, len, 0.08), edgeMat, x, y, z, { rot, cast: false });
  for (const s of [-1, 1]) {
    edge(H, s * L.halfX, H / 2, L.frontZ, new THREE.Euler());
    edge(D, s * L.halfX, H, ROOM_CZ, new THREE.Euler(Math.PI / 2, 0, 0));
  }
  edge(W, 0, H, L.frontZ, new THREE.Euler(0, 0, Math.PI / 2));
  edge(W, 0, H, L.backZ, new THREE.Euler(0, 0, Math.PI / 2));
  edge(W, 0, 0.04, L.frontZ, new THREE.Euler(0, 0, Math.PI / 2));
  // The hatch: a brass frame in the roof over where the dice drop in
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(4.2, 0.1, 0.12), brassMat, 0, H + 0.05, L.hatchZ + s * 1.0, { cast: false });
    addMesh(arena, new THREE.BoxGeometry(0.12, 0.1, 2.1), brassMat, s * 2.1, H + 0.05, L.hatchZ, { cast: false });
  }

  // The turning boards, each with a glowing outline
  const boards = ROOM_BOARDS.map((b) => {
    const along = b.axis === 'x';
    const geom = new THREE.BoxGeometry(along ? b.halfLen * 2 : BOARD_HALF_THICK * 2, b.halfWidth * 2, along ? BOARD_HALF_THICK * 2 : b.halfLen * 2);
    const mesh = new THREE.Mesh(geom, boardMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom), lineMat));
    arena.add(mesh);
    return { b, mesh };
  });

  // The plumb bob in the front corner: its cord always runs the way gravity pulls just now
  const plumbAnchor = new THREE.Vector3(-L.halfX + 1.2, H - 1.9, L.frontZ - 1.0);
  addMesh(arena, new THREE.SphereGeometry(0.1, 10, 8), brassMat, plumbAnchor.x, plumbAnchor.y, plumbAnchor.z, { cast: false });
  const plumb = new THREE.Group();
  plumb.position.copy(plumbAnchor);
  addMesh(plumb, new THREE.CylinderGeometry(0.015, 0.015, 1.1, 5), edgeMat, 0, -0.55, 0, { cast: false });
  addMesh(plumb, new THREE.ConeGeometry(0.16, 0.42, 10), brassMat, 0, -1.25, 0, { rot: new THREE.Euler(Math.PI, 0, 0), cast: false });
  arena.add(plumb);

  // The roof tray where the dice wait
  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3(0, L.trayY, L.trayZ);
  stagingGroup.position.copy(stagingRest);
  const tw = L.trayCols * L.trayStep + 0.5;
  const td = L.trayRows * L.trayStep + 0.5;
  const tcz = 1.7 - ((L.trayRows - 1) * L.trayStep) / 2;
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.12, td), ironMat, 0, -0.06, tcz);
  for (const s of [-1, 1]) {
    addMesh(stagingGroup, new THREE.BoxGeometry(0.1, 0.3, td), ironMat, s * (tw / 2 - 0.05), 0.15, tcz);
    addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.3, 0.1), ironMat, 0, 0.15, tcz + s * (td / 2 - 0.05));
  }

  // Moonlight through the glass roof, and a cold glow low in the room
  const moon = new THREE.SpotLight('#c8d8ff', 260, 40, 0.62, 0.7, 1.3);
  moon.position.set(2.5, 22, 8);
  moon.target.position.set(0, 0, ROOM_CZ);
  moon.castShadow = false;
  arena.add(moon, moon.target);
  const glow = new THREE.PointLight('#7c9cff', 10, 16, 1.4);
  glow.position.set(0, 5, ROOM_CZ);
  arena.add(glow);

  // Dust hanging in the dark (visuals mode)
  const rnd = seeded(42);
  const dustPts: number[] = [];
  for (let i = 0; i < 260; i++) dustPts.push((rnd() - 0.5) * W, rnd() * H, L.backZ + rnd() * D);
  const dustGeom = new THREE.BufferGeometry();
  dustGeom.setAttribute('position', new THREE.Float32BufferAttribute(dustPts, 3));
  const dust = new THREE.Points(dustGeom, new THREE.PointsMaterial({ color: '#cfe0ff', size: 0.05, transparent: true, opacity: 0.55, depthWrite: false }));
  dust.onBeforeRender = () => {
    dust.rotation.y = Math.sin(performance.now() / 9000) * 0.05;
  };
  arena.add(dust);

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const g = new THREE.Vector3();
  const DOWN = new THREE.Vector3(0, -1, 0);
  let light = 1;
  let visualsOn = initialMode === 'visuals';
  const applyLight = () => {
    moon.intensity = 260 * light;
    glow.intensity = (visualsOn ? 10 : 6) * (0.4 + 0.6 * light);
    // The chalk glows brighter as the room goes dark
    const k = 0.55 + 0.9 * (1 - light);
    for (const m of chalkMats) m.emissiveIntensity = k;
  };

  const poseAll = (t: number) => {
    for (const { b, mesh } of boards) {
      boardPoseInto(b, t, pos, quat);
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
    }
    gravityDirInto(t, g);
    plumb.quaternion.setFromUnitVectors(DOWN, g);
    light = roomLightAt(t);
    applyLight();
  };
  poseAll(0);

  return simpleStageVisuals(arena, { group: stagingGroup, restPos: stagingRest }, {
    textures: [floorTex, wallTexA, wallTexB, wallTexC, boardTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (lightTheme) => {
      floorMat.color.set(lightTheme ? '#3a3d4c' : '#202330');
    },
    onMode: (visuals) => {
      visualsOn = visuals;
      dust.visible = visuals;
      applyLight();
    },
    poseKinematics(t) {
      poseAll(t);
    },
  });
}
