import * as THREE from 'three';
import { canvasTexture } from '../shared/visualKit';

/** Rough-cut stone blocks in running bond, with dark mortar and damp streaks. */
export function stoneBlockTexture(opts: { repeat?: [number, number]; seed?: number; base?: string } = {}): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#2a2622';
      ctx.fillRect(0, 0, w, h);
      const rows = 6;
      const rowH = h / rows;
      for (let r = 0; r < rows; r++) {
        const blockW = w / 3;
        const offset = r % 2 === 0 ? 0 : blockW / 2;
        for (let c = -1; c < 4; c++) {
          const x = c * blockW + offset;
          const shade = 0.75 + rnd() * 0.35;
          const base = new THREE.Color(opts.base ?? '#7d756a').multiplyScalar(shade);
          ctx.fillStyle = `#${base.getHexString()}`;
          ctx.fillRect(x + 3, r * rowH + 3, blockW - 6, rowH - 6);
          // Chisel speckle on each block
          for (let k = 0; k < 40; k++) {
            ctx.fillStyle = `rgba(${rnd() < 0.5 ? '20,18,16' : '210,200,185'},${0.08 + rnd() * 0.12})`;
            ctx.fillRect(x + 3 + rnd() * (blockW - 8), r * rowH + 3 + rnd() * (rowH - 8), 2, 2);
          }
        }
      }
      // Damp streaks running down from the mortar
      for (let k = 0; k < 14; k++) {
        const x = rnd() * w;
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(30,45,30,0.0)');
        g.addColorStop(0.5, 'rgba(30,45,30,0.22)');
        g.addColorStop(1, 'rgba(30,45,30,0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 3 + rnd() * 5, h);
      }
    },
    { seed: opts.seed ?? 11, repeat: opts.repeat }
  );
}

/** Irregular worn flagstones with dark joints. */
export function flagstoneTexture(opts: { repeat?: [number, number]; seed?: number } = {}): THREE.CanvasTexture {
  return canvasTexture(
    512,
    512,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = '#1f1c19';
      ctx.fillRect(0, 0, w, h);
      // Rows of slabs of random widths
      let y = 0;
      while (y < h) {
        const rowH = 70 + rnd() * 50;
        let x = -rnd() * 60;
        while (x < w) {
          const slabW = 80 + rnd() * 90;
          const shade = 0.7 + rnd() * 0.4;
          const c = new THREE.Color('#857c70').multiplyScalar(shade);
          ctx.fillStyle = `#${c.getHexString()}`;
          const inset = 4;
          ctx.beginPath();
          ctx.moveTo(x + inset + rnd() * 4, y + inset + rnd() * 4);
          ctx.lineTo(x + slabW - inset - rnd() * 4, y + inset + rnd() * 4);
          ctx.lineTo(x + slabW - inset - rnd() * 4, y + rowH - inset - rnd() * 4);
          ctx.lineTo(x + inset + rnd() * 4, y + rowH - inset - rnd() * 4);
          ctx.closePath();
          ctx.fill();
          for (let k = 0; k < 60; k++) {
            ctx.fillStyle = `rgba(${rnd() < 0.5 ? '25,22,20' : '200,190,175'},${0.06 + rnd() * 0.1})`;
            ctx.fillRect(x + rnd() * slabW, y + rnd() * rowH, 2 + rnd() * 3, 2);
          }
          x += slabW;
        }
        y += rowH;
      }
    },
    { seed: opts.seed ?? 5, repeat: opts.repeat }
  );
}

/** A flickering torch: an iron bracket, a pitch-soaked head and a flame with its own warm light. */
export interface Torch {
  group: THREE.Group;
  light: THREE.PointLight;
  flame: THREE.Mesh;
}

export function buildTorch(mats: { iron: THREE.Material; wood: THREE.Material }, flameMat: THREE.Material): Torch {
  const group = new THREE.Group();
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.5), mats.iron);
  bracket.position.set(0, 0, -0.25);
  group.add(bracket);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.9, 8), mats.wood);
  stick.rotation.x = 0.35;
  stick.position.set(0, 0.25, 0.05);
  group.add(stick);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 10), flameMat);
  flame.position.set(0, 0.85, 0.22);
  group.add(flame);
  const light = new THREE.PointLight('#ffa040', 14, 12, 1.6);
  light.position.set(0, 1.0, 0.35);
  group.add(light);
  return { group, light, flame };
}

/** Cheap deterministic flicker for torch `k` at time `t` (0.8–1.15). */
export function flicker(t: number, k: number): number {
  return 0.97 + 0.09 * Math.sin(t * 13.1 + k * 2.3) + 0.06 * Math.sin(t * 29.7 + k * 5.1);
}
