import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import type { DieThrowSpec } from '../physics/fairPhysicsEngine';
import type { LockedDieObstacle } from '../physics/rapierWorld';
import type { CollisionImpactEvent, GraphicsMode, ThemeMode } from '../types';

/**
 * A Rolling Stage (Metimo Vieta) is one way of visualising a roll: the physical apparatus the dice
 * are rolled in (oak table, dice tower, bowl, ...), its staging area, camera and input zones.
 *
 * Stages never touch outcomes: results are committed by the CSPRNG before any physics step, and a
 * stage only shapes the path the dice take. See docs/plans/selectable-dice-rollers.md.
 */
export interface RollingStage {
  id: string;
  name: string;
  balticName: string;
  description: string;
  /** Inner SVG markup for a 24×24 viewBox icon (stroke-drawn), used by the picker and history. */
  iconSvg: string;

  /** Headless physics used by the fair pre-simulation. Must not import any rendering code. */
  physics: StagePhysics;
  /** Where dice wait before a roll, plus the optional Shake Mode container. */
  staging: StagingArea;
  /** Where settled dice rest; used for focus, flash light and contact shadows. */
  restRegion: StageRestRegion;
  input: StageInputZones;
  camera: StageCameraRig;

  /** Release position for the `i`-th die of an `n`-die "Cast Selected". */
  castStartPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3;

  /** Builds the stage's 3D scene. Only called in the browser. */
  buildVisuals(theme: ThemeMode, mode: GraphicsMode): StageVisuals;
}

export interface EntryKinematics {
  pos: THREE.Vector3;
  linVel: THREE.Vector3;
  angVel: THREE.Vector3;
}

export interface StagePhysics {
  gravityY: number;
  maxSimSteps: number;
  /** Static colliders of the apparatus, plus the locked anti-snookering obstacles. */
  buildColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void;
  /**
   * Turns a requested throw into safe, randomised start kinematics. Must keep the anti-gaming
   * guarantees: crypto jitter and a random-axis minimum spin on every throw.
   */
  entryKinematics(spec: DieThrowSpec, indexInBatch: number, batchSize: number, attempt: number): EntryKinematics;
  /** Final clamp after overlapping start positions were pushed apart. */
  clampStartPosition(pos: THREE.Vector3): void;
  classifySurface(x: number, y: number, z: number): CollisionImpactEvent['surface'];
  /** Whether a settled die counts as a valid (not cocked, not escaped) rest. */
  isValidRest(y: number, alignmentDot: number): boolean;
}

export interface StageRestRegion {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  floorY: number;
}

export interface StagingArea {
  id: string;
  name: string;
  balticName: string;
  /** Must be ≥ MAX_PHYSICAL_DICE. */
  capacity: number;
  /** Floor height under staged dice (for contact shadows). */
  restFloorY: number;
  /** World position of slot `i` when `n` dice are staged (zero allocation). */
  slotPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3;
  /** Animation the staging container plays when dice leave it (cast or pour). */
  releaseAnimation: StagingReleaseAnimation;
  /** Shake Mode container. A staging area without one has no Shake Mode. */
  shaker?: StagingShaker;
}

export interface StagingReleaseAnimation {
  durationSec: number;
  /** Pose of the staging container with `remainingSec` of the animation left. */
  poseInto(
    remainingSec: number,
    restPos: THREE.Vector3,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion
  ): void;
}

export interface StagingShaker {
  gravityY: number;
  /** World position of the container's floor centre at rest. */
  restPos: THREE.Vector3;
  /** How high the container is lifted while shaking. */
  holdLift: number;
  maxOffsetX: number;
  maxOffsetZ: number;
  /** Colliders attached to the kinematic container body, in its local frame. */
  buildContainerColliders(world: RAPIER.World, body: RAPIER.RigidBody): void;
  /** Starting position of the `i`-th die relative to the lifted container's floor centre. */
  initialDieLocalPositionInto(i: number, out: THREE.Vector3): THREE.Vector3;
  /** Start position and velocity of the `i`-th shaken die when it is poured into the stage. */
  pourThrow(
    i: number,
    die: { pos: THREE.Vector3; lastShakeVel: THREE.Vector3 }
  ): { startPos: THREE.Vector3; preferredVelocity: THREE.Vector3 };
}

export interface StageInputZones {
  /** Clicking here while shaking pours the dice. */
  isPourTarget(point: THREE.Vector3): boolean;
  /** Releasing a grabbed die here returns it to staging instead of throwing it. */
  isOverStaging(point: THREE.Vector3): boolean;
  /** Keeps a grabbed die inside the playable area. */
  clampGrabPosition(point: THREE.Vector3): void;
  grabHeight: number;
}

export interface CameraPose {
  pos: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
  /** Added to `pos` per unit of narrow-aspect pull-back. */
  pullback: { x: number; y: number; z: number };
}

export interface StageCameraRig {
  angled: CameraPose;
  overhead: CameraPose;
  closeup: {
    /** Camera offset from the focus point. */
    offset: { x: number; y: number; z: number };
    lookAtY: number;
    defaultFocus: { x: number; z: number };
  };
}

export interface StagingVisuals {
  /** Moved and tilted during Shake Mode and release animations. */
  group: THREE.Group;
  restPos: THREE.Vector3;
}

export interface StageVisuals {
  arenaGroup: THREE.Group;
  staging: StagingVisuals;
  setTheme(theme: ThemeMode): void;
  setGraphicsMode(mode: GraphicsMode): void;
  /**
   * Frees the stage's geometries and materials. The procedural textures are cached per module
   * (shared by every build) and are not disposed here.
   */
  dispose(): void;
}
