import * as THREE from 'three';
import { cupRiseAt } from './layout';

/**
 * The procedural, articulated hands of Iš Saujos. Each hand is one skinned mesh (one draw call)
 * whose parts ride rigid bones: the palm on the hand bone, three phalanges per finger, the thumb's
 * metacarpal and two phalanges, and a wrist that bends smoothly into a forearm bone wearing a linen
 * sleeve. Everything is built in the cup's frame (origin at the cup's floor centre, fingers
 * pointing to -z, palms up): the right hand (side +1) has its thumb on the outside (+x) and its
 * little finger along the seam in the middle, the left hand mirrors it.
 *
 * Bone frames: +Y runs along the bone, +Z faces the palm side, +X is the joint's hinge, so a
 * positive rotation about X curls a finger towards the palm and a rotation about Z spreads it.
 */

/** Fingers from the thumb side in: index, middle, ring, little. */
const FINGERS = [
  { u: 2.12, z: -1.27, r: 0.285, lens: [1.12, 0.68, 0.5], fan: 0.05 },
  { u: 1.55, z: -1.36, r: 0.3, lens: [1.22, 0.76, 0.53], fan: 0.015 },
  { u: 0.99, z: -1.3, r: 0.28, lens: [1.15, 0.72, 0.51], fan: -0.02 },
  { u: 0.44, z: -1.13, r: 0.25, lens: [0.9, 0.55, 0.45], fan: -0.06 },
] as const;

const THUMB = { r: 0.33, lens: [1.2, 0.9, 0.7] } as const;

/** Where the wrist bends, and the elbow the forearm points at when the hands rest (cup frame, right hand). */
const WRIST = new THREE.Vector3(1.22, 0.16, 1.5);
export const ELBOW_REST = new THREE.Vector3(3.7, 2.5, 9.2);

const ROOT_POS = new THREE.Vector3(1.3, 0.1, 0.2);

/** Joint angles of one hand. Fingers are indexed index→little; `flex[f * 3 + j]` with j = MCP, PIP, DIP. */
export interface HandPose {
  flex: Float32Array;
  /** Outward spread of each finger (radians, towards the thumb side). */
  spread: Float32Array;
  /** Thumb: CMC flex, CMC swing out, MCP flex, IP flex (relative to the cupped bind pose). */
  thumb: Float32Array;
  /** The hand rolled outward (thumb side down) and slid apart from the other hand. */
  roll: number;
  apart: number;
}

export function createHandPose(): HandPose {
  return { flex: new Float32Array(12), spread: new Float32Array(4), thumb: new Float32Array(4), roll: 0, apart: 0 };
}

/** Cupped round the dice at rest. */
export const POSE_REST: HandPose = {
  flex: new Float32Array([0.22, 0.72, 0.42, 0.24, 0.74, 0.44, 0.27, 0.78, 0.46, 0.33, 0.84, 0.5]),
  spread: new Float32Array([-0.03, 0, 0.02, 0.05]),
  thumb: new Float32Array([0, 0, 0, 0]),
  roll: 0,
  apart: 0,
};

/** Closed tight over the dice while they are shaken. */
export const POSE_GRIP: HandPose = {
  flex: new Float32Array([0.38, 0.95, 0.6, 0.4, 0.98, 0.62, 0.43, 1.0, 0.62, 0.48, 1.04, 0.64]),
  spread: new Float32Array([-0.05, -0.01, 0.03, 0.07]),
  thumb: new Float32Array([0.16, 0.08, 0.2, 0.22]),
  roll: -0.04,
  apart: -0.04,
};

/** Flung open: fingers straightened and fanned, thumbs swung out, the hands parted. */
export const POSE_OPEN: HandPose = {
  flex: new Float32Array([-0.2, 0.1, 0.06, -0.18, 0.08, 0.05, -0.15, 0.1, 0.06, -0.12, 0.12, 0.08]),
  spread: new Float32Array([0.2, 0.07, -0.06, -0.2]),
  thumb: new Float32Array([-0.42, 0.38, -0.3, -0.25]),
  roll: 0.3,
  apart: 0.22,
};

export interface HandRig {
  mesh: THREE.SkinnedMesh;
  /** Applies joint angles and aims the forearm (and its sleeve) at `elbowLocal` (cup frame). */
  apply(pose: HandPose, elbowLocal: THREE.Vector3): void;
  geometries: THREE.BufferGeometry[];
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers

type Shape = (theta: number, phi: number, out: THREE.Vector3) => void;

/**
 * A closed surface over (theta in [0, π], phi in [0, 2π)) with a single vertex at each pole and
 * no seam, so computed normals are smooth everywhere. Faces point outward whatever the mirroring.
 */
function closedSurface(nLat: number, nLon: number, shape: Shape): THREE.BufferGeometry {
  const pos: number[] = [];
  const p = new THREE.Vector3();
  shape(0, 0, p);
  pos.push(p.x, p.y, p.z);
  for (let j = 1; j < nLat; j++) {
    for (let i = 0; i < nLon; i++) {
      shape((j / nLat) * Math.PI, (i / nLon) * Math.PI * 2, p);
      pos.push(p.x, p.y, p.z);
    }
  }
  shape(Math.PI, 0, p);
  pos.push(p.x, p.y, p.z);
  const last = pos.length / 3 - 1;
  const idx: number[] = [];
  const ring = (j: number, i: number) => 1 + (j - 1) * nLon + (i % nLon);
  for (let i = 0; i < nLon; i++) idx.push(0, ring(1, i + 1), ring(1, i));
  for (let j = 1; j < nLat - 1; j++) {
    for (let i = 0; i < nLon; i++) {
      const a = ring(j, i);
      const b = ring(j, i + 1);
      const c = ring(j + 1, i);
      const d = ring(j + 1, i + 1);
      idx.push(a, b, c, b, d, c);
    }
  }
  for (let i = 0; i < nLon; i++) idx.push(last, ring(nLat - 1, i), ring(nLat - 1, i + 1));
  return finishGeometry(pos, idx);
}

/** Indexed geometry with normals, its winding flipped if needed so the faces point outward. */
function finishGeometry(pos: number[], idx: number[], closed = true): THREE.BufferGeometry {
  if (closed && signedVolume(pos, idx) < 0) flipWinding(idx);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function signedVolume(pos: number[], idx: number[]): number {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3;
    const b = idx[t + 1]! * 3;
    const c = idx[t + 2]! * 3;
    v +=
      pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) -
      pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) +
      pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
  }
  return v;
}

function flipWinding(idx: number[]): void {
  for (let t = 0; t < idx.length; t += 3) {
    const tmp = idx[t + 1]!;
    idx[t + 1] = idx[t + 2]!;
    idx[t + 2] = tmp;
  }
}

/** Profile (y, radius) of a phalanx from its base joint (y = 0) to its tip joint (y = len), capped round at both ends. */
function phalanxProfile(len: number, r0: number, r1: number, tip: boolean): [number, number][] {
  const prof: [number, number][] = [];
  for (let k = 0; k <= 3; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 6;
    prof.push([Math.sin(a) * r0 * 0.8, Math.cos(a) * r0]);
  }
  for (let m = 1; m <= 4; m++) {
    const f = m / 5;
    prof.push([len * f, THREE.MathUtils.lerp(r0, r1, f) * (1 - 0.06 * Math.sin(Math.PI * f))]);
  }
  for (let k = 0; k <= 3; k++) {
    const a = (k * Math.PI) / 6;
    prof.push([len + Math.sin(a) * r1 * (tip ? 1.0 : 0.82), Math.cos(a) * r1]);
  }
  return prof;
}

/** Sample a profile at theta in [0, π] (linear in the profile's point index). */
function profileAt(prof: [number, number][], theta: number): [number, number] {
  const f = (theta / Math.PI) * (prof.length - 1);
  const i = Math.min(prof.length - 2, Math.floor(f));
  const t = f - i;
  const a = prof[i]!;
  const b = prof[i + 1]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** One phalanx in its bone's frame: wider than deep, a fuller pad on the palm side, a knuckle on the back. */
function phalanxGeometry(len: number, r0: number, r1: number, tip: boolean): THREE.BufferGeometry {
  const prof = phalanxProfile(len, r0, r1, tip);
  return closedSurface(prof.length - 1, 14, (theta, phi, out) => {
    const [y, r] = profileAt(prof, theta);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    let z = r * s;
    if (s > 0) z *= tip && y > len * 0.45 ? 1.02 : 0.86;
    else if (!tip) z -= 0.06 * r1 * Math.exp(-(((y - len) / (r1 * 0.9)) ** 2)) * s * s;
    out.set(r * c * 1.08, y, z);
  });
}

/** A fingernail on the back (-Z) of a distal phalanx: a curved plate a hair proud of the skin. */
function nailGeometry(len: number, r1: number): THREE.BufferGeometry {
  const nu = 6;
  const nv = 6;
  const pos: number[] = [];
  const vv: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const v = j / nv;
      const y0 = len * 0.42 + r1 * 0.22 * u * u;
      const y1 = len + r1 * 0.5 - r1 * 0.32 * u * u;
      const y = y0 + (y1 - y0) * v;
      // Skin radius there (the tip is the rounded cap)
      const over = Math.max(0, y - len);
      const rSkin = over > 0 ? Math.sqrt(Math.max(0.0001, r1 * r1 - over * over)) : r1 * (1 - 0.06 * Math.sin(Math.PI * (y / len)));
      const ang = u * 0.95;
      const lift = 0.022 * (1 - u * u) + 0.006;
      const rr = rSkin + lift;
      pos.push(Math.sin(ang) * rr * 1.08, y, -Math.cos(ang) * rr);
      vv.push(v);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = finishGeometry(pos, idx, false);
  // Make the plate face outward (-Z): check one normal
  const n = g.getAttribute('normal');
  const mid = Math.floor(nv / 2) * (nu + 1) + Math.floor(nu / 2);
  if (n.getZ(mid) > 0) {
    flipWinding(idx);
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  g.setAttribute('nailV', new THREE.Float32BufferAttribute(vv, 1));
  return g;
}

// ---------------------------------------------------------------------------------------------
// Merging rigid parts into one skinned geometry

const lin = (hex: string) => new THREE.Color(hex);
const SKIN = lin('#e0a586');
const SKIN_PALM = lin('#ebb59c');
const SKIN_FLUSH = lin('#d4896f');
const SKIN_CREASE = lin('#b97a62');
const NAIL = lin('#efc3b5');
const NAIL_LUNULA = lin('#f5dbd1');
const NAIL_EDGE = lin('#f6ebe0');

class SkinBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  gloss: number[] = [];
  skinIndex: number[] = [];
  skinWeight: number[] = [];
  idx: number[] = [];
  private v = new THREE.Vector3();
  private n = new THREE.Vector3();
  private nm = new THREE.Matrix3();
  private c = new THREE.Color();

  /**
   * Adds `geo` (in a bone's frame) placed by `m` into mesh space. `paint` colours each vertex from
   * its local position and normal; `weights` gives [boneA, boneB, weightB].
   */
  add(
    geo: THREE.BufferGeometry,
    m: THREE.Matrix4,
    paint: (p: THREE.Vector3, n: THREE.Vector3, i: number, out: THREE.Color) => void,
    weights: (p: THREE.Vector3) => [number, number, number],
    gloss = 0
  ): void {
    const base = this.pos.length / 3;
    const pa = geo.getAttribute('position');
    const na = geo.getAttribute('normal');
    this.nm.getNormalMatrix(m);
    const lp = new THREE.Vector3();
    const ln = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      lp.fromBufferAttribute(pa, i);
      ln.fromBufferAttribute(na, i);
      this.v.copy(lp).applyMatrix4(m);
      this.n.copy(ln).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      paint(lp, ln, i, this.c);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.gloss.push(gloss);
      const [a, b, w] = weights(lp);
      this.skinIndex.push(a, b, 0, 0);
      this.skinWeight.push(1 - w, w, 0, 0);
    }
    const gi = geo.getIndex()!;
    for (let i = 0; i < gi.count; i++) this.idx.push(base + gi.getX(i));
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('gloss', new THREE.Float32BufferAttribute(this.gloss, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    g.setIndex(this.idx);
    return g;
  }
}

/** Orthonormal frame with +Y along `dir` and +Z as close to `palmar` as it can be. */
function frameQuat(dir: THREE.Vector3, palmar: THREE.Vector3): THREE.Quaternion {
  const y = dir.clone().normalize();
  const z = palmar.clone().addScaledVector(y, -palmar.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// ---------------------------------------------------------------------------------------------
// The palm

/** Height of the palm's skin under the dice: just below where the staged dice sit. */
function palmTopY(x: number, z: number): number {
  return cupRiseAt(x, z) * 0.8 + 0.01;
}

const PALM_WRIST_Z = 1.85;
const PALM_MCP_Z = -1.5;

/** The palm of hand `side`, in the cup frame (the hand bone sits at ROOT_POS mirrored, unrotated). */
function palmGeometry(side: number): THREE.BufferGeometry {
  const nLat = 30;
  const nLon = 26;
  return closedSurface(nLat, nLon, (theta, phi, out) => {
    const px = Math.sin(theta) * Math.cos(phi);
    const py = Math.sin(theta) * Math.sin(phi);
    const pz = Math.cos(theta);
    const sx = Math.sign(px) * Math.abs(px) ** 0.6;
    const sy = Math.sign(py) * Math.abs(py) ** 0.55;
    const sz = Math.sign(pz) * Math.abs(pz) ** 0.75;
    const a = (sx + 1) * 0.5; // 0 little-finger edge, 1 thumb edge
    const b = (1 - sz) * 0.5; // 0 wrist, 1 knuckles
    const xIn = 0.05 + 0.14 * (1 - b) * (1 - b);
    const xOut = 1.92 + 0.62 * Math.sqrt(b);
    const u = xIn + (xOut - xIn) * a;
    const z = PALM_WRIST_Z + (PALM_MCP_Z - PALM_WRIST_Z) * b;
    const x = side * u;
    // Fleshy pads: the heel under the thumb, the heel under the little finger, the pads under the knuckles
    const thenar = 0.2 * Math.exp(-(((a - 0.9) / 0.2) ** 2) - ((b - 0.28) / 0.26) ** 2);
    const hypo = 0.08 * Math.exp(-(((a - 0.04) / 0.12) ** 2) - ((b - 0.3) / 0.3) ** 2);
    const pads = 0.05 * Math.exp(-(((b - 0.93) / 0.07) ** 2));
    const top = palmTopY(x, z) + thenar + hypo + pads;
    const backCurve = 0.24 * ((a - 0.5) * 2) ** 2 + 0.12 * ((b - 0.45) * 2) ** 2;
    const bottom = Math.min(top - 0.34, Math.max(-0.28 + backCurve, top - 0.8));
    const mid = (top + bottom) * 0.5;
    const half = (top - bottom) * 0.5;
    out.set(x, mid + sy * half, z);
  });
}

// ---------------------------------------------------------------------------------------------

interface Joint {
  bone: THREE.Bone;
  baseQuat: THREE.Quaternion;
}

/** Builds one hand (side -1 left, +1 right) as a skinned mesh, with a linen sleeve on its forearm. */
export function buildHandRig(side: number, skinMat: THREE.Material, sleeveMat: THREE.Material, cuffMat: THREE.Material): HandRig {
  const geometries: THREE.BufferGeometry[] = [];
  const mirror = (v: THREE.Vector3) => new THREE.Vector3(v.x * side, v.y, v.z);

  const bones: THREE.Bone[] = [];
  const addBone = (parent: THREE.Object3D | null, localPos: THREE.Vector3, q: THREE.Quaternion): Joint => {
    const bone = new THREE.Bone();
    bone.position.copy(localPos);
    bone.quaternion.copy(q);
    bone.rotation.order = 'ZXY';
    if (parent) parent.add(bone);
    bones.push(bone);
    return { bone, baseQuat: q.clone() };
  };

  // Bone 0: the hand (palm); bone 1: the forearm, aimed at the elbow every frame
  const rootPos = mirror(ROOT_POS);
  const root = addBone(null, rootPos, new THREE.Quaternion());
  const wrist = mirror(WRIST);
  const elbowRest = mirror(ELBOW_REST);
  const foreDir0 = elbowRest.clone().sub(wrist).normalize();
  const foreQuat0 = frameQuat(foreDir0, new THREE.Vector3(0, 1, 0));
  const forearm = addBone(null, wrist, foreQuat0);

  // Fingers: base frame along the palm at the knuckle, flexion/spread animated on top of it
  const fingerJoints: Joint[][] = [];
  FINGERS.forEach((f) => {
    const x = side * f.u;
    const knuckle = new THREE.Vector3(x, palmTopY(x, f.z) + 0.07 - f.r * 0.8, f.z);
    const dir = new THREE.Vector3(side * f.fan, 0.3, -1).normalize();
    const palmar = new THREE.Vector3(-side * 0.12, 1, 0.3);
    const q = frameQuat(dir, palmar);
    const mcp = addBone(root.bone, knuckle.clone().sub(rootPos), q);
    const pip = addBone(mcp.bone, new THREE.Vector3(0, f.lens[0], 0), new THREE.Quaternion());
    const dip = addBone(pip.bone, new THREE.Vector3(0, f.lens[1], 0), new THREE.Quaternion());
    fingerJoints.push([mcp, pip, dip]);
  });

  // Thumb: its cupped pose is the bind pose; it lies along the outside of the bowl, nail up and out
  const cmcPos = new THREE.Vector3(side * 1.98, 0.12, 1.25);
  const d1 = new THREE.Vector3(side * 0.42, 0.36, -1).normalize();
  const d2 = new THREE.Vector3(side * 0.06, 0.4, -1).normalize();
  const d3 = new THREE.Vector3(-side * 0.32, 0.34, -1).normalize();
  const thumbPalmar = new THREE.Vector3(-side, -0.55, 0);
  const q1 = frameQuat(d1, thumbPalmar);
  const q2 = frameQuat(d2, thumbPalmar);
  const q3 = frameQuat(d3, thumbPalmar);
  const cmc = addBone(root.bone, cmcPos.clone().sub(rootPos), q1);
  const tmcp = addBone(cmc.bone, new THREE.Vector3(0, THUMB.lens[0], 0), q1.clone().invert().multiply(q2));
  const tip = addBone(tmcp.bone, new THREE.Vector3(0, THUMB.lens[1], 0), q2.clone().invert().multiply(q3));
  const thumbJoints = [cmc, tmcp, tip];

  // Bind: world matrices of every bone with the mesh at the origin
  root.bone.updateMatrixWorld(true);
  forearm.bone.updateMatrixWorld(true);
  const boneIndex = (b: THREE.Bone) => bones.indexOf(b);

  const sb = new SkinBuilder();
  const rigid = (i: number) => (): [number, number, number] => [i, i, 0];

  // --- Palm (rigid on the hand bone; built straight in mesh space)
  const palm = palmGeometry(side);
  geometries.push(palm);
  {
    // a (across) and b (along) the palm, from the vertex position
    const xIn = 0.05;
    sb.add(
      palm,
      new THREE.Matrix4(),
      (p, n, _i, out) => {
        const b = THREE.MathUtils.clamp((PALM_WRIST_Z - p.z) / (PALM_WRIST_Z - PALM_MCP_Z), 0, 1);
        const a = THREE.MathUtils.clamp((side * p.x - xIn) / 2.45, 0, 1);
        const up = THREE.MathUtils.clamp(n.y * 1.4, 0, 1);
        out.copy(SKIN).lerp(SKIN_PALM, up * 0.8);
        // Palm creases: the heart line, the head line and the life line round the thumb's heel
        const heart = Math.exp(-(((b - (0.8 - 0.1 * a)) / 0.028) ** 2)) * THREE.MathUtils.smoothstep(a, 0.0, 0.25) * (1 - THREE.MathUtils.smoothstep(a, 0.7, 0.85));
        const head = Math.exp(-(((b - (0.66 - 0.12 * (1 - a))) / 0.03) ** 2)) * THREE.MathUtils.smoothstep(a, 0.2, 0.4) * (1 - THREE.MathUtils.smoothstep(a, 0.85, 0.95));
        const lifeR = Math.hypot((a - 1.05) / 0.42, (b - 0.42) / 0.5);
        const life = Math.exp(-(((lifeR - 1) / 0.07) ** 2)) * THREE.MathUtils.smoothstep(b, 0.1, 0.3);
        out.lerp(SKIN_CREASE, Math.min(0.5, (heart + head + life * 0.8) * 0.45) * up);
        // Knuckles and the heel of the hand a touch warmer
        out.lerp(SKIN_FLUSH, 0.25 * Math.exp(-(((b - 1) / 0.12) ** 2)));
      },
      rigid(0)
    );
  }

  // --- Wrist: blends from the hand bone into the forearm bone so the wrist bends smoothly
  {
    const prof: [number, number][] = [];
    for (let k = 0; k <= 9; k++) {
      const d = -1.0 + (k / 9) * 2.8;
      const r = k === 0 || k === 9 ? 0 : 1;
      prof.push([d, r]);
    }
    const geo = closedSurface(prof.length - 1, 16, (theta, phi, out) => {
      const [y, r] = profileAt(prof, theta);
      const f = THREE.MathUtils.clamp((y + 1) / 2.8, 0, 1);
      const rx = (0.88 + 0.12 * f) * r;
      const rz = (0.5 + 0.12 * f) * r;
      out.set(Math.cos(phi) * rx, y, Math.sin(phi) * rz);
    });
    geometries.push(geo);
    const fi = boneIndex(forearm.bone);
    sb.add(
      geo,
      forearm.bone.matrixWorld,
      (_p, n, _i, out) => out.copy(SKIN).lerp(SKIN_PALM, THREE.MathUtils.clamp(n.z, 0, 1) * 0.6),
      (p) => [0, fi, THREE.MathUtils.smoothstep(p.y, -0.2, 1.1)]
    );
  }

  // --- Phalanges and nails
  const addFinger = (joints: Joint[], lens: readonly number[], r: number) => {
    const radii = [r, r * 0.9, r * 0.82, r * 0.74];
    joints.forEach((j, k) => {
      const isTip = k === joints.length - 1;
      const geo = phalanxGeometry(lens[k]!, radii[k]!, radii[k + 1]!, isTip);
      geometries.push(geo);
      const len = lens[k]!;
      sb.add(
        geo,
        j.bone.matrixWorld,
        (p, n, _i, out) => {
          out.copy(SKIN).lerp(SKIN_PALM, THREE.MathUtils.clamp(n.z, 0, 1) * 0.55);
          // Wrinkled, rosier skin over each knuckle on the back, rosy finger pads
          const knuckle = Math.exp(-((p.y / (radii[k]! * 0.9)) ** 2)) * THREE.MathUtils.clamp(-n.z, 0, 1);
          const pad = isTip ? THREE.MathUtils.smoothstep(p.y, len * 0.4, len) * 0.5 : 0;
          out.lerp(SKIN_FLUSH, Math.min(0.7, knuckle * 0.55 + pad));
          if (k > 0 && Math.abs(p.y) < radii[k]! * 0.35 && n.z < -0.3) out.lerp(SKIN_CREASE, 0.25);
        },
        rigid(boneIndex(j.bone))
      );
      if (isTip) {
        const nail = nailGeometry(len, radii[k + 1]!);
        geometries.push(nail);
        const nv = nail.getAttribute('nailV');
        sb.add(
          nail,
          j.bone.matrixWorld,
          (_p, _n, i, out) => {
            const v = nv.getX(i);
            out.copy(NAIL).lerp(NAIL_LUNULA, 1 - THREE.MathUtils.smoothstep(v, 0.05, 0.25));
            out.lerp(NAIL_EDGE, THREE.MathUtils.smoothstep(v, 0.8, 0.92));
          },
          rigid(boneIndex(j.bone)),
          1
        );
      }
    });
  };
  FINGERS.forEach((f, i) => addFinger(fingerJoints[i]!, f.lens, f.r));
  addFinger(thumbJoints, THUMB.lens, THUMB.r * 1.25);

  const geometry = sb.build();
  geometries.push(geometry);
  const mesh = new THREE.SkinnedMesh(geometry, skinMat);
  mesh.add(root.bone, forearm.bone);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The bind pose's bounds do not follow the animated bones
  mesh.frustumCulled = false;

  // --- Sleeve of undyed linen with a woven band at the cuff, worn on the forearm bone
  {
    const nA = 18;
    const nY = 8;
    const y0 = 1.0;
    const y1 = 9.5;
    const pos: number[] = [];
    const uv: number[] = [];
    for (let j = 0; j <= nY; j++) {
      const y = y0 + ((y1 - y0) * j) / nY;
      const f = j / nY;
      for (let i = 0; i <= nA; i++) {
        const phi = (i / nA) * Math.PI * 2;
        const fold = 1 + 0.05 * Math.sin(phi * 5 + y * 0.9) + 0.03 * Math.sin(phi * 3 - y * 1.7);
        const rx = (1.12 + 0.28 * f) * fold;
        const rz = (0.86 + 0.24 * f) * fold;
        pos.push(Math.cos(phi) * rx, y, Math.sin(phi) * rz);
        uv.push(i / nA * 3, y * 0.5);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < nY; j++) {
      for (let i = 0; i < nA; i++) {
        const a = j * (nA + 1) + i;
        idx.push(a, a + nA + 1, a + 1, a + 1, a + nA + 1, a + nA + 2);
      }
    }
    const geo = finishGeometry(pos, idx, false);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometries.push(geo);
    const sleeve = new THREE.Mesh(geo, sleeveMat);
    sleeve.castShadow = true;
    sleeve.receiveShadow = true;
    sleeve.frustumCulled = false;
    forearm.bone.add(sleeve);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.42, 22, 1, true), cuffMat);
    band.scale.set(1.17, 1, 0.92);
    band.position.y = y0 + 0.22;
    band.castShadow = true;
    geometries.push(band.geometry);
    forearm.bone.add(band);
  }

  // --- Posing
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler(0, 0, 0, 'ZXY');
  const tmpDir = new THREE.Vector3();
  const setJoint = (j: Joint, flex: number, spread: number) => {
    tmpE.set(flex, 0, spread, 'ZXY');
    j.bone.quaternion.copy(j.baseQuat).multiply(tmpQ.setFromEuler(tmpE));
  };
  const rollAxis = new THREE.Vector3(0, 0, 1);

  return {
    mesh,
    geometries,
    apply(pose, elbowLocal) {
      for (let f = 0; f < 4; f++) {
        const js = fingerJoints[f]!;
        setJoint(js[0]!, pose.flex[f * 3]!, -side * pose.spread[f]!);
        setJoint(js[1]!, pose.flex[f * 3 + 1]!, 0);
        setJoint(js[2]!, pose.flex[f * 3 + 2]!, 0);
      }
      setJoint(cmc, pose.thumb[0]!, -side * pose.thumb[1]! * 0.4);
      // Swinging the thumb out: about the hand's forward axis, on top of the CMC's own frame
      tmpQ.setFromAxisAngle(rollAxis, -side * pose.thumb[1]!);
      cmc.bone.quaternion.premultiply(tmpQ);
      setJoint(tmcp, pose.thumb[2]!, 0);
      setJoint(tip, pose.thumb[3]!, 0);

      root.bone.quaternion.setFromAxisAngle(rollAxis, -side * pose.roll);
      root.bone.position.copy(rootPos).x += side * pose.apart;

      tmpDir.copy(elbowLocal).sub(wrist).normalize();
      forearm.bone.quaternion.setFromUnitVectors(foreDir0, tmpDir).multiply(foreQuat0);
    },
  };
}

/**
 * Skin: warm vertex-coloured tones, soft roughness, glossier nails, and a reddish glow where the
 * skin turns away from the eye (a cheap stand-in for light scattering through it).
 */
export function createSkinMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.58,
    metalness: 0,
    emissive: new THREE.Color('#3a1006'),
    emissiveIntensity: 0.35,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float gloss;\nvarying float vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = gloss;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGloss;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.26, vGloss);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  totalEmissiveRadiance += vec3(0.62, 0.17, 0.08) * pow(rim, 3.0) * 0.32 * (1.0 - vGloss);
}`
      );
  };
  mat.customProgramCacheKey = () => 'sauja-skin';
  return mat;
}
