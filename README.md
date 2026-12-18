# SchichtPlan

[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://github.com/hacs/integration)
[![Add Integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=schichtplan)
[![Latest Release](https://img.shields.io/github/v/release/vitals5/schichtplan)](https://github.com/vitals5/schichtplan/releases/latest)

**SchichtPlan** is a Home Assistant custom integration with an embedded sidebar panel and a lightweight native Android app for household shift scheduling, working-time & vacation tracking, and calendar-based occupancy detection.

---

## Overview

- **Native Home Assistant integration** (`custom_components/schichtplan`) — no separate web hosting, no manual CORS setup, and no access tokens required.
- **Embedded sidebar panel** (`/schichtplan`) using your active Home Assistant session with live synchronization across devices.
- **Companion Android APK** ([`android/`](android/README.md)) that wraps the `/schichtplan` subpanel as a standalone fullscreen app with persistent login and strict HTTPS/TLS security.
- **Standalone PWA for iOS, iPadOS & Windows** served at `https://schichtplan.vs-net.uk/` (with a one-click launch link inside Home Assistant Settings) — WebSocket-only backend + zero-config OAuth2 token proxy in the integration, no custom subdomain, no manual CORS setup, no access tokens, and installs cleanly alongside an already-installed Home Assistant PWA.
- **Fully bilingual UI (English & German)** — automatically follows your Home Assistant user language, browser language, or Android app language (with a manual override in Settings).

---

## Features

- **Household & individual planner** — Month and week views with 24-hour shift timelines, overnight night-shift indicators, commute buffers, and read-only holiday/school-break overlays.
- **Fast editing workflows** — Quick stamp mode (desktop keyboard shortcuts `1–9` and `0` to clear), multi-day range entries (vacation, sick leave, blocks), reusable rotation pattern generator with overwrite protection, single-day shift swaps, and one-tap "Home / Sick today" overrides.
- **Working hours, vacation, sick leave & wages** — Weekly or fixed monthly targets, holiday deduction, annual vacation allowance and carry-over, sick-day summaries (work days & calendar days), optional hourly wage forecasts, and overtime handling (`time_account`, `payout`, `unpaid`).
- **Central calendar management** — Create and remove Home Assistant shift calendars directly from the Household view, or map any existing `calendar.*` and `person.*` entities.
- **Live presence & empty-house forecast** — Combines shift calendars, commute buffers, overnight shift tails, and real `person.*` states (real presence always takes priority). Includes an interactive what-if timeline simulator.
- **Bilingual experience (`en` / `de`)** — Automatic detection via Home Assistant / browser / Android per-app language settings, plus `Auto / Deutsch / English` selector in the panel's Settings tab.

---

## Installation & Quick Setup

### 1. Install via HACS

1. Open **HACS → Integrations** in Home Assistant.
2. Open the menu (`⋮`) → **Custom repositories**.
3. Add `https://github.com/vitals5/schichtplan` with category **Integration**.
4. Download **SchichtPlan** and restart Home Assistant.

### 2. Add the Integration

1. Go to **Settings → Devices & Services → Add Integration**.
2. Search for **SchichtPlan** and complete the setup dialog (you can adjust thresholds later as `number.*` entities in Home Assistant).
3. Open **SchichtPlan** from the Home Assistant sidebar (`/schichtplan`).

### 3. Configure Household & Profiles

- Open the **Household** tab to create or assign a `calendar.*` entity (and optional `person.*` entity) for each member, plus read-only public holiday overlays.
- Customize shift times, breaks, commute buffers, categories, and `isHomePresence` flags in the **Profiles** tab.
- Set weekly/monthly hour targets, vacation allowance, and optional hourly wages per member in **Household**.

---

## Standalone PWA (iOS, iPadOS & Windows)

SchichtPlan automatically deploys a zero-config standalone PWA to:

```text
https://schichtplan.vs-net.uk/
```

- **Installs cleanly alongside Home Assistant:** Because `schichtplan.vs-net.uk` has its own origin, **Windows (Edge / Chrome)**, **iOS / iPadOS (Safari)**, **macOS**, and **Android** install SchichtPlan as a completely separate fullscreen app even if Home Assistant is already installed as a PWA — no custom subdomain or reverse-proxy rule required.
- **No manual CORS or access tokens:** All calendar/entity traffic runs over Home Assistant's native WebSocket (`/api/websocket`, which browsers do not restrict with CORS). Regular OAuth2 login (including 2FA/passkeys) exchanges and refreshes tokens through the integration's built-in `/schichtplan-app/oauth/token` endpoint with CORS pre-configured exclusively for the official PWA origins.
- **One-click launch from Home Assistant:** Open **SchichtPlan → Connection** in the Home Assistant sidebar and click **Open in browser** (or copy/share the pre-filled `https://schichtplan.vs-net.uk/?ha=https%3A%2F%2F<your-ha-host>` link).
- **Local fallback:** The same bundle is still served directly by Home Assistant at `https://<your-ha-host>/schichtplan-app/` if you prefer accessing it strictly on the same origin.

---

## Android App

A lightweight native Kotlin Android APK (`minSdk 26`, `targetSdk 35`, signed release builds on [GitHub Releases](https://github.com/vitals5/schichtplan/releases/latest)) runs the `/schichtplan` subpanel as a standalone fullscreen app:

- **Embedded WebView (default & recommended)** — Standalone app experience with persistent cookies/storage and a one-time Home Assistant login. The Home Assistant sidebar hamburger button is automatically hidden inside the standalone app while remaining visible in normal browser/HA panel sessions.
- **Optional Companion App shortcut** — Can alternatively launch `/schichtplan` directly inside the official Home Assistant Companion App (`io.homeassistant.companion.android`) without a second login.
- **Smart startup routing** — Remembers the last working connection route and opens directly on subsequent launches; the connection panel only appears on first launch or after a connection error.
- **Security by default** — HTTPS-only (`usesCleartextTraffic="false"`), strict SSL/TLS validation (never ignores certificate errors), `allowBackup="false"`, and no embedded access tokens.
- **Bilingual (`en` / `de`)** — Follows system and Android 13+ per-app language settings via `localeConfig`.

See [`android/README.md`](android/README.md) for setup details, quick-menu gestures, Gradle build instructions, and APK signing.

---

## Home Assistant Entities & Automation Example

The integration exposes native presence and threshold entities that you can use in your own automations (climate, lighting, alarm, covers, notifications).

| Entity | Description |
| --- | --- |
| `sensor.schichtplan_presence_status` | Presence state: `Anwesend`, `Abwesend`, `Rueckkehr_bald`, or `Urlaub_abwesend` (with attributes for reason & timing) |
| `binary_sensor.schichtplan_house_planned_empty` | `on` when all shift calendars + commute buffers indicate nobody is scheduled home |
| `binary_sensor.schichtplan_anyone_real_home` | `on` when at least one mapped `person.*` entity is `home` (always takes priority) |
| `sensor.schichtplan_next_departure` | Timestamp of the next scheduled departure (including outbound commute) |
| `sensor.schichtplan_next_return` | Timestamp of the next scheduled return (including return commute) |
| `sensor.schichtplan_empty_phase_duration` | Duration of the current or next empty window in minutes |
| `number.schichtplan_min_absence_duration` | Minimum absence duration in minutes before switching away from `Anwesend` |
| `number.schichtplan_return_lead_time` | Lead time in minutes before return to switch to `Rueckkehr_bald` |
| `number.schichtplan_vacation_threshold` | Absence threshold in hours before switching to `Urlaub_abwesend` |

> **Note on state values:** To keep existing Home Assistant automations stable across language switches, the internal state enum values of `sensor.schichtplan_presence_status` remain `Anwesend` (Present), `Abwesend` (Away), `Rueckkehr_bald` (Returning soon), and `Urlaub_abwesend` (Vacation away). The UI translates these labels automatically.

### Example Automation (`automations.yaml`)

```yaml
alias: "Climate: Shift-aware heating mode"
description: "Lower heating when scheduled empty and preheat before returning"
trigger:
  - platform: state
    entity_id: sensor.schichtplan_presence_status
action:
  - choose:
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state: "Anwesend"
        sequence:
          - service: climate.set_preset_mode
            target:
              entity_id: climate.living_room
            data:
              preset_mode: comfort
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state: "Rueckkehr_bald"
        sequence:
          - service: climate.set_preset_mode
            target:
              entity_id: climate.living_room
            data:
              preset_mode: comfort
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state: "Abwesend"
        sequence:
          - service: climate.set_preset_mode
            target:
              entity_id: climate.living_room
            data:
              preset_mode: eco
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_presence_status
            state: "Urlaub_abwesend"
        sequence:
          - service: climate.set_preset_mode
            target:
              entity_id: climate.living_room
            data:
              preset_mode: away
mode: single
```

---

## Development & Build

### Web Panel & Tests

```bash
npm install
npm run typecheck
npm run test
npm run build:ha
```

`npm run build:ha` builds the frontend and updates the bundled panel assets under `custom_components/schichtplan/frontend/`.

### Home Assistant Integration Tests

```bash
uvx --with pillow python3 -m unittest discover -s tests -v
```

### Android App Tests, Lint & Build

```bash
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug assembleRelease --no-daemon
```

See [`android/README.md`](android/README.md) for keystore and `local.properties` configuration.
