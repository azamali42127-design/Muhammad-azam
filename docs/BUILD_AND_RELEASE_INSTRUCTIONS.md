# RANI AI — Native Android Build & APK Instructions

## Why APK Compilation Runs in Android Studio / CI
The AI Studio web container runs Linux with Node.js/Vite and does not include Java JDK, Gradle, or the Android SDK (`sdkmanager` / `adb`). Therefore, an `.apk` binary is not pre-built inside the web container; instead, the complete Gradle + Kotlin + Jetpack Compose project is provided in `/android-app` and downloadable as a ZIP via **Settings > App Updates & APK** (`/api/android/download-zip`).

## Building the Installable APK
1. Extract `RANI-AI-Android-Kotlin-Project.zip` (or copy `/android-app`).
2. Open the `android-app` folder in **Android Studio (Ladybug / Meerkat or newer)** with JDK 17 and Android SDK 35 installed.
3. Verify `RANI_BACKEND_BASE_URL` in `gradle.properties` points to your HTTPS RANI backend URL.
4. Build debug APK:
   - From Android Studio: **Build > Build Bundle(s) / APK(s) > Build APK(s)**
   - Or CLI: `./gradlew assembleDebug` (output: `app/build/outputs/apk/debug/app-debug.apk`)
5. Build signed release APK or Android App Bundle (`.aab`):
   - Configure your release keystore in Android Studio (**Build > Generate Signed Bundle / APK**) or `signingConfigs` in `app/build.gradle.kts`, then run `./gradlew bundleRelease` or `./gradlew assembleRelease`.
6. Install on an Android device: `adb install app/build/outputs/apk/debug/app-debug.apk`.
