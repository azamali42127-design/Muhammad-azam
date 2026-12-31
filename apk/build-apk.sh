#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v java >/dev/null 2>&1; then
  echo "Error: Java JDK 17 is not installed in this environment. Run this script locally with Android Studio/JDK 17 or use .github/workflows/build-apk.yml." >&2
  exit 1
fi

chmod +x ./gradlew
./gradlew assembleDebug --no-daemon

mkdir -p "$ROOT_DIR/apk"
cp "$ROOT_DIR/app/build/outputs/apk/debug/app-debug.apk" "$ROOT_DIR/apk/RANI-AI.apk"
echo "APK built and saved to: $ROOT_DIR/apk/RANI-AI.apk"
