import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import type { DieThrowSpec } from '../../physics/fairPhysicsEngine';

/** Collider options shared by the stage builders. */
export interface ColliderOpts {
  friction?: number;
  restitution?: number;
  rotation?: THREE.Quaternion;
  /** Use this collider's own (low) friction instead of averaging it with the dice's grip. */
  slick?: boolean;
}

function finish(desc: RAPIER.ColliderDesc, opts: ColliderOpts): RAPIER.ColliderDesc {
  desc.setFriction(opts.friction ?? 0.3).setRestitution(opts.restitution ?? 0.4);
  const r = opts.rotation;
  if (r) desc.setRotation({ x: r.x, y: r.y, z: r.z, w: r.w });
  if (opts.slick) desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
  return desc;
}

/** A static (or body-attached) convex box. */
export function box(
  world: RAPIER.World,
  hx: number,
  hy: number,
  hz: number,
  x: number,
  y: number,
  z: number,
  opts: ColliderOpts = {},
  body?: RAPIER.RigidBody
): void {
  world.createCollider(finish(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z), opts), body);
}

/** A static (or body-attached) capsule along its local Y axis (rotate it with `opts.rotation`). */
export function capsule(
  world: RAPIER.World,
  halfHeight: number,
  radius: number,
  x: number,
  y: number,
  z: number,
  opts: ColliderOpts = {},
  body?: RAPIER.RigidBody
): void {
  world.createCollider(finish(RAPIER.ColliderDesc.capsule(halfHeight, radius).setTranslation(x, y, z), opts), body);
}

/** A static (or body-attached) ball. */
export function ball(
  world: RAPIER.World,
  radius: number,
  x: number,
  y: number,
  z: number,
  opts: ColliderOpts = {},
  body?: RAPIER.RigidBody
): void {
  world.createCollider(finish(RAPIER.ColliderDesc.ball(radius).setTranslation(x, y, z), opts), body);
}

/**
 * A walled rectangular floor (top at `floorY`) with invisible walls `wallHalfH` high round it and an
 * optional lid: the usual landing area of a stage.
 */
export function walledFloor(
  world: RAPIER.World,
  area: { centerX: number; centerZ: number; halfW: number; halfD: number; floorY?: number },
  opts: { wallHalfH: number; lidY?: number; floor?: ColliderOpts; wall?: ColliderOpts; skipSides?: ('left' | 'right' | 'front' | 'back')[] }
): void {
  const y0 = area.floorY ?? 0;
  const t = 0.25;
  box(world, area.halfW + 1, 0.5, area.halfD + 1, area.centerX, y0 - 0.5, area.centerZ, opts.floor ?? { friction: 0.3, restitution: 0.35 });
  const wall = opts.wall ?? { friction: 0.3, restitution: 0.45 };
  const skip = new Set(opts.skipSides ?? []);
  const h = opts.wallHalfH;
  if (!skip.has('left')) box(world, t, h, area.halfD + 2 * t, area.centerX - area.halfW - t, y0 + h, area.centerZ, wall);
  if (!skip.has('right')) box(world, t, h, area.halfD + 2 * t, area.centerX + area.halfW + t, y0 + h, area.centerZ, wall);
  if (!skip.has('front')) box(world, area.halfW + 2 * t, h, t, area.centerX, y0 + h, area.centerZ + area.halfD + t, wall);
  if (!skip.has('back')) box(world, area.halfW + 2 * t, h, t, area.centerX, y0 + h, area.centerZ - area.halfD - t, wall);
  if (opts.lidY !== undefined) {
    box(world, area.halfW + 1, 0.3, area.halfD + 1, area.centerX, opts.lidY + 0.3, area.centerZ, { friction: 0.2, restitution: 0.2 });
  }
}

/**
 * The spin every throw gets (fairness invariant 2): a crypto-random axis at 24–36.5 rad/s, plus a
 * quarter of any hand spin, never below 22 rad/s.
 */
export function randomEntrySpin(spec: DieThrowSpec): THREE.Vector3 {
  const u = drawCryptoRange(-1, 1);
  const theta = drawCryptoRange(0, Math.PI * 2);
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const spinMag = drawCryptoRange(24.0, 36.5);
  const angVel = new THREE.Vector3(s * Math.cos(theta) * spinMag, u * spinMag, s * Math.sin(theta) * spinMag);
  if (spec.preferredSpin) {
    angVel.addScaledVector(spec.preferredSpin, 0.25);
    if (angVel.length() < 22.0) angVel.setLength(24.0);
  }
  return angVel;
}

/** Whether (x, z) lies inside an axis-aligned rectangle (shrunk by `margin`). */
export function insideRect(
  x: number,
  z: number,
  r: { centerX: number; centerZ: number; halfW: number; halfD: number },
  margin = 0
): boolean {
  return Math.abs(x - r.centerX) <= r.halfW - margin && Math.abs(z - r.centerZ) <= r.halfD - margin;
}

/** The usual flat-rest test: face up, on the floor (not stacked or cocked), inside the area. */
export function isFlatRest(
  pos: { x: number; y: number; z: number },
  alignmentDot: number,
  floorY = 0
): boolean {
  return alignmentDot >= 0.97 && pos.y >= floorY + 0.08 && pos.y <= floorY + 1.35;
}

/**
 * A ring of `segments` tilted wall boxes between two (radius, height) profile points round
 * (cx, cz): the convex bowl/funnel builder (no trimesh). Faces point inwards and up.
 */
export function addWallRing(
  world: RAPIER.World,
  cx: number,
  cz: number,
  r1: number,
  y1: number,
  r2: number,
  y2: number,
  opts: { segments: number; thick: number } & ColliderOpts,
  body?: RAPIER.RigidBody
): void {
  const n = opts.segments;
  const thick = opts.thick;
  const alpha = Math.atan2(y2 - y1, r2 - r1);
  const slopeLen = Math.hypot(r2 - r1, y2 - y1);
  const rMid = (r1 + r2) * 0.5;
  const yMid = (y1 + y2) * 0.5;
  const halfTangent = (Math.max(r1, r2) + thick) * Math.tan(Math.PI / n) + 0.04;
  const basis = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const slope = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const theta = (k / n) * Math.PI * 2;
    const ux = Math.cos(theta);
    const uz = Math.sin(theta);
    tangent.set(uz, 0, -ux); // -tangent of the ring
    normal.set(-Math.sin(alpha) * ux, Math.cos(alpha), -Math.sin(alpha) * uz);
    slope.set(Math.cos(alpha) * ux, Math.sin(alpha), Math.cos(alpha) * uz);
    basis.makeBasis(tangent, normal, slope);
    q.setFromRotationMatrix(basis);
    box(
      world,
      halfTangent,
      thick * 0.5,
      slopeLen * 0.5 + 0.03,
      cx + rMid * ux - normal.x * thick * 0.5,
      yMid - normal.y * thick * 0.5,
      cz + rMid * uz - normal.z * thick * 0.5,
      { friction: opts.friction, restitution: opts.restitution, rotation: q, slick: opts.slick },
      body
    );
  }
}
