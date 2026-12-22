import * as THREE from 'three';
import type { SimulatedDieTrack } from '../../physics/fairPhysicsEngine';

/** Small deterministic PRNG: stage props grow the same every time. Cosmetic only, never for outcomes. */
export function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** A canvas texture drawn by `draw`, in sRGB, optionally repeating. */
export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, rnd: () => number, w: number, h: number) => void,
  opts: { seed?: number; repeat?: [number, number] } = {}
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, seeded(opts.seed ?? 7), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return tex;
}

/** Speckled noise over a base colour: a quick stone, earth or plaster surface. */
export function speckleTexture(
  base: string,
  /** Colour of one speck, given a fresh random number in [0, 1). */
  speckle: (r: number) => string,
  count = 2600,
  opts: { seed?: number; repeat?: [number, number]; size?: number } = {}
): THREE.CanvasTexture {
  const size = opts.size ?? 256;
  return canvasTexture(
    size,
    size,
    (ctx, rnd) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = speckle(rnd());
        const s = 1 + rnd() * 3;
        ctx.fillRect(rnd() * size, rnd() * size, s, s);
      }
    },
    { seed: opts.seed, repeat: opts.repeat }
  );
}

/** Bleached linen plain weave with a woven red rhombus band near each long edge. */
export function linenTexture(opts: { repeat?: [number, number]; border?: boolean } = {}): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, _rnd, w, h) => {
      ctx.fillStyle = '#ebe1cb';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(120, 100, 70, 0.08)';
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
      if (opts.border !== false) {
        ctx.fillStyle = '#a3242b';
        for (const y of [14, h - 18]) {
          ctx.fillRect(0, y, w, 3);
          for (let x = 8; x < w; x += 16) {
            ctx.beginPath();
            ctx.moveTo(x, y - 7);
            ctx.lineTo(x + 5, y + 1.5);
            ctx.lineTo(x, y + 10);
            ctx.lineTo(x - 5, y + 1.5);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    },
    { repeat: opts.repeat }
  );
}

/** Wide planks with grain lines: a quick wood surface in any tint. */
export function plankTexture(base: string, grain: string, opts: { repeat?: [number, number]; seed?: number } = {}): THREE.CanvasTexture {
  return canvasTexture(
    256,
    256,
    (ctx, rnd, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const plankH = h / 4;
      for (let p = 0; p < 4; p++) {
        ctx.strokeStyle = grain;
        for (let i = 0; i < 9; i++) {
          ctx.globalAlpha = 0.18 + rnd() * 0.25;
          ctx.lineWidth = 1 + rnd() * 1.5;
          const y = p * plankH + rnd() * plankH;
          ctx.beginPath();
          ctx.moveTo(0, y);
          for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 2.5);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0, p * plankH, w, 2);
      }
      ctx.globalAlpha = 1;
    },
    { repeat: opts.repeat, seed: opts.seed }
  );
}

/** Adds an instanced mesh of `geom` at each pose, with optional per-instance colours. */
export function instanced(
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  poses: { pos: THREE.Vector3; rot?: THREE.Euler; scale?: THREE.Vector3 | number; color?: THREE.Color }[]
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geom, mat, Math.max(1, poses.length));
  mesh.count = poses.length;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  poses.forEach((p, i) => {
    q.setFromEuler(p.rot ?? new THREE.Euler());
    if (typeof p.scale === 'number') s.setScalar(p.scale);
    else if (p.scale) s.copy(p.scale);
    else s.set(1, 1, 1);
    mesh.setMatrixAt(i, m.compose(p.pos, q, s));
    if (p.color) mesh.setColorAt(i, p.color);
  });
  return mesh;
}

/** A mesh with shadows on, positioned, added to `parent`. */
export function addMesh(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { rot?: THREE.Euler; scale?: THREE.Vector3; cast?: boolean; receive?: boolean } = {}
): THREE.Mesh {
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  if (opts.rot) mesh.rotation.copy(opts.rot);
  if (opts.scale) mesh.scale.copy(opts.scale);
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

/** The visual twin of physicsKit's `tiltedSlab`: a slab whose top is y = cy + dydx·(x − cx) + dydz·(z − cz). */
export function tiltedSlabMesh(
  parent: THREE.Object3D,
  mat: THREE.Material,
  cx: number,
  cy: number,
  cz: number,
  dydx: number,
  dydz: number,
  halfX: number,
  halfZ: number,
  thick = 0.3
): THREE.Mesh {
  const n = new THREE.Vector3(-dydx, 1, -dydz).normalize();
  const ex = new THREE.Vector3(1, dydx, 0).normalize();
  const ez = new THREE.Vector3().crossVectors(ex, n).normalize();
  ex.crossVectors(n, ez).normalize();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(halfX * 2 * Math.hypot(1, dydx), thick, halfZ * 2 * Math.hypot(1, dydz)), mat);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, n, ez));
  mesh.position.set(cx - n.x * thick * 0.5, cy - n.y * thick * 0.5, cz - n.z * thick * 0.5);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** The common StageVisuals plumbing: dispose everything, swap theme/mode via callbacks. */
export function simpleStageVisuals(
  arenaGroup: THREE.Group,
  staging: { group: THREE.Group; restPos: THREE.Vector3 },
  opts: {
    textures: THREE.Texture[];
    onTheme?: (light: boolean) => void;
    onMode?: (visuals: boolean) => void;
    theme: 'light' | 'dark';
    mode: 'visuals' | 'performance';
    poseKinematics?: (tSec: number, n: number) => void;
    onRollStart?: (tracks: readonly SimulatedDieTrack[]) => void;
    cameraShake?: () => THREE.Vector3;
  }
) {
  let theme = opts.theme;
  let mode = opts.mode;
  opts.onTheme?.(theme === 'light');
  opts.onMode?.(mode === 'visuals');
  return {
    arenaGroup,
    staging,
    setTheme(next: 'light' | 'dark') {
      if (next === theme) return;
      theme = next;
      opts.onTheme?.(theme === 'light');
    },
    setGraphicsMode(next: 'visuals' | 'performance') {
      if (next === mode) return;
      mode = next;
      opts.onMode?.(mode === 'visuals');
    },
    poseKinematics: opts.poseKinematics,
    onRollStart: opts.onRollStart,
    cameraShake: opts.cameraShake,
    dispose() {
      arenaGroup.traverse((o) => disposeOf(o));
      staging.group.traverse((o) => disposeOf(o));
      for (const t of opts.textures) t.dispose();
    },
  };
}

function disposeOf(o: THREE.Object3D): void {
  const mesh = o as THREE.Mesh;
  if (mesh.geometry) mesh.geometry.dispose();
  const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
  if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
  else mat?.dispose();
}
