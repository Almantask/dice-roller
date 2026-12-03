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
  - Choose any combination of `d4`, `d6`, `d8`, `d10`, `d100` (paired `00–90` + `0–9`), `d12`, and `d20` with per-die `+`/`-` steppers, scroll wheel, presets, or D&D formula notation (`e.g. 2d8 + 3d6 + 1d4 + 3`).
- **Three Interactive Casting Styles**:
  - **Select & Cast**: `Click` a die in the 3D *Gelda* tray, `Ctrl+Click` to multi-select (`Shift+Click` for range, `Ctrl+A` for all), and press **Cast Selected** (`Space` / `Enter`).
  - **Shake in Tray & Drop (`S`)**: Toggle **Shake Mode**, rattle the selected dice inside the leather-lined *Gelda* trough with your mouse, and click the oak table (or press `Space`) to pour them out.
  - **Single-Die Mouse Grab & Flick**: Drag any single die onto the table and flick-release to hurl it along your mouse trajectory.
- **Persistent Roll History (*Metimų Metraštis*)**:
  - Automatically saved in `localStorage` with per-type breakdowns, Advantage/Disadvantage tracking, **Load Pool** / **Re-Roll** shortcuts, Markdown export, and inspectable CSPRNG hex proofs.
- **Samogitian Craft Skins, Light/Dark Modes & Procedural Baltic Audio**:
  - 8 realistic PBR craft skins (**Antler Bone**, **Baltic Amber**, **Royal White Amber**, **Bog Iron**, **Silver & Niello**, **Sacred Oak**, **Žaltys Stone**, and **Crimson Horn**) with per-die customization and a one-click **Mixed Set** mode.
  - Full **Dark Mode (*Nakties Aukuras*)** and **Light Mode (*Saulėta Alka*)** switching both the HUD and 3D lighting/tabletop textures.
  - Web Audio foley, plucked *kanklės* chords on Natural 20 (*Perkūno Kirtis*), and *ragas* horn drones on Natural 1 (*Vėlių Šešėlis*).

## Quick Start

```bash
npm install
npm run dev       # Launch local Vite dev server
npm run typecheck # Run strict TypeScript check
npm test          # Run CSPRNG chi-squared, SO(3) symmetry, anti-gaming & history test suites
npm run build     # Type-check and build production bundle
```

## CI/CD Pipeline

- **CI (`.github/workflows/ci.yml`)**: Runs on every push and pull request to `main` — executes `npm ci`, TypeScript typechecking, the full Vitest fairness & physics test suite, production Vite build, and uploads the `dist/` artifact.
- **CD (`.github/workflows/deploy.yml`)**: Runs on pushes to `main` (and manual trigger) — re-verifies types and tests, builds with `VITE_BASE_PATH=/dice-roller/`, and deploys automatically to GitHub Pages.
  - One-time repo setting: in GitHub **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
- **Dependabot (`.github/dependabot.yml`)**: Weekly automated security and version updates for npm and GitHub Actions.
