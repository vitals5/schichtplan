# SchichtPlan — Home Assistant Integration & Schichtplan-PWA

[![HACS Custom Repository](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=vitals5&repository=schichtplan-pwa&category=integration)
[![Integration einrichten](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=schichtplan)

Plattformübergreifender **Schicht-, Urlaubs- und Abwesenheitsplaner** für Mehrpersonen-Haushalte direkt als **Home Assistant Custom Integration (HACS / Marketplace)** mit integriertem **Sidebar-Panel** – sowie optional zusätzlich nutzbar über GitHub Pages (`https://vitals5.github.io/schichtplan-pwa/`).

---

## Einrichtung in 3 Schritten (Home Assistant Integration)

**Kein YAML, kein Access Token und keine CORS-Konfiguration erforderlich.**

### 1. Über HACS / HA Marketplace installieren
- Klicke oben auf den Button **Open your Home Assistant instance (HACS)** oder füge in **HACS → Integrationen → Benutzerdefinierte Repositories** (bzw. unter Home Assistant 2026.11+ unter **Einstellungen → Marketplace → Über Link hinzufügen**) dieses Repository als Kategorie **Integration** hinzu:
  `https://github.com/vitals5/schichtplan-pwa`
- Lade **SchichtPlan** herunter und starte Home Assistant einmal neu.

### 2. Integration per UI einrichten
- Öffne **Einstellungen → Geräte & Dienste → Integration hinzufügen** und wähle **SchichtPlan** (oder klicke oben auf **Add Integration**).
- Wähle im Dialog deine Haushalts-Kalender (`calendar.*`, z. B. `local_calendar`) sowie optional die zugehörigen `person.*`-Entitäten und deine Schwellenwerte aus.

### 3. Direkt in der Seitenleiste planen
- Im Home-Assistant-Menü erscheint der neue Punkt **SchichtPlan** (Desktop & Mobile/Companion App).
- Profile, Personen-Zuordnungen, Rotationsmuster und Overlays werden automatisch zentral in Home Assistant (`.storage`) gespeichert und synchronisiert.

---

## Bereitgestellte Entitäten

Die Integration berechnet kontinuierlich (inkl. Fahrzeit-Puffer `commuteBeforeMin` / `commuteAfterMin`, Nachtschicht-Rollover, `isHomePresence`-Flags und `Europe/Berlin`-Zeitzone) folgende Entitäten — deine eigenen Heizungs-, Licht- oder Alarm-Automationen kannst du damit völlig frei gestalten:

| Entität | Typ / Einheit | Beschreibung |
|---|---|---|
| `sensor.schichtplan_heating_comfort_status` | Enum | Einer der 4 Zustände: `Komfort`, `Absenkung`, `Wiederaufheizen`, `Urlaub_abwesend` (inkl. Attribut `grund`, `reale_anwesenheit_override`, Restzeiten) |
| `binary_sensor.schichtplan_house_planned_empty` | Binary Sensor | `on`, wenn laut Schichtplänen und Fahrzeiten niemand zu Hause ist |
| `binary_sensor.schichtplan_anyone_real_home` | Occupancy | `on`, sobald mindestens eine zugeordnete `person.*` real `home` ist (hat immer Vorrang!) |
| `sensor.schichtplan_next_departure` | Timestamp | Nächste geplante Haushalts-Abfahrt (inkl. Anfahrtszeit) |
| `sensor.schichtplan_next_return` | Timestamp | Nächste geplante Rückkehr eines Bewohners (inkl. Abfahrtszeit) |
| `sensor.schichtplan_empty_phase_duration` | Minuten (`duration`) | Gesamtdauer der aktuellen bzw. bevorstehenden Leerphase |
| `number.schichtplan_min_setback_duration` | Konfiguration (`min`) | Mindestdauer einer Leerphase vor Absenkung (Durchheiz-Schutz, Standard `90`) |
| `number.schichtplan_preheat_lead_time` | Konfiguration (`min`) | Vorheizzeit vor geplanter Rückkehr für `Wiederaufheizen` (Standard `60`) |
| `number.schichtplan_vacation_threshold` | Konfiguration (`h`) | Abwesenheitsdauer bis `Urlaub_abwesend` aktiv wird (Standard `24`) |

### Beispiel-Automation auf Basis des Komfort-Sensors

```yaml
alias: "Heizung nach SchichtPlan Komfort-Status"
mode: single
triggers:
  - trigger: state
    entity_id: sensor.schichtplan_heating_comfort_status
actions:
  - choose:
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_heating_comfort_status
            state: [Komfort, Wiederaufheizen]
        sequence:
          - action: climate.set_temperature
            target:
              entity_id: climate.wohnzimmer
            data:
              temperature: 21.0
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_heating_comfort_status
            state: Absenkung
        sequence:
          - action: climate.set_temperature
            target:
              entity_id: climate.wohnzimmer
            data:
              temperature: 18.0
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_heating_comfort_status
            state: Urlaub_abwesend
        sequence:
          - action: climate.set_temperature
            target:
              entity_id: climate.wohnzimmer
            data:
              temperature: 15.5
```

---

## Funktionsumfang im SchichtPlan-Editor

- **Monats- & Wochenansicht** mit Umschalter **Haushaltsansicht** vs. **Einzelansicht**.
- **Stempel-Modus (Paint Mode)** für schnelle 1-Tipp-Eintragung auf Smartphone & Desktop inkl. Radierer.
- **Schichtprofile** inkl. automatischer **Nachtschicht-Erkennung** (`endTime <= startTime`), **Fahrzeit-Puffern** und **`isHomePresence`** (*Urlaub zu Hause* vs. *Urlaub abwesend*).
- **Rotations- & Wochenmuster-Generator** mit **Überschreibungs-Schutz** (*Nur leere Tage füllen*).
- **Zeitraum-Auswahl**, **Einzeltag-Überschreibung**, **Schicht-Tausch** & **1-Klick „Heute doch Zuhause / Krank“**.
- **Feiertage & Schulferien** als rein lesbare Hintergrund-Overlays (`calendar.*`).
- **Live-Prognose-Leiste & „Was-wäre-wenn“-Simulator** im Tab **Heizung**.

---

## Optional: Zusätzliche Standalone-PWA über GitHub Pages

Die App bleibt parallel auch als installierbare PWA unter **https://vitals5.github.io/schichtplan-pwa/** verfügbar. Für diese externe Variante (außerhalb des Home-Assistant-Panels) werden ein Long-Lived Access Token sowie CORS in der `configuration.yaml` benötigt:

```yaml
http:
  cors_allowed_origins:
    - https://vitals5.github.io
```

*(Falls jemand Home Assistant ohne Custom Integration betreiben möchte, liegt im Tab **Heizung** bzw. unter [`homeassistant/packages/schichtplan_presence.yaml`](homeassistant/packages/schichtplan_presence.yaml) weiterhin eine optionale YAML-Package-Alternative bereit.)*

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
```
