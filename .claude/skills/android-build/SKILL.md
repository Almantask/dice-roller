---
name: android-build
description: Builds the signed Android release APK of the dice roller and drops it into C:\Android Builds. Use whenever you finish a change that affects the phone app (anything in src/, public/, index.html, android/, capacitor.config.json or the web build), right after the change is committed to main, and whenever the user asks for a new phone build, APK or Android build.
---

# Android build

The phone app is the web app wrapped by Capacitor, so almost every change to the game reaches the phone. When you are done making such a change, finish with a fresh APK the user can install.

## When

- After the change is finished, tests pass and it is committed to `main` (see AGENTS.md). Build from the finished code, not mid-change.
- Once per finished change, not after every edit.
- Skip it for changes that never reach the phone: docs, README, CI workflows, tests only, `.claude/` files.

## Steps

1. Run the tests first: `npm test`. Do not build from failing code.
2. Build and deliver, from the repository root (run it in the background; it takes a few minutes):

   ```
   npm run android:build
   ```

   This runs the web build, `cap sync android`, the Gradle release build, then `scripts/android-deliver.mjs`, which copies the APK to `C:\Android Builds\Zemaiciu-Kauliukai-<version>-<versionCode>.apk`. Set `ANDROID_BUILDS_DIR` to use another folder.
3. Check the last line of the output: `APK ready: C:\Android Builds\...`. Tell the user that path.

## If it fails

- **"The release APK is UNSIGNED"**: the release key at `~/.android-keys/dice-roller/` is missing. Do not make a new key: an APK signed with another key cannot update the app already on the phone. Tell the user.
- **Gradle cannot find Java 17+**: `scripts/android-gradle.mjs` looks for Android Studio's bundled JDK; tell the user if Android Studio is not installed.
- **A Gradle or build error**: fix it if your change caused it, then build again. Never delete or overwrite older APKs in `C:\Android Builds`; each build gets its own name.
