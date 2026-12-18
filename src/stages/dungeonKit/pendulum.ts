import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StageKinematicBody } from '../stageTypes';

/**
 * A swinging iron-bound ram: a round log hung by two chains from an axle across a shaft, swinging
 * side to side (about the z axis). Its swing is a fixed function of the roll clock: it starts at
 * rest, is set swinging when the roll begins, and settles back to rest once the dice are past, so
 * every roll replays exactly and its pose at 0 and after the roll is the same.
 */
export interface PendulumSpec {
  pivot: THREE.Vector3;
  /** Pivot to the ram's axis. */
  length: number;
  /** Peak swing either side of hanging straight down (radians). */
  amplitude: number;
  periodSec: number;
  /** Phase of the swing, so two pendulums do not move in step. */
  phase: number;
  ramRadius: number;
  /** Half the ram's length along z, excluding its rounded ends. */
  ramHalfLen: number;
  /** Chain positions either side of the ram's middle (z offset). */
  chainZ: number;
}

/** How hard the pendulums swing (0 at rest, 1 full) `tSec` into an `n`-die roll. */
export type SwingEnvelope = (tSec: number, n: number) => number;

/** Ramps up to full swing over `rampSec`, holds until `holdUntil(n)`, then dies away over `decaySec`. */
export function swingEnvelope(rampSec: number, holdUntil: (n: number) => number, decaySec: number): SwingEnvelope {
  return (t, n) => {
    if (t <= 0) return 0;
    const hold = holdUntil(n);
    if (t >= hold + decaySec) return 0;
    return THREE.MathUtils.smoothstep(t, 0, rampSec) * (1 - THREE.MathUtils.smoothstep(t, hold, hold + decaySec));
  };
}

export function pendulumAngle(spec: PendulumSpec, envelope: SwingEnvelope, tSec: number, n: number): number {
  const e = envelope(tSec, n);
  if (e === 0) return 0;
  return spec.amplitude * e * Math.sin((2 * Math.PI * tSec) / spec.periodSec + spec.phase);
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Rotates a capsule from its native y axis onto z. */
const CAPSULE_ALONG_Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

export function pendulumPoseInto(
  spec: PendulumSpec,
  envelope: SwingEnvelope,
  tSec: number,
  n: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion
): void {
  outPos.copy(spec.pivot);
  outQuat.setFromAxisAngle(Z_AXIS, pendulumAngle(spec, envelope, tSec, n));
}

/** The pendulum as a scripted kinematic body: its origin is the pivot. */
export function pendulumBody(spec: PendulumSpec, envelope: SwingEnvelope): StageKinematicBody {
  return {
    buildColliders(world, body) {
      const iron = { friction: 0.25, restitution: 0.35 };
      // The ram: round all the way along, so no die can rest on it
      world.createCollider(
        RAPIER.ColliderDesc.capsule(spec.ramHalfLen, spec.ramRadius)
          .setTranslation(0, -spec.length, 0)
          .setRotation({ x: CAPSULE_ALONG_Z.x, y: CAPSULE_ALONG_Z.y, z: CAPSULE_ALONG_Z.z, w: CAPSULE_ALONG_Z.w })
          .setFriction(iron.friction)
          .setRestitution(iron.restitution),
        body
      );
      // The two chains, as thin rods from just below the axle down to the ram
      const top = 0.3;
      const half = (spec.length - spec.ramRadius - top) * 0.5;
      for (const s of [-1, 1]) {
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.05, half, 0.05)
            .setTranslation(0, -top - half, s * spec.chainZ)
            .setFriction(iron.friction)
            .setRestitution(iron.restitution),
          body
        );
      }
    },
    poseAt(tSec, n, outPos, outQuat) {
      pendulumPoseInto(spec, envelope, tSec, n, outPos, outQuat);
    },
  };
}

/** The pendulum's mesh (origin at the pivot), built to match its colliders. */
export function buildPendulumMesh(
  spec: PendulumSpec,
  mats: { iron: THREE.Material; wood: THREE.Material },
  links = true
): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(spec.pivot);
  const ramLen = spec.ramHalfLen * 2;
  // The ram: an oak log with rounded iron caps and iron bands
  const log = new THREE.Mesh(new THREE.CylinderGeometry(spec.ramRadius, spec.ramRadius, ramLen, 18), mats.wood);
  log.rotation.x = Math.PI / 2;
  log.position.y = -spec.length;
  g.add(log);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(spec.ramRadius, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.iron);
    cap.rotation.x = (s * Math.PI) / 2;
    cap.position.set(0, -spec.length, s * spec.ramHalfLen);
    g.add(cap);
  }
  const bandGeom = new THREE.TorusGeometry(spec.ramRadius + 0.02, 0.045, 6, 20);
  for (const z of [-0.66, 0, 0.66]) {
    const band = new THREE.Mesh(bandGeom, mats.iron);
    band.position.set(0, -spec.length, z * spec.ramHalfLen);
    g.add(band);
  }
  // Short iron studs round the middle band
  const studGeom = new THREE.ConeGeometry(0.07, 0.16, 6);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const stud = new THREE.Mesh(studGeom, mats.iron);
    stud.position.set(Math.cos(a) * (spec.ramRadius + 0.06), -spec.length + Math.sin(a) * (spec.ramRadius + 0.06), 0);
    stud.rotation.z = a - Math.PI / 2;
    g.add(stud);
  }
  // Chains: a run of alternating links, or a plain rod in performance mode
  const chainLen = spec.length - spec.ramRadius;
  for (const s of [-1, 1]) {
    if (links) {
      const linkGeom = new THREE.TorusGeometry(0.075, 0.025, 5, 10);
      const count = Math.floor(chainLen / 0.17);
      for (let k = 0; k < count; k++) {
        const link = new THREE.Mesh(linkGeom, mats.iron);
        link.position.set(0, -0.08 - k * 0.17, s * spec.chainZ);
        link.scale.set(1, 1.35, 1);
        link.rotation.y = k % 2 === 0 ? 0 : Math.PI / 2;
        g.add(link);
      }
    } else {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, chainLen, 6), mats.iron);
      rod.position.set(0, -chainLen / 2, s * spec.chainZ);
      g.add(rod);
    }
  }
  // The axle the chains hang from
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, spec.chainZ * 2 + 0.6, 10), mats.iron);
  axle.rotation.x = Math.PI / 2;
  g.add(axle);
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}
