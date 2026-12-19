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

## Test on Android with the dev shell

Build and install the empty debug shell once. Set `ANDROID_SERIAL` to the
desired device from `adb devices` if multiple devices are connected.

```sh
node cli.mjs dev-shell ./dist/electromux-dev.apk
adb install -r ./dist/electromux-dev.apk
node cli.mjs dev ./staged-app
```

The dev shell has package ID `org.electromux.devshell`. The deploy command
packs your staged project, streams it through ADB as the app's UID, checks
its SHA-256, then replaces the active archive and restarts the Activity.
The shell has no bundled app or seeding code. Installing a newer runtime
with the same package ID and debug signer retains the staged archive and
the app's browser data. Each explicit deploy replaces the active archive.
The shell opens a blank page before the first deploy.
