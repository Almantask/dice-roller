# Agent instructions

## All changes go to `main`

- Commit every change on the `main` branch. Do not leave work on feature branches or open pull requests for it.
- If you work in a worktree or on another branch, merge it into `main` when the change is done (fast-forward or merge commit), then make sure the main checkout at `C:\Repos\dice-roller` is on `main` with the change in it.
- Push `main` to `origin` once the change is committed and the tests pass. A push to `main` deploys the web app to GitHub Pages.
- Run `npm test` and `npm run typecheck` before committing.

## Phone builds

When you finish a change that reaches the phone app (anything in `src/`, `public/`, `index.html`, `android/`, `capacitor.config.json` or the web build), build a new APK with the `android-build` skill (`.claude/skills/android-build/SKILL.md`): `npm run android:build`, which drops it into `C:\Android Builds`. Do this after the change is committed to `main`.
