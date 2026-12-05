#!/usr/bin/env node
// Runs the Android Gradle wrapper (android/gradlew) with the given tasks, on any OS.
// The Android Gradle Plugin needs JDK 17+: when JAVA_HOME is unset or points at an older Java,
// Android Studio's bundled JDK (jbr) is used if it can be found.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const androidDir = resolve(import.meta.dirname, '..', 'android');
const isWindows = process.platform === 'win32';

function javaMajor(home) {
  try {
    const release = readFileSync(join(home, 'release'), 'utf8');
    const m = release.match(/JAVA_VERSION="(\d+)(?:\.(\d+))?/);
    if (!m) return 0;
    return m[1] === '1' ? Number(m[2]) : Number(m[1]);
  } catch {
    return 0;
  }
}

const env = { ...process.env };
if (!env.JAVA_HOME || javaMajor(env.JAVA_HOME) < 17) {
  const candidates = [
    'C:/Program Files/Android/Android Studio/jbr',
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs/Android Studio/jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
    env.HOME && join(env.HOME, 'android-studio/jbr'),
  ].filter(Boolean);
  const jbr = candidates.find((p) => existsSync(p) && javaMajor(p) >= 17);
  if (jbr) {
    env.JAVA_HOME = jbr;
    console.log(`Using Android Studio's JDK: ${jbr}`);
  } else {
    console.warn('JAVA_HOME is not a JDK 17+ and Android Studio was not found; Gradle may fail.');
  }
}

const tasks = process.argv.slice(2);
// Full path: Windows may be set not to run programs from the current folder
const wrapper = join(androidDir, isWindows ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(isWindows ? `"${wrapper}"` : wrapper, tasks.length ? tasks : ['assembleRelease'], {
  cwd: androidDir,
  env,
  stdio: 'inherit',
  shell: isWindows,
});
process.exit(result.status ?? 1);
