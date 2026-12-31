import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const apkOut = path.join(rootDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

function hasBinary(cmd) {
  try {
    execSync(`command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const hasJava = hasBinary('java') && hasBinary('javac');
const hasGradleWrapper = fs.existsSync(path.join(rootDir, 'gradlew'));
const hasAndroidSdk = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT);

if (!hasJava || !hasGradleWrapper || !hasAndroidSdk) {
  console.error(
    [
      'Cannot compile Android APK in this environment because required native Android build tools are missing:',
      `- Java JDK (java/javac): ${hasJava ? 'OK' : 'MISSING'}`,
      `- Gradle Wrapper (./gradlew): ${hasGradleWrapper ? 'OK' : 'MISSING'}`,
      `- Android SDK (ANDROID_HOME / ANDROID_SDK_ROOT): ${hasAndroidSdk ? 'OK' : 'MISSING'}`,
      '',
      'Run ./gradlew assembleDebug on GitHub Actions (.github/workflows/build-apk.yml) or a machine with JDK 17 + Android SDK 35.',
    ].join('\n'),
  );
  process.exit(1);
}

const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const result = spawnSync(gradleCmd, ['assembleDebug', '--no-daemon'], {
  cwd: rootDir,
  stdio: 'inherit',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

if (fs.existsSync(apkOut)) {
  console.log(`APK generated successfully: ${apkOut}`);
} else {
  console.error('Gradle finished, but app/build/outputs/apk/debug/app-debug.apk was not found.');
  process.exit(1);
}
