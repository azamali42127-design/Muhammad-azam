# RANI AI — APK Output & Source Location (`/apk`)

## Where Is the APK Right Now?
There is **no pre-compiled `.apk` binary** stored inside this repository yet because this cloud web server does not have Java JDK 17 or Android SDK installed.

All Android source files and automated APK build configs are included right here in the source code:
- **`/apk/`** — Target folder where compiled APK binaries (`RANI-AI.apk`) and the one-command build script (`build-apk.sh`) live.
- **`/app/`** — Ready-to-compile Android WebView Gradle project (`./gradlew assembleDebug`).
- **`/android-app/`** — Native Android Kotlin + Jetpack Compose project.
- **`/.github/workflows/build-apk.yml`** — GitHub Actions workflow that automatically compiles `RANI-AI.apk` on push or manual trigger.

---

## Step-by-Step: How to Build `apk/RANI-AI.apk`

### Option 1: GitHub Actions (No Local Setup Needed)
1. Push this repository to GitHub (including `.github/workflows/build-apk.yml`).
2. Open your GitHub repository → **Actions** → **Build Android APK** → **Run workflow** (or push any commit).
3. Download the **`RANI-AI-debug-apk`** artifact (`RANI-AI.apk`) from the finished workflow run.
4. *(Optional)* Place `RANI-AI.apk` inside `/apk/` so the web server's **Download APK** button serves it directly.

### Option 2: Android Studio / Local Command Line
1. Install JDK 17 and Android Studio (Android SDK Platform 35).
2. Run:
   ```bash
   bash ./apk/build-apk.sh
   ```
3. The compiled binary will be created at:
   ```text
   apk/RANI-AI.apk
   ```
   (Source output: `app/build/outputs/apk/debug/app-debug.apk`).
