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
dependencies in the staged directory. To use a published CLI version:

```sh
npx --package=electromux@<version> electromux build ./staged-app ./dist/my-app.apk
```

Replace `<version>` with a published version (without the angle brackets).
To build from a checkout instead:

```sh
npm ci
node cli.mjs build ./staged-app ./dist/my-app.apk
```

Set `electromux.android.icon` to a PNG path relative to the staged app.
The optional `electromux.android.sharedUserId` sets Android's legacy shared
UID and requires an explicit release signer. Set all of
`ELECTROMUX_RELEASE_KEYSTORE`, `ELECTROMUX_RELEASE_KEY_ALIAS`,
`ELECTROMUX_RELEASE_STORE_PASSWORD`, and `ELECTROMUX_RELEASE_KEY_PASSWORD`.
Without these variables, ordinary builds retain debug signing. Dev shell
builds are always debug-signed.

For Electron apps that register a privileged shell scheme, set
`electromux.android.desktopScheme` to the matching scheme. The Android host
declares it before starting WebView. Set `electromux.android.runtimeHome`
to an absolute Android directory path when the app needs a specific home.
It is used only if HOME is unset and the directory is writable and owned by
the app UID. A shared UID does not imply any home directory.

Set `electromux.android.r8` and `compressNativeLibraries` to booleans
(both default to true). Native compression uses Android's extract-on-install
JNI packaging. Set `ELECTROMUX_STAGING_DIR` to retain each generated Gradle
project and its staged assets in a unique directory.

Set `electromux.android.archiveOwnership` to `"apk"` when APK updates
should replace the active ASAR. The default `"first-install"` preserves
existing staged apps. Dev shells do not seed an ASAR.

For an in-place upgrade, keep the application ID and signing identity the
same and increment `versionCode` for each published release. With
`archiveOwnership: "apk"`, an updated bundled ASAR replaces the active
archive at startup without clearing browser data. With the default
`"first-install"` policy, use a fresh install to test a changed initial payload.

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
