import { useMemo } from 'react'
import { ArrowRight, Clock, Euro, HeartPulse, Palmtree } from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  formatMonthYear,
  formatWeekLabel,
  getIsoWeekNumber,
  parseYmd,
  todayYmd,
} from '../utils/timezone'
import {
  computeAnnualWorkSummary,
  computeMonthlyWageSummary,
  computePeriodWorkStats,
  formatCurrency,
  formatDays,
  formatHours,
  formatSignedHours,
  getIsoWeekRange,
  getMonthRange,
  getOvertimeHandlingLabel,
  resolvePersonWorkConfig,
} from '../utils/workStats'

export function WorkSummaryBar() {
  const {
    config,
    language,
    t,
    viewMode,
    scopeMode,
    selectedPersonId,
    currentDate,
    statsYear,
    eventsByCalendar,
    overlayEvents,
    yearEventsByCalendar,
    yearOverlayEvents,
    setActiveTab,
  } = useApp()

  const today = useMemo(() => todayYmd(config.timeZone), [config.timeZone])
  const nowMs = Date.now()

  const visiblePersons = useMemo(() => {
    if (config.persons.length === 0) return []
    if (scopeMode === 'single') {
      const sel = config.persons.find((p) => p.id === selectedPersonId)
      return sel ? [sel] : [config.persons[0]]
    }
    return config.persons
  }, [config.persons, scopeMode, selectedPersonId])

  const periodInfo = useMemo(() => {
    const { year, month } = parseYmd(currentDate)
    if (viewMode === 'week') {
      const range = getIsoWeekRange(currentDate)
      return {
        ...range,
        periodKind: 'week' as const,
        label: formatWeekLabel(getIsoWeekNumber(currentDate), language),
      }
    }
    const range = getMonthRange(year, month)
    return {
      ...range,
      periodKind: 'month' as const,
      label: formatMonthYear(year, month, language),
    }
  }, [currentDate, language, viewMode])

  const effectiveOverlays =
    yearOverlayEvents.length > 0 ? yearOverlayEvents : overlayEvents

  if (visiblePersons.length === 0) return null

  return (
    <div
      className={`grid gap-2.5 ${
        visiblePersons.length === 1 ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'
      }`}
    >
      {visiblePersons.map((person) => {
        const calId = person.calendarEntityId
        const yearEvs = yearEventsByCalendar[calId]
        const monthEvs = eventsByCalendar[calId] ?? []
        const effectiveEvents =
          Array.isArray(yearEvs) && (yearEvs.length > 0 || monthEvs.length === 0)
            ? yearEvs
            : monthEvs

        const wc = resolvePersonWorkConfig(person)
        const periodStats = computePeriodWorkStats({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          startDate: periodInfo.startDate,
          endDate: periodInfo.endDate,
          periodKind: periodInfo.periodKind,
        })

        const { year: curYear, month: curMonth } = parseYmd(currentDate)
        const monthRangeForWage = getMonthRange(curYear, curMonth)
        const monthStatsForWage =
          periodInfo.periodKind === 'month'
            ? periodStats
            : computePeriodWorkStats({
                person,
                events: effectiveEvents,
                profiles: config.profiles,
                overlayEvents: effectiveOverlays,
                overlayConfigs: config.overlays,
                timeZone: config.timeZone,
                nowMs,
                todayStr: today,
                startDate: monthRangeForWage.startDate,
                endDate: monthRangeForWage.endDate,
                periodKind: 'month',
              })
        const monthlyWage = computeMonthlyWageSummary(monthStatsForWage, wc)

        const annualSummary = computeAnnualWorkSummary({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          year: statsYear,
        })

        const denom = Math.max(1, periodStats.targetHours)
        const actualPct = Math.min(100, (periodStats.countedActualHours / denom) * 100)
        const plannedPct = Math.min(
          Math.max(0, 100 - actualPct),
          (periodStats.countedPlannedHours / denom) * 100,
        )

        const saldoPositive = periodStats.balanceHours >= 0
        const saldoNeutral = Math.abs(periodStats.balanceHours) < 0.05
        const saldoTone = saldoNeutral
          ? 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
          : saldoPositive
            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'

        const vacText =
          wc.vacationUnit === 'hours'
            ? formatHours(annualSummary.remainingVacationHours, language)
            : formatDays(annualSummary.remainingVacationDays, true, language)
        const vacNegative = annualSummary.remainingVacationDays < 0

        return (
          <div
            key={person.id}
            className="rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3.5 py-2.5 dark:border-[#2C3038] dark:bg-[#191B1F]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: person.color }}
                />
                <span className="text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                  {person.name}
                </span>
                <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  · {periodInfo.label}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${saldoTone}`}
                >
                  {t('summary.balanceBadge', {
                    value: formatSignedHours(periodStats.balanceHours, language),
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('stats')}
                  className="inline-flex items-center gap-0.5 rounded-md border border-[#E5E4DF] bg-[#F7F7F5] px-2 py-0.5 text-[11px] font-semibold text-[#52525B] hover:border-[#2563EB]/40 hover:text-[#2563EB] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#A1A1AA] dark:hover:text-[#60A5FA]"
                >
                  <span>{t('summary.balanceBtn')}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>
                  {t('summary.actual')}{' '}
                  <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                    {formatHours(periodStats.countedActualHours, language)}
                  </strong>
                </span>
              </span>
              <span>
                {t('summary.planned')}{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                  +{formatHours(periodStats.countedPlannedHours, language)}
                </strong>
              </span>
              <span>
                {t('summary.target')}{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                  {formatHours(periodStats.targetHours, language)}
                </strong>
              </span>
            </div>

            {/* Dual-layer progress bar (solid = Actual, translucent = Planned) */}
            <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[#F7F7F5] dark:bg-[#111214]">
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${actualPct}%`,
                  backgroundColor: person.color,
                }}
              />
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${plannedPct}%`,
                  backgroundColor: person.color,
                  opacity: 0.35,
                }}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                  vacNegative
                    ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <Palmtree className="h-3 w-3" />
                <span>{t('summary.vacationOpen', { value: vacText })}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/8 px-2 py-0.5 font-medium text-rose-700 dark:text-rose-300">
                <HeartPulse className="h-3 w-3" />
                <span>
                  {t('summary.sickCount', {
                    year: statsYear,
                    days: formatDays(annualSummary.sickWorkDays, true, language),
                  })}
                </span>
              </span>
              {monthlyWage.hourlyWage !== undefined && (
                <span
                  title={t('summary.wageTooltip', {
                    wage: formatCurrency(monthlyWage.hourlyWage, language),
                    hours: formatHours(monthlyWage.billableHours, language),
                    mode: getOvertimeHandlingLabel(monthlyWage.overtimeHandling, true, language),
                  })}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
                >
                  <Euro className="h-3 w-3" />
                  <span>
                    {t('summary.monthlyWage', {
                      amount: formatCurrency(monthlyWage.projectedWage, language),
                    })}
                  </span>
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
