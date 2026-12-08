#!/usr/bin/env node
// Copies the signed Google Play release App Bundle (.aab) built by `npm run android:bundle:release`
// into C:\Android Builds (or ANDROID_BUILDS_DIR), named Zemaiciu-Kauliukai-<version>-<stamp>.aab.
// Refuses an unsigned .aab by checking the ZIP central directory for META-INF/*.RSA / *.EC / *.DSA.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const aabFile = join(rootDir, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
const pkgFile = join(rootDir, 'package.json');
const buildsDir = process.env.ANDROID_BUILDS_DIR || 'C:/Android Builds';

if (!existsSync(aabFile)) {
  console.error(`No release App Bundle found at ${aabFile}. Run "npm run android:bundle:release" first.`);
  process.exit(1);
}

/**
 * Scans the ZIP Central Directory of the .aab for a JAR signing certificate block
 * (META-INF/*.RSA, META-INF/*.EC, or META-INF/*.DSA). Gradle names unsigned bundles
 * `app-release.aab` too, so checking the archive entries prevents uploading an unsigned bundle.
 */
function hasJarSignatureBlock(zipBuffer) {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 within last 65 KB
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return false;

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let ptr = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let e = 0; e < totalEntries && ptr + 46 <= zipBuffer.length; e++) {
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const name = zipBuffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    if (/^META-INF\/[^/]+\.(RSA|EC|DSA)$/i.test(name)) {
      return true;
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return false;
}

const aabBytes = readFileSync(aabFile);
if (!hasJarSignatureBlock(aabBytes)) {
  console.error(
    'The release App Bundle (.aab) is UNSIGNED (no keystore at ~/.android-keys/dice-roller/keystore.properties). ' +
      'Google Play rejects unsigned bundles, so it was not copied.'
  );
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
const version = String(pkg.version || 'unknown');
const epoch2026Minutes = Math.floor(Date.UTC(2026, 0, 1) / 60000);
const approxVersionCode = Math.floor(statSync(aabFile).mtimeMs / 60000) - epoch2026Minutes;
const target = join(buildsDir, `Zemaiciu-Kauliukai-${version}-${approxVersionCode}.aab`);

mkdirSync(buildsDir, { recursive: true });
copyFileSync(aabFile, target);
const mb = (aabBytes.length / 1024 / 1024).toFixed(1);
console.log(`AAB ready for Google Play: ${target} (${mb} MB)`);
