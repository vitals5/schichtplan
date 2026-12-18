import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Clock, Home, LogOut, Plane, Sparkles } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { computeHouseholdEmptyWindows } from '../utils/presenceForecast'
import {
  addDays,
  formatDurationMinutes,
  formatGermanDayMonth,
  todayYmd,
} from '../utils/timezone'

export function PresenceForecastBar() {
  const { config, eventsByCalendar, stage2Snapshot, setActiveTab } = useApp()
  const [expanded, setExpanded] = useState(false)

  const today = useMemo(() => todayYmd(config.timeZone), [config.timeZone])

  const todayForecast = useMemo(
    () =>
      computeHouseholdEmptyWindows(
        today,
        config.persons,
        eventsByCalendar,
        config.timeZone,
      ),
    [config.persons, config.timeZone, eventsByCalendar, today],
  )

  const upcoming7Days = useMemo(() => {
    if (!expanded) return []
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i)
      return computeHouseholdEmptyWindows(
        d,
        config.persons,
        eventsByCalendar,
        config.timeZone,
      )
    })
  }, [config.persons, config.timeZone, eventsByCalendar, expanded, today])

  if (config.persons.length === 0) return null

  const statusTone =
    todayForecast.status === 'empty_full'
      ? 'border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200'
      : todayForecast.status === 'empty_partial'
        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
        : 'border-[#E5E4DF] bg-[#FFFFFF] text-[#52525B] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'

  const presencePillClass =
    stage2Snapshot.presenceStatus === 'Anwesend'
      ? 'bg-emerald-600/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
      : stage2Snapshot.presenceStatus === 'Rueckkehr_bald'
        ? 'bg-amber-600/15 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300'
        : stage2Snapshot.presenceStatus === 'Urlaub_abwesend'
          ? 'bg-rose-600/12 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
          : 'bg-sky-600/12 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'

  const presencePillLabel =
    stage2Snapshot.presenceStatus === 'Anwesend'
      ? 'Anwesend'
      : stage2Snapshot.presenceStatus === 'Rueckkehr_bald'
        ? 'Rückkehr bald'
        : stage2Snapshot.presenceStatus === 'Urlaub_abwesend'
          ? 'Urlaub abwesend'
          : 'Abwesend'

  const StatusIcon =
    stage2Snapshot.presenceStatus === 'Anwesend'
      ? Home
      : stage2Snapshot.presenceStatus === 'Rueckkehr_bald'
        ? Clock
        : stage2Snapshot.presenceStatus === 'Urlaub_abwesend'
          ? Plane
          : LogOut

  return (
    <div className={`rounded-xl border transition ${statusTone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#18181B]/5 dark:bg-white/10">
            <Home className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm">
              <span className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                Haushalts-Prognose (inkl. Fahrzeit):
              </span>
              <span className="font-mono text-xs tabular-nums sm:text-sm">
                {todayForecast.formattedLabel}
              </span>
              {todayForecast.totalEmptyMin > 0 && (
                <span className="rounded-md bg-[#18181B]/8 px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:bg-white/10">
                  {formatDurationMinutes(todayForecast.totalEmptyMin)}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('presence')}
            title={stage2Snapshot.presenceReason}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition hover:opacity-85 ${presencePillClass}`}
          >
            <StatusIcon className="h-3 w-3" />
            <span>{presencePillLabel}</span>
            {stage2Snapshot.realPresenceOverrideActive && (
              <span className="ml-0.5 rounded bg-emerald-600 px-1 text-[9px] text-white">
                Real
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium opacity-75"
          >
            <span className="hidden sm:inline">7-Tage-Vorschau</span>
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-black/8 px-3.5 py-3 dark:border-white/10">
          <div className="mb-2 flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" />
              Präsenz-Vorschau (Schnittmenge aller Abwesenheiten mit Puffer; reale person.*-Sensoren haben in HA Vorrang)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-7">
            {upcoming7Days.map((day, idx) => (
              <div
                key={day.dateStr}
                className="rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 dark:border-[#2C3038] dark:bg-[#191B1F]"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  <span>{idx === 0 ? 'Heute' : formatGermanDayMonth(day.dateStr)}</span>
                  {day.totalEmptyMin > 0 && (
                    <span className="font-mono text-[10px] text-[#0F766E] tabular-nums dark:text-teal-400">
                      {formatDurationMinutes(day.totalEmptyMin)}
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                  {day.windows.length === 0 ? (
                    <span className="font-sans text-[11px] opacity-75">Zu Hause</span>
                  ) : day.windows[0].isFullDay ? (
                    <span className="font-semibold text-sky-700 dark:text-sky-300">
                      Ganztägig leer
                    </span>
                  ) : (
                    day.windows.map((w, i) => (
                      <div key={i}>
                        {w.startTime}–{w.endTime}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
