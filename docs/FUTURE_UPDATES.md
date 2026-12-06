# RANI AI — Future Updates & Release Workflow

1. **Versioning**: Increment `versionCode` and `versionName` in `android-app/app/build.gradle.kts` and `/api/updates/check` in `server.ts`.
2. **Release Distribution**:
   - Publish signed `.aab` bundles via Google Play Console (supports automatic Play Store updates and Play In-App Updates API), OR
   - Host official signed APKs via your own HTTPS release server with SHA-256 checksum verification (`PackageInstaller` requires explicit user confirmation on Android).
3. **Backend Synchronization**: Deploy updated `server.ts` routes before releasing mobile app versions that depend on new endpoints, keeping backward compatibility for older `versionCode` clients.
