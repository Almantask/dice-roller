import * as THREE from 'three';
import {
  createBogOakPlankTextures,
  createElkLeatherTextures,
  createSamogitianMatTextures,
} from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import {
  BOARD_QUAT,
  PINBALL_LAYOUT as L,
  PLAYFIELD_CENTER_X,
  PLAYFIELD_HALF_W,
  PLUNGER_REST_POS,
  SLOPE_DOWN,
  TRAY_CENTER_Z,
  TRAY_HALF_D,
  boardToWorldInto,
  worldToBoardSH,
} from './layout';
import { HIT_SHELL, type PinballElementKind, elementContactAt } from './elements';

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

interface Palette {
  cabinetOak: string;
  trimOak: string;
  apronAsh: string;
  floor: string;
  brass: string;
  amberCap: string;
  amberEmissive: string;
  playfieldBase: string;
  playfieldPlankAlt: string;
  playfieldInlay: string;
  playfieldAccent: string;
  pipOff: string;
}

const PALETTES: Record<ThemeMode, Palette> = {
  dark: {
    cabinetOak: '#5a3d27',
    trimOak: '#2c1c12',
    apronAsh: '#8c6644',
    floor: '#120e0b',
    brass: '#d8a24a',
    amberCap: '#f5a524',
    amberEmissive: '#d96b08',
    playfieldBase: '#332217',
    playfieldPlankAlt: '#291b12',
    playfieldInlay: '#dfab53',
    playfieldAccent: '#a83428',
    pipOff: '#362314',
  },
  light: {
    cabinetOak: '#b48a5e',
    trimOak: '#6b4a30',
    apronAsh: '#d6b692',
    floor: '#c9bc9f',
    brass: '#cfa044',
    amberCap: '#f29f1d',
    amberEmissive: '#c85e06',
    playfieldBase: '#9d764e',
    playfieldPlankAlt: '#8c6640',
    playfieldInlay: '#f7d88b',
    playfieldAccent: '#9e2b20',
    pipOff: '#5c4128',
  },
};

/** Draws a 6-petalled Baltic sun-rosette (saulutė) onto a 2D canvas. */
function drawSunRosette(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  stroke: string,
  lineWidth: number
): void {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  const pr = r * 0.86;
  ctx.beginPath();
  ctx.arc(cx, cy, pr, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * pr, cy + Math.sin(a) * pr, pr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Generates the painted bog-oak pinball playfield deck artwork: wood planks, golden launch
 * chevrons up the shooter lane, upper rollover gate lanes, sun-rosette halos around all five
 * amber bumpers, a diamond splitter crest, and twin lower drain chevrons (no flippers).
 */
function createPlayfieldTexture(theme: ThemeMode, mode: GraphicsMode): THREE.CanvasTexture {
  const pal = PALETTES[theme];
  const scale = mode === 'performance' ? 0.5 : 1;
  const w = Math.round(768 * scale);
  const h = Math.round(1024 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const deckMinX = L.leftWallX;
  const deckMaxX = L.laneRightX;
  const deckMinS = 0;
  const deckMaxS = L.archStartS + L.archRadius + 0.5;
  const toU = (x: number): number => ((x - deckMinX) / (deckMaxX - deckMinX)) * w;
  const toV = (s: number): number => (1 - (s - deckMinS) / (deckMaxS - deckMinS)) * h;
  const pxPerU = w / (deckMaxX - deckMinX);

  // 1. Alternating wood planks running along the length of the playfield
  const planks = 9;
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.playfieldBase : pal.playfieldPlankAlt;
    ctx.fillRect(i * pw, 0, pw + 1, h);
    ctx.strokeStyle = 'rgba(10, 6, 3, 0.35)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(i * pw, 0);
    ctx.lineTo(i * pw, h);
    ctx.stroke();
  }

  // Subtle wood grain streaks
  ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 220, 165, 0.04)' : 'rgba(60, 35, 15, 0.07)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  for (let k = 0; k < 44; k++) {
    const gx = ((k * 97) % 100) * 0.01 * w;
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.bezierCurveTo(gx + 10 * scale, h * 0.33, gx - 10 * scale, h * 0.66, gx + 4 * scale, h);
    ctx.stroke();
  }

  // 2. Shooter lane recessed track shading + upward brass launch chevrons
  const laneU0 = toU(L.laneLeftX);
  const laneU1 = toU(L.laneRightX);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fillRect(laneU0, toV(L.archStartS + 1.8), laneU1 - laneU0, toV(0) - toV(L.archStartS + 1.8));
  ctx.strokeStyle = pal.playfieldInlay;
  ctx.lineWidth = Math.max(1.5, 3.2 * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const laneMidU = toU(L.laneCenterX);
  const chevHalfW = 0.42 * pxPerU;
  for (let s = 1.8; s <= 11.4; s += 1.6) {
    const cv = toV(s);
    ctx.beginPath();
    ctx.moveTo(laneMidU - chevHalfW, cv + 0.34 * pxPerU);
    ctx.lineTo(laneMidU, cv - 0.18 * pxPerU);
    ctx.lineTo(laneMidU + chevHalfW, cv + 0.34 * pxPerU);
    ctx.stroke();
  }

  // 3. Curved golden inlay arc along the semicircular top arch
  ctx.save();
  ctx.strokeStyle = pal.playfieldInlay;
  ctx.lineWidth = Math.max(1.5, 3.5 * scale);
  ctx.beginPath();
  ctx.arc(toU(0), toV(L.archStartS), (L.archRadius - 0.45) * pxPerU, Math.PI, 0, false);
  ctx.stroke();
  ctx.strokeStyle = pal.playfieldAccent;
  ctx.lineWidth = Math.max(1, 2.2 * scale);
  ctx.beginPath();
  ctx.arc(toU(0), toV(L.archStartS), (L.archRadius - 0.8) * pxPerU, Math.PI, 0, false);
  ctx.stroke();
  ctx.restore();

  // 4. Center playfield Samogitian Sun-Rosette medallion (nested inside the 3 upper crown bumpers)
  const midU = toU(PLAYFIELD_CENTER_X);
  const medV = toV(10.6);
  ctx.fillStyle = 'rgba(168, 52, 40, 0.22)';
  ctx.beginPath();
  ctx.arc(midU, medV, 2.75 * pxPerU, 0, Math.PI * 2);
  ctx.fill();
  drawSunRosette(ctx, midU, medV, 2.75 * pxPerU, pal.playfieldInlay, Math.max(1.5, 2.6 * scale));

  // 4b. Upper rollover lane chevrons (guiding dice down through the 3 top gates)
  ctx.strokeStyle = pal.playfieldInlay;
  ctx.lineWidth = Math.max(1.2, 2.4 * scale);
  for (const laneX of [-4.0, -1.1, 1.8]) {
    const lu = toU(laneX);
    const lv = toV(15.4);
    ctx.beginPath();
    ctx.moveTo(lu - 0.34 * pxPerU, lv - 0.16 * pxPerU);
    ctx.lineTo(lu, lv + 0.2 * pxPerU);
    ctx.lineTo(lu + 0.34 * pxPerU, lv - 0.16 * pxPerU);
    ctx.stroke();
  }

  // 5. Bumper halos underneath all five amber pop bumpers
  for (const b of L.bumpers) {
    const bu = toU(b.x);
    const bv = toV(b.s);
    ctx.fillStyle = 'rgba(223, 171, 83, 0.14)';
    ctx.beginPath();
    ctx.arc(bu, bv, (b.radius + 0.48) * pxPerU, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.playfieldInlay;
    ctx.lineWidth = Math.max(1.2, 2.4 * scale);
    ctx.beginPath();
    ctx.arc(bu, bv, (b.radius + 0.36) * pxPerU, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5b. Crimson & gold diamond halo beneath each central splitter island
  for (const d of L.diamonds) {
    const padW = d.halfW + 0.42;
    const padS = d.halfS + 0.46;
    ctx.fillStyle = 'rgba(168, 52, 40, 0.24)';
    ctx.strokeStyle = pal.playfieldInlay;
    ctx.lineWidth = Math.max(1.2, 2.4 * scale);
    ctx.beginPath();
    ctx.moveTo(toU(d.x), toV(d.s + padS));
    ctx.lineTo(toU(d.x + padW), toV(d.s));
    ctx.lineTo(toU(d.x), toV(d.s - padS));
    ctx.lineTo(toU(d.x - padW), toV(d.s));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 6. Pin ring accents
  ctx.strokeStyle = pal.playfieldInlay;
  ctx.lineWidth = Math.max(1, 2.0 * scale);
  for (const p of L.pins) {
    ctx.beginPath();
    ctx.arc(toU(p.x), toV(p.s), (p.radius + 0.28) * pxPerU, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 7. Twin downward drain chevrons guiding dice cleanly off the lower body into the flat tray
  ctx.strokeStyle = pal.playfieldInlay;
  ctx.lineWidth = Math.max(1.3, 2.6 * scale);
  for (const laneX of [-2.4, 0.2]) {
    const lu = toU(laneX);
    for (const s of [1.8, 0.95]) {
      const cv = toV(s);
      ctx.beginPath();
      ctx.moveTo(lu - 0.46 * pxPerU, cv - 0.16 * pxPerU);
      ctx.lineTo(lu, cv + 0.22 * pxPerU);
      ctx.lineTo(lu + 0.46 * pxPerU, cv - 0.16 * pxPerU);
      ctx.stroke();
    }
  }

  // 8. Decorative inner border line along playfield edges
  ctx.strokeStyle = 'rgba(223, 171, 83, 0.45)';
  ctx.lineWidth = Math.max(1, 2.2 * scale);
  ctx.strokeRect(
    toU(L.leftWallX + 0.35),
    toV(L.archStartS),
    toU(L.playfieldRightX - 0.35) - toU(L.leftWallX + 0.35),
    toV(0.35) - toV(L.archStartS)
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = mode === 'performance' ? 1 : 4;
  return tex;
}

/** Builds a helical coil spring geometry running from local z = 0 to local z = -length (uphill along +s). */
function createHelicalSpringGeometry(length: number, radius: number, wireRadius: number, turns: number): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const samples = turns * 12;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const ang = u * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(ang) * radius, Math.sin(ang) * radius, -u * length));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, samples, wireRadius, 6, false);
}

/**
 * Builds the Pinbolas (Samogitian Flipperless Pinball / Bagatelle Machine): a carved bog-oak &
 * hammered-brass tilted cabinet with a glowing Sun-Rosette backbox, semicircular arch, upper
 * rollover lane fins, five amber-capped pop bumpers, four side-wall chevron deflector wedges, a
 * central diamond splitter island, lower brass deflector pins, a spring-loaded brass plunger with
 * live compressing coil & inlaid power-gauge gems, a right-flank multiball feeder rack, and a flat
 * elk-leather landing tray at the front.
 */
export function createPinballVisuals(
  initialTheme: ThemeMode = 'dark',
  initialMode: GraphicsMode = 'visuals'
): StageVisuals {
  let currentTheme: ThemeMode = initialTheme;
  let currentMode: GraphicsMode = initialMode;
  const pal = (): Palette => PALETTES[currentTheme];

  const cabinetMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.04 });
  const trimOakMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.03 });
  const apronMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.04 });
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0.01 });
  const brassMat = new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#2d3138'), roughness: 0.42, metalness: 0.85 });
  const leatherMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.02 });
  const trayMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 });
  const amberCapMat = new THREE.MeshStandardMaterial({
    roughness: 0.16,
    metalness: 0.08,
    emissiveIntensity: 0.7,
  });
  const playfieldMat = new THREE.MeshStandardMaterial({ roughness: 0.44, metalness: 0.04 });

  // Five power-gauge gem materials inlaid beside the plunger (illuminated dynamically as power rises)
  const pipMats: THREE.MeshStandardMaterial[] = Array.from(
    { length: 5 },
    () =>
      new THREE.MeshStandardMaterial({
        roughness: 0.2,
        metalness: 0.1,
        emissive: new THREE.Color('#ff8c1a'),
        emissiveIntensity: 0.05,
      })
  );

  let playfieldTex: THREE.CanvasTexture | null = null;
  const detailShadowCasters: THREE.Mesh[] = [];
  const accentLights: THREE.PointLight[] = [];

  /** Per-element flash targets driven by recorded impact events during roll playback. */
  interface FlashTarget {
    mat: THREE.MeshStandardMaterial;
    style: 'amber' | 'brass';
    baseIntensity: number;
    boost: number;
    flashColor: THREE.Color;
    popMesh?: THREE.Mesh;
    baseScale?: THREE.Vector3;
  }
  const flashTargetsByKey = new Map<string, FlashTarget>();
  const allFlashTargets: FlashTarget[] = [];
  const registerFlash = (
    kind: PinballElementKind,
    x: number,
    s: number,
    style: 'amber' | 'brass',
    popMesh?: THREE.Mesh
  ): THREE.MeshStandardMaterial => {
    const contact = elementContactAt(x, s, 2.0, kind);
    const key = contact ? `${kind}:${contact.part.index}` : `${kind}:${allFlashTargets.length}`;
    const existing = flashTargetsByKey.get(key);
    if (existing) return existing.mat;
    const mat =
      style === 'amber'
        ? amberCapMat.clone()
        : new THREE.MeshStandardMaterial({
            roughness: 0.26,
            metalness: 0.9,
            emissive: new THREE.Color('#ffaa28'),
            emissiveIntensity: 0,
          });
    const target: FlashTarget = {
      mat,
      style,
      baseIntensity: style === 'amber' ? 0.7 : 0,
      boost: kind === 'bumper' ? 3.8 : kind === 'target' ? 4.0 : kind === 'kicker' ? 2.8 : 2.6,
      flashColor: new THREE.Color(kind === 'kicker' ? '#ffbe44' : '#ffe27a'),
      popMesh,
      baseScale: popMesh ? popMesh.scale.clone() : undefined,
    };
    flashTargetsByKey.set(key, target);
    allFlashTargets.push(target);
    return mat;
  };
  interface ScheduledFlash {
    time: number;
    target: FlashTarget;
    strength: number;
  }
  let scheduledFlashes: ScheduledFlash[] = [];
  const FLASH_DUR_SEC = 0.24;

  const arenaGroup = new THREE.Group();
  const add = <T extends THREE.Mesh>(
    parent: THREE.Object3D,
    mesh: T,
    opts: { cast?: boolean; receive?: boolean; detail?: boolean } = {}
  ): T => {
    mesh.castShadow = opts.cast ?? true;
    mesh.receiveShadow = opts.receive ?? true;
    if (opts.detail) detailShadowCasters.push(mesh);
    parent.add(mesh);
    return mesh;
  };

  const tmpPos = new THREE.Vector3();
  const tmpLocalQ = new THREE.Quaternion();
  const placeOnBoard = (
    parent: THREE.Object3D,
    mesh: THREE.Mesh,
    x: number,
    s: number,
    h: number,
    yawRad = 0,
    opts: { cast?: boolean; receive?: boolean; detail?: boolean } = {}
  ): THREE.Mesh => {
    boardToWorldInto(x, s, h, tmpPos);
    mesh.position.copy(tmpPos);
    if (yawRad !== 0) {
      tmpLocalQ.setFromAxisAngle(Y_AXIS, yawRad);
      mesh.quaternion.multiplyQuaternions(BOARD_QUAT, tmpLocalQ);
    } else {
      mesh.quaternion.copy(BOARD_QUAT);
    }
    return add(parent, mesh, opts);
  };

  // ---- 0. Tavern floor plane (cabinet stands on sturdy legs 1.2 units above the floor) ----
  const floorY = -1.2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, floorY, 0);
  floor.receiveShadow = true;
  arenaGroup.add(floor);

  // ---- 1. Inclined playfield deck & under-cabinet pedestal ----
  const archTopS = L.archStartS + L.archRadius + 0.5; // 19.8
  const deckW = L.laneRightX - L.leftWallX; // 13.6
  const deckSurface = new THREE.Mesh(new THREE.PlaneGeometry(deckW, archTopS), playfieldMat);
  // PlaneGeometry lies in XY (+Z normal); rotate -90° around X so it lies in XZ (+Y normal), then apply BOARD_QUAT
  const deckQ = BOARD_QUAT.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2));
  boardToWorldInto(0, archTopS * 0.5, 0.004, tmpPos);
  deckSurface.position.copy(tmpPos);
  deckSurface.quaternion.copy(deckQ);
  deckSurface.receiveShadow = true;
  arenaGroup.add(deckSurface);

  // Solid sloped cabinet box beneath the inclined playfield (stays strictly under h = 0!)
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(deckW + L.outerWallT * 2, 1.15, archTopS), trimOakMat),
    0,
    archTopS * 0.5,
    -0.58,
    0,
    { cast: false }
  );

  // Shooter lane extension floor from s = laneMinS .. 0
  const extLen = -L.laneMinS;
  const laneW = L.laneRightX - L.laneLeftX;
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(laneW + L.outerWallT * 2, 0.85, extLen), trimOakMat),
    L.laneCenterX,
    L.laneMinS + extLen * 0.5,
    -0.43,
    0,
    { cast: false }
  );

  const wh = L.wallVisualH;
  const wt = L.outerWallT;

  // Cabinet base beneath the flat landing tray & sturdy carved oak legs down to the tavern floor
  const backWorldZ = L.boardOriginZ - (archTopS + 0.2) * L.cosSlope;
  const backWorldY = L.boardOriginY + (archTopS + 0.2) * L.sinSlope;
  const trayBaseThick = 0.55;
  const traySlab = add(
    arenaGroup,
    new THREE.Mesh(
      new THREE.BoxGeometry(PLAYFIELD_HALF_W * 2 + wt * 2, trayBaseThick, L.trayZFront - L.boardOriginZ + wt),
      trimOakMat
    ),
    { cast: false }
  );
  traySlab.position.set(PLAYFIELD_CENTER_X, -trayBaseThick * 0.5, (L.boardOriginZ + L.trayZFront) * 0.5);

  // Vertical back cabinet panel between the two tall rear legs
  const backPanelH = backWorldY - floorY - 0.6;
  const backPanel = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(deckW + wt * 2, backPanelH, 0.45), trimOakMat),
    { cast: false }
  );
  backPanel.position.set(0, floorY + 0.6 + backPanelH * 0.5, backWorldZ + 0.35);

  // Four sturdy carved oak legs (two tall back legs, two front legs) reaching down to floorY
  const legCorners: [number, number, number][] = [
    [L.leftWallX - 0.15, backWorldZ + 0.4, backWorldY],
    [L.laneRightX + 0.15, backWorldZ + 0.4, backWorldY],
    [L.leftWallX - 0.15, L.trayZFront - 0.35, 0],
    [L.dividerCenterX, L.trayZFront - 0.35, 0],
  ];
  for (const [lx, lz, topY] of legCorners) {
    const legH = topY - floorY;
    const leg = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.68, legH, 0.68), trimOakMat), {
      cast: false,
    });
    leg.position.set(lx, floorY + legH * 0.5, lz);
    const foot = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.84), ironMat), {
      cast: false,
      detail: true,
    });
    foot.position.set(lx, floorY + 0.12, lz);
  }

  // ---- 2. Cabinet walls, brass side glass-rails, top arch, divider & shooter spout ----

  // Left outer cabinet wall (s = 0 .. archStartS) + gleaming brass top rail
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt, wh, L.archStartS), cabinetMat),
    L.leftWallX - wt * 0.5,
    L.archStartS * 0.5,
    wh * 0.5
  );
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt + 0.08, 0.14, L.archStartS + 0.1), brassMat),
    L.leftWallX - wt * 0.5,
    L.archStartS * 0.5,
    wh + 0.07,
    0,
    { detail: true }
  );

  // Right outer cabinet wall (s = laneMinS .. archStartS) + brass top rail
  const rightLen = L.archStartS - L.laneMinS;
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt, wh, rightLen), cabinetMat),
    L.laneRightX + wt * 0.5,
    L.laneMinS + rightLen * 0.5,
    wh * 0.5
  );
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt + 0.08, 0.14, rightLen + 0.1), brassMat),
    L.laneRightX + wt * 0.5,
    L.laneMinS + rightLen * 0.5,
    wh + 0.07,
    0,
    { detail: true }
  );

  // Divider wall between playfield and shooter lane (s = laneMinS .. archStartS)
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2, wh * 0.78, rightLen), cabinetMat),
    L.dividerCenterX,
    L.laneMinS + rightLen * 0.5,
    wh * 0.39
  );
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2 + 0.05, 0.1, rightLen), brassMat),
    L.dividerCenterX,
    L.laneMinS + rightLen * 0.5,
    wh * 0.78 + 0.05,
    0,
    { detail: true }
  );

  // Concentric curved inner shooter spout lip (matches physics spout exactly)
  const spoutRad = (L.spoutArcDeg * Math.PI) / 180;
  const spoutDTheta = spoutRad / L.spoutSegments;
  const spoutSegLen = 2 * L.spoutInnerRadius * Math.tan(spoutDTheta * 0.5) + 0.08;
  for (let i = 0; i < L.spoutSegments; i++) {
    const phi = (i + 0.5) * spoutDTheta;
    const cx = L.spoutInnerRadius * Math.cos(phi);
    const cs = L.archStartS + L.spoutInnerRadius * Math.sin(phi);
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2, wh * 0.78, spoutSegLen), cabinetMat),
      cx,
      cs,
      wh * 0.39,
      phi
    );
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2 + 0.05, 0.1, spoutSegLen), brassMat),
      cx,
      cs,
      wh * 0.78 + 0.05,
      phi,
      { detail: true }
    );
  }
  // Brass cap finial on the tip of the shooter spout
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.CylinderGeometry(L.dividerHalfT + 0.03, L.dividerHalfT + 0.03, wh * 0.84, 12), brassMat),
    L.spoutInnerRadius * Math.cos(spoutRad),
    L.archStartS + L.spoutInnerRadius * Math.sin(spoutRad),
    wh * 0.42,
    0,
    { detail: true }
  );

  // Semicircular top arch (16 smooth oak + brass-capped segments)
  const archDTheta = Math.PI / L.archSegments;
  const archR = L.archRadius + wt * 0.5;
  const archSegLen = 2 * archR * Math.tan(archDTheta * 0.5) + 0.12;
  for (let i = 0; i < L.archSegments; i++) {
    const phi = (i + 0.5) * archDTheta;
    const cx = archR * Math.cos(phi);
    const cs = L.archStartS + archR * Math.sin(phi);
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(wt, wh, archSegLen), cabinetMat),
      cx,
      cs,
      wh * 0.5,
      phi
    );
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(wt + 0.08, 0.14, archSegLen + 0.04), brassMat),
      cx,
      cs,
      wh + 0.07,
      phi,
      { detail: true }
    );
  }

  // ---- 3. Carved Samogitian Sun-Rosette Backbox / Headboard behind the top arch ----
  const headZ = backWorldZ - 0.3;
  const headBottomY = backWorldY - 0.3;
  const headH = 4.2;
  const headW = deckW + wt * 2 + 0.6;
  const headboard = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(headW, headH, 0.65), cabinetMat));
  headboard.position.set(0, headBottomY + headH * 0.5, headZ);
  // Brass crown molding & carved lower beam
  const crown = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(headW + 0.4, 0.24, 0.82), brassMat), {
    detail: true,
  });
  crown.position.set(0, headBottomY + headH + 0.12, headZ);
  const headPanel = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(headW - 1.1, headH - 0.9, 0.12), trimOakMat), {
    cast: false,
  });
  headPanel.position.set(0, headBottomY + headH * 0.5, headZ + 0.34);
  // Glowing central Baltic Amber Sun-Medallion on the backbox
  const sunRing = add(arenaGroup, new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.12, 10, 28), brassMat), {
    cast: false,
    detail: true,
  });
  sunRing.position.set(0, headBottomY + headH * 0.52, headZ + 0.44);
  const sunDome = add(arenaGroup, new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), amberCapMat), {
    cast: false,
  });
  sunDome.rotation.x = Math.PI / 2;
  sunDome.scale.set(1, 0.36, 1);
  sunDome.position.set(0, headBottomY + headH * 0.52, headZ + 0.4);
  // Six carved brass sun-rays radiating from the backbox medallion
  for (let k = 0; k < 6; k++) {
    const ray = add(arenaGroup, new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.75, 0.08), brassMat), {
      cast: false,
      detail: true,
    });
    ray.position.set(0, headBottomY + headH * 0.52, headZ + 0.42);
    ray.rotation.z = (k * Math.PI) / 6;
  }
  // Flanking brass-ringed amber jewel sconces on the backbox
  for (const sx of [-4.2, -2.6, 2.6, 4.2]) {
    const bezel = add(arenaGroup, new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.07, 8, 18), brassMat), {
      cast: false,
      detail: true,
    });
    bezel.position.set(sx, headBottomY + headH * 0.52, headZ + 0.43);
    const gem = add(arenaGroup, new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), amberCapMat), {
      cast: false,
    });
    gem.scale.set(1, 1, 0.45);
    gem.position.set(sx, headBottomY + headH * 0.52, headZ + 0.41);
  }

  // ---- 4. Five Glowing Amber-Capped Brass Pop Bumpers (scaled 1-to-1 to each bumper's radius) ----
  const bumperBaseGeom = new THREE.CylinderGeometry(1.02, 1.06, 0.24, 24);
  const bumperRingGeom = new THREE.CylinderGeometry(1.0, 1.0, 0.72, 24);
  const bumperTrimGeom = new THREE.TorusGeometry(1.01, 0.085, 8, 24);
  const bumperCapGeom = new THREE.SphereGeometry(0.91, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const bumperStarGeom = new THREE.CylinderGeometry(0.35, 0.39, 0.08, 6);

  for (const b of L.bumpers) {
    const r = b.radius;
    const hScale = r < 0.8 ? 0.88 : 1.0;

    const base = placeOnBoard(arenaGroup, new THREE.Mesh(bumperBaseGeom, ironMat), b.x, b.s, 0.12 * hScale);
    base.scale.set(r, hScale, r);

    const ring = placeOnBoard(arenaGroup, new THREE.Mesh(bumperRingGeom, brassMat), b.x, b.s, 0.58 * hScale);
    ring.scale.set(r, hScale, r);

    // Decorative bounce collar ring
    const trim = new THREE.Mesh(bumperTrimGeom, ironMat);
    boardToWorldInto(b.x, b.s, 0.45 * hScale, tmpPos);
    trim.position.copy(tmpPos);
    trim.quaternion.copy(BOARD_QUAT).multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2));
    trim.scale.set(r, r, 1);
    add(arenaGroup, trim, { detail: true });

    // Glowing translucent-look amber dome cap (per-bumper material so hits flash this bumper alone)
    const cap = placeOnBoard(arenaGroup, new THREE.Mesh(bumperCapGeom, amberCapMat), b.x, b.s, 0.92 * hScale);
    cap.scale.set(r, 0.52 * r, r);
    cap.material = registerFlash('bumper', b.x + 0.01, b.s, 'amber', cap);

    // Raised 6-sided brass cap emblem
    const star = placeOnBoard(
      arenaGroup,
      new THREE.Mesh(bumperStarGeom, brassMat),
      b.x,
      b.s,
      (0.92 * hScale + 0.48 * r),
      0,
      { detail: true }
    );
    star.scale.set(r, 1, r);
  }

  // Warm amber lights illuminating the upper crown, arch, and lower bumper tiers (Best Visuals mode only)
  const bumperLight = new THREE.PointLight(0xffa438, 14, 15, 1.5);
  boardToWorldInto(PLAYFIELD_CENTER_X, 11.2, 3.2, bumperLight.position);
  arenaGroup.add(bumperLight);
  accentLights.push(bumperLight);

  const lowerBumperLight = new THREE.PointLight(0xff9b30, 11, 13, 1.6);
  boardToWorldInto(PLAYFIELD_CENTER_X, 4.6, 3.0, lowerBumperLight.position);
  arenaGroup.add(lowerBumperLight);
  accentLights.push(lowerBumperLight);

  const archLight = new THREE.PointLight(0xffb85c, 10, 14, 1.6);
  boardToWorldInto(0, 16.5, 3.6, archLight.position);
  arenaGroup.add(archLight);
  accentLights.push(archLight);

  // ---- 5. Forged Brass Deflector Pins ----
  const pinPostGeom = new THREE.CylinderGeometry(0.26, 0.28, 0.98, 14);
  const pinCollarGeom = new THREE.CylinderGeometry(0.32, 0.34, 0.18, 14);
  const pinCapGeom = new THREE.SphereGeometry(0.27, 12, 10);
  for (const p of L.pins) {
    placeOnBoard(arenaGroup, new THREE.Mesh(pinCollarGeom, ironMat), p.x, p.s, 0.09, 0, { detail: true });
    placeOnBoard(arenaGroup, new THREE.Mesh(pinPostGeom, brassMat), p.x, p.s, 0.56);
    const pinCapMat = registerFlash('post', p.x + 0.01, p.s, 'amber');
    placeOnBoard(arenaGroup, new THREE.Mesh(pinCapGeom, pinCapMat), p.x, p.s, 1.08, 0, { detail: true });
  }

  // ---- 6. Upper Rollover Lane Dividers, Wall Deflector Wedges & Central Diamond Splitter (no flippers!) ----
  const extrudeBoardQ = BOARD_QUAT.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2));

  // Helper to build a solid extruded prism in playfield `(x, s)` coordinates rising from `h = 0` to `h = height`
  const addBoardPrism = (pts: readonly [number, number][], height: number, mat: THREE.Material, cast = true): THREE.Mesh => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i]![0], pts[i]![1]);
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geom, mat);
    boardToWorldInto(0, 0, 0.004, mesh.position);
    mesh.quaternion.copy(extrudeBoardQ);
    return add(arenaGroup, mesh, { cast });
  };

  // Solid oak backing triangles for the 4 side-wall chevron wedges (pairs of consecutive `wedge` rails)
  const wedgeRails = L.rails.filter((r) => r.kind === 'wedge');
  for (let i = 0; i + 1 < wedgeRails.length; i += 2) {
    const topFace = wedgeRails[i]!;
    const botFace = wedgeRails[i + 1]!;
    addBoardPrism(
      [
        [topFace.x1, topFace.s1],
        [topFace.x2, topFace.s2],
        [botFace.x2, botFace.s2],
      ],
      0.98,
      cabinetMat
    );
    // Glowing amber finial stud on each protruding wedge apex
    const apexMat = registerFlash('post', topFace.x2 + 0.01, topFace.s2, 'amber');
    placeOnBoard(arenaGroup, new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), apexMat), topFace.x2, topFace.s2, 1.14, 0, {
      detail: true,
    });
  }

  for (const r of L.rails) {
    const dx = r.x2 - r.x1;
    const ds = r.s2 - r.s1;
    const len = Math.hypot(dx, ds);
    const mx = (r.x1 + r.x2) * 0.5;
    const ms = (r.s1 + r.s2) * 0.5;
    const yaw = Math.atan2(ds, dx);
    const rh = r.kind === 'rollover' ? 0.94 : 1.02;

    // Carved oak rail + gleaming brass bounce strip & top trim (wedges flash when hit as kickers)
    const stripMat = r.kind === 'wedge' ? registerFlash('kicker', mx + 0.01, ms, 'brass') : brassMat;
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(len, rh, r.halfT * 2), cabinetMat),
      mx,
      ms,
      rh * 0.5,
      yaw
    );
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.14, r.halfT * 2 + 0.08), stripMat),
      mx,
      ms,
      rh * 0.54,
      yaw,
      { detail: true }
    );
    placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.1, r.halfT * 2 + 0.04), stripMat),
      mx,
      ms,
      rh + 0.05,
      yaw,
      { detail: true }
    );
    const rolloverCapMat = r.kind === 'rollover' ? registerFlash('post', mx + 0.01, ms, 'amber') : null;
    for (const [px, ps] of [
      [r.x1, r.s1],
      [r.x2, r.s2],
    ] as const) {
      // Skip post caps at endpoints embedded directly into the left cabinet wall or right lane divider
      if (r.kind === 'wedge' && (Math.abs(px - L.leftWallX) < 0.05 || Math.abs(px - L.playfieldRightX) < 0.05)) {
        continue;
      }
      placeOnBoard(
        arenaGroup,
        new THREE.Mesh(new THREE.CylinderGeometry(r.halfT + 0.04, r.halfT + 0.05, rh + 0.1, 12), brassMat),
        px,
        ps,
        (rh + 0.1) * 0.5
      );
      if (r.kind === 'rollover' && rolloverCapMat) {
        placeOnBoard(arenaGroup, new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), rolloverCapMat), px, ps, rh + 0.16, 0, {
          detail: true,
        });
      }
    }
  }

  // Central carved oak-and-brass diamond splitter islands with glowing Baltic Amber centerpiece gem
  for (const d of L.diamonds) {
    const dh = 0.98;
    const verts: [number, number][] = [
      [d.x, d.s + d.halfS],
      [d.x + d.halfW, d.s],
      [d.x, d.s - d.halfS],
      [d.x - d.halfW, d.s],
    ];
    addBoardPrism(verts, dh, cabinetMat);
    // Brass bevel edges & corner posts around all 4 steep faces
    for (let k = 0; k < 4; k++) {
      const [x1, s1] = verts[k]!;
      const [x2, s2] = verts[(k + 1) % 4]!;
      const dx = x2 - x1;
      const ds = s2 - s1;
      const len = Math.hypot(dx, ds);
      const yaw = Math.atan2(ds, dx);
      placeOnBoard(
        arenaGroup,
        new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.14, 0.24), brassMat),
        (x1 + x2) * 0.5,
        (s1 + s2) * 0.5,
        dh * 0.55,
        yaw,
        { detail: true }
      );
      placeOnBoard(
        arenaGroup,
        new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.1, 0.22), brassMat),
        (x1 + x2) * 0.5,
        (s1 + s2) * 0.5,
        dh + 0.05,
        yaw,
        { detail: true }
      );
      placeOnBoard(
        arenaGroup,
        new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, dh + 0.12, 12), brassMat),
        x1,
        s1,
        (dh + 0.12) * 0.5
      );
    }
    // Glowing Baltic Amber cabochon medallion inlaid on top of the diamond island
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.06, 8, 18), brassMat);
    boardToWorldInto(d.x, d.s, dh + 0.06, bezel.position);
    bezel.quaternion.copy(BOARD_QUAT).multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2));
    add(arenaGroup, bezel, { detail: true });
    const jewel = placeOnBoard(
      arenaGroup,
      new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), amberCapMat),
      d.x,
      d.s,
      dh + 0.03
    );
    jewel.scale.set(1, 0.6, 1.35);
    jewel.material = registerFlash('target', d.x + d.halfW + 0.01, d.s, 'amber', jewel);
  }

  // ---- 7. Slick Drain Apron Ramp & Flat Elk-Leather Landing Tray (y = 0) ----
  const rampRun = L.trayZBack - L.boardOriginZ;
  const rampDrop = L.boardOriginY;
  const rampAngle = Math.atan2(rampDrop, rampRun);
  const rampLen = Math.hypot(rampRun, rampDrop);
  const apronMesh = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(PLAYFIELD_HALF_W * 2, 0.24, rampLen + 0.08), apronMat),
    { cast: false }
  );
  apronMesh.position.set(
    PLAYFIELD_CENTER_X,
    rampDrop * 0.5 - 0.12 / Math.cos(rampAngle),
    L.boardOriginZ + rampRun * 0.5
  );
  apronMesh.rotation.x = rampAngle;

  // Flat landing tray floor (top at y = 0)
  const trayFloor = new THREE.Mesh(new THREE.PlaneGeometry(PLAYFIELD_HALF_W * 2, TRAY_HALF_D * 2), trayMat);
  trayFloor.rotation.x = -Math.PI / 2;
  trayFloor.position.set(PLAYFIELD_CENTER_X, 0.002, TRAY_CENTER_Z);
  trayFloor.receiveShadow = true;
  arenaGroup.add(trayFloor);

  // Landing tray oak side walls and front curb with brass trim caps
  const twh = L.trayWallH;
  const lowerSpanZ = L.trayZFront - L.boardOriginZ;
  const lowerMidZ = (L.boardOriginZ + L.trayZFront) * 0.5;
  const leftTrayWall = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt, twh, lowerSpanZ + wt), cabinetMat)
  );
  leftTrayWall.position.set(L.leftWallX - wt * 0.5, twh * 0.5, lowerMidZ + wt * 0.5);
  const leftTrayRail = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(wt + 0.06, 0.12, lowerSpanZ + wt + 0.06), brassMat),
    { detail: true }
  );
  leftTrayRail.position.set(L.leftWallX - wt * 0.5, twh + 0.06, lowerMidZ + wt * 0.5);

  const rightTrayWall = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2, twh, lowerSpanZ + wt), cabinetMat)
  );
  rightTrayWall.position.set(L.dividerCenterX, twh * 0.5, lowerMidZ + wt * 0.5);
  const rightTrayRail = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(L.dividerHalfT * 2 + 0.06, 0.12, lowerSpanZ + wt + 0.06), brassMat),
    { detail: true }
  );
  rightTrayRail.position.set(L.dividerCenterX, twh + 0.06, lowerMidZ + wt * 0.5);

  const frontTrayWall = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(PLAYFIELD_HALF_W * 2 + wt + L.dividerHalfT * 2, twh, wt), cabinetMat)
  );
  frontTrayWall.position.set(PLAYFIELD_CENTER_X - (wt - L.dividerHalfT * 2) * 0.5, twh * 0.5, L.trayZFront + wt * 0.5);
  const frontTrayRail = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(PLAYFIELD_HALF_W * 2 + wt + L.dividerHalfT * 2 + 0.08, 0.12, wt + 0.06), brassMat),
    { detail: true }
  );
  frontTrayRail.position.set(PLAYFIELD_CENTER_X - (wt - L.dividerHalfT * 2) * 0.5, twh + 0.06, L.trayZFront + wt * 0.5);

  // ---- 8. Shooter Housing Faceplate, Fixed Collar & 5 Diegetic Power-Gauge Gems ----
  const collarS = L.plungerHeadRestS - L.plungerMaxPull - 0.55; // -4.3
  const springRestLen = L.plungerHeadRestS - collarS; // 3.75
  // Brass front bulkhead faceplate at collarS with central bushing for the plunger shaft
  placeOnBoard(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(laneW + wt * 1.4, wh * 0.92, 0.28), cabinetMat),
    L.laneCenterX,
    collarS - 0.14,
    wh * 0.46
  );
  const bushing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 8, 18), brassMat);
  boardToWorldInto(L.laneCenterX, collarS - 0.3, L.plungerRestH, bushing.position);
  bushing.quaternion.copy(BOARD_QUAT);
  add(arenaGroup, bushing, { detail: true });

  // Five inlaid amber power pips along the top of the right shooter rail beside the plunger travel
  for (let k = 0; k < 5; k++) {
    const pipS = L.plungerHeadRestS - 0.35 - k * (L.plungerMaxPull / 4.3);
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.08, 12), brassMat);
    placeOnBoard(arenaGroup, bezel, L.laneRightX + wt * 0.5, pipS, wh + 0.14, 0, { cast: false, detail: true });
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), pipMats[k]!);
    gem.scale.set(1, 0.55, 1);
    placeOnBoard(arenaGroup, gem, L.laneRightX + wt * 0.5, pipS, wh + 0.19, 0, { cast: false });
  }

  // ---- 9. Multiball Feeder Shelf on the right flank (holds dice 1..29) ----
  const shelfW = L.rackCols * L.rackStepX + 0.5;
  const shelfD = L.rackRows * Math.abs(L.rackStepZ) + 0.6;
  const shelfCX = L.rackStartX + ((L.rackCols - 1) * L.rackStepX) * 0.5;
  const shelfCZ = L.rackStartZ + ((L.rackRows - 1) * L.rackStepZ) * 0.5;
  const shelfBoard = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(shelfW, 0.24, shelfD), cabinetMat)
  );
  shelfBoard.position.set(shelfCX, L.rackFloorY - 0.12, shelfCZ);
  // Subtle leather mat on the feeder shelf
  const shelfPad = new THREE.Mesh(new THREE.PlaneGeometry(shelfW - 0.24, shelfD - 0.24), leatherMat);
  shelfPad.rotation.x = -Math.PI / 2;
  shelfPad.position.set(shelfCX, L.rackFloorY + 0.004, shelfCZ);
  shelfPad.receiveShadow = true;
  arenaGroup.add(shelfPad);
  // Low brass side & end guard rails around the feeder shelf
  const railH = 0.24;
  const outerRackRail = add(
    arenaGroup,
    new THREE.Mesh(new THREE.BoxGeometry(0.12, railH, shelfD + 0.12), brassMat),
    { detail: true }
  );
  outerRackRail.position.set(shelfCX + shelfW * 0.5 + 0.02, L.rackFloorY + railH * 0.5, shelfCZ);
  for (const side of [-1, 1]) {
    const endRail = add(
      arenaGroup,
      new THREE.Mesh(new THREE.BoxGeometry(shelfW + 0.12, railH, 0.12), brassMat),
      { detail: true }
    );
    endRail.position.set(shelfCX, L.rackFloorY + railH * 0.5, shelfCZ + side * (shelfD * 0.5 + 0.02));
  }
  // Iron support legs under the feeder shelf down to the tavern floor
  const rackLegH = L.rackFloorY - 0.12 - floorY;
  for (const lz of [shelfCZ - shelfD * 0.4, shelfCZ + shelfD * 0.4]) {
    const leg = add(arenaGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, rackLegH, 8), ironMat), {
      cast: false,
      detail: true,
    });
    leg.position.set(shelfCX + shelfW * 0.38, floorY + rackLegH * 0.5, lz);
  }

  // ---- 10. Movable Spring-Loaded Brass Plunger (staging.group, origin = PLUNGER_REST_POS) ----
  const plungerGroup = new THREE.Group();
  const plungerRestPos = PLUNGER_REST_POS.clone();
  plungerGroup.position.copy(plungerRestPos);

  // Align plunger children to the 18° shooter lane axis (local -Z = uphill +s, local +Z = pull back)
  const plungerAligned = new THREE.Group();
  plungerAligned.quaternion.copy(BOARD_QUAT);
  plungerGroup.add(plungerAligned);

  // Brass striker head + elk-leather tip cushion (at local z = 0)
  const headPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.58, 0.24, 18), brassMat);
  headPlate.rotation.x = Math.PI / 2;
  headPlate.position.set(0, 0, 0.12);
  add(plungerAligned, headPlate);

  const headPad = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.12, 18), leatherMat);
  headPad.rotation.x = Math.PI / 2;
  headPad.position.set(0, 0, -0.05);
  add(plungerAligned, headPad);

  // Forged steel plunger shaft running back through the bulkhead bushing to the pull knob
  const shaftLen = L.plungerRodLen - 0.15;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, shaftLen, 12), ironMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0, 0.2 + shaftLen * 0.5);
  add(plungerAligned, shaft);

  // Chunky turned hardwood-and-brass Plunger Pull Knob protruding at the front-right
  const knobZ = L.plungerRodLen;
  const knobCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.24, 16), brassMat);
  knobCollar.rotation.x = Math.PI / 2;
  knobCollar.position.set(0, 0, knobZ - 0.42);
  add(plungerAligned, knobCollar);

  const knobGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.44, 0.72, 18), cabinetMat);
  knobGrip.rotation.x = Math.PI / 2;
  knobGrip.position.set(0, 0, knobZ);
  add(plungerAligned, knobGrip);

  const knobCap = new THREE.Mesh(new THREE.SphereGeometry(0.54, 16, 12), brassMat);
  knobCap.scale.set(1, 1, 0.46);
  knobCap.position.set(0, 0, knobZ + 0.36);
  add(plungerAligned, knobCap);

  // ---- 11. Live Compressing Helical Brass Coil Spring (anchored at collarS, stretches to plunger head) ----
  const springPivot = new THREE.Group();
  boardToWorldInto(L.laneCenterX, collarS, L.plungerRestH, springPivot.position);
  springPivot.quaternion.copy(BOARD_QUAT);
  const springGeom = createHelicalSpringGeometry(springRestLen, 0.34, 0.055, 10);
  const springMesh = add(springPivot, new THREE.Mesh(springGeom, brassMat), { cast: false, detail: true });
  springMesh.frustumCulled = false;
  arenaGroup.add(springPivot);

  // Dynamically compress the helical spring and light up the 5 power gems based on plunger pull
  const pullDelta = new THREE.Vector3();
  const baseSpringUpdate = springPivot.updateMatrixWorld.bind(springPivot);
  springPivot.updateMatrixWorld = (force?: boolean): void => {
    pullDelta.copy(plungerGroup.position).sub(plungerRestPos);
    const pull = pullDelta.dot(SLOPE_DOWN);
    const scaleZ = THREE.MathUtils.clamp((springRestLen - pull) / springRestLen, 0.14, 1.12);
    springPivot.scale.set(1, 1, scaleZ);

    const power = THREE.MathUtils.clamp(pull / L.plungerMaxPull, 0, 1);
    const p = pal();
    for (let k = 0; k < pipMats.length; k++) {
      const threshold = (k + 0.5) / pipMats.length;
      const lit = THREE.MathUtils.smoothstep(power, threshold - 0.12, threshold + 0.04);
      const m = pipMats[k]!;
      m.emissiveIntensity = 0.06 + lit * 2.2;
      m.color.set(lit > 0.3 ? p.amberCap : p.pipOff);
    }
    baseSpringUpdate(force);
  };

  // ---- Theme & Graphics Mode updates ----
  const applyLook = (): void => {
    const p = pal();
    const oak = createBogOakPlankTextures(currentTheme, currentMode);
    const leather = createElkLeatherTextures(currentMode);
    const matTex = createSamogitianMatTextures(currentTheme, currentMode);
    const visuals = currentMode === 'visuals';

    cabinetMat.map = oak.map;
    cabinetMat.normalMap = visuals ? oak.normalMap : null;
    cabinetMat.color.set(p.cabinetOak);
    trimOakMat.color.set(p.trimOak);
    apronMat.map = oak.map;
    apronMat.normalMap = visuals ? oak.normalMap : null;
    apronMat.color.set(p.apronAsh);
    floorMat.color.set(p.floor);
    brassMat.color.set(p.brass);
    leatherMat.map = leather.map;
    leatherMat.normalMap = visuals ? leather.normalMap : null;
    trayMat.map = matTex.map;
    trayMat.normalMap = visuals ? matTex.normalMap : null;
    amberCapMat.color.set(p.amberCap);
    amberCapMat.emissive.set(p.amberEmissive);
    for (const ft of allFlashTargets) {
      if (ft.style === 'amber') {
        ft.mat.color.set(p.amberCap);
        ft.mat.emissive.set(p.amberEmissive);
      } else {
        ft.mat.color.set(p.brass);
        ft.mat.emissive.set('#ffaa28');
      }
    }

    playfieldTex?.dispose();
    playfieldTex = createPlayfieldTexture(currentTheme, currentMode);
    playfieldMat.map = playfieldTex;

    for (const m of [cabinetMat, apronMat, leatherMat, trayMat, playfieldMat]) m.needsUpdate = true;
    for (const light of accentLights) light.visible = visuals;
    for (const m of detailShadowCasters) m.castShadow = visuals;
  };
  applyLook();

  const baseAmberEmissive = new THREE.Color();
  const baseBrassEmissive = new THREE.Color('#ffaa28');
  const poseFlashes = (tSec: number): void => {
    const p = pal();
    baseAmberEmissive.set(p.amberEmissive);
    for (const ft of allFlashTargets) {
      ft.mat.emissiveIntensity = ft.baseIntensity;
      ft.mat.emissive.copy(ft.style === 'amber' ? baseAmberEmissive : baseBrassEmissive);
      if (ft.popMesh && ft.baseScale) ft.popMesh.scale.copy(ft.baseScale);
    }
    if (tSec <= 0 || scheduledFlashes.length === 0) return;
    for (const hit of scheduledFlashes) {
      const age = tSec - hit.time;
      if (age < 0) break;
      if (age > FLASH_DUR_SEC) continue;
      const f = (1 - age / FLASH_DUR_SEC) ** 2 * hit.strength;
      const ft = hit.target;
      const intensity = ft.baseIntensity + ft.boost * f;
      if (intensity > ft.mat.emissiveIntensity) {
        ft.mat.emissiveIntensity = intensity;
        ft.mat.emissive.lerpColors(ft.style === 'amber' ? baseAmberEmissive : baseBrassEmissive, ft.flashColor, Math.min(1, f));
        if (ft.popMesh && ft.baseScale) {
          const bump = 1 + 0.1 * f;
          ft.popMesh.scale.set(ft.baseScale.x * bump, ft.baseScale.y * bump, ft.baseScale.z * bump);
        }
      }
    }
  };

  return {
    arenaGroup,
    staging: { group: plungerGroup, restPos: plungerRestPos },
    onRollStart(_tracks, _rig, impacts) {
      scheduledFlashes = [];
      if (!impacts) return;
      for (const imp of impacts) {
        if (imp.surface !== 'bumper' && imp.surface !== 'kicker' && imp.surface !== 'target' && imp.surface !== 'post') continue;
        const { s } = worldToBoardSH(imp.y, imp.z);
        const contact = elementContactAt(imp.x, s, HIT_SHELL + 0.65, imp.surface);
        if (!contact) continue;
        const target = flashTargetsByKey.get(`${imp.surface}:${contact.part.index}`);
        if (!target) continue;
        const strength = THREE.MathUtils.clamp(0.6 + imp.intensity * 0.65, 0.6, 1.25);
        scheduledFlashes.push({ time: imp.time, target, strength });
      }
    },
    poseKinematics(tSec) {
      poseFlashes(tSec);
    },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      applyLook();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyLook();
    },
    dispose() {
      playfieldTex?.dispose();
      playfieldTex = null;
      disposeObjectTree(arenaGroup);
      disposeObjectTree(plungerGroup);
    },
  };
}
