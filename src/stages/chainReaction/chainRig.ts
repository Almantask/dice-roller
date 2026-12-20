import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StageRig, StageRigInstance } from '../stageTypes';
import {
  BALL_R,
  BOLT_HALF,
  BOLT_REST,
  BOLT_TRAVEL,
  CHAIN_LAYOUT as L,
  DOMINO_COUNT,
  DOMINO_DEPTH,
  DOMINO_H,
  DOMINO_SHELF_Y,
  DOMINO_THICK,
  FLAPS,
  FLAP_LEN,
  FLAP_OPEN_RAD,
  FLAP_TAB_DEPTH,
  FLAP_TAB_LEN,
  FLAP_THICK,
  LEVER_PIVOT,
  LEVER_REST,
  LEVER_TRIPPED,
  RAIL_BOTTOM,
  RAIL_ROD_DROP,
  RAIL_ROD_HALF_GAP,
  RAIL_ROD_R,
  RAIL_TOP,
  RIG,
  SEESAW_HALF,
  SEESAW_PIVOT,
  SEESAW_REST,
  SHELF_X0,
  SHELF_X1,
  STRIKER_H,
  STRIKER_LIP_H,
  STRIKER_LIP_X,
  STRIKER_X,
  T,
  boltDrawFor,
  rigRestPoseInto,
  zAngleOf,
} from './layout';

/**
 * Collision groups (membership << 16 | filter). The flaps are hinged inside the hopper's glass
 * walls, flush with them, so the flaps and those walls ignore each other (and the two flaps, which
 * overlap a hair at the seam, ignore each other too); everything else meets as usual.
 */
export const HOPPER_WALL_GROUPS = (0x0001 << 16) | 0xffff;
const FLAP_GROUPS = (0x0002 << 16) | 0xfffc;

const UP = new THREE.Vector3(0, 1, 0);

function collider(
  world: RAPIER.World,
  desc: RAPIER.ColliderDesc,
  opts: { friction: number; restitution: number; density?: number; groups?: number },
  body?: RAPIER.RigidBody
): void {
  desc.setFriction(opts.friction).setRestitution(opts.restitution);
  if (opts.density !== undefined) desc.setDensity(opts.density);
  if (opts.groups !== undefined) desc.setCollisionGroups(opts.groups);
  world.createCollider(desc, body);
}

/** A capsule from `a` to `b` (static). */
function rod(world: RAPIER.World, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  const d = new THREE.Vector3().subVectors(b, a);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  const mid = a.clone().addScaledVector(d, 0.5);
  collider(world, RAPIER.ColliderDesc.capsule(d.length() * 0.5, r).setTranslation(mid.x, mid.y, mid.z).setRotation(q), { friction: 0.6, restitution: 0.05 });
}

/** The rail's rods, under the ball's path from its top to its end, either side of it. */
export function railRodEnds(side: -1 | 1, outA: THREE.Vector3, outB: THREE.Vector3): void {
  const along = new THREE.Vector3().subVectors(RAIL_BOTTOM, RAIL_TOP).normalize();
  const down = new THREE.Vector3(along.y, -along.x, 0); // perpendicular to the rail, below it
  outA.copy(RAIL_TOP).addScaledVector(along, -0.5).addScaledVector(down, RAIL_ROD_DROP).setZ(L.machineZ + side * RAIL_ROD_HALF_GAP);
  outB.copy(RAIL_BOTTOM).addScaledVector(down, RAIL_ROD_DROP).setZ(L.machineZ + side * RAIL_ROD_HALF_GAP);
}

/**
 * A loose part (the ball, a domino) moving in the machine's plane only: across and up, turning
 * about z. (Hinged parts are kept in the plane by their hinges: locking theirs as well fights the
 * joint and flings them off it.)
 */
function planar(desc: RAPIER.RigidBodyDesc): RAPIER.RigidBodyDesc {
  return desc.enabledTranslations(true, true, false).enabledRotations(false, false, true).setCanSleep(false);
}

function hinge(world: RAPIER.World, anchor: RAPIER.RigidBody, body: RAPIER.RigidBody, at: THREE.Vector3, min: number, max: number): void {
  const joint = world.createImpulseJoint(
    RAPIER.JointData.revolute({ x: at.x, y: at.y, z: at.z }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
    anchor,
    body,
    true
  ) as RAPIER.RevoluteImpulseJoint;
  joint.setLimits(min, max);
}

const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();

/**
 * The contraption, simulated: the ball is released at the rail's top, rolls down and drops onto
 * the seesaw's raised end; the seesaw (hinged) tips and its striker knocks the first domino; the
 * dominoes topple each other into the lever, which falls over its centre and, through its pull rod,
 * draws the bolt out from under the flaps' tabs; the flaps (hinged, under the dice's weight) fall
 * open. After the dice have gone every part is taken back to where it started (the reset).
 */
export const CHAIN_RIG: StageRig = {
  durationSec: () => T.resetEnd,

  build(world: RAPIER.World): StageRigInstance {
    const anchor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const bodies: RAPIER.RigidBody[] = [];
    const rest = (i: number) => {
      rigRestPoseInto(i, TMP_POS, TMP_QUAT);
      return { pos: TMP_POS.clone(), quat: TMP_QUAT.clone() };
    };
    const make = (i: number, desc: RAPIER.RigidBodyDesc) => {
      const r = rest(i);
      const body = world.createRigidBody(desc.setTranslation(r.pos.x, r.pos.y, r.pos.z).setRotation(r.quat));
      bodies[i] = body;
      return body;
    };

    // ---- Static parts: the rail's rods and the dominoes' shelf ----
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (const side of [-1, 1] as const) {
      railRodEnds(side, a, b);
      rod(world, a, b, RAIL_ROD_R);
    }
    collider(
      world,
      RAPIER.ColliderDesc.cuboid((SHELF_X1 - SHELF_X0) * 0.5, 0.07, 0.5).setTranslation((SHELF_X0 + SHELF_X1) * 0.5, DOMINO_SHELF_Y - 0.07, L.machineZ),
      { friction: 0.7, restitution: 0.05 }
    );

    // ---- The ball: held at the rail's top until released ----
    const ball = make(RIG.ball, planar(RAPIER.RigidBodyDesc.kinematicPositionBased()));
    collider(world, RAPIER.ColliderDesc.ball(BALL_R), { friction: 0.8, restitution: 0.05, density: 8 }, ball);

    // ---- The seesaw: a plank on its pivot, a counterweight at its left end, a striker at its right ----
    const seesaw = make(RIG.seesaw, RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setAngularDamping(0.3));
    const wood = { friction: 0.6, restitution: 0.05, density: 0.7 };
    collider(world, RAPIER.ColliderDesc.cuboid(SEESAW_HALF, 0.06, 0.31).setTranslation(0, 0.02, 0), wood, seesaw);
    collider(world, RAPIER.ColliderDesc.cuboid(0.06, STRIKER_H * 0.5, 0.2).setTranslation(STRIKER_X, 0.08 + STRIKER_H * 0.5, 0), wood, seesaw);
    // ...and a lip that, with the striker, makes a basket the ball lands in and stays in
    collider(world, RAPIER.ColliderDesc.cuboid(0.05, STRIKER_LIP_H * 0.5, 0.2).setTranslation(STRIKER_LIP_X, 0.08 + STRIKER_LIP_H * 0.5, 0), wood, seesaw);
    collider(world, RAPIER.ColliderDesc.cuboid(0.22, 0.12, 0.2).setTranslation(-SEESAW_HALF + 0.3, -0.16, 0), { friction: 0.5, restitution: 0.05, density: 3 }, seesaw);
    hinge(world, anchor, seesaw, SEESAW_PIVOT, -SEESAW_REST, SEESAW_REST);

    // ---- The dominoes, standing on the shelf ----
    for (let k = 0; k < DOMINO_COUNT; k++) {
      const d = make(RIG.domino0 + k, planar(RAPIER.RigidBodyDesc.dynamic()));
      collider(world, RAPIER.ColliderDesc.cuboid(DOMINO_THICK * 0.5, DOMINO_H * 0.5, DOMINO_DEPTH * 0.5).setTranslation(-DOMINO_THICK * 0.5, DOMINO_H * 0.5, 0), { friction: 0.5, restitution: 0.05, density: 1.8 }, d);
    }

    // ---- The lever: top-heavy, leaning back on its stop ----
    const lever = make(RIG.lever, RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setAngularDamping(0.2));
    const iron = { friction: 0.5, restitution: 0.05, density: 3 };
    collider(world, RAPIER.ColliderDesc.cuboid(0.06, 0.95, 0.08).setTranslation(0, 1.2 - 0.95, 0), iron, lever);
    collider(world, RAPIER.ColliderDesc.ball(0.13).setTranslation(0, 1.22, 0), iron, lever);
    hinge(world, anchor, lever, LEVER_PIVOT, LEVER_TRIPPED, LEVER_REST);

    // ---- The bolt the flaps' tabs rest on, worked by the lever's pull rod ----
    const bolt = make(RIG.bolt, RAPIER.RigidBodyDesc.kinematicPositionBased());
    collider(world, RAPIER.ColliderDesc.cuboid(BOLT_HALF.x, BOLT_HALF.y, BOLT_HALF.z), { friction: 0.4, restitution: 0 }, bolt);

    // ---- The trapdoor's flaps, hinged at the hopper's sides ----
    const flaps = FLAPS.map((flap, k) => {
      const body = make(
        RIG.flap0 + k,
        RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setAngularDamping(1.5)
      );
      const oak = { friction: 0.25, restitution: 0.35, density: 3, groups: FLAP_GROUPS };
      const len = FLAP_LEN + 0.02;
      collider(world, RAPIER.ColliderDesc.cuboid(len * 0.5, FLAP_THICK * 0.5, L.hopperHalfZ).setTranslation((flap.dir * len) / 2, -FLAP_THICK / 2, 0), oak, body);
      collider(
        world,
        RAPIER.ColliderDesc.cuboid(FLAP_TAB_LEN * 0.5, FLAP_THICK * 0.5, FLAP_TAB_DEPTH * 0.5).setTranslation(
          flap.dir * (len - FLAP_TAB_LEN * 0.5),
          -FLAP_THICK / 2,
          -L.hopperHalfZ - FLAP_TAB_DEPTH * 0.5
        ),
        oak,
        body
      );
      // Opening turns the free end down: the left flap clockwise, the right one anticlockwise
      if (flap.dir > 0) hinge(world, anchor, body, new THREE.Vector3(flap.hingeX, L.hopperFloorY, 0), -FLAP_OPEN_RAD, 0);
      else hinge(world, anchor, body, new THREE.Vector3(flap.hingeX, L.hopperFloorY, 0), 0, FLAP_OPEN_RAD);
      return body;
    });

    // ---- Driving it: release, the bolt's linkage, and the reset ----
    const restPoses = bodies.map((_, i) => rest(i));
    const resetFrom = bodies.map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() }));
    const pose = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    let ballReleased = false;
    let flapsHeld = false;
    let machineHeld = false;

    const takeHold = (i: number) => {
      const body = bodies[i]!;
      const p = body.translation();
      const r = body.rotation();
      resetFrom[i]!.pos.set(p.x, p.y, p.z);
      resetFrom[i]!.quat.set(r.x, r.y, r.z, r.w);
      body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    };
    /** Eases body `i` from where the reset took hold of it back to rest (`u` 0..1). */
    const ease = (i: number, u: number, lift = 0) => {
      const s = u * u * (3 - 2 * u);
      const from = resetFrom[i]!;
      const to = restPoses[i]!;
      pose.lerpVectors(from.pos, to.pos, s);
      pose.y += lift * Math.sin(Math.PI * s);
      quat.slerpQuaternions(from.quat, to.quat, s);
      bodies[i]!.setNextKinematicTranslation(pose);
      bodies[i]!.setNextKinematicRotation(quat);
    };

    return {
      bodies,
      beforeStep(t: number) {
        if (!ballReleased && t >= T.ballRelease) {
          ballReleased = true;
          ball.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        }

        // The bolt follows the lever through its pull rod (it never pushes back on the lever)
        const draw = boltDrawFor(zAngleOf(bodies[RIG.lever]!.rotation()));
        bolt.setNextKinematicTranslation({ x: BOLT_REST.x, y: BOLT_REST.y, z: BOLT_REST.z - draw * BOLT_TRAVEL });

        if (t >= T.flapsClose) {
          if (!flapsHeld) {
            flapsHeld = true;
            flaps.forEach((_, k) => takeHold(RIG.flap0 + k));
          }
          const u = THREE.MathUtils.clamp((t - T.flapsClose) / (T.flapsClosed - T.flapsClose), 0, 1);
          flaps.forEach((_, k) => ease(RIG.flap0 + k, u));
        }
        if (t >= T.resetStart) {
          if (!machineHeld) {
            machineHeld = true;
            for (let i = RIG.ball; i <= RIG.lever; i++) takeHold(i);
          }
          const u = THREE.MathUtils.clamp((t - T.resetStart) / (T.resetEnd - T.resetStart), 0, 1);
          // The ball is lifted back up over the seesaw and the rail to the rail's top
          ease(RIG.ball, u, 1.4);
          for (let i = RIG.seesaw; i <= RIG.lever; i++) ease(i, u);
        }
      },
    };
  },
};

