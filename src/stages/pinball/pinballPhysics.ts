import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { drawCryptoRange } from '../../crypto/csprng';
import { type DieThrowSpec, PHYSICS_DT } from '../../physics/fairPhysicsEngine';
import { type LockedDieObstacle, buildLockedObstacleColliders } from '../../physics/rapierWorld';
import type { CollisionImpactEvent } from '../../types';
import type { EntryKinematics, LaunchShot, StagePhysics } from '../stageTypes';
import {
  BOARD_NORMAL,
  BOARD_QUAT,
  DIE0_REST_POS,
  MULTIBALL_STAGGER_SEC,
  PINBALL_LAYOUT as L,
  PLAYFIELD_CENTER_X,
  PLAYFIELD_HALF_W,
  SLOPE_UP,
  TRAY_CENTER_Z,
  TRAY_HALF_D,
  boardToWorldInto,
  isInsideTray,
  launchSpeed,
  shotReleaseSec,
} from './layout';
import { HIT_SHELL, KICK_SHELL, type PinballElementKind, elementContactAt, kickFade, UPHILL_KICK_LOSS, UPHILL_SIDEWAYS } from './elements';

/** Shot fired by Cast / Space: a lively medium-strong shot that sweeps across the top arch into the bumpers. */
export const DEFAULT_SHOT: LaunchShot = { power: 0.55, windUpSec: 0.48 };

/** Slick waxed oak playfield & shooter lane: dice glide freely up the lane and never stall coming down. */
const DECK_FRICTION = 0.03;
const DECK_RESTITUTION = 0.3;
/** Smooth-planed landing tray: slick enough that dice never catch cocked against a neighbour. */
const TRAY_FRICTION = 0.18;
const TRAY_RESTITUTION = 0.24;
/** Slick tray walls: a die that comes to rest leaning on one slides down flat instead of staying cocked. */
const TRAY_WALL_FRICTION = 0.04;
/** Arch wall: ultra-slick and low-bounce so ascending dice hug and glide smoothly around the semicircle. */
const ARCH_FRICTION = 0.02;
const ARCH_RESTITUTION = 0.2;
/** Pop bumpers & brass pins: bouncy metallic kick! */
const BUMPER_RESTITUTION = 0.8;
const PIN_RESTITUTION = 0.68;

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpLocalQuat = new THREE.Quaternion();

function addCuboid(
  world: RAPIER.World,
  hx: number,
  hy: number,
  hz: number,
  x: number,
  y: number,
  z: number,
  friction: number,
  restitution: number,
  rot?: THREE.Quaternion,
  slick = false,
  bouncy = false
): void {
  const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
    .setTranslation(x, y, z)
    .setFriction(friction)
    .setRestitution(restitution);
  if (rot) desc.setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w });
  if (slick) desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
  if (bouncy) desc.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
  world.createCollider(desc);
}

/** Places a cuboid specified in playfield `(x, s, h)` coordinates, optionally spun about the board normal. */
function addBoardBox(
  world: RAPIER.World,
  hx: number,
  hh: number,
  hs: number,
  x: number,
  s: number,
  h: number,
  yawRad: number,
  friction: number,
  restitution: number,
  slick = false,
  bouncy = false
): void {
  boardToWorldInto(x, s, h, tmpPos);
  if (yawRad !== 0) {
    tmpLocalQuat.setFromAxisAngle(Y_AXIS, yawRad);
    tmpQuat.multiplyQuaternions(BOARD_QUAT, tmpLocalQuat);
  } else {
    tmpQuat.copy(BOARD_QUAT);
  }
  addCuboid(world, hx, hh, hs, tmpPos.x, tmpPos.y, tmpPos.z, friction, restitution, tmpQuat, slick, bouncy);
}

/** Places a vertical (board-normal-aligned) cylinder obstacle spanning floor to glass cover. */
function addBoardCylinder(
  world: RAPIER.World,
  radius: number,
  x: number,
  s: number,
  friction: number,
  restitution: number
): void {
  const halfH = L.glassClearH * 0.5;
  boardToWorldInto(x, s, halfH, tmpPos);
  const desc = RAPIER.ColliderDesc.cylinder(halfH, radius)
    .setTranslation(tmpPos.x, tmpPos.y, tmpPos.z)
    .setRotation({ x: BOARD_QUAT.x, y: BOARD_QUAT.y, z: BOARD_QUAT.z, w: BOARD_QUAT.w })
    .setFriction(friction)
    .setRestitution(restitution)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
  world.createCollider(desc);
}

/**
 * Static colliders of the Pinbolas cabinet:
 * - Inclined playfield deck (`s ∈ [0, 20]`) and right-hand shooter lane (`s ∈ [laneMinS, 20]`)
 * - Invisible parallel glass cover so dice stay on the playfield and never perch on bumpers/rails
 * - Smooth 16-segment semicircular top arch, curved shooter spout lip, side walls, and shooter backstop
 * - 5 bouncy cylindrical pop bumpers, 2 upper rollover lane fins, 4 wall-mounted chevron wedges,
 *   a central diamond splitter island, and 2 lower brass deflector pins (no flippers/hands)
 * - Slick drain apron ramp dropping into the flat (`y = 0`) walled landing tray
 */
function buildPinballColliders(world: RAPIER.World, obstacles: LockedDieObstacle[]): void {
  const wallHalfH = L.glassClearH * 0.5;
  const wallHalfT = L.outerWallT * 0.5;
  const deckHalfT = 0.4;
  const archTopS = L.archStartS + L.archRadius + 0.6; // 19.9

  // 1. Main inclined playfield deck (s = 0 .. archTopS)
  const mainDeckLen = archTopS;
  addBoardBox(
    world,
    PLAYFIELD_HALF_W + L.outerWallT,
    deckHalfT,
    mainDeckLen * 0.5,
    PLAYFIELD_CENTER_X,
    mainDeckLen * 0.5,
    -deckHalfT,
    0,
    DECK_FRICTION,
    DECK_RESTITUTION,
    true
  );

  // 2. Shooter lane deck (s = laneMinS .. archTopS)
  const laneLen = archTopS - L.laneMinS;
  const laneHalfW = (L.laneRightX - L.laneLeftX) * 0.5;
  addBoardBox(
    world,
    laneHalfW + L.outerWallT,
    deckHalfT,
    laneLen * 0.5,
    L.laneCenterX,
    L.laneMinS + laneLen * 0.5,
    -deckHalfT,
    0,
    DECK_FRICTION,
    DECK_RESTITUTION,
    true
  );

  // 3. Invisible glass cover over the entire playfield and shooter lane
  const glassHalfW = L.laneRightX + L.outerWallT;
  const glassLen = archTopS - L.laneMinS;
  addBoardBox(
    world,
    glassHalfW,
    0.35,
    glassLen * 0.5,
    0,
    L.laneMinS + glassLen * 0.5,
    L.glassClearH + 0.35,
    0,
    0.03,
    0.2,
    true
  );

  // 4. Outer side walls (left playfield wall up to archStartS; right shooter wall from laneMinS to archStartS)
  addBoardBox(
    world,
    wallHalfT,
    wallHalfH,
    L.archStartS * 0.5,
    L.leftWallX - wallHalfT,
    L.archStartS * 0.5,
    wallHalfH,
    0,
    0.08,
    0.45,
    true
  );
  const rightWallLen = L.archStartS - L.laneMinS;
  addBoardBox(
    world,
    wallHalfT,
    wallHalfH,
    rightWallLen * 0.5,
    L.laneRightX + wallHalfT,
    L.laneMinS + rightWallLen * 0.5,
    wallHalfH,
    0,
    0.04,
    0.35,
    true
  );
  // Shooter lane backstop behind the plunger rest
  addBoardBox(
    world,
    laneHalfW + L.outerWallT,
    wallHalfH,
    0.3,
    L.laneCenterX,
    L.laneMinS - 0.3,
    wallHalfH,
    0,
    0.2,
    0.4
  );

  // 5. Divider wall between playfield and shooter lane (s = laneMinS .. archStartS)
  const divLen = L.archStartS - L.laneMinS;
  addBoardBox(
    world,
    L.dividerHalfT,
    wallHalfH,
    divLen * 0.5,
    L.dividerCenterX,
    L.laneMinS + divLen * 0.5,
    wallHalfH,
    0,
    0.04,
    0.35,
    true
  );

  // 6. Concentric inner shooter spout curving left from the top of the divider into the upper arch
  const spoutRad = (L.spoutArcDeg * Math.PI) / 180;
  const spoutDTheta = spoutRad / L.spoutSegments;
  const spoutR = L.spoutInnerRadius; // inner radius centred at (0, archStartS)
  const spoutHalfLen = spoutR * Math.tan(spoutDTheta * 0.5) + 0.06;
  for (let i = 0; i < L.spoutSegments; i++) {
    const phi = (i + 0.5) * spoutDTheta;
    const cx = spoutR * Math.cos(phi);
    const cs = L.archStartS + spoutR * Math.sin(phi);
    // Tangent along increasing phi is (-sin phi, +cos phi); box's local -Z points along (0, +1) at yaw=0
    // Rotating around board normal (+Y) by +phi turns local -Z -> (-sin phi, +cos phi)!
    addBoardBox(
      world,
      L.dividerHalfT,
      wallHalfH,
      spoutHalfLen,
      cx,
      cs,
      wallHalfH,
      phi,
      ARCH_FRICTION,
      0.32,
      true
    );
  }
  // Smooth rounded cap at the tip of the shooter spout so nothing catches on a corner
  addBoardCylinder(
    world,
    L.dividerHalfT,
    spoutR * Math.cos(spoutRad),
    L.archStartS + spoutR * Math.sin(spoutRad),
    0.04,
    0.45
  );

  // 7. Smooth semicircular top arch (16 convex cuboid segments centred at (0, archStartS))
  const archDTheta = Math.PI / L.archSegments;
  const archWallHalfT = 0.45;
  const archCenterR = L.archRadius + archWallHalfT;
  const archHalfLen = archCenterR * Math.tan(archDTheta * 0.5) + 0.08;
  for (let i = 0; i < L.archSegments; i++) {
    const phi = (i + 0.5) * archDTheta;
    const cx = archCenterR * Math.cos(phi);
    const cs = L.archStartS + archCenterR * Math.sin(phi);
    addBoardBox(
      world,
      archWallHalfT,
      wallHalfH,
      archHalfLen,
      cx,
      cs,
      wallHalfH,
      phi,
      ARCH_FRICTION,
      ARCH_RESTITUTION,
      true
    );
  }

  // 8. Pop bumpers & brass pins (cylinders extending full height to the glass cover)
  for (const b of L.bumpers) {
    addBoardCylinder(world, b.radius, b.x, b.s, 0.04, BUMPER_RESTITUTION);
  }
  for (const p of L.pins) {
    addBoardCylinder(world, p.radius, p.x, p.s, 0.04, PIN_RESTITUTION);
  }

  // 9. Upper rollover lane dividers & wall-mounted chevron deflector wedges (no flippers/hands)
  const railCapKeys = new Set<string>();
  for (const r of L.rails) {
    const dx = r.x2 - r.x1;
    const ds = r.s2 - r.s1;
    const len = Math.hypot(dx, ds);
    const mx = (r.x1 + r.x2) * 0.5;
    const ms = (r.s1 + r.s2) * 0.5;
    // Box local +X aligns along (dx, ds): rotation about +Y by yaw sends local +X=(1,0,0) -> (cos yaw, 0, -sin yaw) = (cos yaw, +sin yaw in s)
    const yaw = Math.atan2(ds, dx);
    addBoardBox(
      world,
      len * 0.5,
      wallHalfH,
      r.halfT,
      mx,
      ms,
      wallHalfH,
      yaw,
      0.04,
      r.restitution,
      true,
      true
    );
    // Smooth rounded post caps at exposed vertices (skip wall-embedded wedge bases & deduplicate shared apexes)
    for (const [px, ps] of [
      [r.x1, r.s1],
      [r.x2, r.s2],
    ] as const) {
      if (r.kind === 'wedge' && (Math.abs(px - L.leftWallX) < 0.05 || Math.abs(px - L.playfieldRightX) < 0.05)) {
        continue;
      }
      const key = `${px.toFixed(2)},${ps.toFixed(2)}`;
      if (railCapKeys.has(key)) continue;
      railCapKeys.add(key);
      addBoardCylinder(world, r.halfT, px, ps, 0.04, r.restitution);
    }
  }

  // 9b. Central carved oak-and-brass diamond splitter islands (4 steep faces + rounded nose caps)
  for (const d of L.diamonds) {
    const verts: [number, number][] = [
      [d.x, d.s + d.halfS], // top nose
      [d.x + d.halfW, d.s], // right corner
      [d.x, d.s - d.halfS], // bottom tip
      [d.x - d.halfW, d.s], // left corner
    ];
    for (let k = 0; k < 4; k++) {
      const [x1, s1] = verts[k]!;
      const [x2, s2] = verts[(k + 1) % 4]!;
      const dx = x2 - x1;
      const ds = s2 - s1;
      const len = Math.hypot(dx, ds);
      const yaw = Math.atan2(ds, dx);
      addBoardBox(
        world,
        len * 0.5,
        wallHalfH,
        0.14,
        (x1 + x2) * 0.5,
        (s1 + s2) * 0.5,
        wallHalfH,
        yaw,
        0.04,
        d.restitution,
        true,
        true
      );
      addBoardCylinder(world, 0.14, x1, s1, 0.04, d.restitution);
    }
  }

  // 10. Slick drain apron ramp from (boardOriginZ, boardOriginY) down to (trayZBack, 0)
  const rampRun = L.trayZBack - L.boardOriginZ;
  const rampDrop = L.boardOriginY;
  const rampAngle = Math.atan2(rampDrop, rampRun);
  const rampHalfLen = Math.hypot(rampRun, rampDrop) * 0.5 + 0.06;
  const rampThickHalf = 0.25;
  tmpQuat.setFromAxisAngle(X_AXIS, rampAngle);
  addCuboid(
    world,
    PLAYFIELD_HALF_W + 0.2,
    rampThickHalf,
    rampHalfLen,
    PLAYFIELD_CENTER_X,
    rampDrop * 0.5 - rampThickHalf / Math.cos(rampAngle),
    L.boardOriginZ + rampRun * 0.5,
    0.04,
    0.26,
    tmpQuat,
    true
  );

  // 11. Flat landing tray floor (top at y = 0) & enclosing walls + high ceiling lid
  addCuboid(
    world,
    PLAYFIELD_HALF_W + 1.0,
    0.5,
    TRAY_HALF_D + 1.5,
    PLAYFIELD_CENTER_X,
    -0.5,
    TRAY_CENTER_Z - 0.5,
    TRAY_FRICTION,
    TRAY_RESTITUTION,
    undefined,
    true
  );
  // Continuous tall walls enclosing the drain apron and flat landing tray (z = boardOriginZ .. trayZFront)
  const lowerSpanZ = L.trayZFront - L.boardOriginZ;
  const lowerCenterZ = (L.boardOriginZ + L.trayZFront) * 0.5;
  const trayWallHalfH = L.trayPhysicsWallH * 0.5;
  addCuboid(
    world,
    wallHalfT,
    trayWallHalfH,
    lowerSpanZ * 0.5 + wallHalfT,
    L.leftWallX - wallHalfT,
    trayWallHalfH - 0.2,
    lowerCenterZ,
    TRAY_WALL_FRICTION,
    0.48,
    undefined,
    true
  );
  addCuboid(
    world,
    L.dividerHalfT,
    trayWallHalfH,
    lowerSpanZ * 0.5 + wallHalfT,
    L.dividerCenterX,
    trayWallHalfH - 0.2,
    lowerCenterZ,
    TRAY_WALL_FRICTION,
    0.48,
    undefined,
    true
  );
  addCuboid(
    world,
    PLAYFIELD_HALF_W + L.outerWallT,
    trayWallHalfH,
    wallHalfT,
    PLAYFIELD_CENTER_X,
    trayWallHalfH - 0.2,
    L.trayZFront + wallHalfT,
    TRAY_WALL_FRICTION,
    0.48,
    undefined,
    true
  );
  // Ceiling over the drain apron & landing tray so fast dice never bounce out
  addCuboid(
    world,
    PLAYFIELD_HALF_W + L.outerWallT,
    0.35,
    lowerSpanZ * 0.5 + 0.5,
    PLAYFIELD_CENTER_X,
    L.trayPhysicsWallH + 0.15,
    lowerCenterZ,
    0.15,
    0.2
  );
  // Header baffle closing the gap between the playfield glass (y≈4.28) and tray ceiling (y=6.5) at z = boardOriginZ
  addCuboid(
    world,
    PLAYFIELD_HALF_W + L.outerWallT,
    1.35,
    0.25,
    PLAYFIELD_CENTER_X,
    5.45,
    L.boardOriginZ,
    0.2,
    0.3
  );

  buildLockedObstacleColliders(world, obstacles);
}

function randomSpin(spec: DieThrowSpec): THREE.Vector3 {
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

/** A single die grabbed off the landing tray and flicked: stays inside the flat landing tray. */
function flickEntry(spec: DieThrowSpec, indexInBatch: number): EntryKinematics {
  const pos = spec.startPos.clone();
  pos.x = THREE.MathUtils.clamp(pos.x, L.leftWallX + 0.85, L.playfieldRightX - 0.85);
  pos.z = THREE.MathUtils.clamp(pos.z, L.trayZBack + 0.85, L.trayZFront - 0.85);
  pos.y = Math.max(pos.y, 1.55 + (indexInBatch % 3) * 0.24);

  const linVel = spec.preferredVelocity!.clone();
  const horiz = Math.hypot(linVel.x, linVel.z);
  if (horiz < 2.6) {
    const ang = drawCryptoRange(-Math.PI, Math.PI);
    const speed = drawCryptoRange(3.2, 5.2);
    linVel.x = Math.cos(ang) * speed;
    linVel.z = Math.sin(ang) * speed;
  } else if (horiz > 14.0) {
    linVel.x *= 14.0 / horiz;
    linVel.z *= 14.0 / horiz;
  } else {
    linVel.x *= drawCryptoRange(0.96, 1.04);
    linVel.z *= drawCryptoRange(0.96, 1.04);
  }
  linVel.y = THREE.MathUtils.clamp(linVel.y, -2.0, 3.6);
  if (linVel.y < 1.0) linVel.y = drawCryptoRange(1.2, 2.2);

  return { pos, linVel, angVel: randomSpin(spec) };
}

/**
 * Launches each die straight up the inclined right-hand shooter lane at the speed chosen by the
 * player's plunger pull, with CSPRNG jitter in speed, lane offset, and random-axis spin. Multiple
 * dice stagger single-file (`MULTIBALL_STAGGER_SEC`) so the narrow shooter lane never jams.
 */
function pinballEntryKinematics(
  spec: DieThrowSpec,
  indexInBatch: number,
  _batchSize: number,
  attempt: number
): EntryKinematics {
  if (!spec.launch && spec.preferredVelocity) {
    launchPowers[indexInBatch] = null;
    return flickEntry(spec, indexInBatch);
  }
  const shot = spec.launch ?? DEFAULT_SHOT;
  launchPowers[indexInBatch] = shot.power;

  const entryDelaySec = shotReleaseSec(shot) + indexInBatch * MULTIBALL_STAGGER_SEC;

  // Start right in front of the plunger tip inside the shooter lane, slightly lifted off the deck
  // so the airborne symmetry blend finishes smoothly during initial ascent up the lane.
  const jitterX = drawCryptoRange(-0.12, 0.12);
  const jitterS = drawCryptoRange(-0.08, 0.08);
  const startH = L.die0RestH + drawCryptoRange(0.06, 0.16);
  const pos = boardToWorldInto(L.laneCenterX + jitterX, L.die0RestS + jitterS, startH, new THREE.Vector3());

  // Slight retry boost only on failed attempts so even extreme retries always clear the arch spout
  const speed = launchSpeed(shot.power) * drawCryptoRange(0.97, 1.03) * (1 + attempt * 0.035);
  const linVel = SLOPE_UP.clone().multiplyScalar(speed);
  linVel.x += drawCryptoRange(-0.45, 0.45);
  linVel.addScaledVector(BOARD_NORMAL, drawCryptoRange(0.4, 1.1));

  return { pos, linVel, angVel: randomSpin(spec), entryDelaySec };
}

/** Kind of active part a die centred at world `(x, y, z)` is touching, if any (its hit's surface). */
export function elementSurfaceAt(x: number, y: number, z: number): PinballElementKind | null {
  const s = (y - L.boardOriginY) * L.sinSlope - (z - L.boardOriginZ) * L.cosSlope;
  if (s < -0.5 || x > L.playfieldRightX + 0.5) return null;
  return elementContactAt(x, s, HIT_SHELL)?.part.kind ?? null;
}

/** The auto-plunger at the foot of the shooter lane relaunches dice that roll back down to it. */
const AUTO_PLUNGER_TOP_S = L.die0RestS + 1.4;
/** Launches (every die enters far faster than this uphill) are left alone. */
const AUTO_PLUNGER_TRIGGER_VS = 6;
const AUTO_PLUNGER_SPEED = launchSpeed(DEFAULT_SHOT.power) * 0.92;

/** Horizontal drag (1/s) on dice rolling in the landing tray, below this height. */
const TRAY_DRAG = 1.15;
const TRAY_DRAG_TOP_Y = 1.6;

/**
 * Where a die leaves the top arch: each die is thrown off the rail at its own random point, so
 * dice drop into different gates instead of all riding round to the left wall. A stronger shot
 * carries further left. Returns the two ends (playfield x) of the stretch for a pull of `power`.
 */
export function archExitRange(power: number): { right: number; left: number } {
  const p = THREE.MathUtils.clamp(power, 0, 1);
  return { right: 3.5 - 5 * p, left: -6.3 * Math.pow(p, 0.6) };
}
/** Only dice up in the arch, past the shooter spout, are thrown off it. */
const ARCH_EXIT_MIN_S = L.archStartS + 1;
/** Speed (u/s) and angle in from the rail (rad) of a die thrown off the arch. */
const ARCH_EXIT_SPEED = [6, 15] as const;
const ARCH_EXIT_ANGLE = [0.35, 1.5] as const;

/** Contacts further apart than this are separate hits, each with its own random kick. */
const HIT_GAP_SEC = 0.08;
/** Random kicks prepared per die; a die hitting more parts than this goes through them again. */
const KICKS_PER_DIE = 24;
/** A die's kicks are at full strength for this many hits, then weaken to `TIRED_KICK` so it drains. */
const FRESH_HITS = 6;
const TIRED_HITS = 12;
const TIRED_KICK = 0.3;
/** Extra downhill pull (u/s²) on a die that has left the arch: quick falls between the bounces. */
const DRAIN_PULL = 7;
/** A scattered kick always keeps at least this much of its direction away from the part. */
const MIN_OUTWARD = 0.3;

/** One die's random choices for one attempt, all drawn before its first step. */
interface DieFate {
  exitX: number;
  exitSpeed: number;
  exitAngle: number;
  leftArch: boolean;
  /** Per hit: direction, strength and hop, each -1..1. */
  kicks: Float32Array;
  hits: number;
  lastContactSec: number;
}
/** Pull that launched each die of the attempt being set up, or null for a die flicked in the tray. */
const launchPowers: (number | null)[] = [];
let fates: DieFate[] = [];

function drawFate(power: number | null): DieFate {
  const range = archExitRange(power ?? 0);
  const kicks = new Float32Array(power === null ? 0 : KICKS_PER_DIE * 3);
  for (let k = 0; k < kicks.length; k++) kicks[k] = drawCryptoRange(-1, 1);
  return {
    exitX: drawCryptoRange(range.left, range.right),
    exitSpeed: drawCryptoRange(...ARCH_EXIT_SPEED),
    exitAngle: drawCryptoRange(...ARCH_EXIT_ANGLE),
    leftArch: power === null,
    kicks,
    hits: 0,
    lastContactSec: -Infinity,
  };
}

const SIN = L.sinSlope;
const COS = L.cosSlope;

/**
 * The kick of the active parts: a die touching one (centre within `KICK_SHELL` of its surface)
 * that is not already leaving it fast enough is fired off along the part's outward normal at
 * `max(kickSpeed, rebound × arrival speed)`, with a small hop off the deck. A pure function of
 * position, velocity, time (the kicks fade late in a roll) and the die's fate, drawn before the
 * roll: where it leaves the arch, and how far each kick strays in direction and strength.
 */
function pinballKickAt(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  tSec: number,
  out: THREE.Vector3,
  dieIndex?: number
): boolean {
  const fate = dieIndex === undefined ? undefined : fates[dieIndex];
  const dy = pos.y - L.boardOriginY;
  const dz = pos.z - L.boardOriginZ;
  const s = dy * SIN - dz * COS;
  const h = dy * COS + dz * SIN;
  if (pos.z > L.trayZBack - 0.2 && pos.y < TRAY_DRAG_TOP_Y) {
    // The leather-lined landing tray soaks up a draining die's run; gentle wall clearance keeps
    // dice from leaning cocked on the rails, and a slight pull off the ramp foot gives late dice room
    let ax = -vel.x * TRAY_DRAG;
    let az = -vel.z * TRAY_DRAG;
    const speed = Math.hypot(vel.x, vel.z);
    if (speed > 0.35) {
      const leftGap = pos.x - L.leftWallX;
      const rightGap = L.playfieldRightX - pos.x;
      const frontGap = L.trayZFront - pos.z;
      if (leftGap < 0.9) ax += 4.5 * (1 - leftGap / 0.9);
      else if (rightGap < 0.9) ax -= 4.5 * (1 - rightGap / 0.9);
      if (frontGap < 0.9) az -= 4.5 * (1 - frontGap / 0.9);
    }
    out.set(ax, 0, az);
    return true;
  }
  if (pos.x > L.laneLeftX - 0.05) {
    // Auto-plunger: a die that rolled back down the shooter lane is fired up it again
    if (s > AUTO_PLUNGER_TOP_S) return false;
    const vs = vel.y * SIN - vel.z * COS;
    if (vs >= AUTO_PLUNGER_TRIGGER_VS) return false;
    const dvs = AUTO_PLUNGER_SPEED - vs;
    out.set(0, dvs * SIN, -dvs * COS).multiplyScalar(1 / PHYSICS_DT);
    return true;
  }
  if (pos.x > L.playfieldRightX + 0.3) return false;
  if (s < -0.5 || h > L.glassClearH + 0.5) return false;
  if (fate && !fate.leftArch && s > ARCH_EXIT_MIN_S && pos.x <= fate.exitX) {
    fate.leftArch = true;
    // Turn from along the rail (leftward round the arch) in towards the playfield
    const r = Math.hypot(pos.x, s - L.archStartS);
    const inX = -pos.x / r;
    const inS = -(s - L.archStartS) / r;
    const c = Math.cos(fate.exitAngle);
    const si = Math.sin(fate.exitAngle);
    const dvx = (inS * c + inX * si) * fate.exitSpeed - vel.x;
    const dvs = (-inX * c + inS * si) * fate.exitSpeed - (vel.y * SIN - vel.z * COS);
    out.set(dvx, dvs * SIN, -dvs * COS).multiplyScalar(1 / PHYSICS_DT);
    return true;
  }
  const draining = fate !== undefined && fate.leftArch;
  if (draining) out.set(0, -DRAIN_PULL * SIN, DRAIN_PULL * COS);
  const fade = kickFade(tSec);
  if (fade <= 0) return draining;
  const contact = elementContactAt(pos.x, s, KICK_SHELL);
  if (!contact) return draining;
  const { part, nx, ns } = contact;

  // Velocity in playfield coordinates: across (x), uphill (s) and off the deck (h)
  const vs = vel.y * SIN - vel.z * COS;
  const vh = vel.y * COS + vel.z * SIN;

  // Kick direction: the outward normal, except that a die struck on a part's upper side is flung
  // off round it to the side (the way it was already heading) rather than straight back up the
  // slope, where it would only fall onto the same part again
  let dx = nx;
  let ds = ns;
  if (ns > 0) {
    const side = Math.abs(nx) > 0.05 ? Math.sign(nx) : vel.x !== 0 ? Math.sign(vel.x) : pos.x < PLAYFIELD_CENTER_X ? -1 : 1;
    dx = nx + side * ns * UPHILL_SIDEWAYS;
    ds = ns * (1 - UPHILL_KICK_LOSS);
    const inv = 1 / Math.hypot(dx, ds);
    dx *= inv;
    ds *= inv;
  }
  let power = 1;
  let hop = part.hop;
  if (fate && fate.kicks.length > 0) {
    if (tSec - fate.lastContactSec > HIT_GAP_SEC) fate.hits++;
    fate.lastContactSec = tSec;
    const k = ((fate.hits - 1) % KICKS_PER_DIE) * 3;
    const turn = fate.kicks[k]! * part.scatterRad;
    const c = Math.cos(turn);
    const si = Math.sin(turn);
    const tx = dx * c - ds * si;
    const ts = dx * si + ds * c;
    // Never turned back into the part it bounced off
    const lift = Math.max(0, MIN_OUTWARD - (tx * nx + ts * ns));
    const inv = 1 / Math.hypot(tx + nx * lift, ts + ns * lift);
    dx = (tx + nx * lift) * inv;
    ds = (ts + ns * lift) * inv;
    power += fate.kicks[k + 1]! * part.scatterPower;
    hop *= 1 + fate.kicks[k + 2]! * 0.6;
    const tired = THREE.MathUtils.clamp((fate.hits - FRESH_HITS) / (TIRED_HITS - FRESH_HITS), 0, 1);
    power *= 1 - tired * (1 - TIRED_KICK);
  }
  const vd = vel.x * dx + vs * ds;
  const vn = vel.x * nx + vs * ns;
  const target = Math.max(part.kickSpeed * fade, -vn * part.rebound) * power;
  if (vd >= target) return draining;
  const dvd = target - vd;
  // A scattered kick replaces the die's sideways drift too, so its direction is really the new one
  const side = fate ? vel.x * -ds + vs * dx : 0;
  const dvh = Math.max(0, hop * fade - vh);

  // Board-plane direction (x, s) and the deck normal back to world: SLOPE_UP = (0, SIN, -COS), BOARD_NORMAL = (0, COS, SIN)
  const k = 1 / PHYSICS_DT;
  const ax = dx * dvd + ds * side;
  const as = ds * dvd - dx * side;
  out.set(ax * k, (as * SIN + dvh * COS) * k, (-as * COS + dvh * SIN) * k);
  return true;
}

export const PINBALL_PHYSICS: StagePhysics = {
  gravityY: -31.0,
  maxSimSteps: 2640, // 22 s ceiling: 30-die staggered multiball through all 5 bumpers, wedges, and diamond splitter
  buildColliders: buildPinballColliders,
  entryKinematics: pinballEntryKinematics,

  clampStartPosition(pos) {
    // Keep launched dice off the floor; tray flicks are already clamped in flickEntry
    pos.y = Math.max(pos.y, 0.75);
  },

  classifySurface(x, y, z): CollisionImpactEvent['surface'] {
    if (isInsideTray(x, z) && y < 1.3) {
      const nearWall =
        x < L.leftWallX + 0.65 || x > L.playfieldRightX - 0.65 || z > L.trayZFront - 0.65;
      if (nearWall) return 'wood';
      return y < 0.78 ? 'leather' : 'die';
    }
    if (x > L.laneLeftX - 0.05) {
      // The auto-plunger's iron striker at the foot of the shooter lane
      const s = (y - L.boardOriginY) * L.sinSlope - (z - L.boardOriginZ) * L.cosSlope;
      return s < AUTO_PLUNGER_TOP_S + 0.3 ? 'iron' : 'wood';
    }
    return elementSurfaceAt(x, y, z) ?? 'wood';
  },

  accelerationAt: pinballKickAt,

  // Every attempt's entry kinematics are set up just before this, so the pulls are known
  resetFieldState(dieCount) {
    fates = Array.from({ length: dieCount }, (_, i) => drawFate(launchPowers[i] ?? null));
  },

  // Hits on the bumpers, kickers, target and posts drive their sounds and lights: never drop them
  isPriorityImpact: (surface) => surface === 'bumper' || surface === 'kicker' || surface === 'target' || surface === 'post',

  isValidRest(pos, alignmentDot) {
    return alignmentDot >= 0.97 && pos.y >= 0.08 && pos.y <= 1.35 && isInsideTray(pos.x, pos.z);
  },
};

export { DIE0_REST_POS };
