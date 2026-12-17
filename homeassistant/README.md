# Home Assistant Etappe 2 — Präsenzprognose & Heizungssteuerung

Dieses Verzeichnis enthält das fertige **Home-Assistant-YAML-Package** ([`schichtplan_presence.yaml`](./packages/schichtplan_presence.yaml)) für Etappe 2 der **SchichtPlan PWA**.

Du kannst entweder diese Standard-Datei verwenden oder im PWA-Tab **Heizung** eine exakt auf deine Haushaltsmitglieder, `calendar.*` / `person.*`-Entitäten, Schwellwerte und Thermostate zugeschnittene `schichtplan_presence.yaml` herunterladen.

## Installation in Home Assistant (Packages)

1. Stelle sicher, dass Home Assistant **2025.9+** (bzw. 2026.x) läuft.
2. Erstelle in deinem Home Assistant `/config/`-Ordner das Unterverzeichnis `packages/` (falls noch nicht vorhanden) und lege dort `schichtplan_presence.yaml` ab:
   `/config/packages/schichtplan_presence.yaml`
3. Ergänze in deiner `/config/configuration.yaml` unter `homeassistant:` folgende Zeile:

   ```yaml
   homeassistant:
     packages: !include_dir_named packages
   ```

4. Prüfe in Home Assistant unter **Entwicklerwerkzeuge → YAML** die Konfiguration und starte Home Assistant einmal neu (oder lade **Template-Entitäten**, **Input-Helfer** und **Automationen** neu).

## Bereitgestellte Entitäten

| Entität | Typ | Bedeutung |
|---|---|---|
| `binary_sensor.schichtplan_haus_geplant_leer` | `binary_sensor` | `on`, wenn laut allen Schichtkalendern (inkl. Fahrzeit-Puffer) niemand zu Hause geplant ist |
| `binary_sensor.schichtplan_jemand_real_zuhause` | `binary_sensor` | `on`, sobald mindestens eine verknüpfte `person.*`-Entität real `home` ist |
| `sensor.schichtplan_naechste_abfahrt` | `sensor` (`timestamp`) | Zeitpunkt der nächsten geplanten Leerphase |
| `sensor.schichtplan_naechste_rueckkehr` | `sensor` (`timestamp`) | Ende der aktuellen/nächsten Leerphase |
| `sensor.schichtplan_leerphase_dauer` | `sensor` (`min`) | Dauer der aktuellen/nächsten Leerphase in Minuten |
| `sensor.schichtplan_heizung_komfort_status` | `sensor` | Einer der Zustände `Komfort`, `Absenkung`, `Wiederaufheizen`, `Urlaub_abwesend` |
| `input_number.schichtplan_min_absenkdauer_min` | Helfer | Mindestdauer für Absenkung (Standard: 90 Min., darunter Durchheizen) |
| `input_number.schichtplan_vorheizzeit_min` | Helfer | Vorlaufzeit vor Rückkehr für `Wiederaufheizen` (Standard: 60 Min.) |
| `input_number.schichtplan_urlaub_schwelle_std` | Helfer | Schwelle für `Urlaub_abwesend` (Standard: 24 Std.) |
| `input_boolean.schichtplan_heizungsautomation_aktiv` | Schalter | Sicherheits-Hauptschalter für die mitgelieferte Heizungsautomation (Standard: `off`) |

## Prioritätsregeln der Heizungslogik

1. **Reale Anwesenheit hat immer Vorrang**: Ist mindestens eine verknüpfte `person.*` = `home`, liefert `sensor.schichtplan_heizung_komfort_status` sofort `Komfort`.
2. **Mindestens 1 Person laut Plan zu Hause** (`isHomePresence: true` wie Homeoffice, Urlaub zu Hause, Krank oder kein Eintrag) → `Komfort`.
3. **Kurze Leerphase** (`< min_absenkdauer_min`) → `Komfort` (Durchheizen statt Auskühlen).
4. **Vorheizfenster** (Rückkehr in `<= vorheizzeit_min`) → `Wiederaufheizen`.
5. **Urlaub / lange Abwesenheit** (`is_current_vacation` oder Dauer `>= urlaub_schwelle_std`) → `Urlaub_abwesend`.
6. **Reguläre Schicht-Abwesenheit** → `Absenkung`.
