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
  Leaf,
  Plane,
  Plus,
  Radio,
  Sliders,
  Sparkles,
  Thermometer,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { DEFAULT_HEATING_CONFIG } from '../data/defaults'
import type { HeatingComfortState } from '../types'
import { generateHAPackageYaml, downloadHAPackageYaml } from '../utils/haPackageGenerator'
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

export function HeatingView() {
  const {
    config,
    connection,
    eventsByCalendar,
    realPersonStates,
    discoveredClimates,
    haLiveSensors,
    stage2Snapshot,
    updateHeatingConfig,
    toggleDemoPersonState,
    addToast,
  } = useApp()

  const heating = config.heating ?? DEFAULT_HEATING_CONFIG
  const [simOffsetMin, setSimOffsetMin] = useState(0)
  const [customClimateInput, setCustomClimateInput] = useState('')
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [copiedYaml, setCopiedYaml] = useState(false)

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

  const targetTempForStatus = (status: HeatingComfortState): number => {
    if (status === 'Komfort' || status === 'Wiederaufheizen') {
      return heating.comfortTempC
    }
    if (status === 'Urlaub_abwesend') {
      return heating.vacationTempC
    }
    return heating.setbackTempC
  }

  const generatedYaml = useMemo(() => generateHAPackageYaml(config), [config])

  const handleCopyYaml = async () => {
    try {
      await navigator.clipboard.writeText(generatedYaml)
      setCopiedYaml(true)
      addToast('success', 'YAML-Package in Zwischenablage kopiert.')
      setTimeout(() => setCopiedYaml(false), 2000)
    } catch {
      addToast('error', 'Kopieren in Zwischenablage fehlgeschlagen.')
    }
  }

  const toggleClimateEntity = (entityId: string) => {
    const exists = heating.climateEntities.includes(entityId)
    const next = exists
      ? heating.climateEntities.filter((id) => id !== entityId)
      : [...heating.climateEntities, entityId]
    updateHeatingConfig({ climateEntities: next })
  }

  const addCustomClimate = () => {
    const trimmed = customClimateInput.trim().toLowerCase()
    if (!trimmed.startsWith('climate.') || trimmed.length <= 8) {
      addToast('error', 'Bitte eine gültige climate.* Entitäts-ID eingeben.')
      return
    }
    if (!heating.climateEntities.includes(trimmed)) {
      updateHeatingConfig({
        climateEntities: [...heating.climateEntities, trimmed],
      })
    }
    setCustomClimateInput('')
  }

  const allClimateChoices = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of discoveredClimates) map.set(c.entityId, c.friendlyName)
    for (const id of heating.climateEntities) {
      if (!map.has(id)) map.set(id, id)
    }
    return Array.from(map.entries()).map(([entityId, friendlyName]) => ({
      entityId,
      friendlyName,
    }))
  }, [discoveredClimates, heating.climateEntities])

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
                Etappe 2: Präsenz- &amp; Heizungsstatus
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
              <span className="font-mono text-xs opacity-80 tabular-nums">
                ({targetTempForStatus(stage2Snapshot.heatingStatus).toFixed(1)} °C)
              </span>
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
            <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              Automation: {haLiveSensors.automationEnabled === 'on' ? 'aktiv' : 'aus'}
            </span>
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
              Prognose-Simulator („Was wäre um Uhrzeit X?“ )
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

      {/* 3. Thresholds & Climate Targets */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#2563EB]" />
          <h2 className="text-base font-bold">Schwellwerte &amp; Heizungs-Parameter</h2>
        </div>
        <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
          Änderungen aktualisieren die Live-Auswertung sowie die generierte{' '}
          <code className="font-mono">schichtplan_presence.yaml</code> sofort.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              Min. Absenkdauer (Min.)
            </label>
            <input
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              Vorheizzeit (Min.)
            </label>
            <input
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              Urlaub-Schwelle (Std.)
            </label>
            <input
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              Horizont (Std.)
            </label>
            <input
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

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              HA-Intervall (Min.)
            </label>
            <input
              type="number"
              min={1}
              max={59}
              value={heating.refreshIntervalMin}
              onChange={(e) =>
                updateHeatingConfig({
                  refreshIntervalMin: Math.min(59, Math.max(1, Number(e.target.value) || 5)),
                })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>
        </div>

        {/* Target Temperatures & Climate Entities */}
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#E5E4DF] pt-4 lg:grid-cols-2 dark:border-[#2C3038]">
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold">
              <Thermometer className="h-3.5 w-3.5 text-rose-500" />
              <span>Zieltemperaturen für Beispiel-Automation (°C)</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Komfort
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={10}
                  max={28}
                  value={heating.comfortTempC}
                  onChange={(e) =>
                    updateHeatingConfig({ comfortTempC: Number(e.target.value) || 21 })
                  }
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Absenkung
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={10}
                  max={26}
                  value={heating.setbackTempC}
                  onChange={(e) =>
                    updateHeatingConfig({ setbackTempC: Number(e.target.value) || 18 })
                  }
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Urlaub
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={8}
                  max={24}
                  value={heating.vacationTempC}
                  onChange={(e) =>
                    updateHeatingConfig({ vacationTempC: Number(e.target.value) || 15.5 })
                  }
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-bold">
              Verknüpfte Thermostate (climate.*)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allClimateChoices.map((c) => {
                const selected = heating.climateEntities.includes(c.entityId)
                return (
                  <button
                    key={c.entityId}
                    type="button"
                    onClick={() => toggleClimateEntity(c.entityId)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      selected
                        ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-[#60A5FA]'
                        : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <span>{c.friendlyName}</span>
                    {selected && <X className="h-3 w-3" />}
                  </button>
                )
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={customClimateInput}
                onChange={(e) => setCustomClimateInput(e.target.value)}
                placeholder="climate.arbeitszimmer"
                className="flex-1 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-1.5 font-mono text-xs dark:border-[#2C3038] dark:bg-[#111214]"
              />
              <button
                type="button"
                onClick={addCustomClimate}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E5E4DF] px-3 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:hover:bg-[#22252B]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Hinzufügen</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. HA YAML Package Generator */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#0F766E]" />
              <h2 className="text-base font-bold">
                Home Assistant YAML-Package Generator
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Enthält Template-Sensoren für{' '}
              <code className="font-mono">sensor.schichtplan_heizung_komfort_status</code>,{' '}
              <code className="font-mono">binary_sensor.schichtplan_haus_geplant_leer</code>{' '}
              sowie die schaltbare Beispiel-Automation.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyYaml()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs font-semibold hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181B] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#F4F4F5] dark:text-[#111214]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>schichtplan_presence.yaml laden</span>
            </button>
          </div>
        </div>

        {/* Collapsible Installation Guide */}
        <div className="mt-3 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/70 dark:border-[#2C3038] dark:bg-[#111214]">
          <button
            type="button"
            onClick={() => setShowInstallGuide((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold"
          >
            <span>Installationsanleitung in Home Assistant (/config/packages/)</span>
            {showInstallGuide ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          {showInstallGuide && (
            <div className="space-y-2 border-t border-[#E5E4DF] px-3.5 py-3 text-xs text-[#52525B] dark:border-[#2C3038] dark:text-[#A1A1AA]">
              <p>
                1. Speichere die heruntergeladene Datei unter{' '}
                <code className="font-mono">/config/packages/schichtplan_presence.yaml</code>.
              </p>
              <p>
                2. Aktiviere Packages in deiner{' '}
                <code className="font-mono">/config/configuration.yaml</code>:
              </p>
              <pre className="overflow-x-auto rounded-lg bg-[#18181B] p-2.5 font-mono text-[11px] text-zinc-100">
                {`homeassistant:\n  packages: !include_dir_named packages`}
              </pre>
              <p>
                3. Prüfe unter <strong>Entwicklerwerkzeuge → YAML</strong> die Konfiguration und lade neu (oder starte HA neu). Die Heizungsautomation bleibt über{' '}
                <code className="font-mono">input_boolean.schichtplan_heizungsautomation_aktiv</code>{' '}
                zunächst sicher deaktiviert, bis du sie bewusst einschaltest.
              </p>
            </div>
          )}
        </div>

        {/* Live YAML Preview */}
        <pre className="mt-3 max-h-[400px] overflow-auto rounded-xl bg-[#18181B] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100">
          {generatedYaml}
        </pre>
      </section>
    </div>
  )
}
