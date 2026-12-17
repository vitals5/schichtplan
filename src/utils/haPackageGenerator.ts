import { DEFAULT_HEATING_CONFIG } from '../data/defaults'
import type { AppConfig } from '../types'

function clampInt(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(val)))
}

function clampFloat(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(val * 10) / 10))
}

/**
 * Generates a self-contained Home Assistant Package (`schichtplan_presence.yaml`)
 * for Etappe 2:
 * - Adjustable threshold & automation helpers (`input_number`, `input_boolean`)
 * - Layer A: Trigger-based template sensors intersecting all configured
 *   `calendar.*` entities over a continuous lookahead horizon (with commute
 *   buffers and `isHomePresence` overrides from Section 2.5 JSON descriptions)
 * - Layer B: Real-time state-based sensors combining planned occupancy with
 *   real `person.*` states into `sensor.schichtplan_heizung_komfort_status`
 * - Optional safe heating automation (disabled by default via `input_boolean`)
 */
export function generateHAPackageYaml(config: AppConfig): string {
  const heating = config.heating ?? DEFAULT_HEATING_CONFIG
  const minSetback = clampInt(heating.minSetbackDurationMin, 15, 480)
  const preheatLead = clampInt(heating.preheatLeadMin, 0, 240)
  const vacThreshold = clampInt(heating.vacationThresholdHours, 4, 168)
  const horizonHours = clampInt(heating.forecastHorizonHours, 12, 168)
  const refreshMin = clampInt(heating.refreshIntervalMin, 1, 59)
  const fetchLookbackHours = Math.max(24, vacThreshold)
  const fetchWindowHours = fetchLookbackHours + horizonHours

  const comfortTemp = clampFloat(heating.comfortTempC, 10, 28)
  const setbackTemp = clampFloat(heating.setbackTempC, 10, 26)
  const vacationTemp = clampFloat(heating.vacationTempC, 8, 24)

  const calendarEntities = config.persons
    .map((p) => p.calendarEntityId.trim())
    .filter((id) => id.startsWith('calendar.'))

  const uniqueCalendarEntities = Array.from(new Set(calendarEntities))

  const personEntities = config.persons
    .map((p) => p.personEntityId?.trim() ?? '')
    .filter((id) => id.startsWith('person.'))

  const uniquePersonEntities = Array.from(new Set(personEntities))

  const climateTargets =
    heating.climateEntities.length > 0
      ? heating.climateEntities
      : ['climate.wohnzimmer']

  const calendarListYaml =
    uniqueCalendarEntities.length > 0
      ? uniqueCalendarEntities.map((id) => `          - ${id}`).join('\n')
      : '          - calendar.schicht_person1'

  const calendarListJson = JSON.stringify(
    uniqueCalendarEntities.length > 0
      ? uniqueCalendarEntities
      : ['calendar.schicht_person1'],
  )

  const realHomeExpr =
    uniquePersonEntities.length > 0
      ? `{{ ${uniquePersonEntities.map((pid) => `is_state('${pid}', 'home')`).join(' or ')} }}`
      : '{{ false }}'

  const climateListYaml = climateTargets.map((id) => `          - ${id}`).join('\n')

  const personMappingComments =
    config.persons.length > 0
      ? config.persons
          .map(
            (p) =>
              `#   - ${p.name}: ${p.calendarEntityId}${p.personEntityId ? ` <-> ${p.personEntityId}` : ''}`,
          )
          .join('\n')
      : '#   - (Keine Personen konfiguriert)'

  return `# ============================================================================
# SchichtPlan PWA — Etappe 2: Präsenzprognose & Heizungs-/Komfort-Logik
# Generiert für: ${config.persons.map((p) => p.name).join(', ') || 'Haushalt'}
# Zeitzone: ${config.timeZone}
# Personen-Mapping:
${personMappingComments}
#
# Installation in Home Assistant:
#   1. Datei nach /config/packages/schichtplan_presence.yaml kopieren
#   2. In /config/configuration.yaml unter "homeassistant:" ergänzen:
#        packages: !include_dir_named packages
#   3. YAML prüfen & neu laden (Entwicklerwerkzeuge -> YAML -> Alle YAML-Konfigurationen)
# ============================================================================

input_number:
  schichtplan_min_absenkdauer_min:
    name: "SchichtPlan Min. Absenkdauer"
    min: 15
    max: 480
    step: 5
    initial: ${minSetback}
    unit_of_measurement: "min"
    icon: mdi:timer-sand

  schichtplan_vorheizzeit_min:
    name: "SchichtPlan Vorheizzeit vor Rückkehr"
    min: 0
    max: 240
    step: 5
    initial: ${preheatLead}
    unit_of_measurement: "min"
    icon: mdi:heat-wave

  schichtplan_urlaub_schwelle_std:
    name: "SchichtPlan Urlaub-Schwelle"
    min: 4
    max: 168
    step: 1
    initial: ${vacThreshold}
    unit_of_measurement: "h"
    icon: mdi:beach

input_boolean:
  schichtplan_heizungsautomation_aktiv:
    name: "SchichtPlan Heizungsautomation aktiv"
    initial: false
    icon: mdi:thermostat-auto

template:
  # --------------------------------------------------------------------------
  # Schicht A: Zyklische Kalender-Auswertung (local_calendar + Fahrzeit-Puffer)
  # --------------------------------------------------------------------------
  - triggers:
      - trigger: time_pattern
        minutes: "/${refreshMin}"
      - trigger: homeassistant
        event: start
      - trigger: event
        event_type: event_template_reloaded
      - trigger: state
        entity_id:
${calendarListYaml}
    actions:
      - action: calendar.get_events
        target:
          entity_id:
${calendarListYaml}
        data:
          start_date_time: "{{ (now() - timedelta(hours=${fetchLookbackHours})).strftime('%Y-%m-%d %H:%M:%S') }}"
          duration:
            hours: ${fetchWindowHours}
        response_variable: agenda
      - variables:
          calc: >
            {% set cal_ids = ${calendarListJson} %}
            {% set now_ts = as_timestamp(now()) %}
            {% set lookback_ts = now_ts - (${fetchLookbackHours} * 3600) %}
            {% set horizon_end_ts = now_ts + (${horizonHours} * 3600) %}
            {% set ns = namespace(per_cal=[], pts=[lookback_ts, now_ts, horizon_end_ts], cur_away=[], cur_home=[]) %}
            {% for cal_id in cal_ids %}
              {% set evs = agenda.get(cal_id, {}).get('events', []) %}
              {% set cns = namespace(away=[], home=[], vac=[], is_away_now=false, is_home_now=false) %}
              {% for ev in evs %}
                {% set summary = ev.get('summary', '') | string %}
                {% if summary != '__SCHICHTPLAN_PWA_CONFIG__' %}
                  {% set raw_s = ev.get('start', '') | string %}
                  {% set raw_e = ev.get('end', '') | string %}
                  {% set is_all_day = (raw_s | length == 10) %}
                  {% set s_ts = as_timestamp(as_local(as_datetime(raw_s ~ ' 00:00:00')), 0) if is_all_day else as_timestamp(raw_s, 0) %}
                  {% set e_ts = as_timestamp(as_local(as_datetime(raw_e ~ ' 00:00:00')), 0) if (raw_e | length == 10) else as_timestamp(raw_e, 0) %}
                  {% set desc = (ev.get('description', '') | string) | trim %}
                  {% set p = desc | from_json({}) if (desc.startswith('{') and desc.endswith('}') and '"schema"' in desc) else {} %}
                  {% set is_home = p.get('isHomePresence', false) | bool(false) %}
                  {% if s_ts > 0 and e_ts > s_ts %}
                    {% if is_home %}
                      {% if now_ts >= s_ts and now_ts < e_ts %}
                        {% set cns.is_home_now = true %}
                      {% endif %}
                      {% set cs = [lookback_ts, s_ts] | max %}
                      {% set ce = [horizon_end_ts, e_ts] | min %}
                      {% if ce > cs %}
                        {% set cns.home = cns.home + [[cs, ce]] %}
                        {% set ns.pts = ns.pts + [cs, ce] %}
                      {% endif %}
                    {% else %}
                      {% set start_off = 0 if is_all_day else ((p.get('plannedAwayStartOffsetMin', -(p.get('commuteBeforeMin', 0) | int(0))) | int(0)) * 60) %}
                      {% set end_off = 0 if is_all_day else ((p.get('plannedAwayEndOffsetMin', (p.get('commuteAfterMin', 0) | int(0))) | int(0)) * 60) %}
                      {% set eff_s = s_ts + start_off %}
                      {% set eff_e = e_ts + end_off %}
                      {% if now_ts >= eff_s and now_ts < eff_e %}
                        {% set cns.is_away_now = true %}
                      {% endif %}
                      {% set cs = [lookback_ts, eff_s] | max %}
                      {% set ce = [horizon_end_ts, eff_e] | min %}
                      {% if ce > cs %}
                        {% set cns.away = cns.away + [[cs, ce]] %}
                        {% set ns.pts = ns.pts + [cs, ce] %}
                        {% if is_all_day %}
                          {% set cns.vac = cns.vac + [[cs, ce]] %}
                        {% endif %}
                      {% endif %}
                    {% endif %}
                  {% endif %}
                {% endif %}
              {% endfor %}
              {% if cns.is_home_now %}
                {% set ns.cur_home = ns.cur_home + [cal_id] %}
              {% elif cns.is_away_now %}
                {% set ns.cur_away = ns.cur_away + [cal_id] %}
              {% endif %}
              {% set ns.per_cal = ns.per_cal + [dict(away=cns.away, home=cns.home, vac=cns.vac)] %}
            {% endfor %}
            {% set sorted_pts = ns.pts | unique | sort %}
            {% set mns = namespace(merged=[]) %}
            {% if (ns.per_cal | length) > 0 and (sorted_pts | length) >= 2 %}
              {% for idx in range(0, (sorted_pts | length) - 1) %}
                {% set a = sorted_pts[idx] %}
                {% set b = sorted_pts[idx + 1] %}
                {% if (b - a) >= 1 %}
                  {% set mid = (a + b) / 2 %}
                  {% set chk = namespace(all_away=true, all_vac=true) %}
                  {% for cal in ns.per_cal %}
                    {% set cal_chk = namespace(in_away=false, in_home=false, in_vac=false) %}
                    {% for iv in cal.away %}
                      {% if mid >= iv[0] and mid < iv[1] %}{% set cal_chk.in_away = true %}{% endif %}
                    {% endfor %}
                    {% for iv in cal.home %}
                      {% if mid >= iv[0] and mid < iv[1] %}{% set cal_chk.in_home = true %}{% endif %}
                    {% endfor %}
                    {% if cal_chk.in_away and not cal_chk.in_home %}
                      {% for iv in cal.vac %}
                        {% if mid >= iv[0] and mid < iv[1] %}{% set cal_chk.in_vac = true %}{% endif %}
                      {% endfor %}
                      {% if not cal_chk.in_vac %}{% set chk.all_vac = false %}{% endif %}
                    {% else %}
                      {% set chk.all_away = false %}
                      {% set chk.all_vac = false %}
                    {% endif %}
                  {% endfor %}
                  {% if chk.all_away %}
                    {% if (mns.merged | length) > 0 and ((a - mns.merged[-1][1]) | abs) < 1 %}
                      {% set prev = mns.merged[-1] %}
                      {% set mns.merged = mns.merged[:-1] + [[prev[0], b, (prev[2] and chk.all_vac)]] %}
                    {% else %}
                      {% set mns.merged = mns.merged + [[a, b, chk.all_vac]] %}
                    {% endif %}
                  {% endif %}
                {% endif %}
              {% endfor %}
            {% endif %}
            {% set wns = namespace(windows=[]) %}
            {% for seg in mns.merged %}
              {% if seg[1] > now_ts and (seg[1] - seg[0]) >= 60 %}
                {% set dur = ((seg[1] - seg[0]) / 60) | round(0) | int %}
                {% set wns.windows = wns.windows + [dict(
                  start_ts=seg[0],
                  end_ts=seg[1],
                  start_iso=(as_datetime(seg[0]) | as_local).isoformat(),
                  end_iso=(as_datetime(seg[1]) | as_local).isoformat(),
                  duration_min=dur,
                  is_vacation=seg[2]
                )] %}
              {% endif %}
            {% endfor %}
            {% set active_list = wns.windows | selectattr('start_ts', 'le', now_ts) | selectattr('end_ts', 'gt', now_ts) | list %}
            {% set future_list = wns.windows | selectattr('start_ts', 'gt', now_ts) | list %}
            {% set has_active = (active_list | length) > 0 %}
            {% set active = active_list[0] if has_active else none %}
            {% set next_win = future_list[0] if (future_list | length) > 0 else none %}
            {% set next_dep_ts = none if has_active else (next_win.start_ts if next_win is not none else none) %}
            {% set next_ret_ts = active.end_ts if has_active else (next_win.end_ts if next_win is not none else none) %}
            {% set dur_min = active.duration_min if has_active else (next_win.duration_min if next_win is not none else 0) %}
            {% set is_vac = active.is_vacation if has_active else false %}
            {{ dict(
              is_empty_now=has_active,
              empty_windows=wns.windows,
              next_departure_ts=next_dep_ts,
              next_return_ts=next_ret_ts,
              duration_min=dur_min,
              is_current_vacation=is_vac,
              away_persons=ns.cur_away,
              home_persons=ns.cur_home,
              updated_at=now().isoformat()
            ) }}
    binary_sensor:
      - name: "SchichtPlan Haus geplant leer"
        default_entity_id: binary_sensor.schichtplan_haus_geplant_leer
        unique_id: schichtplan_haus_geplant_leer
        icon: "{{ 'mdi:home-export-outline' if calc.is_empty_now else 'mdi:home-account' }}"
        state: "{{ calc.is_empty_now }}"
        attributes:
          empty_windows: "{{ calc.empty_windows }}"
          next_departure: "{{ (as_datetime(calc.next_departure_ts) | as_local).isoformat() if calc.next_departure_ts is not none else none }}"
          next_return: "{{ (as_datetime(calc.next_return_ts) | as_local).isoformat() if calc.next_return_ts is not none else none }}"
          current_or_next_duration_min: "{{ calc.duration_min }}"
          is_current_vacation: "{{ calc.is_current_vacation }}"
          planned_away_persons: "{{ calc.away_persons }}"
          planned_home_persons: "{{ calc.home_persons }}"
          updated_at: "{{ calc.updated_at }}"
    sensor:
      - name: "SchichtPlan Nächste Abfahrt"
        default_entity_id: sensor.schichtplan_naechste_abfahrt
        unique_id: schichtplan_naechste_abfahrt
        device_class: timestamp
        icon: mdi:car-arrow-right
        state: "{{ (as_datetime(calc.next_departure_ts) | as_local).isoformat() if calc.next_departure_ts is not none else none }}"

      - name: "SchichtPlan Nächste Rückkehr"
        default_entity_id: sensor.schichtplan_naechste_rueckkehr
        unique_id: schichtplan_naechste_rueckkehr
        device_class: timestamp
        icon: mdi:home-import-outline
        state: "{{ (as_datetime(calc.next_return_ts) | as_local).isoformat() if calc.next_return_ts is not none else none }}"

      - name: "SchichtPlan Leerphase Dauer"
        default_entity_id: sensor.schichtplan_leerphase_dauer
        unique_id: schichtplan_leerphase_dauer
        device_class: duration
        state_class: measurement
        unit_of_measurement: "min"
        icon: mdi:clock-outline
        state: "{{ calc.duration_min | int(0) }}"

  # --------------------------------------------------------------------------
  # Schicht B: Echtzeit-Zusammenführung mit person.* & Heizungs-Komfort-Status
  # --------------------------------------------------------------------------
  - binary_sensor:
      - name: "SchichtPlan Jemand real zu Hause"
        default_entity_id: binary_sensor.schichtplan_jemand_real_zuhause
        unique_id: schichtplan_jemand_real_zuhause
        device_class: occupancy
        icon: "{{ 'mdi:home-check' if (this is defined and this.state == 'on') else 'mdi:home-off-outline' }}"
        state: "${realHomeExpr}"

    sensor:
      - name: "SchichtPlan Heizung Komfort-Status"
        default_entity_id: sensor.schichtplan_heizung_komfort_status
        unique_id: schichtplan_heizung_komfort_status
        icon: >-
          {%- set s = this.state if this is defined else 'Komfort' -%}
          {%- if s == 'Komfort' -%}
            mdi:home-thermometer
          {%- elif s == 'Wiederaufheizen' -%}
            mdi:radiator
          {%- elif s == 'Urlaub_abwesend' -%}
            mdi:airplane
          {%- else -%}
            mdi:leaf
          {%- endif -%}
        state: >-
          {%- set real_home = is_state('binary_sensor.schichtplan_jemand_real_zuhause', 'on') -%}
          {%- set planned_empty = is_state('binary_sensor.schichtplan_haus_geplant_leer', 'on') -%}
          {%- set dur_min = states('sensor.schichtplan_leerphase_dauer') | float(0) -%}
          {%- set min_absenk = states('input_number.schichtplan_min_absenkdauer_min') | float(${minSetback}) -%}
          {%- set vorheiz = states('input_number.schichtplan_vorheizzeit_min') | float(${preheatLead}) -%}
          {%- set urlaub_h = states('input_number.schichtplan_urlaub_schwelle_std') | float(${vacThreshold}) -%}
          {%- set is_vac = state_attr('binary_sensor.schichtplan_haus_geplant_leer', 'is_current_vacation') | bool(false) -%}
          {%- set ret_raw = states('sensor.schichtplan_naechste_rueckkehr') -%}
          {%- set ret_dt = as_datetime(ret_raw) if ret_raw not in ['unknown', 'unavailable', 'none', 'None', ''] else none -%}
          {%- set mins_to_ret = (((as_timestamp(ret_dt) - as_timestamp(now())) / 60) | round(0) | int) if ret_dt is not none else none -%}
          {%- if real_home -%}
            Komfort
          {%- elif not planned_empty -%}
            Komfort
          {%- elif mins_to_ret is not none and mins_to_ret <= 0 -%}
            Komfort
          {%- elif dur_min < min_absenk -%}
            Komfort
          {%- elif vorheiz > 0 and mins_to_ret is not none and mins_to_ret <= vorheiz -%}
            Wiederaufheizen
          {%- elif is_vac or dur_min >= (urlaub_h * 60) -%}
            Urlaub_abwesend
          {%- else -%}
            Absenkung
          {%- endif -%}
        attributes:
          grund: >-
            {%- set real_home = is_state('binary_sensor.schichtplan_jemand_real_zuhause', 'on') -%}
            {%- set planned_empty = is_state('binary_sensor.schichtplan_haus_geplant_leer', 'on') -%}
            {%- set dur_min = states('sensor.schichtplan_leerphase_dauer') | float(0) -%}
            {%- set min_absenk = states('input_number.schichtplan_min_absenkdauer_min') | float(${minSetback}) -%}
            {%- set vorheiz = states('input_number.schichtplan_vorheizzeit_min') | float(${preheatLead}) -%}
            {%- set urlaub_h = states('input_number.schichtplan_urlaub_schwelle_std') | float(${vacThreshold}) -%}
            {%- set is_vac = state_attr('binary_sensor.schichtplan_haus_geplant_leer', 'is_current_vacation') | bool(false) -%}
            {%- set ret_raw = states('sensor.schichtplan_naechste_rueckkehr') -%}
            {%- set ret_dt = as_datetime(ret_raw) if ret_raw not in ['unknown', 'unavailable', 'none', 'None', ''] else none -%}
            {%- set mins_to_ret = (((as_timestamp(ret_dt) - as_timestamp(now())) / 60) | round(0) | int) if ret_dt is not none else none -%}
            {%- if real_home and planned_empty -%}
              Reale Anwesenheit überstimmt Planung (person.* = home)
            {%- elif real_home -%}
              Mindestens eine Person ist real zu Hause
            {%- elif not planned_empty -%}
              Mindestens eine Person ist laut Schichtplan zu Hause
            {%- elif mins_to_ret is not none and mins_to_ret <= 0 -%}
              Rückkehrzeitpunkt erreicht -> Komfort
            {%- elif dur_min < min_absenk -%}
              Kurze Leerphase (< {{ min_absenk | int }} Min.) -> Durchheizen
            {%- elif vorheiz > 0 and mins_to_ret is not none and mins_to_ret <= vorheiz -%}
              Vorheizen aktiv (Rückkehr in {{ mins_to_ret }} Min.)
            {%- elif is_vac or dur_min >= (urlaub_h * 60) -%}
              Längere Abwesenheit / Urlaub (>= {{ urlaub_h | int }} Std.)
            {%- else -%}
              Haus geplant leer ({{ dur_min | int }} Min.)
            {%- endif -%}
          reale_anwesenheit_override: >
            {{ is_state('binary_sensor.schichtplan_jemand_real_zuhause', 'on') and is_state('binary_sensor.schichtplan_haus_geplant_leer', 'on') }}
          min_absenkdauer_min: "{{ states('input_number.schichtplan_min_absenkdauer_min') | int(${minSetback}) }}"
          vorheizzeit_min: "{{ states('input_number.schichtplan_vorheizzeit_min') | int(${preheatLead}) }}"
          urlaub_schwelle_std: "{{ states('input_number.schichtplan_urlaub_schwelle_std') | int(${vacThreshold}) }}"
          minuten_bis_rueckkehr: >
            {% set ret_raw = states('sensor.schichtplan_naechste_rueckkehr') %}
            {% set ret_dt = as_datetime(ret_raw) if ret_raw not in ['unknown', 'unavailable', 'none', 'None', ''] else none %}
            {{ (((as_timestamp(ret_dt) - as_timestamp(now())) / 60) | round(0) | int) if ret_dt is not none else none }}
          naechste_abfahrt: "{{ states('sensor.schichtplan_naechste_abfahrt') }}"
          naechste_rueckkehr: "{{ states('sensor.schichtplan_naechste_rueckkehr') }}"

# ----------------------------------------------------------------------------
# Beispiel-Automation: Thermostate nach Komfort-Status steuern
# Sicherheit: Über input_boolean.schichtplan_heizungsautomation_aktiv standardmäßig AUS
# ----------------------------------------------------------------------------
automation:
  - id: schichtplan_heizungssteuerung
    alias: "SchichtPlan: Heizung nach Komfort-Status steuern"
    description: "Steuert verknüpfte Thermostate basierend auf sensor.schichtplan_heizung_komfort_status"
    mode: restart
    triggers:
      - trigger: state
        entity_id: sensor.schichtplan_heizung_komfort_status
      - trigger: state
        entity_id: input_boolean.schichtplan_heizungsautomation_aktiv
        to: "on"
    conditions:
      - condition: state
        entity_id: input_boolean.schichtplan_heizungsautomation_aktiv
        state: "on"
    actions:
      - action: climate.set_temperature
        target:
          entity_id:
${climateListYaml}
        data:
          temperature: >
            {% set mode = states('sensor.schichtplan_heizung_komfort_status') %}
            {% if mode in ['Komfort', 'Wiederaufheizen'] %}
              ${comfortTemp}
            {% elif mode == 'Urlaub_abwesend' %}
              ${vacationTemp}
            {% else %}
              ${setbackTemp}
            {% endif %}
`
}

export function downloadHAPackageYaml(config: AppConfig): void {
  const yaml = generateHAPackageYaml(config)
  const blob = new Blob([yaml], { type: 'text/yaml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'schichtplan_presence.yaml'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
