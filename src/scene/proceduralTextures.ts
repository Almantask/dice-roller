import * as THREE from 'three';
import { faceIndexToValue } from '../crypto/csprng';
import { getPolyhedronDef } from '../math/polyhedra';
import type { DiceMaterialSkin, PhysicalDieKind, ThemeMode } from '../types';

export const ATLAS_COLS = 5;
export const ATLAS_FACE_ROWS = 4; // Rows 0..3 hold up to 20 polyhedral faces
export const ATLAS_TOTAL_ROWS = 5; // Row 4 is a dedicated full-width rounded bevel & edge-wear trim strip!
const CELL_PX = 320; // 1600 x 1600 high-DPI PBR atlas

export interface DiePbrTextureSet {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  ormMap: THREE.DataTexture; // G = Roughness, B = Metalness (Three.js glTF standard)
  transmissionMap: THREE.DataTexture | null; // R = Transmission mask (used for Baltic Amber)
}

/**
 * Deterministic fast hash PRNG for repeatable organic surface micro-structure.
 */
function makeSeededRand(seed: number): () => number {
  let s = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Converts a single-channel grayscale height canvas (0..255) into a crisp tangent-space
 * THREE.DataTexture normal map via a 3x3 Sobel filter.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  wrapRepeat = false
): THREE.DataTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext('2d', { willReadFrequently: true })!;
  const src = ctx.getImageData(0, 0, w, h).data; // Read R channel
  const out = new Uint8Array(w * h * 4);

  const hAt = (x: number, y: number): number => {
    const cx = wrapRepeat ? ((x % w) + w) % w : x < 0 ? 0 : x >= w ? w - 1 : x;
    const cy = wrapRepeat ? ((y % h) + h) % h : y < 0 ? 0 : y >= h ? h - 1 : y;
    return src[(cy * w + cx) * 4]! / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Note: Canvas Y increases downward, while Three.js UV V increases upward!
      // Flipping dy sign ensures top-lit firelight illuminates bottom walls of carved grooves accurately!
      const tl = hAt(x - 1, y - 1);
      const tc = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const ml = hAt(x - 1, y);
      const mr = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const bc = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const dX = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dY = (tl + 2 * tc + tr - (bl + 2 * bc + br)) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      // Note DataTexture row 0 corresponds to bottom of UV (v=0) unless flipY=true
      const dstIdx = (y * w + x) * 4;
      out[dstIdx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[dstIdx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[dstIdx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[dstIdx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.flipY = true;
  tex.colorSpace = THREE.NoColorSpace;
  if (wrapRepeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws an authentic Baltic six-petalled segmented sun-rosette (šešiakampė saulutė).
 */
function drawBalticSunRosette(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  strokeStyle: string,
  lineWidth = 2.6
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.87, 0, Math.PI * 2);
  ctx.stroke();

  const petalR = radius * 0.87;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, petalR, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = cx + Math.cos(a) * petalR;
    const py = cy + Math.sin(a) * petalR;
    ctx.beginPath();
    ctx.arc(px, py, petalR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

/**
 * Draws a numeral (with optional 6/9 directional bar) onto any target canvas context
 * (used identically on Albedo, Height/Chisel Groove, Roughness/Metalness, and Transmission masks!).
 */
function strokeAndFillGlyph(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  fontPx: number,
  fillStyle: string,
  outerStrokeStyle: string | null,
  outerStrokeWidth: number,
  underlineAmbiguous: boolean
): void {
  ctx.save();
  ctx.font = `700 ${Math.round(fontPx)}px "Cinzel", Georgia, "Palatino Linotype", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (outerStrokeStyle && outerStrokeWidth > 0) {
    ctx.strokeStyle = outerStrokeStyle;
    ctx.lineWidth = outerStrokeWidth;
    ctx.strokeText(label, cx, cy);
  }
  ctx.fillStyle = fillStyle;
  ctx.fillText(label, cx, cy);

  if (underlineAmbiguous && (label === '6' || label === '9')) {
    const barW = fontPx * 0.42;
    const barY = cy + fontPx * 0.47;
    if (outerStrokeStyle && outerStrokeWidth > 0) {
      ctx.strokeStyle = outerStrokeStyle;
      ctx.lineWidth = Math.max(3, fontPx * 0.09) + outerStrokeWidth;
      ctx.beginPath();
      ctx.moveTo(cx - barW * 0.5, barY);
      ctx.lineTo(cx + barW * 0.5, barY);
      ctx.stroke();
    }
    ctx.strokeStyle = fillStyle;
    ctx.lineWidth = Math.max(3, fontPx * 0.09);
    ctx.beginPath();
    ctx.moveTo(cx - barW * 0.5, barY);
    ctx.lineTo(cx + barW * 0.5, barY);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Paints base surface material micro-detail across a rectangle onto Albedo, Height, and ORM canvases.
 */
function paintBaseSurfaceMaterial(
  albedoCtx: CanvasRenderingContext2D,
  heightCtx: CanvasRenderingContext2D,
  ormCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skin: DiceMaterialSkin,
  seed: number,
  isBevelStrip: boolean
): void {
  const rand = makeSeededRand(seed);

  albedoCtx.save();
  heightCtx.save();
  ormCtx.save();
  albedoCtx.beginPath();
  albedoCtx.rect(x, y, w, h);
  albedoCtx.clip();
  heightCtx.beginPath();
  heightCtx.rect(x, y, w, h);
  heightCtx.clip();
  ormCtx.beginPath();
  ormCtx.rect(x, y, w, h);
  ormCtx.clip();

  if (skin === 'bone') {
    // Aged Samogitian elk antler: creamy center with subtle warm marrow patina toward edges
    if (isBevelStrip) {
      albedoCtx.fillStyle = '#ede0c8';
      albedoCtx.fillRect(x, y, w, h);
      // Finger-polished smooth ivory bevels (low roughness G=56/255 ~ 0.22, metalness B=0)
      ormCtx.fillStyle = 'rgb(255, 56, 0)';
      ormCtx.fillRect(x, y, w, h);
    } else {
      const grad = albedoCtx.createRadialGradient(
        x + w * 0.46,
        y + h * 0.44,
        w * 0.08,
        x + w * 0.5,
        y + h * 0.5,
        w * 0.68
      );
      grad.addColorStop(0, '#ebe0ca');
      grad.addColorStop(0.72, '#dfd0b4');
      grad.addColorStop(1, '#c5ae89');
      albedoCtx.fillStyle = grad;
      albedoCtx.fillRect(x, y, w, h);

      // Satin bone face (roughness G=84/255 ~ 0.33, metalness B=0)
      ormCtx.fillStyle = 'rgb(255, 84, 0)';
      ormCtx.fillRect(x, y, w, h);
    }

    heightCtx.fillStyle = 'rgb(190, 190, 190)';
    heightCtx.fillRect(x, y, w, h);

    // Haversian bone canal micro-pores & organic mottling
    const poreCount = isBevelStrip ? 140 : 68;
    for (let i = 0; i < poreCount; i++) {
      const px = x + rand() * w;
      const py = y + rand() * h;
      const rx = 1.2 + rand() * 5.5;
      const ry = 0.6 + rand() * 1.6;
      const ang = (rand() - 0.5) * 0.45;

      albedoCtx.fillStyle = `rgba(96, 68, 42, ${0.06 + rand() * 0.09})`;
      albedoCtx.beginPath();
      albedoCtx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
      albedoCtx.fill();

      heightCtx.fillStyle = 'rgb(154, 154, 154)';
      heightCtx.beginPath();
      heightCtx.ellipse(px, py, rx * 0.85, ry * 0.85, ang, 0, Math.PI * 2);
      heightCtx.fill();

      // Pores are rougher (G=175)
      ormCtx.fillStyle = 'rgb(220, 175, 0)';
      ormCtx.beginPath();
      ormCtx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
      ormCtx.fill();
    }

    // Subtle hairline age craze line
    if (!isBevelStrip && rand() > 0.35) {
      const sx = x + rand() * w;
      const sy = y + rand() * h;
      albedoCtx.strokeStyle = 'rgba(85, 58, 35, 0.16)';
      albedoCtx.lineWidth = 1.1;
      heightCtx.strokeStyle = 'rgb(148, 148, 148)';
      heightCtx.lineWidth = 1.4;
      for (const c of [albedoCtx, heightCtx]) {
        c.beginPath();
        c.moveTo(sx, sy);
        c.quadraticCurveTo(sx + (rand() - 0.5) * 90, sy + (rand() - 0.5) * 90, sx + (rand() - 0.5) * 140, sy + (rand() - 0.5) * 140);
        c.stroke();
      }
    }
  } else if (skin === 'amber') {
    // Translucent Baltic succinite amber: rich golden-honey resin with glossy gemstone polish
    const grad = albedoCtx.createRadialGradient(
      x + w * 0.45,
      y + h * 0.42,
      w * 0.05,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.72
    );
    grad.addColorStop(0, '#f7b445');
    grad.addColorStop(0.6, '#df831c');
    grad.addColorStop(1, '#ad5108');
    albedoCtx.fillStyle = grad;
    albedoCtx.fillRect(x, y, w, h);

    // Internal cloudy amber resin wisps
    for (let i = 0; i < (isBevelStrip ? 30 : 14); i++) {
      albedoCtx.fillStyle = i % 2 === 0 ? 'rgba(255, 232, 148, 0.16)' : 'rgba(120, 38, 4, 0.14)';
      albedoCtx.beginPath();
      albedoCtx.arc(x + rand() * w, y + rand() * h, 12 + rand() * 34, 0, Math.PI * 2);
      albedoCtx.fill();
    }

    // Tiny dark prehistoric organic flecks
    albedoCtx.fillStyle = 'rgba(56, 18, 3, 0.35)';
    for (let i = 0; i < (isBevelStrip ? 35 : 16); i++) {
      albedoCtx.beginPath();
      albedoCtx.arc(x + rand() * w, y + rand() * h, 0.9 + rand() * 2.4, 0, Math.PI * 2);
      albedoCtx.fill();
    }

    // Ultra-smooth gemstone surface (height=195, roughness G=18/255 ~ 0.07, metalness B=0)
    heightCtx.fillStyle = 'rgb(195, 195, 195)';
    heightCtx.fillRect(x, y, w, h);
    ormCtx.fillStyle = 'rgb(255, 18, 0)';
    ormCtx.fillRect(x, y, w, h);
  } else if (skin === 'iron') {
    // XIVth-century forged bog-iron & burnished Baltic bronze trim
    if (isBevelStrip) {
      // Worn steel-bronze edge highlights!
      const bGrad = albedoCtx.createLinearGradient(x, y, x, y + h);
      bGrad.addColorStop(0, '#6e6459');
      bGrad.addColorStop(0.5, '#b88c52');
      bGrad.addColorStop(1, '#5d5752');
      albedoCtx.fillStyle = bGrad;
      albedoCtx.fillRect(x, y, w, h);

      heightCtx.fillStyle = 'rgb(192, 192, 192)';
      heightCtx.fillRect(x, y, w, h);

      // Polished metallic edge (roughness G=58 ~ 0.23, metalness B=238 ~ 0.93)
      ormCtx.fillStyle = 'rgb(255, 58, 238)';
      ormCtx.fillRect(x, y, w, h);
    } else {
      const grad = albedoCtx.createRadialGradient(
        x + w * 0.5,
        y + h * 0.5,
        w * 0.1,
        x + w * 0.5,
        y + h * 0.5,
        w * 0.7
      );
      grad.addColorStop(0, '#3a3f47');
      grad.addColorStop(1, '#22262c');
      albedoCtx.fillStyle = grad;
      albedoCtx.fillRect(x, y, w, h);

      heightCtx.fillStyle = 'rgb(188, 188, 188)';
      heightCtx.fillRect(x, y, w, h);

      // Forged iron face (roughness G=112 ~ 0.44, metalness B=208 ~ 0.82)
      ormCtx.fillStyle = 'rgb(255, 112, 208)';
      ormCtx.fillRect(x, y, w, h);

      // Blacksmith hammer peen dimples in height + roughness!
      for (let i = 0; i < 42; i++) {
        const px = x + rand() * w;
        const py = y + rand() * h;
        const pr = 6 + rand() * 16;
        const hGrad = heightCtx.createRadialGradient(px, py, 1, px, py, pr);
        hGrad.addColorStop(0, 'rgb(166, 166, 166)');
        hGrad.addColorStop(1, 'rgba(188, 188, 188, 0)');
        heightCtx.fillStyle = hGrad;
        heightCtx.beginPath();
        heightCtx.arc(px, py, pr, 0, Math.PI * 2);
        heightCtx.fill();

        albedoCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(160,175,195,0.05)';
        albedoCtx.beginPath();
        albedoCtx.arc(px, py, pr * 0.85, 0, Math.PI * 2);
        albedoCtx.fill();
      }
    }

    // Fine battle/table micro-scratches catching specular light
    const scratchCount = isBevelStrip ? 65 : 22;
    for (let i = 0; i < scratchCount; i++) {
      const sx = x + rand() * w;
      const sy = y + rand() * h;
      const ang = rand() * Math.PI * 2;
      const len = 8 + rand() * 28;
      const ex = sx + Math.cos(ang) * len;
      const ey = sy + Math.sin(ang) * len;

      heightCtx.strokeStyle = 'rgb(164, 164, 164)';
      heightCtx.lineWidth = 1.0;
      heightCtx.beginPath();
      heightCtx.moveTo(sx, sy);
      heightCtx.lineTo(ex, ey);
      heightCtx.stroke();

      ormCtx.strokeStyle = 'rgb(255, 48, 245)';
      ormCtx.lineWidth = 1.2;
      ormCtx.beginPath();
      ormCtx.moveTo(sx, sy);
      ormCtx.lineTo(ex, ey);
      ormCtx.stroke();
    }
  } else if (skin === 'oak') {
    // Ancient black/brown Lithuanian bog-oak with carved wood-vessel pores
    albedoCtx.fillStyle = isBevelStrip ? '#382519' : '#291b12';
    albedoCtx.fillRect(x, y, w, h);

    heightCtx.fillStyle = 'rgb(190, 190, 190)';
    heightCtx.fillRect(x, y, w, h);

    // Beeswaxed hardwood base (roughness G=126 ~ 0.49, bevel smoother G=92 ~ 0.36, metalness B=0)
    ormCtx.fillStyle = isBevelStrip ? 'rgb(255, 92, 0)' : 'rgb(255, 126, 0)';
    ormCtx.fillRect(x, y, w, h);

    const grainLines = isBevelStrip ? 32 : 44;
    for (let i = 0; i < grainLines; i++) {
      const gy = y + (i / grainLines) * h + (rand() - 0.5) * 5;
      const dark = i % 3 === 0;
      albedoCtx.strokeStyle = dark ? 'rgba(12, 7, 4, 0.42)' : 'rgba(74, 49, 32, 0.24)';
      albedoCtx.lineWidth = dark ? 2.2 : 1.4;
      albedoCtx.beginPath();
      albedoCtx.moveTo(x, gy);
      albedoCtx.bezierCurveTo(
        x + w * 0.33,
        gy + (rand() - 0.5) * 14,
        x + w * 0.66,
        gy + (rand() - 0.5) * 14,
        x + w,
        gy + (rand() - 0.5) * 8
      );
      albedoCtx.stroke();

      if (dark) {
        heightCtx.strokeStyle = 'rgb(156, 156, 156)';
        heightCtx.lineWidth = 2.0;
        heightCtx.beginPath();
        heightCtx.moveTo(x, gy);
        heightCtx.bezierCurveTo(
          x + w * 0.33,
          gy + (rand() - 0.5) * 14,
          x + w * 0.66,
          gy + (rand() - 0.5) * 14,
          x + w,
          gy + (rand() - 0.5) * 8
        );
        heightCtx.stroke();

        ormCtx.strokeStyle = 'rgb(220, 198, 0)';
        ormCtx.lineWidth = 2.0;
        ormCtx.beginPath();
        ormCtx.moveTo(x, gy);
        ormCtx.lineTo(x + w, gy);
        ormCtx.stroke();
      }
    }
  } else if (skin === 'white_amber') {
    // Royal Baltic White / Butterscotch Amber (Karališkasis Gintaras): milky ivory-gold swirls
    const grad = albedoCtx.createRadialGradient(
      x + w * 0.44,
      y + h * 0.42,
      w * 0.08,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.72
    );
    grad.addColorStop(0, '#fcf3de');
    grad.addColorStop(0.58, '#f0cb7d');
    grad.addColorStop(1, '#cf8829');
    albedoCtx.fillStyle = grad;
    albedoCtx.fillRect(x, y, w, h);

    // Marbled creamy-white & golden honey bands
    for (let i = 0; i < (isBevelStrip ? 38 : 22); i++) {
      albedoCtx.strokeStyle =
        i % 2 === 0 ? 'rgba(255, 252, 244, 0.34)' : 'rgba(196, 112, 20, 0.20)';
      albedoCtx.lineWidth = 4 + rand() * 14;
      const sy = y + rand() * h;
      albedoCtx.beginPath();
      albedoCtx.moveTo(x, sy);
      albedoCtx.bezierCurveTo(
        x + w * 0.35,
        sy + (rand() - 0.5) * 48,
        x + w * 0.65,
        sy + (rand() - 0.5) * 48,
        x + w,
        sy + (rand() - 0.5) * 24
      );
      albedoCtx.stroke();
    }

    heightCtx.fillStyle = 'rgb(194, 194, 194)';
    heightCtx.fillRect(x, y, w, h);
    ormCtx.fillStyle = 'rgb(255, 24, 0)'; // Glossy tumbled resin (roughness ~ 0.09)
    ormCtx.fillRect(x, y, w, h);
  } else if (skin === 'silver') {
    // XIVth-century Baltic Silversmith Craft (Sidabras ir Juodsidabris)
    const grad = albedoCtx.createRadialGradient(
      x + w * 0.46,
      y + h * 0.44,
      w * 0.08,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.72
    );
    grad.addColorStop(0, isBevelStrip ? '#eef3f8' : '#e2e8ef');
    grad.addColorStop(0.75, '#b8c2ce');
    grad.addColorStop(1, '#848f9c');
    albedoCtx.fillStyle = grad;
    albedoCtx.fillRect(x, y, w, h);

    heightCtx.fillStyle = 'rgb(192, 192, 192)';
    heightCtx.fillRect(x, y, w, h);

    // Bright sterling silver (roughness G=52 ~ 0.20, metalness B=244 ~ 0.96)
    ormCtx.fillStyle = isBevelStrip ? 'rgb(255, 38, 250)' : 'rgb(255, 54, 244)';
    ormCtx.fillRect(x, y, w, h);

    // Fine silversmith planishing facets & micro-scratches
    for (let i = 0; i < (isBevelStrip ? 50 : 26); i++) {
      const sx = x + rand() * w;
      const sy = y + rand() * h;
      const ang = rand() * Math.PI * 2;
      const len = 10 + rand() * 32;
      heightCtx.strokeStyle = 'rgb(174, 174, 174)';
      heightCtx.lineWidth = 0.9;
      heightCtx.beginPath();
      heightCtx.moveTo(sx, sy);
      heightCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
      heightCtx.stroke();
    }
  } else if (skin === 'jade_stone') {
    // Polished Baltic Serpentinite / Žalčio Akmuo (Moss Jasper) with golden pyrite veins
    const grad = albedoCtx.createRadialGradient(
      x + w * 0.45,
      y + h * 0.45,
      w * 0.08,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.72
    );
    grad.addColorStop(0, isBevelStrip ? '#2e5941' : '#244734');
    grad.addColorStop(0.68, '#173022');
    grad.addColorStop(1, '#0d1d14');
    albedoCtx.fillStyle = grad;
    albedoCtx.fillRect(x, y, w, h);

    heightCtx.fillStyle = 'rgb(192, 192, 192)';
    heightCtx.fillRect(x, y, w, h);
    ormCtx.fillStyle = 'rgb(255, 38, 0)'; // Lapidary polished stone (roughness ~ 0.15)
    ormCtx.fillRect(x, y, w, h);

    // Mineral celadon clouds & golden-pyrite fracture veins
    for (let i = 0; i < 16; i++) {
      albedoCtx.fillStyle = i % 2 === 0 ? 'rgba(92, 168, 122, 0.12)' : 'rgba(8, 18, 12, 0.22)';
      albedoCtx.beginPath();
      albedoCtx.arc(x + rand() * w, y + rand() * h, 10 + rand() * 32, 0, Math.PI * 2);
      albedoCtx.fill();
    }
    for (let v = 0; v < (isBevelStrip ? 14 : 6); v++) {
      const vx = x + rand() * w;
      const vy = y + rand() * h;
      const mx = vx + (rand() - 0.5) * 90;
      const my = vy + (rand() - 0.5) * 90;
      const ex = mx + (rand() - 0.5) * 90;
      const ey = my + (rand() - 0.5) * 90;

      albedoCtx.strokeStyle = v % 2 === 0 ? 'rgba(218, 178, 92, 0.42)' : 'rgba(130, 195, 152, 0.28)';
      albedoCtx.lineWidth = 1.4;
      albedoCtx.beginPath();
      albedoCtx.moveTo(vx, vy);
      albedoCtx.quadraticCurveTo(mx, my, ex, ey);
      albedoCtx.stroke();

      if (v % 2 === 0) {
        ormCtx.strokeStyle = 'rgb(255, 45, 220)'; // Metallic pyrite glint in vein!
        ormCtx.lineWidth = 1.4;
        ormCtx.beginPath();
        ormCtx.moveTo(vx, vy);
        ormCtx.quadraticCurveTo(mx, my, ex, ey);
        ormCtx.stroke();
      }
    }
  } else if (skin === 'crimson_horn') {
    // Madder-Dyed Oxblood Aurochs Horn & Brass (Dažytas Ragas)
    const grad = albedoCtx.createRadialGradient(
      x + w * 0.45,
      y + h * 0.42,
      w * 0.08,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.72
    );
    grad.addColorStop(0, isBevelStrip ? '#7d221c' : '#691b16');
    grad.addColorStop(0.65, '#3d0e0b');
    grad.addColorStop(1, '#1f0605');
    albedoCtx.fillStyle = grad;
    albedoCtx.fillRect(x, y, w, h);

    heightCtx.fillStyle = 'rgb(190, 190, 190)';
    heightCtx.fillRect(x, y, w, h);
    ormCtx.fillStyle = 'rgb(255, 62, 0)'; // Polished keratin horn (roughness ~ 0.24)
    ormCtx.fillRect(x, y, w, h);

    // Fibrous keratin horn striations
    for (let i = 0; i < 36; i++) {
      const gy = y + (i / 36) * h + (rand() - 0.5) * 4;
      albedoCtx.strokeStyle =
        i % 3 === 0 ? 'rgba(175, 58, 42, 0.22)' : 'rgba(15, 3, 2, 0.32)';
      albedoCtx.lineWidth = 1.3;
      albedoCtx.beginPath();
      albedoCtx.moveTo(x, gy);
      albedoCtx.lineTo(x + w, gy + (rand() - 0.5) * 10);
      albedoCtx.stroke();

      heightCtx.strokeStyle = 'rgb(176, 176, 176)';
      heightCtx.lineWidth = 1.0;
      heightCtx.beginPath();
      heightCtx.moveTo(x, gy);
      heightCtx.lineTo(x + w, gy + (rand() - 0.5) * 10);
      heightCtx.stroke();
    }
  }

  albedoCtx.restore();
  heightCtx.restore();
  ormCtx.restore();
}

interface EngraveStyle {
  albedoFill: string;
  albedoHalo: string;
  ormFill: string; // rgb(AO, Roughness, Metalness)
  chiselOuterDepth: string; // Grayscale height for outer bevel slope
  chiselInnerDepth: string; // Grayscale height for inner groove floor
  opaqueInlay: boolean; // Blocks transmission on amber/white_amber
}

function getEngraveStyle(skin: DiceMaterialSkin, variant: 'normal' | 'crit20' | 'crit1'): EngraveStyle {
  if (skin === 'bone') {
    return {
      albedoFill: variant === 'crit20' ? '#8c1f15' : variant === 'crit1' ? '#2e3640' : '#20130b',
      albedoHalo: 'rgba(54, 34, 18, 0.32)',
      ormFill: 'rgb(180, 224, 0)',
      chiselOuterDepth: 'rgb(122, 122, 122)',
      chiselInnerDepth: 'rgb(52, 52, 52)',
      opaqueInlay: false,
    };
  }
  if (skin === 'amber') {
    return {
      albedoFill: variant === 'crit20' ? '#fff0b3' : variant === 'crit1' ? '#d4b48c' : '#f2c46d',
      albedoHalo: 'rgba(72, 26, 2, 0.55)',
      ormFill: 'rgb(255, 48, 245)',
      chiselOuterDepth: 'rgb(132, 132, 132)',
      chiselInnerDepth: 'rgb(88, 88, 88)',
      opaqueInlay: true,
    };
  }
  if (skin === 'white_amber') {
    return {
      albedoFill: variant === 'crit20' ? '#8f1e14' : variant === 'crit1' ? '#4a3d33' : '#59230e',
      albedoHalo: 'rgba(120, 62, 12, 0.38)',
      ormFill: 'rgb(235, 68, 195)', // Antique copper-bronze inlay
      chiselOuterDepth: 'rgb(130, 130, 130)',
      chiselInnerDepth: 'rgb(74, 74, 74)',
      opaqueInlay: true,
    };
  }
  if (skin === 'iron') {
    return {
      albedoFill: variant === 'crit20' ? '#ffe082' : variant === 'crit1' ? '#9cb2c9' : '#e3ab56',
      albedoHalo: 'rgba(10, 10, 12, 0.65)',
      ormFill: 'rgb(255, 42, 250)',
      chiselOuterDepth: 'rgb(128, 128, 128)',
      chiselInnerDepth: 'rgb(96, 96, 96)',
      opaqueInlay: false,
    };
  }
  if (skin === 'silver') {
    // Deep black sulfur-niello inlay (with electrum gold for Natural 20!)
    return {
      albedoFill: variant === 'crit20' ? '#f5be4f' : variant === 'crit1' ? '#3a4a5e' : '#15181d',
      albedoHalo: 'rgba(30, 35, 42, 0.48)',
      ormFill: variant === 'crit20' ? 'rgb(255, 42, 250)' : 'rgb(200, 128, 70)',
      chiselOuterDepth: 'rgb(126, 126, 126)',
      chiselInnerDepth: 'rgb(64, 64, 64)',
      opaqueInlay: false,
    };
  }
  if (skin === 'jade_stone') {
    return {
      albedoFill: variant === 'crit20' ? '#ffe494' : variant === 'crit1' ? '#9db8ad' : '#ebb65b',
      albedoHalo: 'rgba(6, 16, 10, 0.68)',
      ormFill: 'rgb(255, 44, 246)', // Copper-gold inlay
      chiselOuterDepth: 'rgb(128, 128, 128)',
      chiselInnerDepth: 'rgb(84, 84, 84)',
      opaqueInlay: false,
    };
  }
  if (skin === 'crimson_horn') {
    return {
      albedoFill: variant === 'crit20' ? '#fff0a6' : variant === 'crit1' ? '#b89f9d' : '#f0c265',
      albedoHalo: 'rgba(20, 4, 3, 0.72)',
      ormFill: 'rgb(255, 44, 248)', // Burnished brass inlay
      chiselOuterDepth: 'rgb(128, 128, 128)',
      chiselInnerDepth: 'rgb(84, 84, 84)',
      opaqueInlay: false,
    };
  }
  // Sacred Smoked Oak -> hammered silver/pewter inlay (electrum gold on Nat 20)
  return {
    albedoFill: variant === 'crit20' ? '#f5c76b' : variant === 'crit1' ? '#8996a3' : '#dce2e8',
    albedoHalo: 'rgba(8, 5, 3, 0.72)',
    ormFill: 'rgb(255, 52, 238)',
    chiselOuterDepth: 'rgb(124, 124, 124)',
    chiselInnerDepth: 'rgb(86, 86, 86)',
    opaqueInlay: false,
  };
}

const DIE_PBR_CACHE = new Map<string, DiePbrTextureSet>();

export function getDiePbrTextures(kind: PhysicalDieKind, skin: DiceMaterialSkin): DiePbrTextureSet {
  const key = `${kind}:${skin}`;
  const cached = DIE_PBR_CACHE.get(key);
  if (cached) return cached;

  const W = ATLAS_COLS * CELL_PX;
  const H = ATLAS_TOTAL_ROWS * CELL_PX;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  const albedoCtx = albedoCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = W;
  heightCanvas.height = H;
  const heightCtx = heightCanvas.getContext('2d')!;

  const ormCanvas = document.createElement('canvas');
  ormCanvas.width = W;
  ormCanvas.height = H;
  const ormCtx = ormCanvas.getContext('2d', { willReadFrequently: true })!;

  let transCanvas: HTMLCanvasElement | null = null;
  let transCtx: CanvasRenderingContext2D | null = null;
  if (skin === 'amber' || skin === 'white_amber') {
    transCanvas = document.createElement('canvas');
    transCanvas.width = W;
    transCanvas.height = H;
    transCtx = transCanvas.getContext('2d', { willReadFrequently: true })!;
    transCtx.fillStyle = '#ffffff';
    transCtx.fillRect(0, 0, W, H);
  }

  // Paint Row 4 (bottom strip: y = 4 * CELL_PX .. 5 * CELL_PX) as seamless Bevel & Corner Trim Strip!
  paintBaseSurfaceMaterial(
    albedoCtx,
    heightCtx,
    ormCtx,
    0,
    ATLAS_FACE_ROWS * CELL_PX,
    W,
    CELL_PX,
    skin,
    9001,
    true
  );

  // Also prefill unused face cells so mipmaps never bleed black
  paintBaseSurfaceMaterial(albedoCtx, heightCtx, ormCtx, 0, 0, W, ATLAS_FACE_ROWS * CELL_PX, skin, 42, true);

  const def = getPolyhedronDef(kind);

  for (let f = 0; f < def.sides; f++) {
    const col = f % ATLAS_COLS;
    const row = Math.floor(f / ATLAS_COLS);
    const ox = col * CELL_PX;
    const oy = row * CELL_PX;
    const cx = ox + CELL_PX * 0.5;
    const cy = oy + CELL_PX * 0.5;

    paintBaseSurfaceMaterial(albedoCtx, heightCtx, ormCtx, ox, oy, CELL_PX, CELL_PX, skin, f + 101, false);

    if (kind === 'd4') {
      const face = def.faces[f]!;
      const style = getEngraveStyle(skin, 'normal');

      // Engraved inner triangle border across Albedo, Height, ORM, and Transmission
      const drawTriBorder = (ctx: CanvasRenderingContext2D, stroke: string, lw: number) => {
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let vi = 0; vi < 3; vi++) {
          const vIdx = face.vertexIndices[vi]!;
          const rel = def.vertices[vIdx]!.clone().sub(face.center);
          const px = cx + (rel.dot(face.tangentU) / def.circumradius) * (CELL_PX * 0.36);
          const py = cy - (rel.dot(face.tangentV) / def.circumradius) * (CELL_PX * 0.36);
          if (vi === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      };

      drawTriBorder(heightCtx, style.chiselOuterDepth, 5.5);
      drawTriBorder(heightCtx, style.chiselInnerDepth, 2.4);
      drawTriBorder(albedoCtx, style.albedoHalo, 4.5);
      drawTriBorder(albedoCtx, style.albedoFill, 2.2);
      drawTriBorder(ormCtx, style.ormFill, 2.8);
      if (transCtx && style.opaqueInlay) {
        drawTriBorder(transCtx, '#101010', 2.8);
      }

      for (const vIdx of face.vertexIndices) {
        const rel = def.vertices[vIdx]!.clone().sub(face.center);
        const ux = rel.dot(face.tangentU);
        const uy = rel.dot(face.tangentV);
        const len = Math.hypot(ux, uy) || 1;
        const nx = ux / len;
        const ny = uy / len;
        const distPx = CELL_PX * 0.245;
        const tx = cx + nx * distPx;
        const ty = cy - ny * distPx;
        const angle = Math.atan2(nx, ny);
        const glyph = String(vIdx + 1);

        for (const pass of ['height', 'albedo', 'orm', 'trans'] as const) {
          const targetCtx =
            pass === 'height'
              ? heightCtx
              : pass === 'albedo'
                ? albedoCtx
                : pass === 'orm'
                  ? ormCtx
                  : transCtx;
          if (!targetCtx) continue;

          targetCtx.save();
          targetCtx.translate(tx, ty);
          targetCtx.rotate(angle);
          if (pass === 'height') {
            strokeAndFillGlyph(targetCtx, glyph, 0, 0, 56, style.chiselInnerDepth, style.chiselOuterDepth, 5.5, false);
          } else if (pass === 'albedo') {
            strokeAndFillGlyph(targetCtx, glyph, 0, 0, 56, style.albedoFill, style.albedoHalo, 3.5, false);
          } else if (pass === 'orm') {
            strokeAndFillGlyph(targetCtx, glyph, 0, 0, 56, style.ormFill, style.ormFill, 1.5, false);
          } else if (style.opaqueInlay) {
            strokeAndFillGlyph(targetCtx, glyph, 0, 0, 56, '#000000', '#000000', 1.5, false);
          }
          targetCtx.restore();
        }
      }
    } else {
      const { label } = faceIndexToValue(kind, f);
      const isNat20 = kind === 'd20' && f === 19;
      const isNat1 = kind === 'd20' && f === 0;
      const variant = isNat20 ? 'crit20' : isNat1 ? 'crit1' : 'normal';
      const style = getEngraveStyle(skin, variant);

      // Chiseled ornament ring or six-petalled Baltic sun-rosette
      if (isNat20) {
        drawBalticSunRosette(heightCtx, cx, cy, CELL_PX * 0.345, style.chiselOuterDepth, 5.2);
        drawBalticSunRosette(heightCtx, cx, cy, CELL_PX * 0.345, style.chiselInnerDepth, 2.4);
        drawBalticSunRosette(albedoCtx, cx, cy, CELL_PX * 0.345, style.albedoFill, 2.6);
        drawBalticSunRosette(ormCtx, cx, cy, CELL_PX * 0.345, style.ormFill, 2.8);
        if (transCtx && style.opaqueInlay) {
          drawBalticSunRosette(transCtx, cx, cy, CELL_PX * 0.345, '#000000', 2.8);
        }
      } else {
        const ringR = CELL_PX * (kind === 'd6' ? 0.36 : 0.325);
        const drawRing = (ctx: CanvasRenderingContext2D, stroke: string, lw: number, dashed: boolean) => {
          ctx.save();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          if (dashed) ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        };
        drawRing(heightCtx, style.chiselOuterDepth, 4.6, isNat1);
        drawRing(heightCtx, style.chiselInnerDepth, 2.0, isNat1);
        drawRing(albedoCtx, style.albedoHalo, 3.6, isNat1);
        drawRing(
          albedoCtx,
          skin === 'bone' ? 'rgba(64, 40, 22, 0.52)' : style.albedoFill,
          1.9,
          isNat1
        );
        drawRing(ormCtx, style.ormFill, 2.2, isNat1);
        if (transCtx && style.opaqueInlay) {
          drawRing(transCtx, '#181818', 2.2, isNat1);
        }
      }

      const fontPx =
        kind === 'd6'
          ? 116
          : kind === 'd8' || kind === 'd12'
            ? 92
            : kind === 'd10x'
              ? 72
              : kind === 'd10' || kind === 'd10u'
                ? 82
                : 70;
      const yNudge = kind === 'd10' || kind === 'd10x' || kind === 'd10u' ? 10 : 0;
      const underline = kind !== 'd6';

      strokeAndFillGlyph(
        heightCtx,
        label,
        cx,
        cy + yNudge,
        fontPx,
        style.chiselInnerDepth,
        style.chiselOuterDepth,
        6.5,
        underline
      );
      strokeAndFillGlyph(
        albedoCtx,
        label,
        cx,
        cy + yNudge,
        fontPx,
        style.albedoFill,
        style.albedoHalo,
        4.2,
        underline
      );
      strokeAndFillGlyph(ormCtx, label, cx, cy + yNudge, fontPx, style.ormFill, style.ormFill, 1.8, underline);
      if (transCtx && style.opaqueInlay) {
        strokeAndFillGlyph(transCtx, label, cx, cy + yNudge, fontPx, '#000000', '#000000', 2.0, underline);
      }
    }
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = 8;
  albedoMap.needsUpdate = true;

  const normalStrength = skin === 'iron' ? 2.4 : skin === 'oak' ? 2.2 : skin === 'bone' ? 2.1 : 1.8;
  const normalMap = heightCanvasToNormalTexture(heightCanvas, normalStrength, false);

  const ormRaw = new Uint8Array(ormCtx.getImageData(0, 0, W, H).data);
  const ormMap = new THREE.DataTexture(ormRaw, W, H, THREE.RGBAFormat);
  ormMap.flipY = true;
  ormMap.colorSpace = THREE.NoColorSpace;
  ormMap.anisotropy = 8;
  ormMap.generateMipmaps = true;
  ormMap.minFilter = THREE.LinearMipmapLinearFilter;
  ormMap.magFilter = THREE.LinearFilter;
  ormMap.needsUpdate = true;

  let transmissionMap: THREE.DataTexture | null = null;
  if (transCtx) {
    const transRaw = new Uint8Array(transCtx.getImageData(0, 0, W, H).data);
    transmissionMap = new THREE.DataTexture(transRaw, W, H, THREE.RGBAFormat);
    transmissionMap.flipY = true;
    transmissionMap.colorSpace = THREE.NoColorSpace;
    transmissionMap.generateMipmaps = true;
    transmissionMap.minFilter = THREE.LinearMipmapLinearFilter;
    transmissionMap.magFilter = THREE.LinearFilter;
    transmissionMap.needsUpdate = true;
  }

  const result: DiePbrTextureSet = {
    albedoMap,
    normalMap,
    ormMap,
    transmissionMap,
  };
  DIE_PBR_CACHE.set(key, result);
  return result;
}

/**
 * Generates procedural XIVth-century oak plank albedo + normal maps (dark peat bog-oak vs sunlit natural oak).
 */
export function createBogOakPlankTextures(theme: ThemeMode = 'dark'): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = 1024;
  hCanvas.height = 1024;
  const hCtx = hCanvas.getContext('2d')!;

  ctx.fillStyle = theme === 'light' ? '#7a583b' : '#201610';
  ctx.fillRect(0, 0, 1024, 1024);
  hCtx.fillStyle = 'rgb(185,185,185)';
  hCtx.fillRect(0, 0, 1024, 1024);

  const plankCount = 6;
  const plankH = 1024 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    if (theme === 'light') {
      const r = 138 + ((p * 11) % 18);
      const g = 102 + ((p * 9) % 14);
      const b = 68 + ((p * 7) % 12);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    } else {
      const tone = 25 + ((p * 7) % 12);
      ctx.fillStyle = `rgb(${tone + 11}, ${tone}, ${Math.max(11, tone - 8)})`;
    }
    ctx.fillRect(0, y0 + 2, 1024, plankH - 4);

    for (let g = 0; g < 64; g++) {
      const gy = y0 + 4 + (g / 64) * (plankH - 8);
      ctx.strokeStyle =
        theme === 'light'
          ? g % 3 === 0
            ? 'rgba(62, 38, 20, 0.28)'
            : 'rgba(210, 175, 132, 0.22)'
          : g % 3 === 0
            ? 'rgba(9, 5, 3, 0.38)'
            : 'rgba(72, 50, 35, 0.19)';
      ctx.lineWidth = 1 + (g % 3);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(340, gy + Math.sin(g + p) * 7, 680, gy - Math.cos(g) * 7, 1024, gy);
      ctx.stroke();

      hCtx.strokeStyle = g % 3 === 0 ? 'rgb(154,154,154)' : 'rgb(198,198,198)';
      hCtx.lineWidth = 1 + (g % 2);
      hCtx.beginPath();
      hCtx.moveTo(0, gy);
      hCtx.bezierCurveTo(340, gy + Math.sin(g + p) * 7, 680, gy - Math.cos(g) * 7, 1024, gy);
      hCtx.stroke();
    }

    // Recessed plank seam
    ctx.fillStyle = theme === 'light' ? '#3d2817' : '#0b0705';
    ctx.fillRect(0, y0, 1024, 4);
    hCtx.fillStyle = 'rgb(70,70,70)';
    hCtx.fillRect(0, y0, 1024, 5);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 1.8, true);
  return { map, normalMap };
}

/**
 * Generates the Samogitian woven wool/flax throwing mat + fabric weave normal map
 * (charcoal wool in dark mode vs warm unbleached Baltic flax linen in light mode).
 */
export function createSamogitianMatTextures(theme: ThemeMode = 'dark'): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const W = 1280;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = W;
  hCanvas.height = H;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.fillStyle = 'rgb(175,175,175)';
  hCtx.fillRect(0, 0, W, H);

  const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 60, W * 0.5, H * 0.5, W * 0.62);
  if (theme === 'light') {
    bg.addColorStop(0, '#ded3bc');
    bg.addColorStop(0.7, '#cfc2a6');
    bg.addColorStop(1, '#baa98a');
  } else {
    bg.addColorStop(0, '#242721');
    bg.addColorStop(0.7, '#191b16');
    bg.addColorStop(1, '#11120f');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Tactile linen/wool cross-weave in both color and height!
  ctx.strokeStyle =
    theme === 'light' ? 'rgba(92, 70, 44, 0.065)' : 'rgba(220, 202, 170, 0.036)';
  ctx.lineWidth = 1.2;
  hCtx.strokeStyle = 'rgb(196,196,196)';
  hCtx.lineWidth = 1.5;
  for (let x = 0; x < W; x += 5) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(x, 0);
    hCtx.lineTo(x, H);
    hCtx.stroke();
  }
  for (let y = 0; y < H; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(W, y);
    hCtx.stroke();
  }

  drawBalticSunRosette(
    ctx,
    W * 0.5,
    H * 0.5,
    165,
    theme === 'light' ? 'rgba(138, 78, 28, 0.22)' : 'rgba(208, 156, 76, 0.15)',
    2.5
  );
  drawBalticSunRosette(
    ctx,
    W * 0.5,
    H * 0.5,
    92,
    theme === 'light' ? 'rgba(142, 38, 30, 0.20)' : 'rgba(162, 58, 44, 0.15)',
    1.8
  );

  const pad = 34;
  const band = 32;
  ctx.strokeStyle = '#7d231d';
  ctx.lineWidth = band;
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  // Raised embroidered tablet-woven ribbon (vijtinė juosta) relief in height map!
  hCtx.strokeStyle = 'rgb(218,218,218)';
  hCtx.lineWidth = band;
  hCtx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  ctx.strokeStyle = '#cc913b';
  ctx.lineWidth = 3;
  ctx.strokeRect(
    pad - band * 0.5 + 3,
    pad - band * 0.5 + 3,
    W - (pad - band * 0.5 + 3) * 2,
    H - (pad - band * 0.5 + 3) * 2
  );
  ctx.strokeRect(
    pad + band * 0.5 - 3,
    pad + band * 0.5 - 3,
    W - (pad + band * 0.5 - 3) * 2,
    H - (pad + band * 0.5 - 3) * 2
  );

  ctx.fillStyle = '#e2d3b5';
  hCtx.fillStyle = 'rgb(240,240,240)';
  const step = 36;
  for (let x = pad + step; x <= W - pad - step; x += step) {
    for (const cy of [pad, H - pad]) {
      for (const c of [ctx, hCtx]) {
        c.beginPath();
        c.moveTo(x, cy - 8);
        c.lineTo(x + 9, cy);
        c.lineTo(x, cy + 8);
        c.lineTo(x - 9, cy);
        c.closePath();
        c.fill();
      }
    }
  }
  for (let y = pad + step; y <= H - pad - step; y += step) {
    for (const cx of [pad, W - pad]) {
      for (const c of [ctx, hCtx]) {
        c.beginPath();
        c.moveTo(cx, y - 8);
        c.lineTo(cx + 8, y);
        c.lineTo(cx, y + 8);
        c.lineTo(cx - 8, y);
        c.closePath();
        c.fill();
      }
    }
  }

  for (const [cx, cy] of [
    [pad, pad],
    [W - pad, pad],
    [pad, H - pad],
    [W - pad, H - pad],
  ]) {
    ctx.fillStyle = '#20150e';
    ctx.beginPath();
    ctx.arc(cx!, cy!, 22, 0, Math.PI * 2);
    ctx.fill();
    drawBalticSunRosette(ctx, cx!, cy!, 18, '#d49b42', 1.8);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 1.35, false);
  return { map, normalMap };
}

/**
 * Generates cured elk-hide leather lining texture + pebbled grain normal map for the Gelda tray.
 */
export function createElkLeatherTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = 512;
  hCanvas.height = 1024;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.fillStyle = 'rgb(175,175,175)';
  hCtx.fillRect(0, 0, 512, 1024);

  const grad = ctx.createLinearGradient(0, 0, 512, 1024);
  grad.addColorStop(0, '#3d2417');
  grad.addColorStop(0.5, '#301b11');
  grad.addColorStop(1, '#25140c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 1024);

  for (let i = 0; i < 2200; i++) {
    const x = (i * 7919) % 512;
    const y = (i * 15401) % 1024;
    const r = 1.5 + (i % 4);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,215,180,0.035)' : 'rgba(0,0,0,0.14)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    hCtx.fillStyle = i % 2 === 0 ? 'rgb(198,198,198)' : 'rgb(154,154,154)';
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();
  }

  ctx.strokeStyle = '#c8ac7e';
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 472, 984);

  hCtx.strokeStyle = 'rgb(232,232,232)';
  hCtx.setLineDash([12, 8]);
  hCtx.lineWidth = 3.5;
  hCtx.strokeRect(20, 20, 472, 984);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 1.5, false);
  return { map, normalMap };
}

let CONTACT_AO_TEX: THREE.CanvasTexture | null = null;

/**
 * Soft radial ambient occlusion blob texture placed directly on the cloth/leather beneath each die
 * so resting dice feel physically weighted and grounded with zero light-leak.
 */
export function getContactShadowTexture(): THREE.CanvasTexture {
  if (CONTACT_AO_TEX) return CONTACT_AO_TEX;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(5, 3, 2, 0.78)');
  grad.addColorStop(0.48, 'rgba(8, 5, 3, 0.42)');
  grad.addColorStop(0.82, 'rgba(8, 5, 3, 0.10)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  CONTACT_AO_TEX = tex;
  return tex;
}
