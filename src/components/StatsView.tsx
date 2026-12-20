import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Euro,
  HeartPulse,
  Palmtree,
  SlidersHorizontal,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  addDays,
  formatDateShort,
  formatMonthYear,
  formatWeekLabel,
  formatYmd,
  getIsoWeekNumber,
  getMonthNamesShort,
  parseYmd,
  todayYmd,
} from '../utils/timezone'
import {
  computeAnnualWorkSummary,
  computeMonthlyWageSummary,
  computeMonthWeeklyBreakdown,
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

export function StatsView() {
  const {
    config,
    language,
    t,
    currentDate,
    setCurrentDate,
    statsYear,
    setStatsYear,
    eventsByCalendar,
    overlayEvents,
    yearEventsByCalendar,
    yearOverlayEvents,
    yearStatsLoading,
    setActiveTab,
  } = useApp()

  const monthNamesShort = getMonthNamesShort(language)
  const formatShortRangeDate = (ymd: string) =>
    language === 'en'
      ? `${ymd.slice(8)} ${monthNamesShort[Math.max(0, Number(ymd.slice(5, 7)) - 1)] ?? ''}`
      : `${ymd.slice(8)}.${ymd.slice(5, 7)}.`

  const [personFilter, setPersonFilter] = useState<'all' | string>('all')

  const today = useMemo(() => todayYmd(config.timeZone), [config.timeZone])
  const nowMs = Date.now()

  const { year: curYear, month: curMonth } = useMemo(
    () => parseYmd(currentDate),
    [currentDate],
  )

  const weekRange = useMemo(() => getIsoWeekRange(currentDate), [currentDate])
  const monthRange = useMemo(
    () => getMonthRange(curYear, curMonth),
    [curYear, curMonth],
  )
  const weekNumber = useMemo(() => getIsoWeekNumber(currentDate), [currentDate])

  const effectiveOverlays =
    yearOverlayEvents.length > 0 ? yearOverlayEvents : overlayEvents

  const displayedPersons = useMemo(() => {
    if (personFilter === 'all') return config.persons
    const found = config.persons.find((p) => p.id === personFilter)
    return found ? [found] : config.persons
  }, [config.persons, personFilter])

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(curYear, curMonth - 1 + delta, 1))
    const nextDate = formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1)
    setCurrentDate(nextDate)
  }

  const stepWeek = (delta: number) => {
    setCurrentDate(addDays(currentDate, delta * 7))
  }

  const handleSelectYear = (nextYear: number) => {
    setStatsYear(nextYear)
    if (curYear !== nextYear) {
      setCurrentDate(formatYmd(nextYear, curMonth, 1))
    }
  }

  if (config.persons.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-6 text-center dark:border-[#2C3038] dark:bg-[#191B1F]">
        <p className="text-sm font-semibold">{t('stats.emptyPersons')}</p>
        <button
          type="button"
          onClick={() => setActiveTab('household')}
          className="mt-3 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
        >
          {t('stats.addPersonCta')}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold">{t('stats.title')}</h1>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {t('stats.subtitle', { year: statsYear })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {yearStatsLoading && (
              <span className="rounded-lg bg-[#F7F7F5] px-2.5 py-1 text-[11px] font-medium text-[#71717A] dark:bg-[#111214] dark:text-[#A1A1AA]">
                {t('stats.loadingYear')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('household')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold text-[#18181B] hover:border-[#2563EB]/40 dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>{t('stats.configureCta')}</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E5E4DF] pt-3 dark:border-[#2C3038]">
          {/* Person filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPersonFilter('all')}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                personFilter === 'all'
                  ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                  : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
              }`}
            >
              {t('stats.allCount', { count: config.persons.length })}
            </button>
            {config.persons.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => setPersonFilter(person.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  personFilter === person.id
                    ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                    : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: person.color }}
                />
                <span>{person.name}</span>
              </button>
            ))}
          </div>

          {/* Period switchers: Week, Month, Year */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-1.5 py-1 dark:border-[#2C3038] dark:bg-[#111214]">
              <button
                type="button"
                onClick={() => stepWeek(-1)}
                aria-label={t('stats.prevWeekAria')}
                className="rounded-lg p-1 hover:bg-[#FFFFFF] dark:hover:bg-[#22252B]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[58px] text-center font-mono text-xs font-semibold tabular-nums">
                {formatWeekLabel(weekNumber, language)}
              </span>
              <button
                type="button"
                onClick={() => stepWeek(1)}
                aria-label={t('stats.nextWeekAria')}
                className="rounded-lg p-1 hover:bg-[#FFFFFF] dark:hover:bg-[#22252B]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-1.5 py-1 dark:border-[#2C3038] dark:bg-[#111214]">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label={t('stats.prevMonthAria')}
                className="rounded-lg p-1 hover:bg-[#FFFFFF] dark:hover:bg-[#22252B]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[116px] text-center text-xs font-semibold">
                {formatMonthYear(curYear, curMonth, language)}
              </span>
              <button
                type="button"
                onClick={() => stepMonth(1)}
                aria-label={t('stats.nextMonthAria')}
                className="rounded-lg p-1 hover:bg-[#FFFFFF] dark:hover:bg-[#22252B]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              {[statsYear - 1, statsYear, statsYear + 1].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => handleSelectYear(yr)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                    statsYear === yr
                      ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Person Sections */}
      {displayedPersons.map((person) => {
        const calId = person.calendarEntityId
        const yearEvs = yearEventsByCalendar[calId]
        const monthEvs = eventsByCalendar[calId] ?? []
        const effectiveEvents =
          Array.isArray(yearEvs) && (yearEvs.length > 0 || monthEvs.length === 0)
            ? yearEvs
            : monthEvs

        const wc = resolvePersonWorkConfig(person)

        const weekStats = computePeriodWorkStats({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          holidayRegion: config.holidayRegion,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          startDate: weekRange.startDate,
          endDate: weekRange.endDate,
          periodKind: 'week',
        })

        const monthStats = computePeriodWorkStats({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          holidayRegion: config.holidayRegion,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          startDate: monthRange.startDate,
          endDate: monthRange.endDate,
          periodKind: 'month',
        })

        const weeklyRows = computeMonthWeeklyBreakdown({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          holidayRegion: config.holidayRegion,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          year: curYear,
          month: curMonth,
        })

        const annual = computeAnnualWorkSummary({
          person,
          events: effectiveEvents,
          profiles: config.profiles,
          overlayEvents: effectiveOverlays,
          overlayConfigs: config.overlays,
          holidayRegion: config.holidayRegion,
          timeZone: config.timeZone,
          nowMs,
          todayStr: today,
          year: statsYear,
        })

        const monthlyWage = computeMonthlyWageSummary(monthStats, wc)

        const ent = annual.entitlement
        const vacDenom = Math.max(0.1, ent.totalDays)
        const vacTakenPct = Math.min(100, (annual.takenVacationDays / vacDenom) * 100)
        const vacPlannedPct = Math.min(
          Math.max(0, 100 - vacTakenPct),
          (annual.plannedVacationDays / vacDenom) * 100,
        )
        const vacRemPct = Math.max(0, 100 - vacTakenPct - vacPlannedPct)

        const currentMonthSick =
          annual.sickByMonth.find((m) => m.month === curMonth)?.workDays ?? 0
        const maxMonthSickCal = Math.max(
          1,
          ...annual.sickByMonth.map((m) => m.calendarDays),
        )

        const sollRuleBadge =
          wc.targetMode === 'monthly_fixed'
            ? t('stats.fixedMonthlyBadge', {
                hours: formatHours(wc.targetHoursPerMonth ?? 160, language),
              })
            : t('stats.weeklyRuleBadge', {
                hours: formatHours(wc.targetHoursPerWeek, language),
                days: wc.targetDaysPerWeek,
                daily: formatHours(ent.dailyTargetHours, language),
              })

        const formatVacKpi = (days: number, hours: number) =>
          wc.vacationUnit === 'hours'
            ? { main: formatHours(hours, language), sub: formatDays(days, false, language) }
            : { main: formatDays(days, false, language), sub: formatHours(hours, language) }

        const kpiTotal = formatVacKpi(ent.totalDays, ent.totalHours)
        const kpiTaken = formatVacKpi(
          annual.takenVacationDays,
          annual.takenVacationHours,
        )
        const kpiPlanned = formatVacKpi(
          annual.plannedVacationDays,
          annual.plannedVacationHours,
        )
        const kpiRemaining = formatVacKpi(
          annual.remainingVacationDays,
          annual.remainingVacationHours,
        )

        return (
          <section key={person.id} className="space-y-3">
            {/* Person Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] px-4 py-3 dark:border-[#2C3038] dark:bg-[#191B1F]">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                  style={{ backgroundColor: person.color }}
                >
                  {person.initials}
                </span>
                <div>
                  <h2 className="text-base font-bold">{person.name}</h2>
                  <div className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {sollRuleBadge}
                  </div>
                </div>
              </div>
              <span className="rounded-lg bg-[#F7F7F5] px-2.5 py-1 font-mono text-xs font-semibold tabular-nums dark:bg-[#111214]">
                {t('stats.annualBalanceBadge', {
                  year: statsYear,
                  balance: formatSignedHours(annual.annualBalanceHours, language),
                })}
              </span>
            </div>

            {/* Card 1: Work Hours (Week & Month) */}
            <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
              <div className="mb-3 flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <h3 className="text-sm font-bold">{t('stats.workHoursTitle')}</h3>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[
                  {
                    title: t('stats.weekTitle', { week: formatWeekLabel(weekNumber, language) }),
                    subtitle: `${formatDateShort(weekRange.startDate, language)} – ${formatDateShort(weekRange.endDate, language)}`,
                    stats: weekStats,
                  },
                  {
                    title: t('stats.monthTitle', { month: formatMonthYear(curYear, curMonth, language) }),
                    subtitle: `${formatDateShort(monthRange.startDate, language)} – ${formatDateShort(monthRange.endDate, language)}`,
                    stats: monthStats,
                  },
                ].map((box) => {
                  const s = box.stats
                  const denom = Math.max(1, s.targetHours)
                  const aPct = Math.min(100, (s.countedActualHours / denom) * 100)
                  const pPct = Math.min(
                    Math.max(0, 100 - aPct),
                    (s.countedPlannedHours / denom) * 100,
                  )
                  const saldoPos = s.balanceHours >= 0
                  const saldoZero = Math.abs(s.balanceHours) < 0.05
                  return (
                    <div
                      key={box.title}
                      className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/60 p-3.5 dark:border-[#2C3038] dark:bg-[#111214]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold">{box.title}</div>
                          <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                            {box.subtitle}
                          </div>
                        </div>
                        <span
                          className={`rounded-lg px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                            saldoZero
                              ? 'bg-zinc-200/70 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                              : saldoPos
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {t('stats.balanceLabel', {
                            value: formatSignedHours(s.balanceHours, language),
                          })}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-[#FFFFFF] p-2 dark:bg-[#191B1F]">
                          <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            {t('stats.actual')}
                          </div>
                          <div className="font-mono text-sm font-bold tabular-nums">
                            {formatHours(s.countedActualHours, language)}
                          </div>
                          <div className="font-mono text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                            {formatDays(s.actualWorkDays, true, language)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#FFFFFF] p-2 dark:bg-[#191B1F]">
                          <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            {t('stats.planned')}
                          </div>
                          <div className="font-mono text-sm font-bold tabular-nums">
                            +{formatHours(s.countedPlannedHours, language)}
                          </div>
                          <div className="font-mono text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                            {formatDays(s.plannedWorkDays, true, language)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#FFFFFF] p-2 dark:bg-[#191B1F]">
                          <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            {t('stats.target')}
                          </div>
                          <div className="font-mono text-sm font-bold tabular-nums">
                            {formatHours(s.targetHours, language)}
                          </div>
                          <div className="font-mono text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                            {formatDays(s.targetDays, true, language)}
                          </div>
                        </div>
                      </div>

                      {/* Dual-layer Progress Bar */}
                      <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[#E5E4DF]/70 dark:bg-[#22252B]">
                        <div
                          className="h-full transition-all"
                          style={{ width: `${aPct}%`, backgroundColor: person.color }}
                        />
                        <div
                          className="h-full transition-all"
                          style={{
                            width: `${pPct}%`,
                            backgroundColor: person.color,
                            opacity: 0.35,
                          }}
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                        <span>
                          {t('stats.totalLabel', {
                            value: formatHours(s.countedTotalHours, language),
                          })}
                        </span>
                        {s.creditedAbsenceHours > 0 && (
                          <span>
                            {t('stats.creditedAbsence', {
                              value: formatHours(s.creditedAbsenceHours, language),
                            })}
                          </span>
                        )}
                        {s.compTimeHours > 0 && (
                          <span>
                            {t('stats.compTimeUsed', {
                              value: formatHours(s.compTimeHours, language),
                            })}
                          </span>
                        )}
                        {s.holidayDays > 0 && (
                          <span>
                            {t('stats.holidaysDeducted', {
                              days: formatDays(s.holidayDays, false, language),
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Monthly wage forecast (when hourlyWage > 0) or overtime handling notice */}
              {monthlyWage.hourlyWage !== undefined ? (
                <div className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Euro className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                        {t('stats.projectedMonthWage', {
                          month: formatMonthYear(curYear, curMonth, language),
                        })}
                      </span>
                      <span className="rounded-md bg-[#FFFFFF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#52525B] tabular-nums dark:bg-[#191B1F] dark:text-[#A1A1AA]">
                        {formatCurrency(monthlyWage.hourlyWage, language)}/h
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                      {t('stats.overtimeBadge', {
                        mode: getOvertimeHandlingLabel(monthlyWage.overtimeHandling, true, language),
                      })}
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="rounded-lg bg-[#FFFFFF] p-2.5 dark:bg-[#191B1F]">
                      <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        {t('stats.projectedMonth')}
                      </div>
                      <div className="font-mono text-base font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                        {formatCurrency(monthlyWage.projectedWage, language)}
                      </div>
                      <div className="font-mono text-[10px] text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                        {t('stats.paidHours', {
                          hours: formatHours(monthlyWage.billableHours, language),
                        })}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#FFFFFF] p-2.5 dark:bg-[#191B1F]">
                      <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        {t('stats.earnedSoFar')}
                      </div>
                      <div className="font-mono text-base font-bold tabular-nums">
                        {formatCurrency(monthlyWage.actualEarnedWage, language)}
                      </div>
                      <div className="font-mono text-[10px] text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                        {t('stats.actualHoursShort', {
                          hours: formatHours(monthlyWage.actualBillableHours, language),
                        })}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#FFFFFF] p-2.5 dark:bg-[#191B1F]">
                      <div className="text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        {t('stats.overtimeCardTitle', {
                          hours: formatHours(monthlyWage.monthlyOvertimeHours, language),
                        })}
                      </div>
                      <div className="font-mono text-base font-bold tabular-nums">
                        {monthlyWage.overtimeHandling === 'payout'
                          ? `+${formatCurrency(monthlyWage.overtimePayoutWage, language)}`
                          : monthlyWage.overtimeHandling === 'time_account'
                            ? formatSignedHours(monthlyWage.timeAccountOvertimeHours, language)
                            : formatCurrency(0, language)}
                      </div>
                      <div className="font-mono text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                        {monthlyWage.overtimeHandling === 'payout'
                          ? t('stats.overtimePayoutSub')
                          : monthlyWage.overtimeHandling === 'time_account'
                            ? t('stats.overtimeAccountSub')
                            : t('stats.overtimeUnpaidSub')}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                    <span>
                      {t('stats.wageBase', {
                        hours: formatHours(monthlyWage.paidRegularHours, language),
                        amount: formatCurrency(monthlyWage.baseWage, language),
                      })}
                    </span>
                    {monthlyWage.paidCompTimeHours > 0 && (
                      <span>
                        {t('stats.wageCompTime', {
                          hours: formatHours(monthlyWage.paidCompTimeHours, language),
                        })}
                      </span>
                    )}
                    {monthlyWage.overtimeHandling === 'payout' &&
                      monthlyWage.paidOvertimeHours > 0 && (
                        <span>
                          {t('stats.wageOvertimePayout', {
                            hours: formatHours(monthlyWage.paidOvertimeHours, language),
                            amount: formatCurrency(monthlyWage.overtimePayoutWage, language),
                          })}
                        </span>
                      )}
                  </div>
                </div>
              ) : (
                monthlyWage.overtimeHandling !== 'time_account' && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/60 px-3 py-2 text-xs text-[#52525B] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#A1A1AA]">
                    <span>
                      {t('stats.overtimeRuleLabel', {
                        mode: getOvertimeHandlingLabel(monthlyWage.overtimeHandling, false, language),
                      })}
                    </span>
                    {monthlyWage.monthlyOvertimeHours > 0 && (
                      <span className="font-mono text-[11px] font-semibold tabular-nums">
                        {monthlyWage.overtimeHandling === 'payout'
                          ? t('stats.overtimeRulePayout', {
                              hours: formatHours(monthlyWage.monthlyOvertimeHours, language),
                            })
                          : t('stats.overtimeRuleUnpaid', {
                              hours: formatHours(monthlyWage.monthlyOvertimeHours, language),
                            })}
                      </span>
                    )}
                  </div>
                )
              )}

              {/* Weekly breakdown inside month */}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E4DF] text-[11px] text-[#71717A] dark:border-[#2C3038] dark:text-[#A1A1AA]">
                      <th className="py-1.5 pr-2 font-semibold">{t('stats.tableWeek')}</th>
                      <th className="py-1.5 pr-2 font-semibold">{t('stats.tablePeriod')}</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">{t('stats.actual')}</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">{t('stats.planned')}</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">{t('stats.target')}</th>
                      <th className="py-1.5 text-right font-semibold">{t('stats.tableBalance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeklyRows.map((row) => (
                      <tr
                        key={`${row.weekNumber}-${row.startDate}`}
                        className="border-b border-[#E5E4DF]/60 last:border-b-0 dark:border-[#2C3038]/60"
                      >
                        <td className="py-1.5 pr-2 font-mono font-semibold">
                          {formatWeekLabel(row.weekNumber, language)}
                        </td>
                        <td className="py-1.5 pr-2 text-[#52525B] dark:text-[#A1A1AA]">
                          {formatShortRangeDate(row.startDate)} – {formatShortRangeDate(row.endDate)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                          {formatHours(row.stats.countedActualHours, language)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                          +{formatHours(row.stats.countedPlannedHours, language)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                          {formatHours(row.stats.targetHours, language)}
                        </td>
                        <td
                          className={`py-1.5 text-right font-mono font-semibold tabular-nums ${
                            row.stats.balanceHours >= 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {formatSignedHours(row.stats.balanceHours, language)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Card 2 & 3: Vacation Account + Sick Days */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Card 2: Vacation Account */}
              <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Palmtree className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-sm font-bold">
                      {t('stats.vacationAccountTitle', { year: statsYear })}
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {t('stats.vacationBase', { days: formatDays(ent.baseDays, true, language) })}
                    {ent.carryOverDays > 0
                      ? t('stats.vacationCarryOver', {
                          days: formatDays(ent.carryOverDays, true, language),
                        })
                      : ''}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    {
                      label: t('stats.kpiEntitlement'),
                      data: kpiTotal,
                      tone: 'bg-[#F7F7F5] text-[#18181B] dark:bg-[#111214] dark:text-[#F4F4F5]',
                    },
                    {
                      label: t('stats.kpiTaken'),
                      data: kpiTaken,
                      tone: 'bg-rose-500/8 text-rose-800 dark:text-rose-200',
                    },
                    {
                      label: t('stats.kpiPlanned'),
                      data: kpiPlanned,
                      tone: 'bg-sky-500/10 text-sky-800 dark:text-sky-200',
                    },
                    {
                      label: t('stats.kpiRemaining'),
                      data: kpiRemaining,
                      tone:
                        annual.remainingVacationDays < 0
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
                    },
                  ].map((kpi) => (
                    <div key={kpi.label} className={`rounded-xl p-2.5 ${kpi.tone}`}>
                      <div className="text-[10px] font-semibold opacity-80">{kpi.label}</div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                        {kpi.data.main}
                      </div>
                      <div className="font-mono text-[10px] opacity-75 tabular-nums">
                        {kpi.data.sub}
                      </div>
                    </div>
                  ))}
                </div>

                {/* 3-segment stacked bar */}
                <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[#F7F7F5] dark:bg-[#111214]">
                  <div
                    className="h-full bg-rose-500 transition-all"
                    style={{ width: `${vacTakenPct}%` }}
                    title={`${t('stats.kpiTaken')}: ${kpiTaken.main}`}
                  />
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${vacPlannedPct}%` }}
                    title={`${t('stats.kpiPlanned')}: ${kpiPlanned.main}`}
                  />
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${vacRemPct}%` }}
                    title={`${t('stats.kpiRemaining')}: ${kpiRemaining.main}`}
                  />
                </div>

                {annual.remainingVacationDays < 0 && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>
                      {t('stats.vacationOverbooked', {
                        days: formatDays(Math.abs(annual.remainingVacationDays), false, language),
                      })}
                    </span>
                  </div>
                )}

                <div className="mt-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('stats.vacationBlocksTitle', { year: statsYear })}
                  </div>
                  {annual.vacationBlocks.length === 0 ? (
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {t('stats.noVacationBlocks', { year: statsYear })}
                    </p>
                  ) : (
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                      {annual.vacationBlocks.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E4DF] bg-[#F7F7F5]/60 px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                        >
                          <div>
                            <span className="font-mono font-semibold">
                              {b.startDate === b.endDate
                                ? formatShortRangeDate(b.startDate)
                                : `${formatShortRangeDate(b.startDate)} – ${formatShortRangeDate(b.endDate)}`}
                            </span>
                            <span className="ml-2 text-[#52525B] dark:text-[#A1A1AA]">
                              {b.summary}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold tabular-nums">
                              {wc.vacationUnit === 'hours'
                                ? formatHours(b.hours, language)
                                : formatDays(b.days, true, language)}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                b.status === 'taken'
                                  ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                                  : b.status === 'active'
                                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    : 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {b.status === 'taken'
                                ? t('stats.blockTaken')
                                : b.status === 'active'
                                  ? t('stats.blockActive')
                                  : t('stats.blockPlanned')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Card 3: Sick Days */}
              <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
                <div className="flex items-center gap-2">
                  <HeartPulse className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  <h3 className="text-sm font-bold">{t('stats.sickDaysTitle', { year: statsYear })}</h3>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#F7F7F5] p-2.5 dark:bg-[#111214]">
                    <div className="text-[10px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                      {t('stats.currentMonth')}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                      {formatDays(currentMonthSick, false, language)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-rose-500/8 p-2.5 text-rose-800 dark:text-rose-200">
                    <div className="text-[10px] font-semibold opacity-80">{t('stats.workDays')}</div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                      {formatDays(annual.sickWorkDays, false, language)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F7F5] p-2.5 dark:bg-[#111214]">
                    <div className="text-[10px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                      {t('stats.calendarDays')}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                      {formatDays(annual.sickCalendarDays, false, language)}
                    </div>
                  </div>
                </div>

                {annual.sickCalendarDays >= 42 && (
                  <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-800 dark:text-amber-300">
                    {t('stats.sick42DayNotice')}
                  </p>
                )}

                {/* 12-month mini strip */}
                <div className="mt-3 grid grid-cols-12 gap-1">
                  {annual.sickByMonth.map((m) => {
                    const mLabel = monthNamesShort[m.month - 1] ?? m.label
                    const heightPct =
                      m.calendarDays > 0
                        ? Math.max(25, Math.round((m.calendarDays / maxMonthSickCal) * 100))
                        : 0
                    return (
                      <div key={m.month} className="flex flex-col items-center gap-1">
                        <div className="flex h-8 w-full items-end rounded bg-[#F7F7F5] p-0.5 dark:bg-[#111214]">
                          {heightPct > 0 && (
                            <div
                              className="w-full rounded-xs bg-rose-500"
                              style={{ height: `${heightPct}%` }}
                              title={t('stats.sickTooltip', {
                                label: mLabel,
                                workDays: m.workDays,
                                calDays: m.calendarDays,
                              })}
                            />
                          )}
                        </div>
                        <span className="text-[9px] text-[#71717A] dark:text-[#A1A1AA]">
                          {mLabel}
                        </span>
                      </div>
                    )
                  })}
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('stats.sickBlocksTitle', { year: statsYear })}
                  </div>
                  {annual.sickBlocks.length === 0 ? (
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {t('stats.noSickBlocks', { year: statsYear })}
                    </p>
                  ) : (
                    <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                      {annual.sickBlocks.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E4DF] bg-[#F7F7F5]/60 px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                        >
                          <span className="font-mono font-semibold">
                            {b.startDate === b.endDate
                              ? formatShortRangeDate(b.startDate)
                              : `${formatShortRangeDate(b.startDate)} – ${formatShortRangeDate(b.endDate)}`}
                          </span>
                          <span className="font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                            {t('stats.sickBlockWork', { days: formatDays(b.workDays, true, language) })} ·{' '}
                            {t('stats.sickBlockCal', { days: formatDays(b.calendarDays, true, language) })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Card 4: Annual Time Account */}
            <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <h3 className="text-sm font-bold">
                    {t('stats.annualAccountTitle', { year: statsYear })}
                  </h3>
                </div>
                <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t('stats.annualTarget', {
                    hours: formatHours(annual.yearPeriodStats.targetHours, language),
                  })}
                  {annual.yearPeriodStats.holidayDays > 0
                    ? t('stats.annualHolidaysDeducted', {
                        count: annual.yearPeriodStats.holidayDays,
                      })
                    : ''}
                  {annual.overtimeHandling !== 'time_account'
                    ? ` · ${t('household.overtimeShortPrefix', {
                        mode: getOvertimeHandlingLabel(annual.overtimeHandling, true, language),
                      })}`
                    : ''}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl bg-emerald-500/8 p-2.5 text-emerald-800 dark:text-emerald-200">
                  <div className="text-[10px] font-semibold opacity-80">
                    {t('stats.kpiActualHours')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatHours(annual.yearPeriodStats.actualWorkHours, language)}
                  </div>
                </div>
                <div className="rounded-xl bg-sky-500/10 p-2.5 text-sky-800 dark:text-sky-200">
                  <div className="text-[10px] font-semibold opacity-80">
                    {t('stats.planned')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatHours(annual.yearPeriodStats.plannedWorkHours, language)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F7F5] p-2.5 dark:bg-[#111214]">
                  <div className="text-[10px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                    {t('stats.kpiCreditAbsence')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatHours(annual.yearPeriodStats.creditedAbsenceHours, language)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F7F5] p-2.5 dark:bg-[#111214]">
                  <div className="text-[10px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                    {t('stats.kpiCarryOver')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatSignedHours(annual.overtimeCarryOverHours, language)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F7F5] p-2.5 dark:bg-[#111214]">
                  <div className="text-[10px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                    {t('stats.kpiAnnualTarget')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatHours(annual.yearPeriodStats.targetHours, language)}
                  </div>
                </div>
                <div
                  className={`rounded-xl p-2.5 ${
                    annual.annualBalanceHours >= 0
                      ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-500/12 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <div className="text-[10px] font-semibold opacity-80">
                    {t('stats.kpiAnnualBalance')}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatSignedHours(annual.annualBalanceHours, language)}
                  </div>
                </div>
              </div>

              {(annual.paidOutOvertimeHours > 0 ||
                annual.unpaidOvertimeHours > 0 ||
                annual.annualProjectedWage !== undefined) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                  {annual.overtimeHandling === 'payout' &&
                    annual.paidOutOvertimeHours > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono font-medium text-emerald-700 tabular-nums dark:text-emerald-300">
                        {t('stats.paidOutOvertimeAnnual', {
                          year: statsYear,
                          hours: formatHours(annual.paidOutOvertimeHours, language),
                        })}
                        {annual.annualOvertimePayoutWage !== undefined
                          ? ` (${formatCurrency(annual.annualOvertimePayoutWage, language)})`
                          : ''}
                      </span>
                    )}
                  {annual.overtimeHandling === 'unpaid' &&
                    annual.unpaidOvertimeHours > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-500/12 px-2 py-0.5 font-mono font-medium text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                        {t('stats.unpaidOvertimeAnnual', {
                          year: statsYear,
                          hours: formatHours(annual.unpaidOvertimeHours, language),
                        })}
                      </span>
                    )}
                  {annual.annualProjectedWage !== undefined && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono font-semibold text-emerald-800 tabular-nums dark:text-emerald-200">
                      <Euro className="h-3 w-3" />
                      <span>
                        {t('stats.projectedAnnualWage', {
                          year: statsYear,
                          amount: formatCurrency(annual.annualProjectedWage, language),
                        })}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
