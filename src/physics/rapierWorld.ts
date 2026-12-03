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

export const TABLE_LAYOUT = {
  // Sacred Bog-Oak Rolling Arena (Alko Stalas)
  arenaCenterX: -1.15,
  arenaCenterZ: 0.0,
  arenaHalfWidth: 4.45,  // x in [-5.60, +3.30]
  arenaHalfDepth: 3.45,  // z in [-3.45, +3.45]
  arenaFloorY: 0.0,
  arenaWallHeight: 1.45,
  arenaWallThickness: 0.42,

  // Carved Ashwood Staging Tray (Gelda) sitting beside the right oak wall
  trayCenterX: 5.55,
  trayCenterZ: 0.0,
  trayHalfWidth: 1.55,   // inner cavity x in [4.00, 7.10]
  trayHalfDepth: 3.25,   // inner cavity z in [-3.25, +3.25]
  trayFloorY: 0.28,
  trayWallHeight: 1.15,
  trayWallThickness: 0.26,
} as const;

export interface LockedDieObstacle {
  kind: PhysicalDieKind;
  position: { x: number; y: number; z: number };
  hullQuat: { x: number; y: number; z: number; w: number };
}

/**
 * Populates static arena colliders (bog-oak floor, 4 iron-bound oak walls, high containment ceiling)
 * plus any locked previously settled dice on the table.
 */
export function buildArenaStaticColliders(world: RAPIER.World, obstacles: LockedDieObstacle[] = []): void {
  const {
    arenaCenterX: cx,
    arenaCenterZ: cz,
    arenaHalfWidth: hw,
    arenaHalfDepth: hd,
    arenaWallThickness: wt,
  } = TABLE_LAYOUT;

  // Floor slab (top surface at y = 0)
  const floorHalfY = 0.5;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hw + wt * 2, floorHalfY, hd + wt * 2)
      .setTranslation(cx, -floorHalfY, cz)
      .setFriction(0.56)
      .setRestitution(0.36)
  );

  // Containment ceiling (invisible safety cap at y = 9.5)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hw + wt * 2, 0.4, hd + wt * 2)
      .setTranslation(cx, 9.5, cz)
      .setFriction(0.2)
      .setRestitution(0.2)
  );

  const wallHalfH = 4.8; // Tall physics walls so fast mouse flicks ricochet cleanly back onto the oak mat
  // Left (-X) & Right (+X) walls
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(wt, wallHalfH, hd + wt * 2)
      .setTranslation(cx - hw - wt, wallHalfH - 0.2, cz)
      .setFriction(0.34)
      .setRestitution(0.54)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(wt, wallHalfH, hd + wt * 2)
      .setTranslation(cx + hw + wt, wallHalfH - 0.2, cz)
      .setFriction(0.34)
      .setRestitution(0.54)
  );

  // Back (-Z) & Front (+Z) walls
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hw + wt * 2, wallHalfH, wt)
      .setTranslation(cx, wallHalfH - 0.2, cz - hd - wt)
      .setFriction(0.34)
      .setRestitution(0.54)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hw + wt * 2, wallHalfH, wt)
      .setTranslation(cx, wallHalfH - 0.2, cz + hd + wt)
      .setFriction(0.34)
      .setRestitution(0.54)
  );

  // Locked settled dice obstacles (anti-snookering: fixed colliders so new dice bounce off without flipping old rolls)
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
  return desc.setFriction(0.48).setRestitution(0.42).setDensity(1.6);
}
