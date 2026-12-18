# SchichtPlan — Home Assistant Integration & Schichtplan-PWA

[![HACS Custom Repository](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=vitals5&repository=schichtplan-pwa&category=integration)
[![Integration einrichten](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=schichtplan)
[![Android APK Release](https://img.shields.io/github/v/release/vitals5/schichtplan-pwa?label=Android%20APK&logo=android)](https://github.com/vitals5/schichtplan-pwa/releases/latest)

Plattformübergreifender **Schicht-, Urlaubs- und Abwesenheitsplaner** für Mehrpersonen-Haushalte direkt als **Home Assistant Custom Integration (HACS / Marketplace)** mit integriertem **Sidebar-Panel**, nativer **Android-App (APK)** für das Subpanel sowie optional zusätzlich nutzbar über GitHub Pages (`https://vitals5.github.io/schichtplan-pwa/`).

---

## Einrichtung in 3 Schritten (Home Assistant Integration)

**Kein YAML, kein Access Token und keine CORS-Konfiguration erforderlich.**

### 1. Über HACS / HA Marketplace installieren
- Klicke oben auf den Button **Open your Home Assistant instance (HACS)** oder füge in **HACS → Integrationen → Benutzerdefinierte Repositories** (bzw. unter Home Assistant 2026.11+ unter **Einstellungen → Marketplace → Über Link hinzufügen**) dieses Repository als Kategorie **Integration** hinzu:
  `https://github.com/vitals5/schichtplan-pwa`
- Lade **SchichtPlan** herunter und starte Home Assistant einmal neu.

### 2. Integration per UI einrichten
- Öffne **Einstellungen → Geräte & Dienste → Integration hinzufügen** und wähle **SchichtPlan** (oder klicke oben auf **Add Integration**).
- Lege im Feld **Neue Kalender direkt anlegen** optional direkt neue Kalender (kommagetrennt, z. B. `Schicht Viktor, Schicht Anna`) an oder wähle bestehende `calendar.*`-Entitäten sowie optionale `person.*`-Entitäten und Schwellenwerte aus. Weitere Kalender lassen sich später jederzeit in der App (**Haushalt → Kalender anlegen**) oder über die HA-Services `schichtplan.create_calendar` / `schichtplan.delete_calendar` anlegen und verwalten.

### 3. Direkt in der Seitenleiste planen
- Im Home-Assistant-Menü erscheint der neue Punkt **SchichtPlan** (Desktop & Mobile/Companion App).
- Profile, Personen-Zuordnungen, Rotationsmuster und Overlays werden automatisch zentral in Home Assistant (`.storage`) gespeichert und synchronisiert.

---

## Bereitgestellte Entitäten

Die Integration berechnet kontinuierlich (inkl. Fahrzeit-Puffer `commuteBeforeMin` / `commuteAfterMin`, Nachtschicht-Rollover, `isHomePresence`-Flags und `Europe/Berlin`-Zeitzone) neutrale Präsenz- und Zeitstempel-Entitäten. Schwellenwerte und nachgelagerte Automationen (z. B. Licht, Rollläden, Alarm, Lüftung, Klima oder Energie) verwaltest du frei außerhalb der App direkt in Home Assistant:

| Entität | Typ / Einheit | Beschreibung |
|---|---|---|
| `sensor.schichtplan_presence_status` | Enum | Einer der 4 Zustände: `Anwesend`, `Abwesend`, `Rueckkehr_bald`, `Urlaub_abwesend` (inkl. Attribut `grund`, `reale_anwesenheit_override`, Restzeiten) |
| `binary_sensor.schichtplan_house_planned_empty` | Binary Sensor | `on`, wenn laut Schichtplänen und Fahrzeiten niemand zu Hause ist |
| `binary_sensor.schichtplan_anyone_real_home` | Occupancy | `on`, sobald mindestens eine zugeordnete `person.*` real `home` ist (hat immer Vorrang!) |
| `sensor.schichtplan_next_departure` | Timestamp | Nächste geplante Haushalts-Abfahrt (inkl. Anfahrtszeit) |
| `sensor.schichtplan_next_return` | Timestamp | Nächste geplante Rückkehr eines Bewohners (inkl. Abfahrtszeit) |
| `sensor.schichtplan_empty_phase_duration` | Minuten (`duration`) | Gesamtdauer der aktuellen bzw. bevorstehenden Leerphase |
| `number.schichtplan_min_absence_duration` | Konfiguration (`min`) | Mindestdauer einer Leerphase vor Statuswechsel auf `Abwesend` (Standard `90`) |
| `number.schichtplan_return_lead_time` | Konfiguration (`min`) | Vorlaufzeit vor geplanter Rückkehr für `Rueckkehr_bald` (Standard `60`) |
| `number.schichtplan_vacation_threshold` | Konfiguration (`h`) | Abwesenheitsdauer bis `Urlaub_abwesend` aktiv wird (Standard `24`) |

### Beispiel-Automation auf Basis von `sensor.schichtplan_presence_status`

```yaml
alias: "Aktion nach SchichtPlan Präsenz-Status"
mode: single
triggers:
  - trigger: state
    entity_id: sensor.schichtplan_presence_status
actions:
  - choose:
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state:
              - Anwesend
              - Rueckkehr_bald
        sequence:
          - action: input_boolean.turn_on
            target:
              entity_id: input_boolean.zuhause_modus
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state:
              - Abwesend
              - Urlaub_abwesend
        sequence:
          - action: input_boolean.turn_off
            target:
              entity_id: input_boolean.zuhause_modus
```

---

## Funktionsumfang im SchichtPlan-Editor

- **Kalender direkt anlegen & verwalten**: Neue Home-Assistant-Kalender (`calendar.*`) ohne Umweg direkt in der App (**Haushalt → Kalender anlegen** oder 1-Klick im Personen-Formular), bei der Integrationseinrichtung sowie per HA-Service (`schichtplan.create_calendar` / `schichtplan.delete_calendar`) erstellen und entfernen.
- **Monats- & Wochenansicht** mit Umschalter **Haushaltsansicht** vs. **Einzelansicht**.
- **Stempel-Modus (Paint Mode)** für schnelle 1-Tipp-Eintragung auf Smartphone & Desktop inkl. Radierer.
- **Schichtprofile** inkl. automatischer **Nachtschicht-Erkennung** (`endTime <= startTime`), **Fahrzeit-Puffern** und **`isHomePresence`** (*Urlaub zu Hause* vs. *Urlaub abwesend*).
- **Rotations- & Wochenmuster-Generator** mit **Überschreibungs-Schutz** (*Nur leere Tage füllen*).
- **Zeitraum-Auswahl**, **Einzeltag-Überschreibung**, **Schicht-Tausch** & **1-Klick „Heute doch Zuhause / Krank“**.
- **Feiertage & Schulferien** als rein lesbare Hintergrund-Overlays (`calendar.*`).
- **Live-Prognose-Leiste & „Was-wäre-wenn“-Simulator** im rein lesenden Tab **Präsenz**.
- **Arbeitsstunden, Soll-Zeiten, Urlaubskonto, Krankentage & Monatslohn** im Tab **Bilanz** sowie direkt als Monats-/Wochen-Leiste im Planer (Ist vs. Geplant vs. Soll inkl. Pausenabzug, Teilzeit-/Wochentags-Regeln, Feiertags-Abzug, Urlaubs-Anspruch/Genommen/Verplant/Offen in Tagen oder Stunden, Krankentage sowie optionaler **Stundenlohn** zur Prognose des **voraussichtlichen Monatslohns** inkl. Überstunden-Regel: *Stundenkonto*, *Ausbezahlen* oder *Ohne Lohn*).

---

## Android-App (APK für das Home-Assistant-Subpanel)

Für Android-Geräte (**Android 8.0+ / API 26+**) steht unter [**GitHub Releases**](https://github.com/vitals5/schichtplan-pwa/releases/latest) eine signierte, schlanke APK (`schichtplan-v1.8.1.apk`) bereit, die das integrierte Home-Assistant-Subpanel (`/schichtplan`) direkt als eigenständige App öffnet. Das Verbindungspanel erscheint nur beim ersten Start oder bei Verbindungsproblemen – danach merkt sich die App den zuletzt erfolgreichen Verbindungsweg und startet direkt durch. Voraussetzung ist ein per **HTTPS** erreichbarer Home-Assistant-Server (z. B. Nabu Casa, Reverse Proxy oder Cloudflare Tunnel).

### 2-stufiges Startkonzept
- **Modus A (Standard – Companion-App-Bridge):** Ist die offizielle Home Assistant Companion App (`io.homeassistant.companion.android`) installiert, startet die APK das Subpanel per Deep Link (`homeassistant://navigate/schichtplan`) ohne doppelten Login. Fehlt die Companion App, erfolgt automatisch der Wechsel in Modus B.
- **Modus B (Vollbild-WebView):** Lädt `https://<ha-host>/schichtplan` direkt Same-Origin ohne Browser-Adressleiste – **ohne CORS-Konfiguration** und **ohne Long-Lived Access Token**, mit persistentem regulärem Home-Assistant-Login.

### Sicherheit & Bedienung im Vollbild
- **HTTPS-only & strenge TLS-Prüfung:** Klartext-HTTP und fehlerhafte SSL-Zertifikate werden nicht umgangen (`usesCleartextTraffic="false"`, `allowBackup="false"`).
- **Vollbild-Schnellmenü & Einstellungen:** Erreichbar über **langen Druck auf den oberen Bildschirmrand**, **Drei-Finger-Tipp** oder den App-Icon-Shortcut (*App-Einstellungen öffnen*).
- **Eigene APK mit fester Standard-URL bauen:** Anleitung im [Android-README](https://github.com/vitals5/schichtplan-pwa/blob/main/android/README.md) (z. B. `-PHA_BASE_URL=https://ha.deine-domain.de`).

---

## Optional: Zusätzliche Standalone-PWA über GitHub Pages

Die App bleibt parallel auch als installierbare PWA unter **https://vitals5.github.io/schichtplan-pwa/** verfügbar. Für diese externe Variante (außerhalb des Home-Assistant-Panels) werden ein Long-Lived Access Token sowie CORS in der `configuration.yaml` benötigt:

```yaml
http:
  cors_allowed_origins:
    - https://vitals5.github.io
```

---

## Lokale Entwicklung & Build

```bash
npm install
npm run dev        # Lokaler Entwicklungsserver (PWA)
npm run typecheck  # TypeScript-Prüfung
npm run test       # Vitest Unit-Tests
npm run build      # Produktions-Build für GitHub Pages / PWA
npm run build:ha   # Eingebettetes Panel-Bundle nach custom_components/schichtplan/frontend/dist/
python3 -m unittest discover -s tests -v

# Android-App (im Unterordner android/)
cd android
./gradlew testDebugUnitTest lintDebug assembleRelease
```
