import { useMemo, useState } from 'react'
import {
  Clock,
  Home,
  Layers,
  LogOut,
  Plane,
  Radio,
  RefreshCw,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { DEFAULT_HEATING_CONFIG } from '../data/defaults'
import { getLocaleTag, getPresenceStatusLabel, translate } from '../i18n'
import type { AppLanguage, PresenceStatus } from '../types'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { formatDurationMinutes } from '../utils/timezone'

function formatLocalTimestamp(iso: string | null, timeZone: string, lang: AppLanguage): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return '—'
  const locale = getLocaleTag(lang)
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt)
  } catch {
    return dt.toLocaleString(locale)
  }
}

function getStatusBadgeMeta(state: PresenceStatus, lang: AppLanguage): {
  label: string
  badgeClass: string
  borderClass: string
  icon: typeof Home
} {
  const label = getPresenceStatusLabel(state, lang)
  switch (state) {
    case 'Anwesend':
      return {
        label,
        badgeClass:
          'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
        borderClass: 'border-emerald-200 dark:border-emerald-900/60',
        icon: Home,
      }
    case 'Rueckkehr_bald':
      return {
        label,
        badgeClass:
          'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
        borderClass: 'border-amber-200 dark:border-amber-900/60',
        icon: Clock,
      }
    case 'Urlaub_abwesend':
      return {
        label,
        badgeClass:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
        borderClass: 'border-rose-200 dark:border-rose-900/60',
        icon: Plane,
      }
    case 'Abwesend':
    default:
      return {
        label,
        badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
        borderClass: 'border-sky-200 dark:border-sky-900/60',
        icon: LogOut,
      }
  }
}

function getNativeEntities(lang: AppLanguage): Array<{ entityId: string; description: string }> {
  return [
    {
      entityId: 'sensor.schichtplan_presence_status',
      description: translate(lang, 'presence.entity.presenceStatus'),
    },
    {
      entityId: 'binary_sensor.schichtplan_house_planned_empty',
      description: translate(lang, 'presence.entity.housePlannedEmpty'),
    },
    {
      entityId: 'binary_sensor.schichtplan_anyone_real_home',
      description: translate(lang, 'presence.entity.anyoneRealHome'),
    },
    {
      entityId: 'sensor.schichtplan_next_departure',
      description: translate(lang, 'presence.entity.nextDeparture'),
    },
    {
      entityId: 'sensor.schichtplan_next_return',
      description: translate(lang, 'presence.entity.nextReturn'),
    },
    {
      entityId: 'sensor.schichtplan_empty_phase_duration',
      description: translate(lang, 'presence.entity.emptyPhaseDuration'),
    },
    {
      entityId: 'number.schichtplan_min_absence_duration',
      description: translate(lang, 'presence.entity.minAbsenceDuration'),
    },
    {
      entityId: 'number.schichtplan_return_lead_time',
      description: translate(lang, 'presence.entity.returnLeadTime'),
    },
    {
      entityId: 'number.schichtplan_vacation_threshold',
      description: translate(lang, 'presence.entity.vacationThreshold'),
    },
  ]
}

export function PresenceView() {
  const {
    config,
    connection,
    isHAPanel,
    language,
    t,
    eventsByCalendar,
    realPersonStates,
    haLiveSensors,
    stage2Snapshot,
    toggleDemoPersonState,
    forceRefreshHASensors,
  } = useApp()

  const settings = config.heating ?? DEFAULT_HEATING_CONFIG
  const [simOffsetMin, setSimOffsetMin] = useState(0)
  const [refreshingSensors, setRefreshingSensors] = useState(false)

  const simulatedSnapshot = useMemo(() => {
    if (simOffsetMin === 0) return stage2Snapshot
    const baseMs = Date.parse(stage2Snapshot.evaluatedAtIso) || Date.now()
    return computeStage2Snapshot({
      nowMs: baseMs + simOffsetMin * 60_000,
      persons: config.persons,
      eventsByCalendar,
      realPersonStates,
      heating: settings,
      timeZone: config.timeZone,
      haLiveSensors,
      lang: language,
    })
  }, [
    config.persons,
    config.timeZone,
    eventsByCalendar,
    haLiveSensors,
    language,
    realPersonStates,
    settings,
    simOffsetMin,
    stage2Snapshot,
  ])

  const activeMeta = getStatusBadgeMeta(stage2Snapshot.presenceStatus, language)
  const ActiveIcon = activeMeta.icon
  const simMeta = getStatusBadgeMeta(simulatedSnapshot.presenceStatus, language)
  const SimIcon = simMeta.icon
  const nativeEntities = useMemo(() => getNativeEntities(language), [language])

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
    const leadMin = Math.max(15, Math.floor(settings.preheatLeadMin / 2))
    const targetMin = Math.max(0, Math.round((retMs - leadMin * 60_000 - baseMs) / 60_000))
    setSimOffsetMin(Math.min(2880, targetMin))
  }

  return (
    <div className="space-y-5">
      {/* 1. Live Presence Card */}
      <section
        className={`rounded-2xl border bg-[#FFFFFF] p-4 sm:p-5 dark:bg-[#191B1F] ${activeMeta.borderClass}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold">{t('presence.title')}</h1>
              {stage2Snapshot.realPresenceOverrideActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  <Radio className="h-3 w-3" />
                  {t('presence.overrideBadge')}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {stage2Snapshot.presenceReason}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="presence-live-status-badge"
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
              {t('presence.liveSensorLabel')}{' '}
              <code className="font-mono font-bold">
                {haLiveSensors.presenceStatus ?? '—'}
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
                <span>{t('presence.recalculate')}</span>
              </button>
            )}
          </div>
        )}

        {/* 4 KPI Tiles */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {t('presence.kpiPlannedEmpty')}
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.isPlannedEmptyNow
                ? t('presence.kpiPlannedEmptyYes')
                : t('presence.kpiPlannedEmptyNo')}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {t('presence.kpiRealPresence')}
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.isAnyoneRealHome
                ? t('presence.kpiRealHome')
                : t('presence.kpiRealAway')}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {stage2Snapshot.isPlannedEmptyNow
                ? t('presence.kpiNextReturn')
                : t('presence.kpiNextDeparture')}
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums sm:text-base">
              {stage2Snapshot.isPlannedEmptyNow
                ? formatLocalTimestamp(stage2Snapshot.nextReturnIso, config.timeZone, language)
                : formatLocalTimestamp(stage2Snapshot.nextDepartureIso, config.timeZone, language)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 dark:border-[#2C3038] dark:bg-[#111214]">
            <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {t('presence.kpiDuration')}
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">
              {stage2Snapshot.currentOrNextDurationMin > 0
                ? formatDurationMinutes(stage2Snapshot.currentOrNextDurationMin, language)
                : '—'}
            </div>
          </div>
        </div>

        {/* Per-Person Presence Comparison (Plan vs Real person.*) */}
        <div className="mt-4 border-t border-[#E5E4DF] pt-4 dark:border-[#2C3038]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wide text-[#52525B] uppercase dark:text-[#A1A1AA]">
              {t('presence.compareTitle')}
            </h2>
            {connection.mode === 'demo' && (
              <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {t('presence.demoClickHint')}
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
                        {pp.personEntityId ?? t('presence.noPersonEntity')}
                      </span>
                    </div>
                    <div className="truncate text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      {t('presence.planPrefix')}{' '}
                      {pp.plannedState === 'away'
                        ? t('presence.planAway', {
                            summary: pp.activeEventSummary ?? t('presence.defaultShiftSummary'),
                          })
                        : pp.plannedState === 'home'
                          ? t('presence.planHome', {
                              summary: pp.activeEventSummary ?? t('presence.defaultHomeSummary'),
                            })
                          : t('presence.planDefaultHome')}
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

      {/* 2. Interactive What-If Timeline Simulator (read-only) */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-base font-bold">
              {t('presence.simulatorTitle')}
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
              {t('presence.simulatedTime')}{' '}
              <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                {formatLocalTimestamp(simulatedSnapshot.evaluatedAtIso, config.timeZone, language)}
              </strong>{' '}
              ({simOffsetMin === 0 ? t('common.now') : `+${formatDurationMinutes(simOffsetMin, language)}`})
            </span>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSimOffsetMin(0)}
                className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
              >
                {t('common.now')}
              </button>
              {stage2Snapshot.minutesUntilDeparture !== null && (
                <button
                  type="button"
                  onClick={jumpToNextDeparture}
                  className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
                >
                  {t('presence.nextDeparture')}
                </button>
              )}
              {stage2Snapshot.nextReturnIso !== null && (
                <button
                  type="button"
                  onClick={jumpBeforeReturn}
                  className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
                >
                  {t('presence.beforeReturn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSimOffsetMin(1440)}
                className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
              >
                {t('presence.plus24h')}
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
            aria-label={t('presence.simSliderAria')}
            className="w-full accent-[#2563EB]"
          />

          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
            {t('presence.simResult')} <strong>{simulatedSnapshot.presenceReason}</strong>
          </p>

          {/* Upcoming empty windows list */}
          <div className="pt-1">
            <div className="mb-1.5 text-[11px] font-bold tracking-wide text-[#71717A] uppercase dark:text-[#A1A1AA]">
              {t('presence.windowsTitle', { hours: settings.forecastHorizonHours })}
            </div>
            {simulatedSnapshot.upcomingWindows.length === 0 ? (
              <p className="rounded-xl bg-[#F7F7F5] px-3 py-2 text-xs text-[#71717A] dark:bg-[#111214] dark:text-[#A1A1AA]">
                {t('presence.noWindows', { hours: settings.forecastHorizonHours })}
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
                      <span>{formatDurationMinutes(w.durationMin, language)}</span>
                      {w.isVacation && (
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                          {t('common.vacation')}
                        </span>
                      )}
                      {w.isActiveNow && !w.isVacation && (
                        <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] text-white">
                          {t('common.active')}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                      {formatLocalTimestamp(w.startIso, config.timeZone, language)} →{' '}
                      {formatLocalTimestamp(w.endIso, config.timeZone, language)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Home Assistant Native Entities Overview (read-only) */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F766E]" />
            <h2 className="text-base font-bold">
              {t('presence.entitiesTitle')}
            </h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              haLiveSensors?.installedInHA
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[#F7F7F5] text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]'
            }`}
          >
            {haLiveSensors?.installedInHA
              ? t('presence.integrationActive')
              : t('presence.installViaHacs')}
          </span>
        </div>

        <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
          {t('presence.entitiesDesc')}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
          {nativeEntities.map((ent) => (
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
      </section>
    </div>
  )
}
