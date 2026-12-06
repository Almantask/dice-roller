# Plan: Selectable Rolling Stages (dice tower, bowl, horn cup …)

Status: done · 2026-12-05 · all phases (0–5) merged to `main`

## Goal

Let the player choose **how** dice are rolled: the physical apparatus and its scene. The
options are the current oak table, a dice tower, a rolling bowl, and so on. Dice, rules, scoring,
history and the CSPRNG fairness core stay exactly as they are. Only the visualisation changes:
the 3D scene, the physics geometry, the camera, and how a cast enters the scene.

In this plan, one of these visualisations is called a **Rolling Stage** (*Metimo Vieta*).

## Why it is not just a scene swap

The fairness core works for any geometry. The outcome is committed by CSPRNG *before* physics runs, and
physics only animates the path. But the oak table is hard-coded through `TABLE_LAYOUT` in about ten places:

| Place | Table-specific assumption |
|---|---|
| `physics/rapierWorld.ts` `buildArenaStaticColliders` | floor, 4 walls and ceiling built from `TABLE_LAYOUT` |
| `physics/fairPhysicsEngine.ts` `sanitizeThrowKinematics` | clamps start position into the arena and aims velocity at arena centre |
| `simulateFairRollBatch` | clamps start positions to arena again; `nearWall` decides impact `surface` sound |
| settle check | accepts only `0.08 < y < 1.35` (floor at y = 0); `MAX_SIM_STEPS = 540` (4.5 s) |
| symmetry blend | `blendDurationSec = clamp(firstImpact × 0.9, 0.14, 0.24)`: needs ~0.14 s of free flight before the first contact |
| `TrayShakeSimulator` (lines ~561, ~660) | pour target and tray floor from `TABLE_LAYOUT` |
| `scene/tableAndTray.ts` | builds the bog-oak arena + Gelda tray visuals |
| `input/interactionController.ts` | “is this over the arena?” thresholds |
| `main.ts` (pour ~571, cast ~686, tray ~912/932) | spawn positions for cast/pour, floor height of resting dice |
| `scene/sceneManager.ts` | camera presets are hand-placed for the table |

## Architecture

### `RollingStage` interface (new: `src/stages/stageTypes.ts`)

```ts
interface RollingStage {
  id: StageId;                     // 'oak-table' | 'dice-tower' | 'rolling-bowl' | 'horn-cup'
  name: string; balticName: string; description: string;

  // ---- physics (headless, used by fairPhysicsEngine) ----
  buildColliders(world, obstacles): void;          // replaces buildArenaStaticColliders
  entryKinematics(spec, i, n): { pos; linVel; angVel }; // replaces sanitizeThrowKinematics (keeps crypto jitter + min spin)
  isValidRest(pos, alignmentDot): boolean;         // replaces the hard-coded y/flatness check
  classifySurface(pos): ImpactSurface;             // replaces nearWall → wood/leather/iron
  maxSimSteps: number;                             // a tower needs longer than 4.5 s
  restRegion: { center; halfExtents; floorY };     // where settled dice can rest; used for focus/camera

  // ---- staging & input ----
  castMethods: CastMethod[];                       // which of cast / shaken / thrown are available
  castEntryPoint(i, n): Vector3;                   // where “Cast Selected” releases dice
  pourEntryPoint?(i, n): Vector3;                  // shake-mode pour target
  isOverRollArea(worldPoint): boolean;             // used by interactionController

  // ---- visuals ----
  buildVisuals(theme, graphicsMode): StageVisuals; // { group, setTheme, setGraphicsMode, update(dt), dispose }
  cameraPresets: Record<CameraPreset, CameraPose>;
}
```

- `TABLE_LAYOUT` becomes the private layout of the `oak-table` stage.
- **Each stage brings its own staging area** (`stage.staging: StagingArea`, see below). The Gelda tray
  becomes the oak table's staging area. The selection UX (click, Ctrl/Shift multi-select, Ctrl+A) stays shared:
  it acts on die meshes and slot indices, not on the tray.
### `StagingArea` interface (per stage)

```ts
interface StagingArea {
  id: string; name: string; balticName: string;
  capacity: number;                                 // must be ≥ MAX_PHYSICAL_DICE (30)
  slotPositionInto(i, n, out): Vector3;             // replaces getTraySlotWorldPositionInto
  restFloorY: number;                               // replaces TABLE_LAYOUT.trayFloorY in main.ts
  buildVisuals(theme, graphicsMode): StagingVisuals; // { group, restPose, setTheme, setGraphicsMode, dispose }

  // Shake Mode (optional: a stage without a shaker hides the Shake button and the `S` key)
  shaker?: {
    containerColliders(body): void;                 // kinematic container used by the shake simulator
    holdOffset: Vector3;                            // replaces TrayShakeSimulator.trayOffset
    pourPose(t01): { pos; quat };                   // replaces the hard-coded 0.42 s tray tilt in main.ts
    pourDurationSec: number;
    pourTarget(i, n): Vector3;                      // where the shaken dice are released into the stage
  };

  castTransfer(i, n): { from; to; durationSec };    // how “Cast Selected” carries dice from slot to entry point
}
```

- `TrayShakeSimulator` becomes `ShakerSimulator`. It already drives the tray as a kinematic Rapier
  body, so it only needs the container colliders, hold offset and pour target to come from `staging.shaker`
  instead of `TABLE_LAYOUT`.
- `SceneManager.tableVisuals.trayGroup` / `trayRestPos` become `stageVisuals.staging.group` / `restPose`.
- Grab & flick still works from any staging area. Each stage decides what happens on release
  (the tower drops the die into the hopper).

- The stage registry is `src/stages/registry.ts` (`STAGES`, `getStage`, `DEFAULT_STAGE_ID = 'oak-table'`).
- `simulateFairRollBatch(specs, obstacles, stage)` takes the stage. Commitment, proof digests,
  symmetry conjugation and the retry loop stay unchanged.
- Stages may add **moving colliders** (kinematic bodies with scripted poses) to the *fair* sim. Only the horn cup
  needs them, because its dice start inside the horn as it tips. The sim samples the same script when it plays the
  roll back, so playback stays deterministic. The other shakers (Gelda, kaušas, tošinė) are interactive only: their dice
  enter the fair sim at `pourTarget` with the usual jitter, as Shake Mode does today.

### Fairness invariants (every stage must keep these)

1. Outcomes are committed before the first physics step. A stage can never cause a re-draw.
2. Every throw still gets crypto jitter on entry and a random-axis spin of at least 19.5 rad/s. A stage may reshape
   the entry, but it cannot remove the randomness.
3. The airborne symmetry blend must finish before or during the first contacts. In the tower, the
   **hopper and the top of the shaft down to the first baffle are solid wood**, and the lattice starts below it.
   The blend (0.14–0.24 s) therefore happens out of sight, and only the locked rigid tumble shows through the slats.
4. Anti-snookering stays: dice already resting in the stage's landing area become fixed obstacles.
5. A cocked die still triggers a physics retry (up to 14 attempts), never a new outcome.

## Candidate stages (all original, Samogitian-themed)

| # | Stage | Staging area & shaker | What happens | Physics needs | Visual notes |
|---|---|---|---|---|---|
| 1 | **Oak Table** (*Alko Stalas*), existing | **Gelda** ashwood trough (current); shaken in place, tipped onto the table | current behaviour | none, extracted as is | unchanged |
| 2 | **Dice Tower** (*Pilies Bokštas*) | dice wait on stepped **oak shelves** built into the tower's base; Shake Mode lifts them into a carved **kaušas** (ladle-scoop) that rattles and then tips into the hopper | dice drop into a hopper on top of a wooden hill-fort watchtower, rattle down 3–4 inner baffles, and roll out of an arched gate into a fenced landing yard | static colliders for shaft, angled baffles, exit ramp and yard; longer `maxSimSteps`; entry = small random jitter above the hopper | carved log tower with an iron-banded roof; **open lattice front** of oak slats below the first baffle so dice are seen tumbling down; the camera tilts from hopper to yard |
| 3 | **Rolling Bowl** (*Medinis Dubuo*) | dice wait on a woven linen **rankšluostis** cloth beside the bowl; Shake Mode uses a lidless **birch-bark box** (*tošinė*) flung toward the rim | dice are flung against the rim of a turned wooden bowl, spiral around and settle on its flat base | flat-bottom floor + convex polygonal ring of tilted wall segments (avoids trimesh concave issues); `isValidRest` only on the flat base | lathe-turned maple with a carved sun-rosette rim; fits the overhead camera |
| 4 | **Horn Cup** (*Ragų Taurė*) | dice wait in a carved **antler rack**; the horn itself is the shaker, and Cast puts the selected dice in the horn and tips it | dice are shaken in a mounted drinking-horn cup, which is then upended onto the table | kinematic cup collider (scripted shake + tip pose curve) on top of the oak-table colliders | uses the existing table plus an animated horn; the most theatrical stage |

Order (decided): **Tower first.** It is the example you gave and it exercises the most of the interface
(entry, long sim, a separate landing region, a hidden blend, camera). Bowl is cheap after that. Horn Cup
needs kinematic colliders, so it comes last.

## Selection UX

- A **stage picker** in the HUD header: cards with a small illustration, the Lithuanian name, and a one-line
  description, in the same style as the skin swatches. Keyboard: `T` cycles stages.
- Switching is allowed only when no roll is in progress. A switch leaves Shake Mode if it is active, disposes and rebuilds
  the stage and staging visuals, puts every die back in the new staging area's slots (selection and skins are kept),
  and resets the camera to the stage's default preset.
- The choice is saved in `localStorage` under the key `zemaiciu_kauliukai_stage_v1`, and the URL accepts `?stage=<id>`.
- Cast methods the stage doesn't support are hidden in the HUD. For example, the tower has no free flick-throw:
  a grabbed die released over the hopper is dropped into it instead.
- History: add an optional `stageId` to `RollRecord`, shown as a small icon. It is display-only. Old records load fine.

## Phases

### Phase 0: Land in-flight work
Commit the uncommitted graphics-mode changes (`proceduralTextures.ts`, `sceneManager.ts`,
`tableAndTray.ts`, `types.ts`) so the refactor starts from a clean tree.

### Phase 1: Extract the oak table as a stage (no behaviour change)
- Create `src/stages/oakTable/` and move `TABLE_LAYOUT`, `buildArenaStaticColliders`,
  `sanitizeThrowKinematics`, the settle check, surface classification, and `createTableAndTrayVisuals` into it.
- Split the Gelda tray out of `tableAndTray.ts` into `src/stages/oakTable/geldaStaging.ts` as the first
  `StagingArea`. It owns `getTraySlotWorldPositionInto`, the tray visuals, the shaker container colliders, and the
  0.42 s tilt-pour pose that is currently inline in `main.ts`.
- Rename `TrayShakeSimulator` to `ShakerSimulator` and feed it from `staging.shaker`.
- Thread `stage` through `simulateFairRollBatch`, `InteractionController`, and the spawn and rest-height code in
  `main.ts`. Replace `tableVisuals.trayGroup` / `trayRestPos` with the staging visuals, and move the camera presets into the stage.
- **Exit criterion:** every existing test passes without edits, and the app looks and plays the same.

### Phase 2: Registry, picker, switching
- Stage registry, HUD picker, the saved key, `?stage=`, the switch flow (return dice, dispose/rebuild, reset camera), and `stageId` in history.
- `StageVisuals.dispose()` frees geometries, materials and textures. Check that switching back and forth doesn't grow GPU memory.

### Phase 3: Dice Tower
- Colliders: hopper funnel, square shaft, 3–4 alternating baffles at about 30°, exit ramp, and a walled landing yard on the table.
- Tune `entryKinematics` so dice don't jam: small random lateral velocity, the standard spin, and a 0.3 s stagger
  between dice in a batch so they cascade instead of all entering at once.
- Visuals: log-tower model built from Three.js primitives with the existing procedural oak/iron textures
  and a torch-lit gate. Add a "follow" camera move from the hopper down to the yard during playback.
- **Open lattice front:**
  - *Physics:* the front is one solid invisible cuboid collider, so dice never catch on slat edges or slip through.
    The slats are only visual.
  - *Visuals:* vertical oak slats with diagonal cross-braces in a woven *vijtinė juosta* rhythm. The gaps are about
    0.35 units, narrower than the smallest die (d4), so the lattice looks plausible.
  - *Opaque top:* the hopper and the shaft above the first baffle are closed planks (see fairness invariant 3).
  - *Lighting:* a warm point light inside the shaft so falling dice are lit through the gaps. Slats cast
    shadows onto the dice in visuals mode only.
  - *Performance mode:* replace the slats with one plane using an alpha-tested lattice texture (one draw call).
  - *Camera:* the default tower preset faces the lattice at a slight angle. The follow camera keeps the falling dice
    framed through the slats, then settles on the yard.
  - *Picking:* the lattice meshes are excluded from `InteractionController` raycasts, so they never block die clicks.
- **Staging: oak shelves + kaušas:**
  - *Shelves:* three stepped oak ledges around the tower base with ten slots each (capacity 30). Each slot has a
    shallow carved cup so dice sit upright and stay readable.
  - *Cast:* selected dice hop one by one from their shelf slot into the hopper. `castTransfer` is a short arc of about
    0.25 s, staggered to match the entry stagger.
  - *Shake Mode:* selected dice are lifted into a carved **kaušas** that follows the mouse like the Gelda does today. The
    shaker's colliders are a shallow rounded box plus a handle that doesn't collide. Pour = the kaušas tips over the hopper.
  - *Grab & flick:* releasing a die over the hopper drops it in. Releasing it anywhere else returns it to its shelf.
- Audio: hollow wooden “tok-tok” impacts inside the shaft. Add a `surface: 'tower'` impact type to `balticAudio.ts`.

**Phase 3 as built (deviations found while tuning, so every pool of 1–30 dice settles on its first tries):**
- Entry delay is a new optional `EntryKinematics.entryDelaySec`: the die is held (disabled) until then and its symmetry
  blend is timed from its own entry. A test checks the blend ends above the lattice (invariant 3).
- Stagger is a fixed 0.3 s, so a 30-die cascade takes about 9 s to enter (`maxSimSteps` 1920 = 16 s). Shorter gaps jammed the
  baffles. Every die first waits at its origin, then makes a 0.28-0.4 s spinning hop into the hopper (playback only,
  `src/stages/entryHop.ts`): it leaps out in front of the tower, climbs over the hopper rim and drops in, each die with
  its own speed, height, swing and spin. The stage's `entryHop` route keeps the hop clear of the walls and the kaušas;
  dice enter the sim around the rim at 3.4-6 units/s downwards, slow enough that the blend still ends behind the planks.
- Shaft is 4.0 × 2.35 inside with 2-unit baffle gaps. The bottom is a 32° exit chute out through the gate plus a 10° apron
  into the yard; chute, apron and baffles are slick (min-combined friction); the yard floor is smooth (0.2).
- The yard is 11 × 7.8. `isValidRest` now gets the full position, so a die left in the shaft counts as a failed rest.
- The kaušas hangs on the key-lit (left) flank at mid-height and holds 12 dice (`StagingShaker.maxDice`); larger
  selections can only be cast. `StagingArea.restFloorY` became `slotFloorY(i, n)` for the stepped shelves.
- Picking needed no change: raycasts only ever test dice meshes.
- The oak table still cannot reliably settle 30 dice (pre-existing), so the shared contract test uses 1, 6 and 20 dice,
  and the tower has its own 30-die jam test.

### Phase 4: Rolling Bowl
- Polygonal ring colliders, flat-base rest check, a rim-flung entry, and the overhead camera.
- Staging: a woven linen *rankšluostis* with a red geometric border, laid in a grid of slots. Shake Mode uses a lidless birch-bark
  *tošinė* box, and the pour flings dice tangentially at the rim so they spiral.

**Phase 4 as built:**
- The bowl's wall has a shallow (~12°) first ring between the base and the curve. Without it, dice came to rest
  cocked at the foot of the wall. Dice resting on that ring still read flat, so the rest check counts the base
  plus the ring (`restRadius` 6.05).
- An inward-sloping rolled lip replaces the flat rim: dice used to come to rest on top of the wall segments.
- Every throw is given at least 4 m/s of tangential speed, so even a straight flick spirals. Casts and pours hop
  onto the rim (0.4 s); a flick starts where it was released.
- Settles 6, 20 and 30-die casts with 0 bad batches in 12 each.

### Phase 5: Horn Cup (optional), removed 2026-12-05

**Removed 2026-12-05:** the Horn Cup is no longer a selectable stage. Its code was deleted; the generic
`StagePhysics.kinematicScript` support it introduced stays, unused. Notes below are kept for history.

- Kinematic body support in the sim (scripted pose curve sampled at 120 Hz), the shake/tip animation,
  and reuse of the oak-table rest area.
- Staging: a carved antler rack with pegged slots. The horn is both shaker and cast: Cast drops the selected dice into the
  horn, plays a short scripted shake, then tips it inside the fair sim. Interactive Shake Mode drives the same horn by mouse.

**Phase 5 as built:**
- `StagePhysics.kinematicScript`: kinematic bodies posed each 120 Hz step by a fixed function of time and batch
  size (no randomness), and the sim never ends before the script does. Playback poses the staging group from the
  same function on the roll clock, so the visual horn matches the simulated one exactly.
- The horn holds 8 dice. Larger casts pour in volleys of 8, one every 3.8 s (30 dice = 4 volleys, about 15 s).
  Each volley: the dice hop in from the antler rack, an invisible lid closes, the cup shakes for 0.9 s, the lid
  opens, and the cup tips 120° about its pour lip and swings back.
- The stage reuses the oak table's colliders with the right wall lowered under the horn and a higher ceiling.
  Every die goes through the horn: a grabbed die released anywhere but the rack drops into it.
- Rapier 0.21 (see the dependency upgrade) needed lower die and oak-floor friction so dice stop leaning on each
  other; the oak table still fails most 30-die casts, which predates this work.

## Testing

- **Parameterised stage test** (`tests/stages.test.ts`): for every registered stage, run N batches (1, 5 and 30 dice,
  mixed kinds) and check that all of them settle inside `restRegion` within the retry budget, that every die's top face
  matches its committed `faceIndex`, and that the sim never needs more than `maxSimSteps`.
- **Jam test** for the tower: no die is still moving or stuck in the shaft when the batch ends.
- **Staging test:** for every staging area, check that `capacity ≥ MAX_PHYSICAL_DICE`, that slot positions for n = 1..30
  don't overlap (minimum spacing > the largest die's diameter), and that every slot lies inside the staging bounds.
  For every shaker, check that a fully loaded shake-and-pour lands every die in the stage's entry region.
- `antiGaming.test.ts`, `csprng.test.ts` and `symmetryGroups.test.ts` stay stage-independent and unchanged.
  Add one anti-gaming case per stage: a zero-velocity drop still gets the minimum spin and jitter.
- Manual check in `npm run dev`: switch stages mid-session, every cast method, light/dark mode, performance mode, and reload.

## Risks

- **Tower jams and cocked landings.** Narrow shafts and baffles cause more retries. Tune the geometry
  until the parameterised test passes at a high rate. Every retry costs a full headless sim on the main thread.
- **Sim time.** A 30-die tower batch at 120 Hz for about 7 s means heavier pre-simulation. If the pause before
  playback becomes noticeable, move `simulateFairRollBatch` into a Web Worker. This is worth doing anyway, but it is a separate change.
- **Phase 1 refactor size.** `TABLE_LAYOUT` is used in many places. Land Phase 1 as a pure move-and-wrap commit.
- **Shake feel.** The Gelda's shake was tuned for a long trough. A small kaušas or tošinė holding 30 dice will overflow,
  so each shaker needs its own tuning: container size, hold offset, damping, and possibly a lower dice cap in Shake Mode
  only (larger pools fall back to Cast).
- **Concave geometry.** Build the bowl and the tower from convex pieces (cuboids and convex hulls), not trimeshes, to keep collisions stable.

## Open decisions

1. ~~Tower visibility~~: **decided 2026-12-04: open lattice front**, with an opaque hopper and upper shaft (see Phase 3).
2. ~~Shared tray or per-stage staging~~: **decided 2026-12-04: stage-specific staging**. See the `StagingArea` interface
   and the staging column in the stage table.
3. ~~First stage after the extraction~~: **decided 2026-12-04: Dice Tower** (Phase 3), then Rolling Bowl, then Horn Cup.

All open decisions are settled. The plan is ready to start with Phase 0.

### Phase 6: Trebuchet (Trebušetas), added 2026-12-06

Added as a catapult, turned into a trebuchet the same day with a five times wider wind-up, higher throws and a field
four times longer and wider (90 × 44). A tall timber trebuchet at the back of a fenced earthen field. It has no Shake Mode: the dice wait heaped in its sling pouch
(one layer up to 16, then a 16 + 9 + 4 + 1 pyramid). The arm rests raised (−5°, the pouch hanging 1 below its end),
and the player pulls the pouch to lower it, down to −40° at full power, and lets go.

- `RollingStage.launcher` (`StageLauncher`): the staging group is the arm, turning about its axle. Its poses are fixed
  functions of the shot (`LaunchShot`: power 0..1 and a wind-up time), so playback and the sim agree on the release.
  `DieThrowSpec.launch` carries the shot into the stage's entry kinematics. The counterweight hangs from the arm's
  short end and stays upright.
- Winding: `InteractionController` takes hold of the arm when a press lands within `grabRadius` of the loaded pouch,
  and maps the drag on a horizontal plane to power (back, away from the field, or towards the viewer). Below
  `minPower` the arm springs back unfired. Cast / `Space` fire `defaultShot` (0.4, with a 0.55 s wind-up).
- Power: the release speed is 13 + 35 × power^1.6 (five times the catapult's 10.5 to 17.5 span). The throw leaves at
  42° while that lands short of x = 30; stronger shots are thrown steeper (solved by bisection, up to 88°) so they
  climb high (about 17 at the weakest, 50 at full) and come down 20 to 55 into the field.
- Swing: Hermite curves from the wound angle to the release (sooner for harder shots), braking over the top to 110°,
  holding, then winding back down to rest.
- Sim: the trebuchet has no colliders. Every die enters when the sling lets go, at its heap slot spread out ×1.65
  about the heap's centre (the sim keeps entries 1.32 apart), with the pouch's speed. The heap fans out in flight
  (dice ahead slightly faster, dice to the side drifting outwards) so 30 dice do not knock into each other in the air;
  crypto jitter and the standard spin on top. Playback shows the dice riding the pouch until then and eases the spread
  in over 0.35 s.
- Invisible walls enclose the field and the trebuchet's yard up to a lid at 100, so no die is lost; one that lands
  outside the field is thrown again. The back palisade is 1.5 high (the dice fly over it). Settles 1, 6 and 30-die
  shots at the weakest, a Cast and full power.
- Camera: during a launcher shot the frame-all camera also frames where the dice are still going (the sim's tracks,
  bounded per 0.2 s from then on), so it pulls back at once to show the whole throw and closes in as the dice come
  down; the stage thins the fog (`StageCameraRig.fogScale`) for the wide view.
- Offered in the phone app too (finger drawn).
