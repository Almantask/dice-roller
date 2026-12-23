# Žemaičių Kauliukai — XIVth-Century Samogitian Physics D&D Dice Roller

[![CI](https://github.com/Almantask/dice-roller/actions/workflows/ci.yml/badge.svg)](https://github.com/Almantask/dice-roller/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/Almantask/dice-roller/actions/workflows/deploy.yml/badge.svg)](https://github.com/Almantask/dice-roller/actions/workflows/deploy.yml)

A 3D rigid-body physics Dungeons & Dragons polyhedral dice roller themed around **XIVth-century Baltic Samogitia (*Žemaitija*)** — set on a sacred bog-oak table (*Alko Stalas*) with a traditional tablet-woven border (*vijtinė juosta*) and carved ashwood staging trough (*Gelda*).

## Features

- **Un-Gameable Cryptographic Fairness + Real 3D Physics**:
  - Outcomes are committed strictly via `crypto.getRandomValues()` with unbiased rejection sampling (zero $2^{32}$ modulo bias).
  - Headless 120 Hz **Rapier3D WASM** simulation computes authentic rigid-body collisions, rejects cocked dice without re-drawing the committed random targets, and conjugates each isohedral polyhedron by its exact proper rotational symmetry group ($SO(3), \det = +1$) during initial airborne flight before locking rigidly across every bounce.
  - Immune to zero-velocity micro-drops, deterministic macro replays, collider bias, and knocking settled dice ("snookering").
- **Mixed Multi-Dice Pool & Quantity Composer**:
  - Choose any combination of `d4`, `d6`, `d8`, `d10`, `d100` (paired `00–90` + `0–9`), `d12`, and `d20` with per-die `+`/`-` steppers, scroll wheel, the **Guidance** (`1d20 + 1d4`) and **Fireball** (`8d6`) presets, or dice notation (`e.g. 2d8 + 3d6 + 1d4`).
- **Three Interactive Casting Styles**:
  - **Cast All**: press **Cast All** (`Space` / `Enter`) to throw every die in the pool.
  - **Shake in Tray & Drop (`S`)**: Toggle **Shake Mode**, rattle all the dice inside the leather-lined *Gelda* trough with your mouse, and click the oak table (or press `Space`) to pour them out.
  - **Single-Die Mouse Grab & Flick**: Drag any single die onto the table and flick-release to hurl it along your mouse trajectory.
  - **Trebuchet (*Trebušetas*)**: on the trebuchet stage the dice wait heaped in the sling pouch of a tall timber trebuchet. Its arm rests raised; grab the pouch with the mouse or a finger and pull it back (away from the field or towards you) to bring the arm down, then let go: the counterweight drops, the arm whips over the top and the dice soar into the fenced field. The harder you wind it, the steeper and higher they fly, from a low lob up to a throw some 50 high that comes down far out in the field (90 long, 44 wide). `Space` fires a medium shot.
- **Camera & Roll Focus**:
  - Drag empty space (or right-drag) to orbit the view; on touch, twist two fingers to turn and drag them up or down to tilt. Pinch or scroll to zoom from the whole table down to a single die face, homing in on the die nearest the zoom point. The camera button resets the view.
  - While dice roll, the HUD fades away and the camera gets the whole screen; it returns a few seconds after the dice settle.
- **Persistent Roll History (*Metimų Metraštis*)**:
  - Automatically saved in `localStorage` with per-type breakdowns, **Load Pool** / **Re-Roll** shortcuts, Markdown export, and inspectable CSPRNG hex proofs.
- **Samogitian Craft Skins, Light/Dark Modes & Procedural Baltic Audio**:
  - 8 realistic PBR craft skins (**Antler Bone**, **Baltic Amber**, **Royal White Amber**, **Bog Iron**, **Silver & Niello**, **Sacred Oak**, **Žaltys Stone**, and **Crimson Horn**) with per-die customization and a one-click **Mixed Set** mode.
  - 5 mythic skins drawn by their own shaders: **Gabija's Embers** (basalt over breathing lava), **Perkūnas' Storm** (lightning inside dark glass), **Northern Lights** (an aurora and stars deep in ice), **Serpent King** (gold-rimmed scales that change colour with the view), and **Jūratė's Pearl** (mother-of-pearl). The first three move and light the table in Best Visuals, and hold still in Performance mode and under reduced motion.
  - Full **Dark Mode (*Nakties Aukuras*)** and **Light Mode (*Saulėta Alka*)** switching both the HUD and 3D lighting/tabletop textures.
  - Procedural Web Audio foley for every knock and bounce.

## Quick Start

```bash
npm install
npm run dev       # Launch local Vite dev server (VITE_REQUIRE_UNLOCK=false, all unlocked)
npm run typecheck # Run strict TypeScript check
npm test          # Run CSPRNG chi-squared, SO(3) symmetry, anti-gaming & entitlement unit suites
npm run test:e2e  # Run Playwright Chromium E2E suite (3D rolling, trial casts, Play Billing & 3 Web codes)
npm run build:dev # Type-check and build dev bundle (VITE_REQUIRE_UNLOCK=false, all unlocked)
npm run build     # Type-check and build production bundle (VITE_REQUIRE_UNLOCK=true)
```

## Android App (motion casting)

The same app, with the same Rapier physics and CSPRNG fairness, ships as an Android app through [Capacitor](https://capacitorjs.com/). It opens on the **Open Table** (*Tuščias Stalas*) stage: a long bare table with no rails, with the dice lying in a hand-held ashwood tray (*Padėklas*).

- **The phone is the tray.** Shake the phone to pick the tray up, then keep shaking to rattle the dice. You feel them knock against the tray through haptics. Tilting the phone tilts the tray.
- **Cast like a real cast.** Swing the phone towards the table and flick your wrist. The dice leave at the release point with your hand's speed and aim. Tipping the tray steeply forward pours them out instead.
- **Follow camera.** The camera follows the cast and keeps every die in frame while the dice roll, then frames all of them where they settled.
- After a roll, shake once to gather the dice back into the tray, then shake again to pick it up. If you hold the phone still for 3 s, the tray goes back down.
- The app offers three stages: the **Open Table**, the **Dice Tower** (*Pilies Bokštas*) and the finger-drawn **Trebuchet** (*Trebušetas*). The website keeps all of them.

```bash
npm run android:build      # dev web build (all unlocked) → cap sync → signed APK in C:\Android Builds
npm run android:build:prod # prod web build (unlock enabled) → cap sync → signed APK in C:\Android Builds
npm run android:release    # prod web build (unlock enabled) → cap sync → signed release APK
npm run android:bundle     # prod web build (unlock enabled) → cap sync → signed Google Play App Bundle (.aab) in C:\Android Builds
npm run android:open       # open the project in Android Studio
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk`. The build uses Android Studio's bundled JDK automatically when `JAVA_HOME` is older than Java 17.

### Updates install over the old version

Android only installs a new APK as an update, keeping the roll history, when all three of these hold:

1. **The application id stays the same.** It is `lt.zemaitija.kauliukai` in `capacitor.config.json`. Never change it.
2. **Every build is signed with the same key.** The release key lives outside the repo at `~/.android-keys/dice-roller/` (`release.jks` + `keystore.properties`). You can point `DICE_ROLLER_KEYSTORE_PROPERTIES` at another location. **Back this folder up.** If it is lost, no future build can update an installed copy.
3. **`versionCode` goes up.** It is the number of minutes since 2026-01-01 UTC at build time, so each build is newer than the last. You can override it with `-PversionCode=N`.

### Early Supporter Pack (Google Play Billing + 3 Web Codes)

- **Starter Tier (Free):** `Antler Bone` (*Briedžio Ragas*) + the platform's default stage (`Open Table` on Android, `Oak Table` on Web), plus **3 free trial casts** across all other craft skins, `Mixed Set`, and rolling stages.
- **Early Supporter Pack (`early_supporter_pack`, $1.99 on Google Play):** Unlocks all 13 dice skins, `Mixed Set`, and every rolling stage via native Google Play Billing (`BillingPlugin.java`), and mints **3 single-use Web unlock codes** (`ZK-XXXX-XXXX-XXXX`) verified by offline Ed25519 receipts via [`workers/license-api/`](workers/license-api/README.md).
- **Dev vs Prod Configuration (`VITE_REQUIRE_UNLOCK`):** Controlled by `VITE_REQUIRE_UNLOCK` (`.env.development` sets `false` so `npm run dev`, `npm run build:dev`, and local `npm run android:build` unlock all stages and skins; `.env.production` and the GitHub Pages / Google Play release workflows set `true` so production releases enforce unlock gating).

## CI/CD Pipeline

- **CI (`.github/workflows/ci.yml`)**: Runs on every push and pull request to `main` — executes `npm ci`, TypeScript typechecking, the full Vitest fairness & physics test suite, production Vite build, and uploads the `dist/` artifact.
- **CD (`.github/workflows/deploy.yml`)**: Runs on pushes to `main` (and manual trigger) — re-verifies types and tests, builds with `VITE_BASE_PATH=/dice-roller/`, and deploys automatically to GitHub Pages.
  - One-time repo setting: in GitHub **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
- **Google Play CD (`.github/workflows/play-store.yml`)**: Triggered on `v*` version tags (e.g. `git tag v1.0.1 && git push origin v1.0.1`, which also attaches signed `.apk` + `.aab` assets to a GitHub Release) or manually via **Actions → Release to Google Play → Run workflow** (with selectable track `internal` / `alpha` / `beta` / `production`, `completed` / `draft` / `inProgress` rollout, bilingual `en-US` & `lt` release notes, or artifact-only signing).
  - **One-time GitHub Secrets** (**Settings → Secrets and variables → Actions → Secrets**):
    - `ANDROID_KEYSTORE_BASE64` — base64 of `~/.android-keys/dice-roller/release.jks` (on Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.android-keys\dice-roller\release.jks")) | Set-Clipboard`)
    - `ANDROID_KEYSTORE_PASSWORD` — `storePassword` from `keystore.properties`
    - `ANDROID_KEY_ALIAS` — `keyAlias` from `keystore.properties`
    - `ANDROID_KEY_PASSWORD` — `keyPassword` from `keystore.properties`
    - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` — Google Cloud service account JSON key granted **Release to production, exclude devices, and use Play App Signing** + **Release apps to testing tracks** in Google Play Console (**Users and permissions**). *(Note: Google Play requires uploading your very first `.aab` manually once in Play Console to initialize the app; every release after that is 100% automated.)*
  - **Optional GitHub Variables**: `PLAY_DEFAULT_TRACK` (defaults to `alpha` during Closed Testing; switch to `production` once Production access is approved), plus `VITE_LICENSE_API_URL` and `VITE_LICENSE_PUBLIC_KEY`.
- **Dependabot (`.github/dependabot.yml`)**: Weekly automated security and version updates for npm and GitHub Actions.
