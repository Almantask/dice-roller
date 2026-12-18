# Build plans for the nine shortlisted stages

Companion to [stage-ideas-shortlist.md](stage-ideas-shortlist.md). Each stage follows the pattern the existing ones use
(`src/stages/<id>/`: `layout.ts`, `<id>Physics.ts`, a staging file, `<id>Visuals.ts`, `index.ts`), is registered in
`src/stages/registry.ts`, gets an LT description in `LT_STAGE_DESCRIPTIONS` and a mention in `supporter.perkStages`
(EN and LT), and is covered by the shared contract tests in `tests/stages.test.ts` (1, 6 and 20 dice settle validly)
plus its own tests. Every stage must keep the fairness invariants in `selectable-dice-rollers.md`. Finish each one with
`npm test`, `npm run typecheck`, a real roll in the browser, a commit and push to `main`, and an APK
(`npm run android:build`).

## What the engine can and cannot do today

- **Outcomes are fixed first.** The fair sim (`simulateFairRollBatch`) runs the whole roll before playback, so a player
  can only shape a roll **before the cast**: a launch power, a lever pull, a chosen setting. Live input during the roll
  (tilting the phone, tapping mid-flight) can never change the path.
- **Moving parts:** `StagePhysics.kinematicScript` is supported by the sim (kinematic bodies posed from a fixed
  function of time and batch size), but no stage uses it yet, and playback only animates **one** of those bodies, the
  staging group (`stagingBodyIndex`).
- **Gravity** is one fixed `gravityY` per stage. There is no hook for per-step forces.
- **Launchers** (`StageLauncher`) give a draw-and-release with a single `power`. A shot has no aim direction.
- **Audio surfaces** are a closed union (`CollisionImpactEvent['surface']` in `src/types.ts`). A new material needs a new
  entry there and a voice in `src/audio/balticAudio.ts`.

## Shared engine work (do once, before the stages that need it)

| Id | Change | Where | Needed by |
|---|---|---|---|
| **E1** | **Multi-body kinematic playback.** Add `StageVisuals.poseKinematics?(tSec, n)`, called every frame during playback on the same clock as the dice (and with `t = 0` at rest), so every scripted body's mesh follows its `poseAt`. Keep `stagingBodyIndex` for the staging group. Test: each script's poses are pure (same `t` gives the same pose) and its `durationSec` covers the motion. | `stageTypes.ts`, `main.ts` (next to the existing `kinematicScript` branch) | Oubliette Pit, Dungeon Crawl, Kraken's Maelstrom, Unlit Room, Chain Reaction |
| **E2** | **Force fields and time-varying gravity in the fair sim.** Add `StagePhysics.forceAt?(pos, linVel, tSec, out)` (applied to each awake die before every `world.step()` with `resetForces` + `addForce`) and `gravityAt?(tSec, out)` (sets `world.gravity` per step). Both must be deterministic (no randomness) and must return plain `-y` gravity and zero force over the rest region by the time dice settle, because the top-face reading assumes world up. Playback needs no change: it replays the recorded tracks. Tests: same seed gives identical tracks, and dice settle validly. | `stageTypes.ts`, `fairPhysicsEngine.ts` | Gravity Slingshot, Unlit Room (and the whirlpool option in Kraken's Maelstrom) |
| **E3** | **Aimed launch shots.** Add an optional `aimRad` to `LaunchShot` and an optional `aimFromDrag(start, current)` to `StageLauncher`. The stage's entry kinematics clamp it to a safe cone and still add crypto jitter. Widen `bannerKeyPrefix` beyond `'launcher' \| 'pinball'`. | `stageTypes.ts`, `interactionController.ts`, `main.ts`, `hud.ts` | Slingshot Stage, Gravity Slingshot |
| **E4** | **Draw haptics.** An optional `StageLauncher.drawHaptic?(power)` that `main.ts` plays as the draw deepens (rate-limited ticks through the existing haptics module), plus a stronger snap on release. | `stageTypes.ts`, `main.ts` | Slingshot Stage (the trebuchet and pinball can opt in too) |

---

## 1. Slingshot Stage (*Laidynė*): effort low–medium, engine work E3, E4

**Concept:** a leather sling between two carved oak posts. Pull the pouch back, aim slightly, let go. Dice fly into a
woven-linen backstop and drop into a catch basin.

- **Input:** a `StageLauncher`. `drawnPoseInto` moves the pouch back along the drag; `powerFromDrag` is the drag length;
  `aimFromDrag` (E3) is the sideways angle, clamped to about ±12°. Cast and Space fire `defaultShot`.
- **Staging:** the dice ride the pouch (`slotRidesLauncher` true for the first ~6). Extra dice wait on a shelf beside
  the posts and hop into the pouch, like the pinball feeder.
- **Physics:** static colliders only: posts, a tall linen backstop (high friction, low restitution so dice drop
  instead of bouncing back), and a shallow basin (reuse the Rolling Bowl's wall-ring builder at a smaller radius) with
  invisible walls and a lid. Entry speed scales with power; aim rotates the launch velocity; crypto jitter and minimum
  spin as usual.
- **Visuals:** the bands are two `TubeGeometry` curves from the post tips to the pouch, rebuilt from the pouch pose each
  frame. The pouch is a leather patch. Bands stretch, then whip forward over `shotDurationSec`.
- **Audio and haptics:** a creak loop while drawing, rising haptic ticks (E4), a snap on release (`thumpSurface`), and a
  soft thud on the linen (new `'cloth'` surface).
- **Camera:** behind and above the posts, looking over the sling into the basin.
- **Tests:** min-power and max-power shots both settle in the basin; full aim left and right never misses the basin;
  a 30-die shot settles.
- **Risk:** it is close to the trebuchet. Keep the throw flat and fast with the backstop catch so it feels different.

## 2. The Oubliette Pit (*Požemio Šulinys*): effort medium, engine work E1

**Concept:** yank a rusty lever. A trapdoor drops the dice down a slimy stone shaft past swinging pendulums, iron
grates and a turning portcullis wheel onto torch-lit flagstones.

- **Input:** a plain Cast. The lever is the staging group and swings during `releaseAnimation` (`playOnCast: true`).
  Optional later: a `StageLauncher` where the lever's pull power sets the drop height.
- **Staging:** dice wait on a stone ledge by the lever and hop into the trapdoor (an `entryHop` like the tower's).
- **Physics:** a closed shaft like the tower's (`towerPhysics.ts` is the template). Static grates are angled cuboid
  baffles. Two pendulums and a slowly turning spoked wheel are `kinematicScript` bodies with fixed periods; their phase
  starts at the batch start, so every roll replays exactly. Exit chute onto a walled flagstone floor.
- **Fairness:** keep the top of the shaft opaque, as in the tower, so the symmetry blend happens out of sight.
- **Visuals:** a cut-away shaft with an open front grille (like the tower's lattice), wet-stone material, iron chains,
  and flickering torch point lights (performance mode: one light, no flicker).
- **Audio:** a new `'stone'` surface for the walls, with `'iron'` for the grates and pendulums.
- **Tests:** the 30-die jam test (no die left on a grate or wedged against a pendulum); the script poses are pure; the
  blend ends above the grille.
- **Risk:** jams. Keep gaps at least 2× the largest die's circumradius, and give pendulums enough swing to sweep any
  die off a ledge.

## 3. The Dungeon Crawl (*Požemių Žygis*): effort medium (after #2), engine work E1

**Concept:** a cut-away dungeon. The dice fall through the Oubliette's shaft, then pass a swinging door, slide down a
ramp, cross a rubble pit, and spill into a treasure room where a chest creaks open as they settle.

- **Build on #2:** reuse its shaft, traps and materials (move the shared pieces into `src/stages/dungeonKit/`), then add
  two more rooms below and in front of it.
- **Physics:** the door is a `kinematicScript` body (swings open on a timer); the ramp and rubble are static (rubble as
  a few convex cuboids and spheres, never a trimesh); the treasure room is the rest region. The chest lid is a kinematic
  body that opens after `durationSec`; it is purely decorative, so keep it outside the rest region.
- **Camera:** `follow` with a higher weight, or `frameAll`, so the view tracks the dice down through the rooms.
- **Audio:** a different sound per trap (door creak, rubble crunch), timed from the script clock, not from collisions.
- **Tests:** the same as #2, plus no die stopping on the ramp or in the rubble (`isValidRest` only in the treasure room).
- **Risk:** a long path means long rolls. Keep the run under about 6 s, and raise `maxSimSteps` to match.

## 4. Harvest Moon Garden Path (*Daržų Takelis*): effort medium, no engine work

**Concept:** tip a watering can. Dice roll down a winding creek bed past pumpkins and cabbages, hop a little
footbridge, and drop through a scarecrow's hat into a wicker basket. Fireflies, soft thuds, a chime at the end.

- **Input:** Cast. The watering can is the staging shaker (`StagingShaker`, Shake Mode), tipped by the release
  animation. The "water" is visual only: the creek bed's slope moves the dice.
- **Physics:** a gently sloping channel built from short cuboid segments along a spline (like the bowl's wall
  segments), low walls, mossy stones as small spheres, and a footbridge hump. The scarecrow's hat is a funnel (a cone
  ring of cuboids) over a basket (a short cylinder ring) that is the rest region. Use low restitution for a calm feel.
- **Visuals:** an instanced vegetable garden, a curved animated water plane (a UV-scrolling texture), firefly points
  (off in performance mode), and a Baltic-patterned basket rim.
- **Audio:** a new `'soft'` surface (a muffled thud), with a chime when the last die settles.
- **Tests:** dice never stop in the channel (enough slope, low friction); a 30-die cast fits in the basket (size it
  for 30 dice lying flat).
- **Risk:** the basket must hold 30 dice flat. If it can't, let the basket tip them onto a felt mat that is the real
  rest region.

## 5. Kraken's Maelstrom (*Audros Sūkurys*): effort medium, engine work E1 (E2 optional)

**Concept:** a ship's deck in a storm. The deck rolls on a fixed swell, dice slide between barrels, then a whirlpool
at the stern spins them and spits them onto the captain's chart table.

- **Input:** Cast, or a cannon-fire button that is a `StageLauncher` (power is how far the dice fly up the deck). The
  phone-tilt idea is not possible mid-roll; tilt can only set the cast direction before release.
- **Physics:** the deck, rails and barrels are one `kinematicScript` body that pitches and rolls on a fixed sine swell,
  then settles level by `durationSec`. The whirlpool is a funnel bowl (reuse the Rolling Bowl's wall rings, steeper)
  with an exit spout onto the chart table, which is the rest region and stays still. With E2, add a gentle swirl force
  inside the funnel for a stronger spiral.
- **Visuals:** a plank deck, rigging, a storm sky, rain particles, an animated ocean plane, a swirling-water shader in
  the funnel, and a parchment chart.
- **Audio:** creaking timbers on a loop and a splash surface for the whirlpool.
- **Tests:** the deck's pose function is pure and level at rest; no die settles on the moving deck (`isValidRest` only
  on the chart); a 30-die run passes the funnel without jamming the spout.
- **Risk:** dice resting on a moving kinematic body read as not quiet. Make the deck tilt dice off before the swell
  ends.

## 6. Gravity Slingshot (*Žvaigždžių Svaidyklė*): effort medium–high, engine work E2, E3

**Concept:** a holographic star map. Aim and set thrust, launch; the dice swing around small planets' gravity wells,
scatter through an asteroid belt and drop onto a landing pad.

- **Input:** a `StageLauncher` with aim (E3). Power is thrust; aim is the launch angle on the map. There are no
  mid-flight course-correction burns, because the whole flight is simulated before playback.
- **Physics (E2):** the play space is a flat disc with a lid. Use `gravityY` so dice still fall onto the disc, and
  `forceAt` for 2–3 radial wells (an inverse-square force on x/z, softened near the centre and capped). The asteroid
  belt is static spheres. The landing pad is the rest region, and `forceAt` returns zero over it so dice settle on true
  gravity.
- **Visuals:** a dark starfield, emissive planets with ring glow, an orbit-trail line per die (a short ribbon drawn
  from track positions; performance mode turns it off), and a grid hologram floor.
- **Audio:** a sci-fi whoosh when a die passes a well (timed from the track by distance), and a metal pad surface.
- **Tests:** E2 determinism (identical tracks for identical inputs); every aim and power at the clamp edges ends on the
  pad; no die orbits forever (`maxSimSteps` ends the run with dice settled).
- **Risk:** dice can be captured in endless orbits. Add a drag term inside wells (part of `forceAt`, opposite to the
  velocity) and cap the force.

## 7. The Unlit Room (*Tamsus Kambarys*): effort high, engine work E1, E2

**Concept:** a dark room that rearranges itself. The geometry rotates like Escher stairs, gravity drifts mid-roll so
dice fall up a wall, and they show only as glowing pips with ink-smear trails until the result "develops".

- **Input:** Cast, or a flick. The "hold to wake" is a release animation before the cast.
- **Physics:** the room's walls and stairs are `kinematicScript` bodies (E1) that rotate slowly on a fixed schedule.
  Gravity follows `gravityAt` (E2) on a fixed curve (down, then sideways, then up a wall, then down), always ending as
  plain `-y` well before settling. The final floor is still and is the rest region.
- **Visuals:** the main work. Near-black materials; dice drawn as emissive pips with an afterimage trail (a short
  history of track positions rendered as fading sprites); a "develop" post effect on settle (fade from a negative to
  full colour). Performance mode drops the trails and the post effect.
- **Fairness:** the strange gravity only shapes the path. Outcomes are still committed first, and the final rest is
  read on true up, which E2's tests enforce.
- **Audio:** low drones, with reversed-sounding impacts on a new `'void'` surface.
- **Tests:** gravity is exactly `-y` from a fixed time on; every die settles validly on the final floor; script poses
  are pure.
- **Risk:** players may lose track of the dice in the dark. Make settled dice light up fully at the end.

## 8. Chain Reaction Contraption (*Grandininė Reakcija*): effort high, engine work E1

**Concept:** a Rube Goldberg machine. A released ball tips a seesaw, topples dominoes, trips a lever and opens a
trapdoor, and the dice ride a conveyor out onto a landing felt.

- **Approach:** to stay fair and deterministic, the machine is **scripted, not simulated**. Every link (ball, seesaw,
  dominoes, lever, trapdoor, conveyor) is a `kinematicScript` body with a hand-authored timeline, so it looks like a
  chain of collisions but replays exactly. Only the dice are dynamic. This avoids having to make jointed bodies replay
  exactly in the fair sim.
- **Player setup:** "rearrange one or two parts" becomes a choice made before the cast (for example, ramp angle low or
  high, or a pivot weight left or right), saved in the stage state, which picks one of a few pre-authored timelines.
  That needs a small `StagePhysics` option such as `variant` passed to `kinematicScript`.
- **Physics:** dice wait in a hopper above the trapdoor (kinematic floor) that opens at a fixed time, fall onto the
  conveyor (kinematic, moving along a fixed path), and tumble off its end onto the felt (the rest region).
- **Visuals:** brass and oak mechanical parts, with dominoes as an instanced mesh posed from the timeline (E1 is
  required for the many moving parts).
- **Audio:** clicks, a roll, a domino cascade and a clunk, each timed from the script clock.
- **Tests:** every variant's timeline is pure and ends at rest; dice never jam on the conveyor; a 30-die batch fits the
  hopper.
- **Risk:** it is the most authoring-heavy. Build the timeline with a small keyframe helper (`poseAt` from keyframes
  with easing) that the other E1 stages can reuse.

## 9. Iš Saujos, rolling from cupped hands (*Ridenimas iš saujos*): effort low–medium, no engine work

**Concept:** the oldest dice roller there is. The dice rest in two cupped hands. Shake them, then open the hands with a
forward swing, and they spill and roll across a linen-covered table.

- **Input:** Shake Mode is the core of this stage. The cupped hands are the `StagingShaker` (lifted and rattled by the
  mouse or by shaking the phone). Pouring opens the hands. On the phone, the throw is the existing motion cast: the
  `ShakerRelease` from `MotionCastController` (hand velocity and wrist spin at the release point) becomes each die's
  `preferredVelocity` and `preferredSpin` in `pourThrow`, so a gentle swing makes a short roll and a hard one makes a
  long roll. Cast without shaking plays a default toss.
- **Staging:** dice wait in the open palms (`slotPositionInto` arranges up to about 12 in the palms and the rest in a
  small linen pouch beside them). `maxDice` around 12, as the other shakers; larger pools are cast from the pouch.
- **Physics:** the hands' shake container is a rounded bowl of convex cuboids (the bowl wall-ring builder at a small
  radius) with a lid while shaking. The rolling surface is a long table with a soft linen top (higher friction, low
  restitution, so dice roll instead of skidding) and a low raised back rail to catch long throws, like the Open Table's
  far end. No moving apparatus.
- **Release animation:** `releaseAnimation.poseInto` swings the hands forward, then parts and tips them, peaking as
  the dice leave. The two hands are one staging group: the parting is a pose of the child meshes driven from the same
  remaining-time value.
- **Visuals:** the main art task is a stylised low-poly pair of hands built from capsules (palm, finger segments),
  skinned in a warm wood-carving or clay look so they read as a craft object rather than a realistic hand. Fingers curl
  closed while shaking and open on release. Optional: a woven bracelet with Baltic patterns on one wrist.
- **Audio and haptics:** a muffled rattle while shaking (dice on skin is a new `'skin'` surface, softer than wood), a
  short haptic pulse per rattle hit (the existing shake haptics), and soft rolls on linen.
- **Camera:** low and close behind the hands, like your own view, then `follow` along the table as the dice roll.
- **Tests:** a full 12-die pour from the hands settles on the table; weak and strong `ShakerRelease` values both settle
  inside the rest region; a 30-die Cast from the pouch settles.
- **Risk:** hands are easy to get uncanny. Keep them stylised and chunky, and keep the camera on the dice, not the
  hands.

---

## Recommended order

| Order | Stage | Why here |
|---|---|---|
| 1 | Iš Saujos (cupped hands) | No engine work: reuses Shake Mode and the phone motion cast. Most natural on the phone. |
| 2 | Slingshot Stage | Small step: reuses the launcher input. E3 and E4 are small and useful elsewhere. |
| 3 | Oubliette Pit | Builds E1 (multi-body kinematics), which four later stages need. |
| 4 | Dungeon Crawl | Extends the Oubliette's kit, so it is cheap right after it. |
| 5 | Harvest Moon Garden Path | No engine work; a calm counterpoint to the dungeon pair. |
| 6 | Kraken's Maelstrom | Uses E1 on a single large body (the deck). |
| 7 | Gravity Slingshot | Builds E2 (force fields) and reuses E3. |
| 8 | The Unlit Room | Needs both E1 and E2, plus the most shader work. |
| 9 | Chain Reaction Contraption | Most authoring; benefits from the keyframe helper and everything before it. |
