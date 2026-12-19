# Rolling stage ideas: shortlist

Twenty agents, each with a different gaming perspective, pitched one new Rolling Stage each (December 2026). One was
built first: **Thunder Oak** (*Perkūno Ąžuolas*), which merged the peg-cascade ideas; it was later removed. These are the
eight ideas kept for later, in the order they were picked, plus a ninth added by the user: rolling from cupped hands.

How they fit the engine: every roll is pre-simulated in full before playback, and the outcome is committed before
the first physics step. So a player can only shape a roll **before it is cast** (for example, a launch power, angle or
lever pull). Anything that moves during the roll has to be a fixed function of time (a `kinematicScript`), never live
input such as tilting the phone or tapping mid-flight. Gravity is a single `gravityY` per stage, so sideways or drifting
gravity needs new engine work.

| # | Idea | Perspective | How it plays | Effort | Fit notes |
|---|---|---|---|---|---|
| 20 | **The Unlit Room** | Surrealist artist | Hold to "wake" a dark room, then flick. The geometry shifts like Escher stairs and gravity drifts mid-roll, so dice fall up walls. They show only as glowing pips with ink-smear trails, and the result "develops" like a photograph. | High | Drifting gravity needs engine support for a time-varying gravity vector. Rotating rooms fit `kinematicScript`. Needs custom glow and afterimage shaders. |
| 16 | **Harvest Moon Garden Path** | Cozy-game player | Tip a watering can, and a creek carries the dice past pumpkins and mossy stones, over a footbridge and through a scarecrow's hat into a wicker basket. Fireflies, soft thuds and a chime. | Medium | A static channel with ramps works today. The water stays visual only, with the "current" given by the channel's slope. Calm audio. |
| 15 | **The Oubliette Pit** | OSR dungeon crawler | Yank a trapdoor lever. Dice fall down a slimy shaft past swinging pendulums, iron grates and a rotating portcullis onto torch-lit flagstones. | Medium | Close to the Dice Tower (a shaft with obstacles). Pendulums and the portcullis fit `kinematicScript`. Could share props with #1. Built, then removed. |
| 13 | **Kraken's Maelstrom** | Pirate RPG player | The ship's deck pitches in a storm. Dice slide between barrels, then a whirlpool at the stern spins them and spits them onto the captain's chart. | Medium | Deck pitching fits `kinematicScript` (a fixed swell), but not live phone tilt during the roll. The whirlpool can be a funnel bowl, like the Rolling Bowl. |
| 12 | **Gravity Slingshot** | Sci-fi RPG player | Set angle and thrust on a star map. Dice swing around small planets' gravity wells, scatter through an asteroid belt and drop onto a landing pad. | Medium–High | Radial wells need per-body forces in the fair sim, which is new engine work. Launch angle and thrust fit `StageLauncher`. No mid-flight burns. |
| 9 | **Slingshot Stage** | Game-feel / haptics designer | Pull back a leather sling between oak posts. The bands creak, the haptics rise with tension, then a snap fires the dice into a linen backstop and catch basin. | Low–Medium | Reuses the `StageLauncher` draw-and-release that the Trebuchet and Pinball use. The new parts are band visuals and a haptic curve. Close to the Trebuchet. |
| 6 | **Chain Reaction Contraption** | Rube Goldberg physics nerd | A released ball tips a seesaw, topples dominoes, trips a lever and opens a trapdoor, and the dice ride a conveyor out. The player can rearrange one or two parts first. | High | Every moving part must replay deterministically. Scripted parts (`kinematicScript`) are the safe route; truly dynamic jointed bodies would need engine work. |
| 1 | **The Dungeon Crawl** | D&D 5e Dungeon Master | Pull a lever to open a portcullis. Dice drop through a dungeon cut-away past pendulums, a swinging door and a rubble pit into a treasure room, where a chest creaks open. | Medium | A multi-room version of #15. The two could be built as one stage, with #15's shaft feeding #1's rooms. Built, then removed. |
| + | **Iš Saujos** (From Cupped Hands) | The user's own idea | The dice rest in two cupped hands. Shake them (mouse, or shake the phone), then open the hands with a swing: the dice spill and roll across the table the way a real hand-roll does. On the phone, the phone *is* the hands. | Low–Medium | No engine work. The hands are a `StagingShaker`, and the phone swing is the existing motion cast (`MotionCastController` release velocity and wrist spin). |
