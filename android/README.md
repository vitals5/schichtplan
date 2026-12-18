# SchichtPlan Android-App

Schlanke native Android-Wrapper-App (`minSdk 26`, `targetSdk 35`) für das integrierte Home-Assistant-Subpanel (`/schichtplan`) der Integration **SchichtPlan**.

## Funktionsweise (2-stufiges Startkonzept)

1. **Modus A — Home Assistant Companion App (Standard, `COMPANION_WITH_FALLBACK`):**
   - Prüft über `<queries>` / `PackageManager`, ob `io.homeassistant.companion.android` (oder `.minimal`) installiert ist.
   - Startet das Subpanel direkt per Deep Link (`homeassistant://navigate/schichtplan`, optional mit `?server=<Name>`), sodass die bestehende Sitzung, Biometrie und Push-Konfiguration der Companion App ohne doppelten Login genutzt werden.
   - Fehlt die Companion App, fällt die App automatisch auf Modus B zurück.

2. **Modus B — Eingebettete Vollbild-WebView (`WEBVIEW_ONLY` / Fallback):**
   - Lädt `https://<ha-host>/schichtplan` direkt Same-Origin ohne Browser-Adressleiste und ohne CORS-Konfiguration in Home Assistant.
   - Persistente Cookies (`CookieManager`) und `localStorage`/`sessionStorage` (`domStorageEnabled = true`) erhalten die Home-Assistant-Anmeldung über App-Neustarts hinweg.
   - Unterstützt Edge-to-Edge (`WindowInsets`), Pull-to-Refresh (ohne Scroll-Konflikt), Zurück-Navigation innerhalb der WebView-Historie, Dateiuploads, `DownloadManager`-Downloads und eine deutsche Offline-/Fehleransicht.

## Sicherheitskonzept

- **Nur HTTPS:** `android:usesCleartextTraffic="false"` sowie `network_security_config.xml` erlauben ausschließlich HTTPS-Verbindungen mit System-Trust-Store; `http://`-URLs werden abgewiesen.
- **Keine SSL-Umgehung:** `onReceivedSslError` ruft immer `handler.cancel()` auf und zeigt eine verständliche deutsche Zertifikats-Fehlermeldung.
- **Kein Cloud-Backup sensibler Sitzungsdaten:** `android:allowBackup="false"` plus explizite `backup_rules.xml` / `data_extraction_rules.xml`.
- **Kein WebView-Debugging in Release-Builds:** `WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`.
- **Keine Long-Lived Access Tokens im APK:** Authentifizierung läuft ausschließlich über die Companion App oder den regulären Home-Assistant-Login.

## Bedienung im Vollbildmodus

Da im Vollbildmodus keine App-Leiste sichtbar ist, erreichst du Einstellungen und Reload jederzeit über drei Wege:
- **Langer Druck auf den oberen Bildschirmrand** (unauffälliger Griff in der Mitte oben)
- **Drei-Finger-Tipp** irgendwo auf den Bildschirm
- **Langer Druck auf das App-Icon** am Android-Startbildschirm (*App-Einstellungen öffnen*)

## Build & Konfiguration

### Standardwerte zur Build-Zeit injizieren

Standardmäßig sind `DEFAULT_HA_BASE_URL = ""`, `DEFAULT_PANEL_PATH = "/schichtplan"` und `DEFAULT_LAUNCH_MODE = "COMPANION_WITH_FALLBACK"` gesetzt (beim ersten Start öffnet sich der Einrichtungsbildschirm).

Für vorgefertigte Verteilungs-APKs lassen sich die Defaults per Gradle-Properties oder `android/local.properties` überschreiben:

```bash
./gradlew assembleRelease \
  -PHA_BASE_URL=https://ha.deine-domain.de \
  -PHA_PANEL_PATH=/schichtplan \
  -PHA_LAUNCH_MODE=COMPANION_WITH_FALLBACK
```

Alternativ in `android/local.properties` (wird nicht versioniert):

```properties
sdk.dir=/pfad/zum/Android/Sdk
ha.baseUrl=https://ha.deine-domain.de
ha.panelPath=/schichtplan
ha.launchMode=COMPANION_WITH_FALLBACK
```

### Tests, Lint & APK bauen

```bash
cd android
./gradlew testDebugUnitTest
./gradlew lintDebug
./gradlew assembleDebug
./gradlew assembleRelease
```

### Release-Signierung

Für signierte Release-APKs (`assembleRelease`) kann `android/keystore.properties` (gitignored) angelegt oder über Environment-/Gradle-Variablen (`RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, `RELEASE_KEY_PASSWORD`) konfiguriert werden:

```properties
storeFile=/pfad/zu/schichtplan-release.jks
storePassword=...
keyAlias=schichtplan
keyPassword=...
```

> **Hinweis:** Bewahre den Release-Keystore (`/config/schichtplan-release.jks` bzw. deinen eigenen Keystore) und das Passwort sicher außerhalb des Git-Repositories auf – spätere App-Updates lassen sich auf Android nur mit demselben Signaturschlüssel installieren.
