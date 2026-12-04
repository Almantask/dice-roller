import RAPIER from '@dimforge/rapier3d-compat';
import { getPolyhedronDef } from '../math/polyhedra';
import type { PhysicalDieKind } from '../types';

let rapierReadyPromise: Promise<void> | null = null;

export async function initRapier(): Promise<void> {
  if (!rapierReadyPromise) {
    rapierReadyPromise = RAPIER.init();
  }
  await rapierReadyPromise;
}

export interface LockedDieObstacle {
  kind: PhysicalDieKind;
  position: { x: number; y: number; z: number };
  hullQuat: { x: number; y: number; z: number; w: number };
}

/**
 * Adds previously settled dice as fixed colliders (anti-snookering): new dice bounce off them
 * without ever flipping an old result. Shared by every rolling stage.
 */
export function buildLockedObstacleColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  for (const obs of obstacles) {
    const def = getPolyhedronDef(obs.kind);
    const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(obs.position.x, obs.position.y, obs.position.z)
      .setRotation(obs.hullQuat);
    const body = world.createRigidBody(bodyDesc);
    const hullDesc = RAPIER.ColliderDesc.convexHull(def.hullFloat32);
    if (hullDesc) {
      hullDesc.setFriction(0.45).setRestitution(0.44);
      world.createCollider(hullDesc, body);
    }
  }
}

/**
 * Creates a convex-hull collider descriptor for a physical die kind.
 */
export function createDieColliderDesc(kind: PhysicalDieKind): RAPIER.ColliderDesc {
  const def = getPolyhedronDef(kind);
  const desc = RAPIER.ColliderDesc.convexHull(def.hullFloat32);
  if (!desc) {
    throw new Error(`Rapier failed to compute convex hull for ${kind}`);
  }
  // 0.3 (with the oak floor's 0.25) keeps dice from coming to rest leaning on a neighbour under
  // Rapier 0.21's solver, which otherwise held them there in ~90% of 20-die oak trials
  return desc.setFriction(0.3).setRestitution(0.42).setDensity(1.6);
}
