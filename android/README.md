# SchichtPlan Android App

A lightweight native Kotlin Android wrapper (`minSdk 26`, `targetSdk 35`) that runs the Home Assistant **SchichtPlan** subpanel (`/schichtplan`) as a standalone fullscreen app.

## Key Features

- **Embedded WebView (default & recommended)** — Runs as its own app with persistent cookies/session storage and a one-time Home Assistant login. No separate hosting or CORS configuration required.
- **Clean standalone chrome** — Identifies itself to the subpanel (`SchichtPlanAndroidApp` user-agent token plus shadow-DOM CSS fallback) so the Home Assistant sidebar hamburger button is hidden in the standalone app while remaining visible in normal browser/HA panel sessions.
- **Optional Companion App shortcut** — Optionally launches `/schichtplan` directly inside the official Home Assistant Companion App (`io.homeassistant.companion.android`) without a second login.
- **Smart startup routing** — Remembers the last working connection route and opens directly on subsequent launches. The connection/setup screen only appears on first start or after a connection error.
- **Bilingual UI (English & German)** — English default resources (`values/strings.xml`) with complete German localization (`values-de/strings.xml`) and Android 13+ per-app language support (`res/xml/locales_config.xml`).
- **Pull-to-refresh & quick menu** — Long-press near the top edge, tap with three fingers, or long-press the app launcher icon for reload, settings, panel home, or "Open in Companion App".
- **Security by default**:
  - HTTPS enforced (`usesCleartextTraffic="false"`).
  - Strict SSL/TLS handling (`onReceivedSslError` cancels and displays a localized error screen; never bypasses certificate checks).
  - `android:allowBackup="false"` prevents cloud backup of session cookies.
  - WebView debugging disabled in release builds.
  - No access tokens stored or embedded in the APK.

## Requirements

- Android 8.0+ (API 26)
- JDK 17
- Android SDK Platform 35 & Build Tools 35.0.1
- A Home Assistant instance reachable via **HTTPS** with the [SchichtPlan integration](../README.md) installed

## Local Build & Tests

1. Create `android/local.properties` (gitignored):
   ```properties
   sdk.dir=/path/to/Android/Sdk
   ```
2. Run JVM unit tests, lint checks, and debug build:
   ```bash
   cd android
   ./gradlew testDebugUnitTest lintDebug assembleDebug --no-daemon
   ```

## Signed Release Build

Keep your release keystore **outside** the repository and create `android/keystore.properties` (gitignored):

```properties
storeFile=/path/to/schichtplan-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=schichtplan
keyPassword=YOUR_KEY_PASSWORD
```

Then build and verify the signed APK:

```bash
cd android
./gradlew assembleRelease --no-daemon
apksigner verify --print-certs app/build/outputs/apk/release/app-release.apk
```

Prebuilt signed APKs are published on [GitHub Releases](https://github.com/vitals5/schichtplan-pwa/releases/latest).

## Optional Build-Time Defaults

Default connection values can be supplied via Gradle properties (`-P...`) or `local.properties`:

- `DEFAULT_HA_BASE_URL` (e.g. `https://ha.example.com`)
- `DEFAULT_PANEL_PATH` (default: `/schichtplan`)
- `DEFAULT_LAUNCH_MODE` (`WEBVIEW_ONLY` default, or `COMPANION_WITH_FALLBACK`)
- `DEFAULT_COMPANION_SERVER_NAME` (optional Companion multi-server selector)
