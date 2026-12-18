import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../../types';
import { addMesh, canvasTexture, plankTexture, seeded, simpleStageVisuals } from '../shared/visualKit';
import type { StageVisuals } from '../stageTypes';
import { CHART_CZ, CHART_HALF_Z, DECK_BARRELS, DECK_MAST, KRAKEN_LAYOUT as L, deckPoseInto, swellAt } from './layout';

/** The sea's surface: flat behind the whirlpool, rising towards the tub's walls round it (a vortex). */
function seaY(x: number, z: number): number {
  const r = Math.hypot(x - L.whirlX, z - L.whirlZ);
  return L.seaY + 1.1 * THREE.MathUtils.clamp((r - L.rimR) / 2.6, 0, 1) - 0.06;
}

function chartTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 768, (ctx, rnd, w, h) => {
    // Vellum, stained
    ctx.fillStyle = '#e6d5a8';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      const g = ctx.createRadialGradient(rnd() * w, rnd() * h, 0, rnd() * w, rnd() * h, 40 + rnd() * 140);
      g.addColorStop(0, 'rgba(150,110,50,0.12)');
      g.addColorStop(1, 'rgba(150,110,50,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    // Coastlines along the top and right, hatched seaward
    ctx.strokeStyle = '#5b3d1c';
    ctx.lineWidth = 2.5;
    const coast = (x0: number, y0: number, dx: number, dy: number, steps: number) => {
      ctx.beginPath();
      let x = x0;
      let y = y0;
      ctx.moveTo(x, y);
      for (let i = 0; i < steps; i++) {
        x += dx + (rnd() - 0.5) * 26;
        y += dy + (rnd() - 0.5) * 26;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    coast(0, 120, 36, -2, 30);
    coast(w - 150, h, 2, -34, 24);
    // Rhumb lines from a compass rose
    const cx = w * 0.42;
    const cy = h * 0.55;
    ctx.lineWidth = 1;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      ctx.strokeStyle = k % 4 === 0 ? 'rgba(120,40,30,0.55)' : 'rgba(60,80,60,0.35)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 1200, cy + Math.sin(a) * 1200);
      ctx.stroke();
    }
    // The rose itself: 16 points, the cardinal ones red
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 - Math.PI / 2;
      const len = k % 4 === 0 ? 120 : k % 2 === 0 ? 80 : 50;
      const half = k % 4 === 0 ? 0.2 : 0.14;
      ctx.fillStyle = k % 4 === 0 ? '#9c2a22' : k % 2 === 0 ? '#2f3f2a' : '#b9924a';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a - half) * len * 0.35, cy + Math.sin(a - half) * len * 0.35);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.lineTo(cx + Math.cos(a + half) * len * 0.35, cy + Math.sin(a + half) * len * 0.35);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#5b3d1c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 128, 0, Math.PI * 2);
    ctx.stroke();
    // A sea serpent's coils and a few wave marks
    ctx.strokeStyle = '#3d5a4a';
    ctx.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(w * 0.75 + k * 34, h * 0.28, 16, Math.PI, 0);
      ctx.stroke();
    }
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 24; i++) {
      const x = rnd() * w;
      const y = 180 + rnd() * (h - 220);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 9, y - 7, x + 18, y);
      ctx.quadraticCurveTo(x + 27, y - 7, x + 36, y);
      ctx.stroke();
    }
    // Border
    ctx.strokeStyle = '#5b3d1c';
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.lineWidth = 2;
    ctx.strokeRect(30, 30, w - 60, h - 60);
  });
}

function swirlTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#1f4a5a';
      ctx.fillRect(0, 0, w, h);
      // Streaks running diagonally: on the cone's UVs they spiral down to the eye
      for (let i = 0; i < 46; i++) {
        ctx.strokeStyle = rnd() < 0.5 ? 'rgba(200,235,240,0.55)' : 'rgba(20,50,60,0.6)';
        ctx.lineWidth = 2 + rnd() * 5;
        const x = rnd() * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + w * 0.6, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - w, 0);
        ctx.lineTo(x - w * 0.4, h);
        ctx.stroke();
      }
    },
    { repeat: [3, 1] }
  );
}

function seaTexture(): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#28566a';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 120; i++) {
        ctx.strokeStyle = rnd() < 0.6 ? 'rgba(220,240,245,0.45)' : 'rgba(10,40,55,0.5)';
        ctx.lineWidth = 1 + rnd() * 2;
        const x = rnd() * w;
        const y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x - 10, y);
        ctx.quadraticCurveTo(x, y - 4 - rnd() * 4, x + 10, y);
        ctx.stroke();
      }
    },
    { repeat: [4, 7] }
  );
}

/** A grid over the tub's inside with the whirlpool's mouth cut out; heights follow `seaY`. */
function seaGeometry(): { geom: THREE.BufferGeometry; base: Float32Array } {
  const x0 = -L.tubHalfX;
  const x1 = L.tubHalfX;
  const z0 = L.tubBackZ;
  const z1 = L.tubFrontZ;
  const nx = 40;
  const nz = 66;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      // Pull the vertices just inside the mouth out onto its rim, so the cut is round
      const dx = x - L.whirlX;
      const dz = z - L.whirlZ;
      const r = Math.hypot(dx, dz);
      let px = x;
      let pz = z;
      if (r < L.rimR && r > L.rimR - 0.6) {
        px = L.whirlX + (dx / r) * L.rimR;
        pz = L.whirlZ + (dz / r) * L.rimR;
      }
      pos.push(px, seaY(px, pz), pz);
      uv.push(i / nx, j / nz);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      const xc = x0 + ((x1 - x0) * (i + 0.5)) / nx;
      const zc = z0 + ((z1 - z0) * (j + 0.5)) / nz;
      if (Math.hypot(xc - L.whirlX, zc - L.whirlZ) < L.rimR - 0.3) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return { geom, base: new Float32Array(pos) };
}

/** A tapering tentacle along a curve, its tip curled. */
function tentacleGeometry(curl: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 12; k++) {
    const u = k / 12;
    const a = u * u * curl;
    pts.push(new THREE.Vector3(Math.sin(a) * 1.4 * u, u * 4.2 + Math.cos(a) * 0.2, (1 - Math.cos(a)) * 0.9 * u));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geom = new THREE.TubeGeometry(curve, 40, 0.42, 10, false);
  // Taper towards the tip
  const p = geom.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const seg = Math.floor(i / 11);
    const u = Math.min(1, seg / 40);
    curve.getPointAt(u, center);
    v.fromBufferAttribute(p, i).sub(center).multiplyScalar(1 - u * 0.86);
    p.setXYZ(i, center.x + v.x, center.y + v.y, center.z + v.z);
  }
  geom.computeVertexNormals();
  return geom;
}

/** A barrel: a bulging cylinder along its local y. */
function barrelGeometry(r: number, halfLen: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k <= 10; k++) {
    const u = k / 10;
    pts.push(new THREE.Vector2(r * (0.86 + 0.14 * Math.sin(u * Math.PI)), (u - 0.5) * 2 * (halfLen + r)));
  }
  return new THREE.LatheGeometry(pts, 16);
}

/**
 * Builds Audros Sūkurys: the captain's chart table, the storm-sea tub on it with its vortex sea and
 * whirlpool, the ship riding the swell, kraken arms rising behind it, rain and lightning.
 */
export function krakenVisuals(initialTheme: ThemeMode = 'dark', initialMode: GraphicsMode = 'visuals'): StageVisuals {
  const chartTex = chartTexture();
  const swirlTex = swirlTexture();
  const seaTex = seaTexture();
  const oakTex = plankTexture('#6b4a2c', '#2e1d0e', { repeat: [3, 1], seed: 9 });
  const deckTex = plankTexture('#9a7a52', '#4a3420', { repeat: [1, 3], seed: 4 });
  const staveTex = plankTexture('#5e4127', '#2a1a0c', { repeat: [6, 1], seed: 12 });

  const chartMat = new THREE.MeshStandardMaterial({ map: chartTex, roughness: 0.85 });
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.7 });
  const staveMat = new THREE.MeshStandardMaterial({ map: staveTex, roughness: 0.8 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#2f2d2b', roughness: 0.5, metalness: 0.8 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#b08a3c', roughness: 0.35, metalness: 0.9 });
  const seaMat = new THREE.MeshStandardMaterial({ map: seaTex, color: '#a9cfd8', roughness: 0.25, metalness: 0.15, transparent: true, opacity: 0.92 });
  const swirlMat = new THREE.MeshStandardMaterial({ map: swirlTex, roughness: 0.2, metalness: 0.15, side: THREE.DoubleSide });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#06131a' });
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.7 });
  const hullMat = new THREE.MeshStandardMaterial({ color: '#3b2716', roughness: 0.75 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#d9ccb0', roughness: 0.95, side: THREE.DoubleSide });
  const ropeMat = new THREE.LineBasicMaterial({ color: '#2a1d12' });
  const barrelMat = new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.75 });
  const tentacleMat = new THREE.MeshStandardMaterial({ color: '#6b2f4f', roughness: 0.55, metalness: 0.05 });
  const rainMat = new THREE.PointsMaterial({ color: '#c9dbe6', size: 0.09, transparent: true, opacity: 0.7, depthWrite: false });

  const arena = new THREE.Group();
  const rnd = seeded(77);

  // The chart table: a thick oak top with the chart spread on it and a raised rim
  const tableW = L.chartHalfX * 2 + 1.2;
  const tableZ0 = L.tubBackZ - 0.8;
  const tableZ1 = L.chartFrontZ + 0.6;
  addMesh(arena, new THREE.BoxGeometry(tableW, 0.6, tableZ1 - tableZ0), oakMat, 0, -0.3, (tableZ0 + tableZ1) / 2);
  const chart = addMesh(arena, new THREE.PlaneGeometry(L.chartHalfX * 2, CHART_HALF_Z * 2), chartMat, 0, 0.004, CHART_CZ, { cast: false });
  chart.rotation.x = -Math.PI / 2;
  const rimH = 0.45;
  addMesh(arena, new THREE.BoxGeometry(tableW, rimH, 0.3), oakMat, 0, rimH / 2, L.chartFrontZ + 0.15);
  for (const side of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(0.3, rimH, CHART_HALF_Z * 2), oakMat, side * (L.chartHalfX + 0.15), rimH / 2, CHART_CZ);
  }
  // Brass dividers and a candle stub on the chart's corner
  const dividers = new THREE.Group();
  dividers.position.set(L.chartHalfX - 1.0, 0.05, L.chartFrontZ - 1.0);
  for (const s of [-1, 1]) addMesh(dividers, new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), brassMat, s * 0.2, 0.02, 0, { rot: new THREE.Euler(0, 0, Math.PI / 2 - s * 0.25) });
  dividers.rotation.y = 0.6;
  arena.add(dividers);

  // The tub: stave walls with iron hoops, a sluice in its front
  const tubD = L.tubFrontZ - L.tubBackZ;
  const tubCz = (L.tubBackZ + L.tubFrontZ) / 2;
  const wt = 0.35;
  for (const side of [-1, 1]) {
    addMesh(arena, new THREE.BoxGeometry(wt, L.tubTopY, tubD + wt * 2), staveMat, side * (L.tubHalfX + wt / 2), L.tubTopY / 2, tubCz);
  }
  addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2 + wt * 2, L.tubTopY, wt), staveMat, 0, L.tubTopY / 2, L.tubBackZ - wt / 2);
  addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2 + wt * 2, L.tubTopY - L.sluiceTopY, wt), staveMat, 0, (L.tubTopY + L.sluiceTopY) / 2, L.tubFrontZ + wt / 2);
  for (const y of [1.6, 3.4, 5.4]) {
    for (const side of [-1, 1]) addMesh(arena, new THREE.BoxGeometry(0.06, 0.18, tubD + wt * 2 + 0.1), ironMat, side * (L.tubHalfX + wt + 0.03), y, tubCz, { cast: false });
    addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2 + wt * 2 + 0.1, 0.18, 0.06), ironMat, 0, y, L.tubFrontZ + wt + 0.03, { cast: false });
  }
  // The brass sluice frame and the dark water inside the tub's front
  addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2 + 0.2, 0.16, 0.5), brassMat, 0, L.sluiceTopY + 0.08, L.tubFrontZ + 0.18);
  addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2, L.sluiceTopY, 0.1), eyeMat, 0, L.sluiceTopY / 2, L.rampBackZ - 0.3, { cast: false });
  // The ramp under the sea, seen through the sluice
  const run = L.rampFrontZ - L.rampBackZ;
  addMesh(arena, new THREE.BoxGeometry(L.tubHalfX * 2, 0.2, Math.hypot(run, L.rampBackY)), oakMat, 0, L.rampBackY / 2 - 0.1, (L.rampBackZ + L.rampFrontZ) / 2, {
    rot: new THREE.Euler(Math.atan2(L.rampBackY, run), 0, 0),
  });

  // The sea, rising round the whirlpool, and the whirlpool's spinning cone
  const sea = seaGeometry();
  const seaMesh = new THREE.Mesh(sea.geom, seaMat);
  seaMesh.receiveShadow = true;
  arena.add(seaMesh);
  const conePts: THREE.Vector2[] = [];
  for (let k = 0; k <= 12; k++) {
    const u = k / 12;
    // A curved funnel: steeper near the eye
    const r = L.eyeR + (L.rimR - L.eyeR) * u;
    const y = L.eyeY + (L.seaY - L.eyeY) * (u * 0.55 + 0.45 * Math.sqrt(u)) - 0.04;
    conePts.push(new THREE.Vector2(r, y));
  }
  const cone = new THREE.Mesh(new THREE.LatheGeometry(conePts, 48), swirlMat);
  cone.position.set(L.whirlX, 0, L.whirlZ);
  cone.receiveShadow = true;
  arena.add(cone);
  const eye = addMesh(arena, new THREE.CircleGeometry(L.eyeR + 0.05, 32), eyeMat, L.whirlX, L.eyeY - 0.02, L.whirlZ, { cast: false });
  eye.rotation.x = -Math.PI / 2;

  let animOn = initialMode === 'visuals';
  const seaPos = sea.geom.attributes.position as THREE.BufferAttribute;
  cone.onBeforeRender = () => {
    if (!animOn) return;
    const t = performance.now() / 1000;
    cone.rotation.y = -t * 1.1;
    seaTex.offset.set(t * 0.02, -t * 0.05);
  };
  seaMesh.onBeforeRender = () => {
    if (!animOn) return;
    const t = performance.now() / 1000;
    for (let i = 0; i < seaPos.count; i++) {
      const x = sea.base[i * 3]!;
      const z = sea.base[i * 3 + 2]!;
      seaPos.setY(i, sea.base[i * 3 + 1]! + 0.07 * Math.sin(x * 1.3 + t * 2.1) + 0.05 * Math.sin(z * 0.9 - t * 1.6));
    }
    seaPos.needsUpdate = true;
  };

  // The ship: hull, deck, bulwarks, lashed barrels, the foremast with a torn sail
  const ship = new THREE.Group();
  const halfLen = L.deckLen / 2;
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-L.deckHalfW - 0.35, 0);
  hullShape.lineTo(L.deckHalfW + 0.35, 0);
  hullShape.lineTo(L.deckHalfW - 0.2, -1.1);
  hullShape.lineTo(0, -1.6);
  hullShape.lineTo(-L.deckHalfW + 0.2, -1.1);
  hullShape.closePath();
  const hullGeom = new THREE.ExtrudeGeometry(hullShape, { depth: L.deckLen + 1.6, bevelEnabled: false });
  hullGeom.translate(0, 0, -L.deckLen - 1.6);
  // Taper the bow to a point
  const hp = hullGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hp.count; i++) {
    const z = hp.getZ(i);
    const u = THREE.MathUtils.clamp((-z - L.deckLen + 1.2) / 2.8, 0, 1);
    hp.setX(i, hp.getX(i) * (1 - u * 0.92));
    hp.setY(i, hp.getY(i) * (1 - u * 0.35) + u * 0.6);
  }
  hullGeom.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeom, hullMat);
  hull.position.y = -0.3;
  hull.castShadow = true;
  ship.add(hull);
  addMesh(ship, new THREE.BoxGeometry(L.deckHalfW * 2 + 0.6, 0.3, L.deckLen + 0.1), deckMat, 0, -0.15, -halfLen);
  for (const side of [-1, 1]) {
    addMesh(ship, new THREE.BoxGeometry(0.25, 0.85, L.deckLen + 0.2), hullMat, side * (L.deckHalfW + 0.15), 0.42, -halfLen);
    addMesh(ship, new THREE.BoxGeometry(0.32, 0.1, L.deckLen + 0.3), oakMat, side * (L.deckHalfW + 0.15), 0.88, -halfLen);
  }
  addMesh(ship, new THREE.BoxGeometry(L.deckHalfW * 2 + 0.6, 0.85, 0.3), hullMat, 0, 0.42, -L.deckLen - 0.15);
  // The forecastle beyond the bow wall, carrying the foremast
  addMesh(ship, new THREE.BoxGeometry(L.deckHalfW * 1.4, 0.3, 1.4), deckMat, 0, 0.55, -L.deckLen - 1.0);
  addMesh(ship, new THREE.CylinderGeometry(DECK_MAST.r * 0.8, DECK_MAST.r, DECK_MAST.h, 10), oakMat, DECK_MAST.x, DECK_MAST.h / 2 + 0.5, DECK_MAST.z);
  addMesh(ship, new THREE.CylinderGeometry(0.1, 0.1, 4.6, 8), oakMat, 0, DECK_MAST.h - 1.2, DECK_MAST.z, { rot: new THREE.Euler(0, 0, Math.PI / 2) });
  const sail = new THREE.PlaneGeometry(4.2, 3.0, 8, 6);
  const sp = sail.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, 0.45 * Math.cos((sp.getX(i) / 4.2) * Math.PI) * (1 - (sp.getY(i) + 1.5) / 3) + (rnd() - 0.5) * 0.08);
  sail.computeVertexNormals();
  const sailMesh = addMesh(ship, sail, sailMat, 0, DECK_MAST.h - 2.8, DECK_MAST.z + 0.35);
  sailMesh.rotation.y = Math.PI;
  // Rigging down to the bulwarks
  const rig: number[] = [];
  for (const side of [-1, 1]) {
    for (const z of [-L.deckLen + 0.6, -L.deckLen + 2.4]) rig.push(DECK_MAST.x, DECK_MAST.h + 0.2, DECK_MAST.z, side * (L.deckHalfW + 0.15), 0.9, z);
  }
  const rigGeom = new THREE.BufferGeometry();
  rigGeom.setAttribute('position', new THREE.Float32BufferAttribute(rig, 3));
  ship.add(new THREE.LineSegments(rigGeom, ropeMat));
  for (const b of DECK_BARRELS) {
    const mesh = addMesh(ship, barrelGeometry(b.r, b.halfLen), barrelMat, b.x, b.r, b.z);
    mesh.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -b.side * (Math.PI / 4)));
    for (const s of [-0.55, 0, 0.55]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(b.r * (s === 0 ? 1.0 : 0.95), 0.035, 6, 18), ironMat);
      hoop.position.set(0, s * (b.halfLen + b.r), 0);
      hoop.rotation.x = Math.PI / 2;
      mesh.add(hoop);
    }
  }
  // A lantern on the stern rail
  const lantern = new THREE.PointLight('#ffb35a', 6, 7, 1.6);
  lantern.position.set(L.deckHalfW, 1.5, -0.3);
  ship.add(lantern);
  addMesh(ship, new THREE.BoxGeometry(0.22, 0.32, 0.22), brassMat, L.deckHalfW + 0.15, 1.15, -0.3);
  arena.add(ship);
  const tmpPos = new THREE.Vector3();
  const poseShip = (t: number, n: number) => {
    deckPoseInto(t, n, tmpPos, ship.quaternion);
    ship.position.copy(tmpPos);
  };
  poseShip(0, 1);

  // Kraken arms rising from the sea at the tub's back corners
  const tentacles: THREE.Mesh[] = [];
  for (const [x, z, curl, yaw] of [
    [-5.2, -18.6, 2.6, 0.5],
    [5.3, -17.4, -2.9, -0.4],
    [-5.4, -13.2, 2.2, 1.2],
  ] as const) {
    const t = new THREE.Mesh(tentacleGeometry(curl), tentacleMat);
    t.position.set(x, L.seaY + 0.9, z);
    t.rotation.y = yaw;
    t.castShadow = true;
    arena.add(t);
    tentacles.push(t);
  }

  // The cargo rack behind the bow, where the dice wait
  const stagingGroup = new THREE.Group();
  const stagingRest = new THREE.Vector3(0, L.rackY, L.rackZ);
  stagingGroup.position.copy(stagingRest);
  const rw = L.rackCols * L.rackStep + 0.5;
  const rd = L.rackRows * L.rackStep + 0.5;
  const rcz = 1.0 - ((L.rackRows - 1) * L.rackStep) / 2;
  addMesh(stagingGroup, new THREE.BoxGeometry(rw, 0.16, rd), oakMat, 0, -0.08, rcz);
  for (const s of [-1, 1]) {
    addMesh(stagingGroup, new THREE.BoxGeometry(0.14, 0.36, rd), oakMat, s * (rw / 2 - 0.07), 0.1, rcz);
    addMesh(stagingGroup, new THREE.BoxGeometry(rw, 0.36, 0.14), oakMat, 0, 0.1, rcz + s * (rd / 2 - 0.07));
  }
  for (const sx of [-1, 1]) {
    addMesh(stagingGroup, new THREE.BoxGeometry(0.2, L.rackY - L.seaY + 0.3, 0.2), oakMat, sx * (rw / 2 - 0.3), -(L.rackY - L.seaY) / 2 - 0.1, rcz);
  }

  // Rain over the whole diorama (visuals mode)
  const dropCount = 420;
  const rainBase: number[] = [];
  for (let i = 0; i < dropCount; i++) rainBase.push((rnd() - 0.5) * 16, rnd() * 18, -21 + rnd() * 32);
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute('position', new THREE.Float32BufferAttribute(rainBase.slice(), 3));
  const rain = new THREE.Points(rainGeom, rainMat);
  rain.frustumCulled = false;
  rain.onBeforeRender = () => {
    const t = performance.now() / 1000;
    const p = rainGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dropCount; i++) {
      const y = (((rainBase[i * 3 + 1]! - t * 14) % 18) + 18) % 18;
      p.setXYZ(i, rainBase[i * 3]! - y * 0.08, y, rainBase[i * 3 + 2]!);
    }
    p.needsUpdate = true;
  };
  arena.add(rain);

  // Lightning: a cold flash now and then while the storm rages
  const lightning = new THREE.PointLight('#cfe3ff', 0, 60, 0.8);
  lightning.position.set(-4, 22, -10);
  arena.add(lightning);

  return simpleStageVisuals(arena, { group: stagingGroup, restPos: stagingRest }, {
    textures: [chartTex, swirlTex, seaTex, oakTex, deckTex, staveTex],
    theme: initialTheme,
    mode: initialMode,
    onTheme: (light) => {
      chartMat.color.set(light ? '#ffffff' : '#c9bfae');
      seaMat.color.set(light ? '#bfe0e8' : '#8fb4bf');
    },
    onMode: (visuals) => {
      animOn = visuals;
      rain.visible = visuals;
      lantern.visible = visuals;
    },
    poseKinematics(t, n) {
      poseShip(t, n);
      const s = swellAt(t, n);
      // Two flashes per swell cycle at most, the same every replay
      const phase = (t * 0.9) % 1;
      lightning.intensity = s > 0.5 && phase < 0.06 ? 900 * (1 - phase / 0.06) : 0;
      tentacles.forEach((m, k) => {
        m.rotation.z = s * 0.25 * Math.sin(t * 1.7 + k * 2.1);
        m.position.y = L.seaY + 0.9 + s * 0.6 * Math.sin(t * 1.3 + k);
      });
    },
  });
}
