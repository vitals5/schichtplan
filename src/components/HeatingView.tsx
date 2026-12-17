import { useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Flame,
  Home,
  Layers,
  Leaf,
  Plane,
  Radio,
  RefreshCw,
  Sliders,
  Sparkles,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { DEFAULT_HEATING_CONFIG } from '../data/defaults'
import type { HeatingComfortState } from '../types'
import { downloadHAPackageYaml, generateHAPackageYaml } from '../utils/haPackageGenerator'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { formatDurationMinutes } from '../utils/timezone'

function formatLocalTimestamp(iso: string | null, timeZone: string): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat('de-DE', {
      timeZone,
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt)
  } catch {
    return dt.toLocaleString('de-DE')
  }
}

function getStatusBadgeMeta(state: HeatingComfortState): {
  label: string
  badgeClass: string
  borderClass: string
  icon: typeof Home
} {
  switch (state) {
    case 'Komfort':
      return {
        label: 'Komfort',
        badgeClass:
          'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
        borderClass: 'border-emerald-200 dark:border-emerald-900/60',
        icon: Home,
      }
    case 'Wiederaufheizen':
      return {
        label: 'Wiederaufheizen',
        badgeClass:
          'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
        borderClass: 'border-amber-200 dark:border-amber-900/60',
        icon: Flame,
      }
    case 'Urlaub_abwesend':
      return {
        label: 'Urlaub_abwesend',
        badgeClass:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
        borderClass: 'border-rose-200 dark:border-rose-900/60',
        icon: Plane,
      }
    case 'Absenkung':
    default:
      return {
        label: 'Absenkung',
        badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
        borderClass: 'border-sky-200 dark:border-sky-900/60',
        icon: Leaf,
      }
  }
}

const EXAMPLE_AUTOMATION_YAML = `alias: "Heizung nach SchichtPlan Komfort-Status steuern"
description: "Eigene Wunsch-Temperaturen auf Basis von sensor.schichtplan_heating_comfort_status setzen"
mode: single
triggers:
  - trigger: state
    entity_id: sensor.schichtplan_heating_comfort_status
actions:
  - choose:
      - conditions:
          - condition: state
            entity_id: sensor.schichtplan_heating_comfort_status
            state:
              - Komfort
              - Wiederaufheizen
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
              temperature: 15.5`

const NATIVE_INTEGRATION_ENTITIES: Array<{
  entityId: string
  description: string
}> = [
  {
    entityId: 'sensor.schichtplan_heating_comfort_status',
    description: 'Zustand: Komfort, Absenkung, Wiederaufheizen oder Urlaub_abwesend (inkl. Grund & Restzeit-Attributen)',
  },
  {
    entityId: 'binary_sensor.schichtplan_house_planned_empty',
    description: 'on, sobald laut aller Schicht-Kalender + Fahrzeit niemand zu Hause geplant ist',
  },
  {
    entityId: 'binary_sensor.schichtplan_anyone_real_home',
    description: 'on, wenn mind. eine zugeordnete person.* real zu Hause ist (hat immer Vorrang)',
  },
  {
    entityId: 'sensor.schichtplan_next_departure',
    description: 'Zeitstempel der nächsten geplanten Haushalts-Abfahrt (inkl. Anfahrtszeit)',
  },
  {
    entityId: 'sensor.schichtplan_next_return',
    description: 'Zeitstempel der nächsten Rückkehr (Beginn für Vorheizzeit)',
  },
  {
    entityId: 'sensor.schichtplan_empty_phase_duration',
    description: 'Gesamtdauer der aktuellen bzw. nächsten Leerphase in Minuten',
  },
  {
    entityId: 'number.schichtplan_min_setback_duration',
    description: 'Konfigurierbare Mindestdauer für Absenkung in Minuten (Durchheiz-Schutz)',
  },
  {
    entityId: 'number.schichtplan_preheat_lead_time',
    description: 'Vorheizzeit vor Rückkehr in Minuten (schaltet auf Wiederaufheizen)',
  },
  {
    entityId: 'number.schichtplan_vacation_threshold',
    description: 'Abwesenheitsdauer in Stunden bis Urlaub_abwesend aktiv wird',
  },
]

export function HeatingView() {
  const {
    config,
    connection,
    isHAPanel,
    eventsByCalendar,
    realPersonStates,
    haLiveSensors,
    stage2Snapshot,
    updateHeatingConfig,
    toggleDemoPersonState,
    forceRefreshHASensors,
    addToast,
  } = useApp()

  const heating = config.heating ?? DEFAULT_HEATING_CONFIG
  const [simOffsetMin, setSimOffsetMin] = useState(0)
  const [copiedAutomation, setCopiedAutomation] = useState(false)
  const [showLegacyYaml, setShowLegacyYaml] = useState(false)
  const [copiedYaml, setCopiedYaml] = useState(false)
  const [refreshingSensors, setRefreshingSensors] = useState(false)

  const simulatedSnapshot = useMemo(() => {
    if (simOffsetMin === 0) return stage2Snapshot
    const baseMs = Date.parse(stage2Snapshot.evaluatedAtIso) || Date.now()
    return computeStage2Snapshot({
      nowMs: baseMs + simOffsetMin * 60_000,
      persons: config.persons,
      eventsByCalendar,
      realPersonStates,
      heating,
      timeZone: config.timeZone,
      haLiveSensors,
    })
  }, [
    config.persons,
    config.timeZone,
    eventsByCalendar,
    haLiveSensors,
    heating,
    realPersonStates,
    simOffsetMin,
    stage2Snapshot,
  ])

  const activeMeta = getStatusBadgeMeta(stage2Snapshot.heatingStatus)
  const ActiveIcon = activeMeta.icon
  const simMeta = getStatusBadgeMeta(simulatedSnapshot.heatingStatus)
  const SimIcon = simMeta.icon

  const generatedYaml = useMemo(() => {
    if (!showLegacyYaml) return ''
    return generateHAPackageYaml(config)
  }, [config, showLegacyYaml])

  const handleCopyAutomation = async () => {
    try {
      await navigator.clipboard.writeText(EXAMPLE_AUTOMATION_YAML)
      setCopiedAutomation(true)
      addToast('success', 'Automations-Beispiel in Zwischenablage kopiert.')
      setTimeout(() => setCopiedAutomation(false), 2000)
    } catch {
      addToast('error', 'Kopieren in Zwischenablage fehlgeschlagen.')
    }
  }

  const handleCopyYaml = async () => {
    try {
      const yaml = generatedYaml || generateHAPackageYaml(config)
      await navigator.clipboard.writeText(yaml)
      setCopiedYaml(true)
      addToast('success', 'YAML-Package in Zwischenablage kopiert.')
      setTimeout(() => setCopiedYaml(false), 2000)
    } catch {
      addToast('error', 'Kopieren in Zwischenablage fehlgeschlagen.')
    }
  }

  const jumpToNextDeparture = () => {
    if (stage2Snapshot.minutesUntilDeparture !== null) {
      setSimOffsetMin(Math.min(2880, stage2Snapshot.minutesUntilDeparture + 5))
    }
  }

  const jumpBeforeReturn = () => {
    if (!stage2Snapshot.nextReturnIso) return
    const baseMs = Date.parse(stage2Snapshot.evaluatedAtIso) || Date.now()
    const retMs = Date.parse(stage2Snapshot.nextReturnIso)
    if (Number.isNaN(retMs)) return
    const leadMin = Math.max(15, Math.floor(heating.preheatLeadMin / 2))
    const targetMin = Math.max(0, Math.round((retMs - leadMin * 60_000 - baseMs) / 60_000))
    setSimOffsetMin(Math.min(2880, targetMin))
  }

  return (
    <div className="space-y-5">
      {/* 1. Live Presence & Heating Comfort Card */}
      <section
        className={`rounded-2xl border bg-[#FFFFFF] p-4 sm:p-5 dark:bg-[#191B1F] ${activeMeta.borderClass}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold">
                Präsenz- &amp; Komfort-Status
              </h1>
              {stage2Snapshot.realPresenceOverrideActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  <Radio className="h-3 w-3" />
                  Reale Anwesenheit überstimmt Plan
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {stage2Snapshot.heatingReason}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="heating-live-status-badge"
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold ${activeMeta.badgeClass}`}
            >
              <ActiveIcon className="h-4 w-4" />
              <span>{activeMeta.label}</span>
            </span>
          </div>
        </div>

        {/* Live HA Sensor Comparison Banner if installed in HA */}
        {haLiveSensors?.installedInHA && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]">
            <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
              Home Assistant Live-Sensor:{' '}
              <code className="font-mono font-bold">
                {haLiveSensors.heatingStatus ?? '—'}
              </code>
              {haLiveSensors.reason ? ` (${haLiveSensors.reason})` : ''}
            </span>
            {(isHAPanel || connection.mode === 'ha') && (
              <button
                type="button"
                disabled={refreshingSensors}
                onClick={async () => {
                  setRefreshingSensors(true)
                  try {
                    await forceRefreshHASensors()
                  } finally {
                    setRefreshingSensors(false)
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F7F7F5] disabled:opacity-50 dark:border-[#2C3038] dark:bg-[#22252B]"
              >
                <RefreshCw
                  className={`h-3 w-3 ${refreshingSensors ? 'animate-spin' : ''}`}
                />
                <span>Neu berechnen</span>
              </button>
            )}
          </div>
        )}

        {/* 4 KPI Tiles */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              Haus geplant leer
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.isPlannedEmptyNow ? 'Ja (Leer)' : 'Nein (Belegt)'}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              Reale Anwesenheit (person.*)
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.isAnyoneRealHome ? 'Zuhause (home)' : 'Unterwegs'}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {stage2Snapshot.isPlannedEmptyNow
                ? 'Nächste Rückkehr'
                : 'Nächste geplante Abfahrt'}
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums sm:text-base">
              {stage2Snapshot.isPlannedEmptyNow
                ? formatLocalTimestamp(stage2Snapshot.nextReturnIso, config.timeZone)
                : formatLocalTimestamp(stage2Snapshot.nextDepartureIso, config.timeZone)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              Dauer Leerphase
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.currentOrNextDurationMin > 0
                ? formatDurationMinutes(stage2Snapshot.currentOrNextDurationMin)
                : '—'}
            </div>
          </div>
        </div>

        {/* Per-Person Presence Comparison (Plan vs Real person.*) */}
        <div className="mt-4 border-t border-[#E5E4DF] pt-4 dark:border-[#2C3038]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wide text-[#52525B] uppercase dark:text-[#A1A1AA]">
              Bewohner-Abgleich (Schichtplan vs. reale HA-Entität)
            </h2>
            {connection.mode === 'demo' && (
              <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                Klicke auf einen Bewohner, um reale Anwesenheit zu simulieren
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {stage2Snapshot.personPresences.map((pp) => (
              <div
                key={pp.personId}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/50 px-3.5 py-2.5 dark:border-[#2C3038] dark:bg-[#111214]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: pp.color }}
                  >
                    {pp.initials}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-bold">
                      <span>{pp.name}</span>
                      <span className="font-mono text-[11px] font-normal text-[#71717A] dark:text-[#A1A1AA]">
                        {pp.personEntityId ?? 'kein person.*'}
                      </span>
                    </div>
                    <div className="truncate text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      Plan:{' '}
                      {pp.plannedState === 'away'
                        ? `Abwesend (${pp.activeEventSummary ?? 'Schicht'})`
                        : pp.plannedState === 'home'
                          ? `Zu Hause (${pp.activeEventSummary ?? 'Home'})`
                          : 'Kein aktiver Termin (zu Hause)'}
                    </div>
                  </div>
                </div>

                {connection.mode === 'demo' && pp.personEntityId ? (
                  <button
                    type="button"
                    onClick={() => toggleDemoPersonState(pp.personEntityId!)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold transition ${
                      pp.isRealHome
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-[#E5E4DF] bg-white text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {pp.isRealHome ? 'Real: home' : 'Real: not_home'}
                  </button>
                ) : (
                  <span
                    className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-xs font-semibold ${
                      pp.isRealHome
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {pp.realState}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Interactive What-If Timeline Simulator */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-base font-bold">
              Prognose-Simulator („Was wäre um Uhrzeit X?“)
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${simMeta.badgeClass}`}
          >
            <SimIcon className="h-3.5 w-3.5" />
            {simMeta.label}
          </span>
        </div>

        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
              Simulierter Zeitpunkt:{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                {formatLocalTimestamp(simulatedSnapshot.evaluatedAtIso, config.timeZone)}
              </strong>{' '}
              ({simOffsetMin === 0 ? 'Jetzt' : `+${formatDurationMinutes(simOffsetMin)}`})
            </span>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSimOffsetMin(0)}
                className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
              >
                Jetzt
              </button>
              {stage2Snapshot.minutesUntilDeparture !== null && (
                <button
                  type="button"
                  onClick={jumpToNextDeparture}
                  className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
                >
                  Nächste Abfahrt
                </button>
              )}
              {stage2Snapshot.nextReturnIso !== null && (
                <button
                  type="button"
                  onClick={jumpBeforeReturn}
                  className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
                >
                  Vorheiz-Fenster
                </button>
              )}
              <button
                type="button"
                onClick={() => setSimOffsetMin(1440)}
                className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
              >
                +24 Std.
              </button>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={2880}
            step={15}
            value={simOffsetMin}
            onChange={(e) => setSimOffsetMin(Number(e.target.value))}
            aria-label="Simulations-Zeitversatz in Minuten"
            className="w-full accent-[#2563EB]"
          />

          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
            Ergebnis: <strong>{simulatedSnapshot.heatingReason}</strong>
          </p>

          {/* Upcoming empty windows list */}
          <div className="pt-1">
            <div className="mb-1.5 text-[11px] font-bold tracking-wide text-[#71717A] uppercase dark:text-[#A1A1AA]">
              Erkannte Leerphasen im Horizont ({heating.forecastHorizonHours} Std.)
            </div>
            {simulatedSnapshot.upcomingWindows.length === 0 ? (
              <p className="rounded-xl bg-[#F7F7F5] px-3 py-2 text-xs text-[#71717A] dark:bg-[#111214] dark:text-[#A1A1AA]">
                Keine zusammenhängenden Leerphasen innerhalb der nächsten{' '}
                {heating.forecastHorizonHours} Stunden.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {simulatedSnapshot.upcomingWindows.slice(0, 6).map((w, idx) => (
                  <div
                    key={`${w.startMs}-${idx}`}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      w.isActiveNow
                        ? 'border-sky-300 bg-sky-50/70 dark:border-sky-800 dark:bg-sky-950/30'
                        : 'border-[#E5E4DF] bg-[#F7F7F5]/60 dark:border-[#2C3038] dark:bg-[#111214]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono font-semibold tabular-nums">
                      <span>{formatDurationMinutes(w.durationMin)}</span>
                      {w.isVacation && (
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                          Urlaub
                        </span>
                      )}
                      {w.isActiveNow && !w.isVacation && (
                        <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] text-white">
                          Aktiv
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                      {formatLocalTimestamp(w.startIso, config.timeZone)} →{' '}
                      {formatLocalTimestamp(w.endIso, config.timeZone)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Thresholds (Sensor-only focus per A3) */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#2563EB]" />
          <h2 className="text-base font-bold">Schwellenwerte für Komfort-Sensoren</h2>
        </div>
        <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
          Steuern die Auswertung von <code className="font-mono">sensor.schichtplan_heating_comfort_status</code> (im HA-Panel automatisch mit den <code className="font-mono">number.schichtplan_*</code>-Entitäten synchronisiert).
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label
              htmlFor="threshold-min-setback"
              className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              Min. Absenkdauer (Min.)
            </label>
            <input
              id="threshold-min-setback"
              type="number"
              min={15}
              max={480}
              step={5}
              value={heating.minSetbackDurationMin}
              onChange={(e) =>
                updateHeatingConfig({
                  minSetbackDurationMin: Math.max(15, Number(e.target.value) || 90),
                })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>

          <div>
            <label
              htmlFor="threshold-preheat-lead"
              className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              Vorheizzeit (Min.)
            </label>
            <input
              id="threshold-preheat-lead"
              type="number"
              min={0}
              max={240}
              step={5}
              value={heating.preheatLeadMin}
              onChange={(e) =>
                updateHeatingConfig({
                  preheatLeadMin: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>

          <div>
            <label
              htmlFor="threshold-vacation-hours"
              className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              Urlaub-Schwelle (Std.)
            </label>
            <input
              id="threshold-vacation-hours"
              type="number"
              min={4}
              max={168}
              value={heating.vacationThresholdHours}
              onChange={(e) =>
                updateHeatingConfig({
                  vacationThresholdHours: Math.max(4, Number(e.target.value) || 24),
                })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>

          <div>
            <label
              htmlFor="threshold-horizon-hours"
              className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              Horizont (Std.)
            </label>
            <input
              id="threshold-horizon-hours"
              type="number"
              min={12}
              max={168}
              step={12}
              value={heating.forecastHorizonHours}
              onChange={(e) =>
                updateHeatingConfig({
                  forecastHorizonHours: Math.max(12, Number(e.target.value) || 72),
                })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>
        </div>
      </section>

      {/* 4. Home Assistant Integration Entities & Automation Example */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F766E]" />
            <h2 className="text-base font-bold">
              Home Assistant Integration — Native Sensoren &amp; Automation
            </h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              haLiveSensors?.installedInHA
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[#F7F7F5] text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]'
            }`}
          >
            {haLiveSensors?.installedInHA ? 'Integration aktiv' : 'Über HACS installierbar'}
          </span>
        </div>

        <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
          Die Integration stellt alle Präsenz- und Komfort-Sensoren nativ in Home Assistant bereit — deine Heizungs- oder Licht-Automationen legst du frei mit deinen eigenen Thermostaten an.
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
          {NATIVE_INTEGRATION_ENTITIES.map((ent) => (
            <div
              key={ent.entityId}
              className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 px-3 py-2.5 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
            >
              <div className="truncate font-mono text-[11px] font-bold text-[#18181B] dark:text-[#F4F4F5]">
                {ent.entityId}
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#52525B] dark:text-[#A1A1AA]">
                {ent.description}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 border-t border-[#E5E4DF] pt-4 dark:border-[#2C3038]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold tracking-wide text-[#52525B] uppercase dark:text-[#A1A1AA]">
                Beispiel-Automation für deine configuration / UI
              </h3>
              <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                Vorlage zur freien Anpassung auf deine eigenen Thermostate und Zieltemperaturen:
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyAutomation()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-1.5 text-xs font-semibold hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
            >
              {copiedAutomation ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedAutomation ? 'Kopiert!' : 'Automation kopieren'}</span>
            </button>
          </div>
          <pre className="mt-2.5 max-h-[300px] overflow-auto rounded-xl bg-[#18181B] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100">
            {EXAMPLE_AUTOMATION_YAML}
          </pre>
        </div>

        {/* Optional Collapsible Fallback: Standalone YAML Package */}
        <div className="mt-4 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 dark:border-[#2C3038] dark:bg-[#111214]">
          <button
            type="button"
            onClick={() => setShowLegacyYaml((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold"
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>Ohne Custom Integration: Manuelles YAML-Package anzeigen (Alternative)</span>
            </span>
            {showLegacyYaml ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showLegacyYaml && (
            <div className="space-y-3 border-t border-[#E5E4DF] px-3.5 py-3 dark:border-[#2C3038]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#52525B] dark:text-[#A1A1AA]">
                  Nur nötig, falls du die Custom Integration nicht über HACS installierst.
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyYaml()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B]"
                  >
                    {copiedYaml ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedYaml ? 'Kopiert!' : 'YAML kopieren'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadHAPackageYaml(config)
                      addToast('success', 'schichtplan_presence.yaml heruntergeladen.')
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181B] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#F4F4F5] dark:text-[#111214]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>schichtplan_presence.yaml laden</span>
                  </button>
                </div>
              </div>
              <pre className="max-h-[360px] overflow-auto rounded-xl bg-[#18181B] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100">
                {generatedYaml}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
