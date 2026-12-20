# Handoff: finishing seven stage changes

Seven agents were each changing one rolling stage when they were stopped partway through. Their work is committed as-is:

- **Per-stage branches:** `stage/chain-physics`, `stage/slingshot-aim`, `stage/star-orbits`, `stage/garden-falls`, `stage/cupped-hands`, `stage/pinball-kicks` and `stage/cannon`. Each one is a single "WIP" commit on top of `main` (7623566).
- **Integration branch:** `stage/wip-all` merges all seven, with the conflicts already resolved. Its worktree is `C:\Repos\dice-roller\.claude\worktrees\wip-all`.
- **Where to work:** finish everything on `stage/wip-all`, then merge it into `main`.

None of this is pushed. `main` deploys to GitHub Pages on every push, so don't merge into `main` until the checks at the end pass.

## State of `stage/wip-all` right now

- **Typecheck** (`npx tsc --noEmit`): it fails only in `src/stages/slingshot/slingshotVisuals.ts` and `src/stages/gardenPath/gardenVisuals.ts`. Both stages had their layout rewritten, but their visuals still use the old layout names.
- **Tests** (`npx vitest run`): 191 of 194 pass. These three fail:
  - `Stage registry > offers every stage…`: the expected phone list needs `'cannon'` added at the end.
  - `Gravity slingshot > lands a full 30-die sled on the pad`: the orbit work is unfinished.
  - `Gravity slingshot > only bends paths on the map…`: this test checks the old field and needs rewriting for the new orbit design.

## Rules for every change (from AGENTS.md and the engine)

- **Rolls are pre-simulated** in `src/physics/fairPhysicsEngine.ts` (`simulateFairRollBatch`, 120 Hz), then played back.
  - **Fairness:** the face that lands comes only from physics. Never steer dice to a face.
  - **Determinism:** anything that moves the dice must be deterministic. That means no `Math.random` in physics and no live input during the roll.
  - **Retries:** a roll whose dice don't come to a valid rest is simulated again, which delays playback. At 30 dice, aim for no more than about 2 of 8 rolls retried.
- **Text is bilingual:** any user-facing text needs both an `src/i18n/en.ts` and an `src/i18n/lt.ts` entry. Each stage's Lithuanian description lives in `lt.ts` under its stage id.
- **Before merging to `main`:** `npm run typecheck` and `npm test` must both pass. Then commit on `main`, push, and build the phone APK with `npm run android:build`, which writes to `C:\Android Builds`.
  - Never delete older APKs.
  - Never create a new signing key.
  - End commit messages with your own attribution line.

### Engine hooks added by these branches

These are already merged in `stage/wip-all`:

- **`StagePhysics.rig?: StageRig`** (chain reaction): stage-owned dynamic bodies.
  - The engine builds them into every trial world and records their poses every frame into `batch.rig`.
  - `main.ts` passes them to `StageVisuals.onRollStart(tracks, rig, impacts)` for replay.
- **`StagePhysics.accelerationAt(pos, vel, t, out, dieIndex?)` and `resetFieldState?(dieCount)`** (gravity slingshot): give a force field per-die state that resets at the start of every simulation attempt.
- **`StagePhysics.isPriorityImpact?(surface)`** (pinball): keeps hits on active elements past the cap of 180 impacts per roll, so their sounds aren't lost.
- **`onRollStart(tracks, rig?, impacts?)`:** the third argument is the roll's impacts, sorted by time. Pinball can use it to flash elements as they're hit.
- **New impact surfaces in `src/types.ts`:** `'kicker' | 'target' | 'post' | 'cannon'`. `src/audio/balticAudio.ts` gained `playPinballElement` (a sound per element) and `playCannonBoom`.

## Tools

- **`docs/plans/handoff-tools/shot.mjs`:** headless screenshots through the installed Edge browser.
  - Copy it to `tests/tmp/` (gitignored).
  - Start a dev server, e.g. `npx vite --port 5181 --strictPort`.
  - Run `node tests/tmp/shot.mjs "http://localhost:5181/?stage=<id>" tests/tmp/<name> --times 0.5,1.5,3`.
  - Options: `--mobile`, `--no-roll`, and `--drag x0,y0,x1,y1 --hold 0.6` for launcher stages.
- **`docs/plans/handoff-tools/stage-trial.test.ts.txt`:** a retry-rate trial.
  - Copy it to `tests/tmp/trial.test.ts`.
  - Run `STAGE_ID=<id> npx vitest run tests/tmp/trial.test.ts`. It writes `tests/tmp/trial-<id>.log` with the retries, attempts and durations at 30, 10 and 1 dice.
  - Delete it afterwards: Vitest runs every `tests/**/*.test.ts`.

## What the user asked for, and what is left

### 1. Grandininė Reakcija: `chain-reaction`, `src/stages/chainReaction/`

**Ask:** the chain reaction only opens the trapdoor on a timer. Make the whole chain real physics.

**Done:**
- `chainRig.ts` builds the ball, seesaw, dominoes, lever and trapdoor as Rapier bodies, using the new `rig` hook.
- The layout and physics were reworked.
- The visuals replay the recorded rig.
- Tests in `tests/stages.test.ts` were partly converted. The agent was in the middle of replacing the timeline-based checks with checks on the recorded simulation.

**Left:**
- [ ] Finish converting the chain-reaction tests to check the recorded rig: the ball reaches the seesaw, all the dominoes fall in order, the lever trips, and the trapdoor opens before any die leaves the hopper.
- [ ] Check the chain triggers on every attempt (run the trial) and that 30-die retries stay low.
- [ ] Check the contraption resets after each roll.
- [ ] Do a visual check on desktop and mobile: the parts move smoothly and match the physics.

### 2. Laidynė: `slingshot`, `src/stages/slingshot/`

**Ask:** pull the pouch in any direction, at every possible angle, not just straight back. Make the stretch count for more, because the dice almost never reach the far end.

**Done:**
- `layout.ts`, `slingshotPhysics.ts` and `index.ts` were reworked: the aim is no longer limited to ±12°, the launch speed is higher, and the field changed shape.

**Left:**
- [ ] Update `slingshotVisuals.ts` to the new layout. It still uses `FIELD_CENTER_Z`, `FIELD_HALF_Z`, `fieldHalfX`, `fenceH`, `fieldZFront`, `fieldZBack`, `backstopH` and `forkZ`, which no longer exist. Read the new `layout.ts` to see what replaced them, then rebuild the field, fences, backstop and fork placement around the slingshot. The arena must catch shots in every direction.
- [ ] Make the pouch, bands, `drawnPoseInto` and `shotPoseInto` follow any aim.
- [ ] Make a full draw reach the far wall, and keep short draws short.
- [ ] Keep the rubber look from commit 0316740: bands that thin and pale as they stretch, a smooth snap and a wobble.
- [ ] Update the slingshot tests that assume ±12°, and add tests for sideways and backward shots landing validly.
- [ ] Run the trial. Check the camera frames everything on desktop and mobile.
- [ ] Update the `'slingshot'` description in `lt.ts` if it no longer matches.

### 3. Žvaigždžių Svaidyklė: `gravity-slingshot`, `src/stages/gravitySlingshot/`

**Ask:**
- Remove the black object at the end that the dice pass through, because it does nothing.
- Give each planet its own gravity strength.
- A planet should swing a die around itself 1 to 4 times. Only one planet holds a die at a time, so dice don't hop across several planets.
- The whole roll must take no more than 5 s.

**Done:**
- `starPhysics.ts` has per-planet strengths, plus capture and orbit state for each die, using the `dieIndex` and `resetFieldState` hooks.
- `layout.ts` and `starVisuals.ts` were updated.

**Left:**
- [ ] Fix the violent flights after release. Some dice shoot up to 12 units backwards up the map within a second of leaving a planet. The agent was tracing one frame by frame. Likely causes are the release velocity or a leftover capture force. A die should be flung on towards the landing pad.
- [ ] Check the black object is really gone, from both the visuals and the physics.
- [ ] Make the 30-die "lands on the pad" test pass, and rewrite the "only bends paths on the map…" test for the new design.
- [ ] Add tests: each captured die makes 1 to 4 loops around one planet, no die is held by two planets, every roll takes 5 s or less, and the dice rest validly.
- [ ] Run the trial (30-die retries low, every duration 5 s or less), then do a visual check.
- [ ] Update the `'gravity-slingshot'` description in `lt.ts` if it mentions the removed object.

### 4. Daržų Takelis: `garden-path`, `src/stages/gardenPath/`

**Ask:** the stream should drop down about 5 steps, so the dice keep falling, and it should wind across the whole map.

**Done:**
- `layout.ts` and `gardenPhysics.ts` were rewritten into a stream that winds back and forth over about 5 terraces, with weirs at the drops (`streamW`, `row1Z` and so on).
- `index.ts` was updated.
- In the agent's latest trial, 3 of 6 rounds were fully valid, and the left third of the basket stayed empty. The agent was aiming the last weir further left.

**Left:**
- [ ] Update `gardenVisuals.ts` to the new layout. It still uses `bankX`, `CREEK_STONES`, `creekX`, `lawnY`, `zMouth`, `creekHalfX`, `zTop`, `topY`, `bridgeZ` and `trayTopY`, which no longer exist.
  - Draw the stream bed, banks, water surface and terrace drops with a little falling water.
  - Place the pumpkins, cabbages, footbridge and basket along the new course.
  - Keep it light enough for phones. `src/stages/kraken/whirlpoolWater.ts` shows how the kraken stage animates water.
- [ ] Make the dice get down every step reliably and spread across the whole basket. Bring retries down to about 2 of 8 at 30 dice, and keep the roll to about 8 s or less.
- [ ] Update and add tests: dice pass every terrace and rest in the basket.
- [ ] Make the camera show the whole winding course, on desktop and in portrait.
- [ ] Update the `'garden-path'` description in `lt.ts` to mention the terraced stream.

### 5. Iš Saujos: `cupped-hands`, `src/stages/cuppedHands/`

**Ask:** make the hands more realistic, and animate the fingers opening as the dice are thrown.

**Done:**
- `handsRig.ts` (new): procedural, more realistic hands, with jointed fingers and thumb, knuckles, nails and a skin material.
- `handsMotion.ts` (new): the finger animation, curled while shaking and uncurling on the throw.
- `handsVisuals.ts` was rewired to use the rig.
- `handsStaging.ts` was being updated so the swing matches. The agent stopped just as it started on this.

**Left:**
- [ ] Finish `handsStaging.ts`, so the hands' swing and the moment the fingers open line up with the release timing the physics uses (`StagingShaker`, `ShakerRelease` and `pourThrow` in `stageTypes.ts`).
- [ ] Check visually, at rest and mid-throw, that the hands look natural rather than creepy and that the fingers open one joint after another.
- [ ] Check shaking still works with a mouse and with phone motion: run `tests/motionCast.test.ts` and `tests/shakerContact.test.ts`.
- [ ] Check performance on a phone, keeping triangle counts and draw calls reasonable.

### 6. Pinbolas: `pinball`, `src/stages/pinball/`

**Ask:** when a die hits a pinball element, the element flings it off the way that part would. Each element also makes its own sound.

**Done:**
- `elements.ts` (new) describes each element: pop bumpers, kickers, the target and posts.
- `pinballPhysics.ts` kicks dice away from the elements inside the pre-simulation and classifies hits by element.
- Element hits are kept past the impact cap (`isPriorityImpact`).
- `balticAudio.ts` plays a sound for each kind of element, panned to where it is.
- Measured so far: a single die takes 4.3–4.9 s (previously 6–8 s), with 4–8 element hits per roll. The 30-die trial hadn't been run yet.

**Left:**
- [ ] Run the 30-die trial and keep retries low. Make sure the kicks don't keep dice bouncing forever.
- [ ] Add a short light flash on each element when it's hit, driven by the `impacts` argument of `onRollStart` and timed with playback. Nothing uses that argument in the pinball visuals yet.
- [ ] Add tests: a die dropped on a bumper leaves faster than it arrived, heading outward; hits are recorded by element type; and the dice rest validly. `tests/pinball.test.ts` is the stage's own test file.
- [ ] Do a visual check. Sound can't be heard headless, so check it by test or by logging.

### 7. Patranka (new): `cannon`, `src/stages/cannon/`

**Ask:** a new stage where the dice are fired from a cannon.

**Done:**
- A complete stage: `layout.ts`, `cannonPhysics.ts`, `cannonVisuals.ts` (a medieval bombard on an oak bed, with a fuse, flash, smoke and recoil) and `index.ts` (drag to aim and set the power).
- It's registered in `registry.ts`, with the Lithuanian and English text, and the boom sound is in `balticAudio.ts`.
- It typechecks. It hasn't been checked visually yet.

**Left:**
- [ ] Add `'cannon'` to the expected phone list in the `Stage registry` test in `tests/stages.test.ts`.
- [ ] Add cannon tests in `tests/stages.test.ts`, following the other launcher stages: valid rests, determinism, and a range of aims and powers landing in the walled area.
- [ ] Run the trial (30-die retries low, roll about 6 s or less).
- [ ] Do a visual check of the aim, fuse, shot and landing on desktop and mobile, including the camera.

## Last steps

1. On `stage/wip-all`, `npm run typecheck` and `npm test` must both pass with nothing skipped.
2. Check every changed stage in the browser (`npm run dev`, `?stage=<id>`) for console errors.
3. Merge `stage/wip-all` into `main`, push, and run `npm run android:build`.
4. Remove the stage worktrees (`git worktree remove .claude/worktrees/<name>`) and delete the `stage/*` branches.
