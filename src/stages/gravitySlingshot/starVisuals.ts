import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, plankTexture, seeded, simpleStageVisuals, speckleTexture } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import { MAP_CZ, MAP_HALF_Z, PAD_CZ, PAD_HALF_Z, ROCKS, SKY_BODIES, SLED_REST, STAR_LAYOUT as L, bodyCenterY } from './layout';

/** Canvas pixels per world unit on the star map and the pad. */
const PX = 40;

/** The star map: night-blue lacquer, gold stars and constellations, and orbit rings round each sky body. */
function mapTexture(): THREE.CanvasTexture {
  const w = Math.round(L.halfX * 2 * PX);
  const h = Math.round(MAP_HALF_Z * 2 * PX);
  // Canvas y grows towards +z: its top row is the map's far edge (the ledge)
  const toPx = (x: number, z: number) => [(x + L.halfX) * PX, (z - L.ledgeZ) * PX] as const;
  return canvasTexture(w, h, (ctx, rnd) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0b1730');
    g.addColorStop(1, '#14284d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // A faint celestial grid
    ctx.strokeStyle = 'rgba(120, 160, 230, 0.10)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += PX) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += PX) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Stars
    for (let i = 0; i < 700; i++) {
      const r = rnd() < 0.92 ? 0.6 + rnd() * 1.1 : 1.8 + rnd() * 1.6;
      ctx.fillStyle = rnd() < 0.7 ? `rgba(255, 244, 214, ${0.4 + rnd() * 0.6})` : `rgba(160, 200, 255, ${0.5 + rnd() * 0.5})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Grįžulo Ratai (the Big Dipper) and a few more gold-linked figures
    const figure = (pts: [number, number][], x0: number, y0: number, s: number) => {
      ctx.strokeStyle = 'rgba(214, 170, 82, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k === 0 ? ctx.moveTo(x0 + px * s, y0 + py * s) : ctx.lineTo(x0 + px * s, y0 + py * s)));
      ctx.stroke();
      ctx.fillStyle = '#ffe7a8';
      for (const [px, py] of pts) {
        ctx.beginPath();
        ctx.arc(x0 + px * s, y0 + py * s, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    figure([[0, 0], [1, 0.2], [2, 0.1], [3, 0.4], [3.3, 1.3], [4.4, 1.5], [4.6, 0.6], [3, 0.4]], w * 0.52, h * 0.1, 34);
    figure([[0, 0], [0.8, 0.9], [1.9, 1.1], [2.6, 2.2]], w * 0.08, h * 0.42, 36);
    figure([[0, 0], [0.6, -1], [1.4, -0.4], [2.2, -1.3], [2.9, -0.5]], w * 0.6, h * 0.72, 34);
    // Orbit rings round each sky body, dashed gold
    ctx.setLineDash([8, 7]);
    for (const b of SKY_BODIES) {
      const [cx, cy] = toPx(b.x, b.z);
      for (const [k, extra] of [0.8, 1.9, 3.1].entries()) {
        ctx.strokeStyle = `rgba(222, 178, 90, ${0.55 - k * 0.14})`;
        ctx.lineWidth = 2 - k * 0.4;
        ctx.beginPath();
        ctx.arc(cx, cy, (b.r + extra) * PX, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    // The launch lane from the sled: a fan of fine gold lines
    const [sx, sy] = toPx(0, L.sledRestZ - 2.4);
    ctx.strokeStyle = 'rgba(222, 178, 90, 0.28)';
    ctx.lineWidth = 1;
    for (let k = -3; k <= 3; k++) {
      const a = (k / 3) * L.maxAimRad;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - Math.sin(a) * 9 * PX, sy - Math.cos(a) * 9 * PX);
      ctx.stroke();
    }
    // Border
    ctx.strokeStyle = '#c9a052';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(16, 16, w - 32, h - 32);
  });
}

/** The landing pad: plum velvet with a gold Saulutė (sun sign), and the dark glide strip at its front. */
function padTexture(): THREE.CanvasTexture {
  const w = Math.round(L.halfX * 2 * PX);
  const h = Math.round(PAD_HALF_Z * 2 * PX);
  // Canvas y grows towards +z: its bottom rows are the pad's front (the glide strip)
  const glideTop = h - (L.padFrontZ - L.glideEndZ) * PX;
  return canvasTexture(w, h, (ctx, rnd) => {
    ctx.fillStyle = '#3b1532';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(255, 200, 230, 0.05)' : 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    // The glide strip: dark lacquer with fine brass inlay lines running down the pad
    ctx.fillStyle = '#121a30';
    ctx.fillRect(0, glideTop, w, h - glideTop);
    ctx.strokeStyle = 'rgba(214, 170, 82, 0.35)';
    ctx.lineWidth = 1.2;
    for (let x = PX * 0.5; x < w; x += PX) {
      ctx.beginPath();
      ctx.moveTo(x, glideTop);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.fillStyle = '#c9a052';
    ctx.fillRect(0, glideTop - 3, w, 6);
    // Saulutė in the middle of the velvet
    const cx = w / 2;
    const cy = glideTop / 2;
    const r = Math.min(glideTop * 0.32, 70);
    ctx.strokeStyle = '#d9ad57';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.35) * r * 0.75,
        cy + Math.sin(a + 0.35) * r * 0.75,
        cx + Math.cos(a) * r * 1.55,
        cy + Math.sin(a) * r * 1.55
      );
      ctx.stroke();
    }
    ctx.fillStyle = '#d9ad57';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(217, 173, 87, 0.7)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, w - 20, glideTop - 16);
  });
}

/** A soft round glow for the sky bodies. */
function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx, _rnd, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

const BODY_LOOKS: Record<(typeof SKY_BODIES)[number]['id'], { color: string; emissive: string; glow: string; intensity: number; glowScale: number }> = {
  saule: { color: '#f4b844', emissive: '#ff8a1c', glow: '#ffb347', intensity: 1.0, glowScale: 4.6 },
  menulis: { color: '#c8ccd8', emissive: '#56627e', glow: '#b8c6e8', intensity: 0.35, glowScale: 2.6 },
  ausrine: { color: '#eef4ff', emissive: '#8fbaff', glow: '#a8ccff', intensity: 0.9, glowScale: 2.4 },
};

/**
 * Builds Žvaigždžių Svaidyklė: the oak star table with its lacquered star map, the three sky
 * bodies glowing over their orbit rings, the rock belt, the ramp down to the velvet landing pad, and
 * the brass sled on its spring.
 */
export function starVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const mapTex = mapTexture();
  const padTex = padTexture();
  const glowTex = glowTexture();
  const oakTex = plankTexture('#5c3a22', '#2a180b', { repeat: [4, 1], seed: 21 });
  const craterTex = speckleTexture('#c8ccd8', (r) => (r < 0.5 ? '#9aa0b0' : '#e4e7ef'), 900, { seed: 5, size: 128 });
  const rockTex = speckleTexture('#4a4540', (r) => (r < 0.6 ? '#2d2a27' : '#6e665c'), 1400, { seed: 8, size: 128 });

  const mapMat = new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.35, metalness: 0.1 });
  const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.9 });
  const lacquerMat = new THREE.MeshStandardMaterial({ color: '#101c36', roughness: 0.35, metalness: 0.1 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.7 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a052', roughness: 0.3, metalness: 0.9 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#5a2a1c', roughness: 0.8 });
  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.95 });

  const arena = new THREE.Group();
  const rnd = seeded(31);

  // The table: an oak body under everything, the map raised on it, the ramp down to the pad
  const tableZ0 = L.padBackZ - 0.9;
  const tableZ1 = L.mapBackZ + 0.6;
  const tableW = L.halfX * 2 + 1.0;
  addMesh(arena, new THREE.BoxGeometry(tableW, 0.8, tableZ1 - tableZ0), oakMat, 0, -0.4, (tableZ0 + tableZ1) / 2);
  addMesh(arena, new THREE.BoxGeometry(L.halfX * 2, L.mapY, MAP_HALF_Z * 2), lacquerMat, 0, L.mapY / 2, MAP_CZ);
  const map = addMesh(arena, new THREE.PlaneGeometry(L.halfX * 2, MAP_HALF_Z * 2), mapMat, 0, L.mapY + 0.003, MAP_CZ, { cast: false });
  map.rotation.x = -Math.PI / 2;
  const rampRun = L.ledgeZ - L.padFrontZ;
  const ramp = addMesh(arena, new THREE.PlaneGeometry(L.halfX * 2, Math.hypot(rampRun, L.mapY)), lacquerMat, 0, L.mapY / 2 + 0.008, (L.ledgeZ + L.padFrontZ) / 2, { cast: false });
  ramp.rotation.x = -Math.PI / 2 + Math.atan2(L.mapY, rampRun);
  // A brass edge where the map tips over onto the ramp
  addMesh(arena, new THREE.CylinderGeometry(0.045, 0.045, L.halfX * 2, 8), brassMat, 0, L.mapY - 0.03, L.ledgeZ, { rot: new THREE.Euler(0, 0, Math.PI / 2), cast: false });
  const pad = addMesh(arena, new THREE.PlaneGeometry(L.halfX * 2, PAD_HALF_Z * 2), padMat, 0, 0.003, PAD_CZ, { cast: false });
  pad.rotation.x = -Math.PI / 2;

  // Oak rails with brass caps all round; a leather bolster at the pad's far end
  const railH = L.mapY + 0.55;
  const railLen = L.mapBackZ - L.padBackZ;
  for (const s of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(0.3, railH, railLen + 0.6), oakMat, s * (L.halfX + 0.15), railH / 2, (L.mapBackZ + L.padBackZ) / 2);
    addMesh(arena, new THREE.BoxGeometry(0.36, 0.06, railLen + 0.6), brassMat, s * (L.halfX + 0.15), railH + 0.03, (L.mapBackZ + L.padBackZ) / 2, { cast: false });
  }
  addMesh(arena, new THREE.BoxGeometry(L.halfX * 2 + 0.6, railH, 0.3), oakMat, 0, railH / 2, L.mapBackZ + 0.15);
  addMesh(arena, new THREE.BoxGeometry(L.halfX * 2 + 0.6, railH, 0.3), oakMat, 0, railH / 2, L.padBackZ - 0.45);
  addMesh(arena, new THREE.CapsuleGeometry(0.32, L.halfX * 2 - 0.6, 6, 12), leatherMat, 0, 0.34, L.padBackZ - 0.2, { rot: new THREE.Euler(0, 0, Math.PI / 2) });

  // The sky bodies, each with a soft glow; Saulė also lights the table in visuals mode
  const spinning: THREE.Mesh[] = [];
  const glows: THREE.Sprite[] = [];
  let sunLight: THREE.PointLight | null = null;
  for (const b of SKY_BODIES) {
    const look = BODY_LOOKS[b.id];
    const mat = new THREE.MeshStandardMaterial({
      color: look.color,
      emissive: look.emissive,
      emissiveIntensity: look.intensity,
      roughness: b.id === 'menulis' ? 0.9 : 0.4,
      metalness: b.id === 'saule' ? 0.4 : 0.1,
      map: b.id === 'menulis' ? craterTex : null,
    });
    const y = bodyCenterY(b.r);
    const mesh = addMesh(arena, new THREE.SphereGeometry(b.r, 32, 20), mat, b.x, y, b.z);
    spinning.push(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: look.glow, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(b.x, y, b.z);
    glow.scale.setScalar(b.r * look.glowScale);
    arena.add(glow);
    glows.push(glow);
    if (b.id === 'saule') {
      sunLight = new THREE.PointLight('#ffb35a', 14, 12, 1.6);
      sunLight.position.set(b.x, y + b.r + 0.6, b.z);
      arena.add(sunLight);
      // A ring of short rays round the sun's equator
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        addMesh(arena, new THREE.ConeGeometry(0.16, 0.6, 6), brassMat, b.x + Math.cos(a) * (b.r + 0.18), y + 0.1, b.z + Math.sin(a) * (b.r + 0.18), {
          rot: new THREE.Euler(0, -a, -Math.PI / 2),
          cast: false,
        });
      }
    }
  }

  // The rock belt
  for (const k of ROCKS) {
    const rock = addMesh(arena, new THREE.DodecahedronGeometry(k.r * 1.05, 0), rockMat, k.x, L.mapY + 0.1, k.z);
    rock.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
  }

  // The sled (the staging group): a brass tray on runners, drawn back on a spring to an anchor post
  const stagingGroup = new THREE.Group();
  stagingGroup.position.copy(SLED_REST);
  const tw = L.trayCols * L.trayStep + 0.6;
  const td = L.trayRows * L.trayStep + 0.5;
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.08, td), brassMat, 0, 0.04, 0);
  addMesh(stagingGroup, new THREE.BoxGeometry(tw - 0.2, 0.02, td - 0.2), leatherMat, 0, 0.09, 0, { cast: false });
  for (const s of [-1, 1]) {
    addMesh(stagingGroup, new THREE.BoxGeometry(0.1, 0.26, td), brassMat, s * (tw / 2 - 0.05), 0.13, 0);
    addMesh(stagingGroup, new THREE.BoxGeometry(0.14, 0.06, td + 0.5), brassMat, s * (tw / 2 - 0.5), 0.01, 0.1, { cast: false });
  }
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.32, 0.1), brassMat, 0, 0.16, td / 2 - 0.05);
  addMesh(stagingGroup, new THREE.BoxGeometry(tw, 0.12, 0.08), brassMat, 0, 0.06, -td / 2 + 0.04);
  const anchor = new THREE.Vector3(0, L.mapY + 0.45, L.mapBackZ - 0.35);
  addMesh(arena, new THREE.BoxGeometry(1.0, 0.9, 0.4), brassMat, anchor.x, L.mapY + 0.45, anchor.z + 0.05);
  const helix: THREE.Vector3[] = [];
  for (let k = 0; k <= 160; k++) {
    const u = k / 160;
    const a = u * Math.PI * 2 * 9;
    helix.push(new THREE.Vector3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, u));
  }
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 320, 0.045, 6, false), brassMat);
  arena.add(spring);
  const springEnd = new THREE.Vector3();
  spring.onBeforeRender = () => {
    springEnd.set(0, 0.45, td / 2).applyQuaternion(stagingGroup.quaternion).add(stagingGroup.position);
    spring.position.copy(anchor);
    spring.lookAt(springEnd);
    spring.scale.set(1, 1, Math.max(0.05, anchor.distanceTo(springEnd)));
  };

  // A dome of faint stars over the table (visuals mode)
  const starPts: number[] = [];
  for (let i = 0; i < 360; i++) {
    const a = rnd() * Math.PI * 2;
    const e = 0.25 + rnd() * 1.1;
    const r = 34;
    starPts.push(Math.cos(a) * Math.cos(e) * r, 6 + Math.sin(e) * r * 0.6, -6 + Math.sin(a) * Math.cos(e) * r);
  }
  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
  const sky = new THREE.Points(starGeom, new THREE.PointsMaterial({ color: '#e8eeff', size: 0.16, transparent: true, opacity: 0.8, depthWrite: false }));
  arena.add(sky);

  let animOn = initialMode === 'visuals';
  spinning[0]!.onBeforeRender = () => {
    if (!animOn) return;
    const t = performance.now() / 1000;
    spinning.forEach((m, k) => (m.rotation.y = t * (0.25 + k * 0.15)));
    glows.forEach((g, k) => g.material.opacity = 0.5 + 0.08 * Math.sin(t * 1.7 + k * 2));
  };

  return simpleStageVisuals(arena, { group: stagingGroup, restPos: SLED_REST.clone() }, {
    textures: [mapTex, padTex, glowTex, oakTex, craterTex, rockTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      mapMat.color.set(light ? '#ffffff' : '#c9d2e6');
      padMat.color.set(light ? '#ffffff' : '#cdb8c4');
      sky.visible = !light && animOn;
    },
    onMode: (visuals) => {
      animOn = visuals;
      sky.visible = visuals;
      if (sunLight) sunLight.visible = visuals;
      glows.forEach((g) => (g.visible = visuals));
    },
  });
}
