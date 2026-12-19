# Electromux CLI

Build an ARM64 Android APK from a staged Electron app. The CLI verifies and
caches the pinned runtime AAR and POM from GitHub Releases, packs the app as
ASAR, then builds it with Gradle and R8.

Use Node.js 22.12 or newer, JDK 25, Gradle 9.8.1 on PATH, and the Android SDK
with platform 37 and Build Tools 37.0.0. Set JAVA_HOME and ANDROID_HOME.
ELECTROMUX_GRADLE can point to a Gradle executable. ELECTROMUX_CACHE_DIR
overrides the runtime cache directory.

Add this configuration to the staged application's package.json:

```json
{
  "electromux": {
    "android": {
      "applicationId": "com.example.myapp",
      "label": "My App",
      "versionCode": 1
    }
  }
}
```

Include your compiled main, preload, and renderer files and production
dependencies in the staged directory. Build from this checkout with:

```sh
npm ci
node cli.mjs build ./staged-app ./dist/my-app.apk
```

The APK uses the local Android debug key for development. Increase versionCode
for updates. The shell seeds app.asar on first launch and keeps existing data
on updates. Use a fresh installation to check changes to the initial payload.
