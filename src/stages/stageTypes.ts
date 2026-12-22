import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import type { DieThrowSpec, RecordedRigTrack, SimulatedDieTrack } from '../physics/fairPhysicsEngine';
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
  /** Where settled dice rest; used for focus and contact shadows. */
  restRegion: StageRestRegion;
  input: StageInputZones;
  camera: StageCameraRig;

  /** Release position for the `i`-th die of an `n`-die "Cast All". */
  castStartPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3;

  /**
   * Route of the playback-only hop that carries a delayed die from where it waited into its entry
   * point, so it flies around the apparatus instead of through it. Omit for a plain arc.
   */
  entryHop?: EntryHopRoute;

  /**
   * A throwing arm the player draws back and lets go (the trebuchet). It replaces Shake Mode: the
   * staging group is the arm, the dice wait in its bucket and ride it until they are released.
   */
  launcher?: StageLauncher;

  /** A part of the apparatus the player taps to start the roll (the ball that sets off the contraption). */
  trigger?: StageTrigger;

  /** Builds the stage's 3D scene. Only called in the browser. */
  buildVisuals(theme: ThemeMode, mode: GraphicsMode): StageVisuals;
}

/** A part of the stage that starts a roll of every die when tapped or clicked, just as Cast does. */
export interface StageTrigger {
  isHit(ray: THREE.Ray): boolean;
}

/** One shot of a launcher: how far its arm was drawn back and how it was drawn. */
export interface LaunchShot {
  /** How far the arm was drawn back, 0..1 (more is a faster swing and a longer throw). */
  power: number;
  /** Seconds the arm takes to wind back to `power` before it fires; 0 when drawn back by hand. */
  windUpSec: number;
  /** Sideways aim (radians, positive to the left of straight ahead) for launchers that can be aimed. */
  aimRad?: number;
}

/**
 * A mechanical launcher drawn back by hand and released (e.g. the trebuchet arm or pinball plunger).
 * Its poses are fixed functions of the shot (no randomness), so playback and the fair sim agree on
 * when the dice launch. All poses are of the staging group, whose rest pose is
 * `StagingVisuals.restPos` with no rotation.
 */
export interface StageLauncher {
  /** Launcher drawn back by `power` (0 = at rest), aimed by `aimRad` when it can be aimed. */
  drawnPoseInto(power: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion, aimRad?: number): void;
  /** Launcher `tSec` after a shot starts: winds back, fires, and returns to rest. */
  shotPoseInto(
    tSec: number,
    shot: LaunchShot,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    batchSize?: number
  ): void;
  /** Seconds from the start of a shot until the first die leaves the launcher (its entry into the sim). */
  releaseSec(shot: LaunchShot): number;
  /** Seconds from the start of a shot until the launcher is back at rest. */
  shotDurationSec(shot: LaunchShot): number;
  /** Shot fired by Cast and the keyboard, where nobody draws the launcher by hand. */
  defaultShot: LaunchShot;
  /** Weakest hand-drawn shot that fires; a smaller pull lets the launcher spring back unfired. */
  minPower: number;
  /** Pressing within `grabRadius` of this point takes hold of the launcher (unless `isGrabHit` overrides it). */
  grabCenter: THREE.Vector3;
  grabRadius: number;
  /** Optional custom ray test for taking hold of the launcher (e.g. along a plunger rod). */
  isGrabHit?(ray: THREE.Ray): boolean;
  /** Power of a drag from `start` to `current`, both on the horizontal plane through `grabCenter`. */
  powerFromDrag(start: THREE.Vector3, current: THREE.Vector3): number;
  /** Sideways aim (radians) of the same drag, for launchers that can be aimed (default: none). */
  aimFromDrag?(start: THREE.Vector3, current: THREE.Vector3): number;
  /** Haptic knocks felt while drawing to full power (default 4, one per quarter). */
  drawTicks?: number;
  /**
   * Whether staged slot `slotIndex` rides the launcher group while waiting/drawn (default true, as in
   * the trebuchet pouch; false for extra dice waiting in a separate feeder rack beside a pinball lane).
   */
  slotRidesLauncher?(slotIndex: number): boolean;
  /** Seconds after `releaseSec(shot)` when the launch thump plays (default 0.1). */
  thumpOffsetSec?: number;
  /** Audio surface of the launch thump (default 'wood'). */
  thumpSurface?: CollisionImpactEvent['surface'];
  /** Prefix of the how-to banner i18n keys (`<prefix>.bannerTouch` / `<prefix>.bannerMouse`). */
  bannerKeyPrefix?: 'launcher' | 'pinball' | 'slingshot' | 'cannon' | 'starmap' | 'contraption';
}

/**
 * A hop into an open-topped apparatus entered from above (the tower's hopper): the die first swings
 * out in front of it (+z), climbs above its top, then drops in through the mouth. All distances are
 * for the die's centre, already allowing for the largest die's radius.
 */
export interface EntryHopRoute {
  /** Height above the apparatus's highest edge. */
  clearY: number;
  /** In front of the apparatus and everything hanging beside it: the die climbs at least this far out. */
  frontZ: number;
  /** The die is out at `frontZ` before it climbs past this height (where the apparatus flares out). */
  swingByY: number;
  /** The opening the die drops through: inside it the die may be lower than `clearY`. */
  mouth: { centerX: number; centerZ: number; halfX: number; halfZ: number };
}

export interface EntryKinematics {
  pos: THREE.Vector3;
  linVel: THREE.Vector3;
  angVel: THREE.Vector3;
  /**
   * Seconds after the batch starts before this die enters the sim (default 0). Until then it is
   * held at `pos` and does not collide; its symmetry blend is timed from its own entry.
   */
  entryDelaySec?: number;
}

export interface StagePhysics {
  gravityY: number;
  maxSimSteps: number;
  /**
   * A die below this height can never come to a valid rest (it fell off an open table): the trial
   * is abandoned at once instead of simulated to the end. Omit for a closed apparatus.
   */
  lostBelowY?: number;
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
  /** Whether a settled die counts as a valid (not cocked, not escaped, inside the rest region) rest. */
  isValidRest(pos: { x: number; y: number; z: number }, alignmentDot: number): boolean;
  /**
   * Scripted moving apparatus (e.g. a cup that shakes and tips), simulated as kinematic bodies.
   * The script is a fixed function of time and batch size (no randomness), so playback replays it
   * exactly from the same clock.
   */
  kinematicScript?: StageKinematicScript;
  /**
   * An extra acceleration field (a whirlpool's swirl, a planet's pull) on top of gravity. Called
   * every step for each moving die with its position and velocity `tSec` into the batch; writes
   * the acceleration into `out` and returns true, or returns false where there is none. Pure and
   * deterministic: the same inputs always give the same field. `dieIndex` is the die's index in
   * the batch, for a field that keeps per-die state (reset by `resetFieldState`).
   */
  accelerationAt?(pos: THREE.Vector3, vel: THREE.Vector3, tSec: number, out: THREE.Vector3, dieIndex?: number): boolean;
  /**
   * An extra angular acceleration (a planet's tide spinning a die up), called like
   * `accelerationAt` with the die's angular velocity. It must act along the die's own random spin
   * axis or otherwise be independent of its faces, so it never favours one.
   */
  angularAccelerationAt?(angVel: THREE.Vector3, tSec: number, out: THREE.Vector3, dieIndex: number): boolean;
  /**
   * Called before the first step of every simulation attempt (retries included) with the batch
   * size, so a field that keeps per-die state (a planet holding a die in orbit) starts afresh and
   * each attempt stays a deterministic function of its own start kinematics.
   */
  resetFieldState?(dieCount: number): void;
  /**
   * Stage-owned bodies simulated with the dice (a contraption's ball, seesaw and trapdoor). Built
   * into every trial world, their poses are recorded every frame into the batch (`rig`) and handed
   * to `StageVisuals.onRollStart`, so playback replays exactly what was simulated. No randomness.
   */
  rig?: StageRig;
  /**
   * Impacts on these surfaces (hits on a stage's active parts, such as pinball bumpers, that drive
   * its sounds and lights) are kept past the per-roll impact cap.
   */
  isPriorityImpact?(surface: CollisionImpactEvent['surface']): boolean;
}

export interface StageRig {
  /** Builds the rig into a fresh trial world for an `n`-die batch: its bodies (recorded in this order) and an optional per-step hook. */
  build(world: RAPIER.World, n: number): StageRigInstance;
  /** When the rig is back at rest for an `n`-die batch; the sim never ends before this. */
  durationSec(n: number): number;
}

export interface StageRigInstance {
  bodies: RAPIER.RigidBody[];
  /** Called before each world step with the time that step ends at (latches, resets). */
  beforeStep?(tSec: number): void;
}

export interface StageKinematicBody {
  /** Colliders in the body's local frame. */
  buildColliders(world: RAPIER.World, body: RAPIER.RigidBody): void;
  /** World pose of the body `tSec` after the batch starts, for an `n`-die batch. */
  poseAt(tSec: number, n: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void;
}

export interface StageKinematicScript {
  bodies: StageKinematicBody[];
  /** When the script is back at rest for an `n`-die batch; the sim never ends before this. */
  durationSec(n: number): number;
  /** During playback the staging visuals group follows this body's pose (none: it plays its release animation). */
  stagingBodyIndex?: number;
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
  /** Floor height under the die staged in slot `i` of `n` (for contact shadows). */
  slotFloorY(i: number, n: number): number;
  /** World position of slot `i` when `n` dice are staged (zero allocation). */
  slotPositionInto(i: number, n: number, out: THREE.Vector3): THREE.Vector3;
  /** Animation the staging container plays when dice leave it (cast or pour). */
  releaseAnimation: StagingReleaseAnimation;
  /** Shake Mode container. A staging area without one has no Shake Mode. */
  shaker?: StagingShaker;
}

export interface StagingReleaseAnimation {
  durationSec: number;
  /** Also played on "Cast All" (not only when pouring from Shake Mode). */
  playOnCast: boolean;
  /** Pose of the staging container with `remainingSec` of the animation left. */
  poseInto(
    remainingSec: number,
    restPos: THREE.Vector3,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion
  ): void;
}

export interface StagingShaker {
  /** Shown in the Shake Mode banner ("rattle dice in the …"): `name` in English, `balticName` in Lithuanian. */
  name: string;
  balticName: string;
  gravityY: number;
  /** World position of the container's floor centre at rest. */
  restPos: THREE.Vector3;
  /** How high the container is lifted while shaking. */
  holdLift: number;
  maxOffsetX: number;
  maxOffsetZ: number;
  /**
   * Most dice the container holds; larger pools can only be cast, unless `overflowJoinsPour`.
   * Defaults to no limit.
   */
  maxDice?: number;
  /** Dice beyond `maxDice` wait where they are staged while the rest are shaken, and are thrown with them. */
  overflowJoinsPour?: boolean;
  /**
   * The container can be taken hold of directly: pressing where this ray test hits picks it up,
   * moving the pointer rattles it, and letting go throws the dice the way the pointer was moving.
   */
  isGrabHit?(ray: THREE.Ray): boolean;
  /** Colliders attached to the kinematic container body, in its local frame. */
  buildContainerColliders(world: RAPIER.World, body: RAPIER.RigidBody): void;
  /** Starting position of the `i`-th die relative to the lifted container's floor centre. */
  initialDieLocalPositionInto(i: number, out: THREE.Vector3): THREE.Vector3;
  /**
   * Start position and velocity of the `i`-th shaken die when it is poured into the stage.
   * `release` is the hand motion that cast the dice (a phone flick), when there was one.
   */
  pourThrow(
    i: number,
    die: { pos: THREE.Vector3; lastShakeVel: THREE.Vector3 },
    release?: ShakerRelease
  ): { startPos: THREE.Vector3; preferredVelocity: THREE.Vector3 };
}

/** The hand motion that released the dice from a shaker, in world units (e.g. a phone flick). */
export interface ShakerRelease {
  /** Launch velocity of the dice (world units/s). */
  velocity: THREE.Vector3;
  /** Wrist spin at release (rad/s), added to each die's random spin. */
  spin: THREE.Vector3;
}

/** Optional pose of a hand-held shaker beyond its x/z shake offset (all relative to the hold pose). */
export interface ShakerPoseTarget {
  /** Extra lift (world units) on top of `holdLift`. */
  liftY?: number;
  /** Tilt about the world x axis (radians); negative dips the far (-z) edge. */
  tiltX?: number;
  /** Tilt about the world z axis (radians); negative dips the right (+x) edge. */
  tiltZ?: number;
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
  /**
   * Follow camera during playback: the angled/overhead view's height tracks the falling dice by
   * this weight (0..1), then stays on the settled dice. Omit for a fixed camera.
   */
  follow?: { weight: number };
  /**
   * On a portrait phone, too narrow for the whole stage: the pose of the angled view while the dice
   * wait and until they have fallen below `untilY` (needs `follow`), so the part that starts the
   * roll is on screen and in reach. From then on the usual portrait view shows where they land.
   */
  portraitStart?: { pose: CameraPose; untilY: number };
  /**
   * Frame-all follow camera: during playback (and once settled) the angled/overhead view moves so
   * every die stays in frame, looking along a fixed direction. Wins over `follow`.
   */
  frameAll?: FrameAllRig;
  /** Scales the scene's fog density for this stage (default 1): wide stages framed from afar want less. */
  fogScale?: number;
  /** The camera's far plane (default 65): wide stages framed from afar need it further out. */
  far?: number;
  /**
   * Scales the scene's own lights and environment for this stage (default 1): a stage that is
   * meant to be dark brings its own light and turns the room's down.
   */
  lightScale?: number;
}

export interface FrameAllRig {
  /** Direction from the dice towards the camera in the angled view (normalised by the camera). */
  angledDir: { x: number; y: number; z: number };
  /** Same for the overhead view. */
  overheadDir: { x: number; y: number; z: number };
  /** Closest and furthest camera distance from the dice centre. */
  minDistance: number;
  maxDistance: number;
  /** Extra radius (world units) around the dice so none touches the screen edge. */
  padding: number;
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
   * Poses every scripted moving part (pendulums, doors, waves) `tSec` into the playback of an
   * `n`-die roll, on the same clock as the dice. Called every frame of a roll, and with `tSec = 0`
   * once the roll is over: a script's pose at 0 and after its duration must be the same rest pose.
   */
  poseKinematics?(tSec: number, n: number): void;
  /**
   * Called with every die's pre-simulated path as a roll starts to play, before the first
   * `poseKinematics` of it, so the stage can plan effects along the paths (a splash where a die hits
   * water). `rig` is the stage rig's recorded poses (`StagePhysics.rig`), when it has one, and
   * `impacts` the roll's recorded impacts, sorted by time. Purely visual: it never changes the roll.
   */
  onRollStart?(tracks: readonly SimulatedDieTrack[], rig?: RecordedRigTrack, impacts?: readonly CollisionImpactEvent[]): void;
  /**
   * How far to knock the camera off its place this frame (an explosion's jolt), as of the last
   * `poseKinematics`: zero once it has died away. Purely visual.
   */
  cameraShake?(): THREE.Vector3;
  /**
   * Frees the stage's geometries and materials. The procedural textures are cached per module
   * (shared by every build) and are not disposed here.
   */
  dispose(): void;
}
