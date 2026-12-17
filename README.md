# SchichtPlan PWA (Home-Assistant-Backend)

Plattformunabhängige, lokal-first **Progressive Web App (PWA)** zur Verwaltung von Schichtplänen, Urlauben, freien Tagen und Fahrzeiten für Mehrpersonen-Haushalte mit **Home Assistant (`local_calendar`)** als Backend.

## Funktionsumfang (Etappe 1)

- **Monats- & Wochenansicht** mit Umschalter **Haushaltsansicht** (alle Personen) vs. **Einzelansicht**.
- **Stempel-Modus (Paint Mode)** für schnelle 1-Tipp-Eintragung auf Smartphone & Desktop inkl. Radierer.
- **Schichtprofile** inkl. automatischer **Nachtschicht-Erkennung** (`endTime <= startTime`), **Fahrzeit-Puffer** (`commuteBeforeMin` / `commuteAfterMin`) und **`isHomePresence`** (z. B. *Urlaub zu Hause* vs. *Urlaub abwesend*).
- **Rotations- & Wochenmuster-Generator** mit **Überschreibungs-Schutz** (*Nur leere Tage füllen* schützt bestehenden Urlaub).
- **Zeitraum-Auswahl** für mehrtägigen Urlaub oder Krankheit + **1-Klick „Heute doch Zuhause / Krank“**.
- **Einzeltag-Überschreibung, Schicht-Tausch & Serien-Abfrage** (*Nur diesen Tag* vs. *Gesamten Zeitraum / Serie*).
- **Feiertage & Schulferien** als rein lesbare Hintergrund-Overlays (`calendar.*`).
- **Haushalts-Prognose-Leiste** (Vorbereitung Etappe 2): berechnet die tägliche Leerstands-Schnittmenge inkl. Fahrzeit-Puffer.
- **DST-sichere Zeitstempel** (`Europe/Berlin`, keine festen `+01:00`-Offsets) & **maschinenlesbares JSON-Schema** in `description` für Etappe-2-Automationen.
- **Zentrale Konfigurationsspeicherung**: `localStorage`, JSON-Backup Export/Import (ohne Access Token) sowie optionaler HA-Sentinel-Event-Sync.

## Home Assistant Vorbereitung

### 1. CORS für GitHub Pages erlauben
In der `configuration.yaml` deiner Home-Assistant-Instanz:

```yaml
http:
  cors_allowed_origins:
    - https://vitals5.github.io
```

### 2. Dedizierter Non-Admin-User & Kalender
1. Erstelle in Home Assistant unter **Einstellungen → Personen** einen eigenen Benutzer (ohne Admin-Rechte) und generiere in dessen Profil einen **Long-Lived Access Token**.
2. Lege pro Haushaltsmitglied einen **Local Calendar** (`calendar.schicht_<name>`) an.
3. Verbinde die PWA im Tab **Verbindung** über `https://...` + Token (die PWA testet `/api/` und lädt automatisch alle `calendar.*`- und `person.*`-Entitäten).

### 3. Event-Schema (`description` JSON, Etappe 2 ready)

```json
{
  "schema": 1,
  "profileId": "early",
  "personId": "viktor",
  "shortCode": "F",
  "commuteBeforeMin": 25,
  "commuteAfterMin": 25,
  "isHomePresence": false,
  "plannedAwayStartOffsetMin": -25,
  "plannedAwayEndOffsetMin": 25,
  "notes": ""
}
```

## Funktionsumfang (Etappe 2 – Präsenz & Heizung)

- **Vorausschauende Leerstands-Engine (`presenceEngine`)**: Verschmilzt alle konfigurierten Personen-Kalender über ein Sweep-Line-Intervallmodell inkl. Fahrzeit-Puffern (`commuteBeforeMin` / `commuteAfterMin`), Nachtschicht-Rollover, `isHomePresence`-Flags (*Urlaub zu Hause* vs. *abwesend*) und Fallback für reguläre Klartext-Termine.
- **Reale Anwesenheit hat Vorrang**: Ist mindestens eine zugeordnete `person.*`-Entität real `home`, überstimmt dies den geplanten Status sofort (`Komfort`).
- **Heizungs-/Komfort-Zustände**: `Komfort`, `Absenkung`, `Wiederaufheizen` (Start-Rampup vor Rückkehr), `Urlaub_abwesend` sowie automatischer Durchheiz-Schutz bei kurzen Lücken (`minEmptyMinutesForSetback`).
- **PWA-Tab „Heizung“ (`HeatingView`)**: Live-Statuskarte, Demo-`person.*`-Toggle, 0–48h „Was-wäre-wenn“-Zeitreise-Slider, Schwellenwert- & Zieltemperatur-Editor und dynamischer YAML-Package-Generator mit Kopier-/Download-Button.
- **Fertiges Home-Assistant-Package**: [`homeassistant/packages/schichtplan_presence.yaml`](homeassistant/packages/schichtplan_presence.yaml) (inkl. [`homeassistant/README.md`](homeassistant/README.md)) mit Trigger-basierten Template-Sensoren (`calendar.get_events`) und Zustands-Sensoren (`default_entity_id`, HA 2025.9+ kompatibel).

## Lokale Entwicklung & Deployment

```bash
npm install
npm run dev        # Entwicklungsserver
npm run typecheck  # TypeScript-Prüfung
npm run test       # Vitest Unit-Tests
npm run build      # Produktions-Build inkl. Service Worker & Manifest
```

### Hosting-Optionen
- **GitHub Pages**: Live unter https://vitals5.github.io/schichtplan-pwa/ (Deployment automatisch über `.github/workflows/deploy.yml` mit `VITE_BASE_PATH="/<repo>/"`).
- **Direkt in Home Assistant (`/config/www/schichtplan/`)**: Standard-Build (`npm run build`) erzeugt relative `./`-Pfade und kann direkt in `/config/www/schichtplan/` kopiert werden.
