#!/usr/bin/env node
// Copies the release APK that `npm run android:release` just built into the builds folder
// (default C:\Android Builds, or the path in ANDROID_BUILDS_DIR), named
// Zemaiciu-Kauliukai-<version>-<versionCode>.apk so every build sits beside the earlier ones.
// Refuses an unsigned APK: it could not be installed over the app already on the phone.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const outDir = resolve(import.meta.dirname, '..', 'android', 'app', 'build', 'outputs', 'apk', 'release');
const metadataFile = join(outDir, 'output-metadata.json');
const buildsDir = process.env.ANDROID_BUILDS_DIR || 'C:/Android Builds';

if (!existsSync(metadataFile)) {
  console.error(`No release build found at ${outDir}. Run "npm run android:release" first.`);
  process.exit(1);
}

const metadata = JSON.parse(readFileSync(metadataFile, 'utf8'));
const element = metadata.elements?.[0];
if (!element?.outputFile) {
  console.error(`Could not read the APK name from ${metadataFile}.`);
  process.exit(1);
}
if (element.outputFile.includes('unsigned')) {
  console.error(
    'The release APK is UNSIGNED (no keystore at ~/.android-keys/dice-roller/keystore.properties). ' +
      'It would not install over the app on the phone, so it was not copied.',
  );
  process.exit(1);
}

const apk = join(outDir, element.outputFile);
const version = String(element.versionName ?? '').split(' ')[0] || 'unknown';
const target = join(buildsDir, `Zemaiciu-Kauliukai-${version}-${element.versionCode}.apk`);

mkdirSync(buildsDir, { recursive: true });
copyFileSync(apk, target);
const mb = (statSync(target).size / 1024 / 1024).toFixed(1);
console.log(`APK ready: ${target} (${mb} MB, versionCode ${element.versionCode})`);
