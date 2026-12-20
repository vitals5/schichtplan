import {
  createDefaultPersonWorkConfig,
  inferProfileCategory,
} from '../data/defaults'
import { isHolidayEvent, publicHolidays } from './holidays'
import type {
  HolidayRegion,
  CalendarShiftEvent,
  HouseholdPerson,
  OverlayCalendarConfig,
  OverlayEvent,
  OvertimeHandlingMode,
  PersonWorkConfig,
  ShiftProfile,
  ShiftProfileCategory,
} from '../types'
import {
  addDays,
  diffDays,
  formatYmd,
  getWeekdayIndexMonday,
  isNightShiftTimes,
  parseYmd,
  todayYmd,
  zonedDateTimeToIso,
} from './timezone'

export interface AnnualVacationEntitlement {
  year: number
  unit: PersonWorkConfig['vacationUnit']
  dailyTargetHours: number
  baseDays: number
  baseHours: number
  carryOverDays: number
  carryOverHours: number
  totalDays: number
  totalHours: number
  carryOverExpiryDate?: string
}

export interface PeriodWorkStats {
  startDate: string
  endDate: string
  actualWorkHours: number
  plannedWorkHours: number
  totalWorkHours: number
  actualWorkDays: number
  plannedWorkDays: number
  totalWorkDays: number
  actualCreditedAbsenceHours: number
  plannedCreditedAbsenceHours: number
  creditedAbsenceHours: number
  compTimeHours: number
  countedActualHours: number
  countedPlannedHours: number
  countedTotalHours: number
  targetHours: number
  targetDays: number
  balanceHours: number
  actualVsTargetHours: number
  holidayDays: number
  vacationDays: number
  vacationHours: number
  sickWorkDays: number
  sickCalendarDays: number
}

export interface MonthlyWageSummary {
  hourlyWage?: number
  overtimeHandling: OvertimeHandlingMode
  monthlyOvertimeHours: number
  paidRegularHours: number
  paidCompTimeHours: number
  paidOvertimeHours: number
  timeAccountOvertimeHours: number
  unpaidOvertimeHours: number
  billableHours: number
  actualBillableHours: number
  timeAccountDeltaHours: number
  baseWage: number
  overtimePayoutWage: number
  projectedWage: number
  actualEarnedWage: number
}

export interface WeekBreakdownRow {
  weekNumber: number
  startDate: string
  endDate: string
  stats: PeriodWorkStats
}

export interface VacationBlockSummary {
  id: string
  startDate: string
  endDate: string
  summary: string
  days: number
  hours: number
  status: 'taken' | 'active' | 'planned'
}

export interface SickBlockSummary {
  id: string
  startDate: string
  endDate: string
  summary: string
  workDays: number
  calendarDays: number
}

export interface MonthlySickSummary {
  month: number
  label: string
  workDays: number
  calendarDays: number
}

export interface AnnualWorkSummary {
  year: number
  entitlement: AnnualVacationEntitlement
  takenVacationDays: number
  takenVacationHours: number
  plannedVacationDays: number
  plannedVacationHours: number
  remainingVacationDays: number
  remainingVacationHours: number
  vacationBlocks: VacationBlockSummary[]
  sickWorkDays: number
  sickCalendarDays: number
  sickByMonth: MonthlySickSummary[]
  sickBlocks: SickBlockSummary[]
  yearPeriodStats: PeriodWorkStats
  overtimeCarryOverHours: number
  annualBalanceHours: number
  overtimeHandling: OvertimeHandlingMode
  paidOutOvertimeHours: number
  unpaidOvertimeHours: number
  annualBillableHours: number
  annualProjectedWage?: number
  annualOvertimePayoutWage?: number
}

export interface WorkStatsInput {
  person: HouseholdPerson
  events: CalendarShiftEvent[]
  profiles: ShiftProfile[]
  overlayEvents?: OverlayEvent[]
  overlayConfigs?: OverlayCalendarConfig[]
  holidayRegion?: HolidayRegion
  timeZone: string
  nowMs?: number
  todayStr?: string
}

export interface PeriodStatsInput extends WorkStatsInput {
  startDate: string
  endDate: string
  periodKind: 'week' | 'month' | 'year' | 'custom'
}

const SHORT_MONTHS_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
]

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function resolvePersonWorkConfig(person: HouseholdPerson): PersonWorkConfig {
  return createDefaultPersonWorkConfig(person.workConfig)
}

export function resolveDailyTargetHours(wc: PersonWorkConfig): number {
  if (wc.targetMode === 'monthly_fixed') {
    const monthlyHours = wc.targetHoursPerMonth ?? 160
    if (wc.targetDaysPerMonth && wc.targetDaysPerMonth > 0) {
      return round2(monthlyHours / wc.targetDaysPerMonth)
    }
    const approxDays = Math.max(1, wc.targetDaysPerWeek * 4.333333)
    return round2(monthlyHours / approxDays)
  }
  if (wc.targetDaysPerWeek <= 0) return 0
  return round2(wc.targetHoursPerWeek / wc.targetDaysPerWeek)
}

export function resolveAnnualVacationEntitlement(
  wc: PersonWorkConfig,
  year: number,
): AnnualVacationEntitlement {
  const dailyTargetHours = resolveDailyTargetHours(wc)
  const rawBaseDays = wc.autoScaleVacationByWorkdays
    ? wc.annualVacationBaseDays * (wc.targetDaysPerWeek / 5)
    : wc.annualVacationBaseDays

  let baseDays: number
  let baseHours: number

  if (
    wc.vacationUnit === 'hours' &&
    typeof wc.annualVacationHoursOverride === 'number' &&
    Number.isFinite(wc.annualVacationHoursOverride) &&
    wc.annualVacationHoursOverride >= 0
  ) {
    baseHours = round2(wc.annualVacationHoursOverride)
    baseDays = dailyTargetHours > 0 ? round2(baseHours / dailyTargetHours) : round2(rawBaseDays)
  } else {
    baseDays = round2(rawBaseDays)
    baseHours = round2(baseDays * dailyTargetHours)
  }

  const rawCarry = wc.vacationCarryOverByYear?.[String(year)]
  const carryOverDays =
    typeof rawCarry === 'number' && Number.isFinite(rawCarry) ? round2(rawCarry) : 0
  const carryOverHours = round2(carryOverDays * dailyTargetHours)

  return {
    year,
    unit: wc.vacationUnit,
    dailyTargetHours,
    baseDays,
    baseHours,
    carryOverDays,
    carryOverHours,
    totalDays: round2(baseDays + carryOverDays),
    totalHours: round2(baseHours + carryOverHours),
    carryOverExpiryDate: wc.carryOverExpiryDate,
  }
}

export function collectHolidayDateSet(
  overlayEvents: OverlayEvent[] = [],
  overlayConfigs: OverlayCalendarConfig[] = [],
): Set<string> {
  const cfgMap = new Map<string, OverlayCalendarConfig>()
  for (const cfg of overlayConfigs) {
    cfgMap.set(cfg.entityId, cfg)
  }

  const holidays = new Set<string>()
  for (const ov of overlayEvents) {
    const cfg = cfgMap.get(ov.calendarEntityId)
    if (!isHolidayEvent(ov, cfg)) continue

    const span = Math.min(400, Math.max(0, diffDays(ov.startDate, ov.endDate)))
    for (let i = 0; i <= span; i += 1) {
      holidays.add(addDays(ov.startDate, i))
    }
  }
  return holidays
}

function holidaysForPeriod(input: WorkStatsInput, firstYear: number, lastYear: number) {
  const dates = collectHolidayDateSet(input.overlayEvents, input.overlayConfigs)
  for (let year = firstYear; year <= lastYear; year++) {
    for (const date of publicHolidays(year, input.holidayRegion).keys()) dates.add(date)
  }
  return dates
}

export function isTargetWorkday(
  dateStr: string,
  wc: PersonWorkConfig,
  holidayDates: Set<string>,
): boolean {
  const isoWeekday = getWeekdayIndexMonday(dateStr) + 1 // 1=Mo .. 7=So
  const allowed =
    wc.workdaysOfWeek.length > 0 ? wc.workdaysOfWeek : [1, 2, 3, 4, 5, 6, 7]
  if (!allowed.includes(isoWeekday)) return false
  if (wc.excludeOverlayHolidaysFromTarget && holidayDates.has(dateStr)) return false
  return true
}

function parseTimeMin(timeStr?: string): number | null {
  if (!timeStr) return null
  const m = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

function computeGrossMinutes(ev: CalendarShiftEvent): number {
  if (ev.isAllDay) return 0
  if (
    typeof ev.startTimestampMs === 'number' &&
    typeof ev.endTimestampMs === 'number' &&
    ev.endTimestampMs >= ev.startTimestampMs
  ) {
    return (ev.endTimestampMs - ev.startTimestampMs) / 60_000
  }
  const s = parseTimeMin(ev.startTime)
  const e = parseTimeMin(ev.endTime)
  if (s === null || e === null) return 0
  let diff = e - s
  if (diff <= 0 || ev.isNightShift) {
    diff += 1440
  }
  return Math.max(0, diff)
}

export function computeEventNetHours(
  ev: CalendarShiftEvent,
  profile?: ShiftProfile,
  _wc?: PersonWorkConfig,
): number {
  if (
    typeof profile?.countedHoursOverride === 'number' &&
    Number.isFinite(profile.countedHoursOverride)
  ) {
    return round2(Math.max(0, profile.countedHoursOverride))
  }
  if (ev.isAllDay) return 0
  const grossMin = computeGrossMinutes(ev)
  const breakMin = Math.max(0, ev.breakMin ?? profile?.breakMin ?? 0)
  return round2(Math.max(0, (grossMin - breakMin) / 60))
}

interface DayAccumulator {
  actualWorkHours: number
  plannedWorkHours: number
  hasActualWork: boolean
  hasPlannedWork: boolean
  vacationActualWeight: number
  vacationPlannedWeight: number
  hasSickActual: boolean
  hasSickPlanned: boolean
  hasSpecialLeaveActual: boolean
  hasSpecialLeavePlanned: boolean
  compTimeActualHours: number
  compTimePlannedHours: number
}

function createEmptyDay(): DayAccumulator {
  return {
    actualWorkHours: 0,
    plannedWorkHours: 0,
    hasActualWork: false,
    hasPlannedWork: false,
    vacationActualWeight: 0,
    vacationPlannedWeight: 0,
    hasSickActual: false,
    hasSickPlanned: false,
    hasSpecialLeaveActual: false,
    hasSpecialLeavePlanned: false,
    compTimeActualHours: 0,
    compTimePlannedHours: 0,
  }
}

function getOrCreateDay(map: Map<string, DayAccumulator>, dateStr: string): DayAccumulator {
  let entry = map.get(dateStr)
  if (!entry) {
    entry = createEmptyDay()
    map.set(dateStr, entry)
  }
  return entry
}

interface ResolvedEventInfo {
  event: CalendarShiftEvent
  profile?: ShiftProfile
  category: ShiftProfileCategory
}

function buildDayLedger(
  input: WorkStatsInput,
  wc: PersonWorkConfig,
): {
  days: Map<string, DayAccumulator>
  resolvedEvents: ResolvedEventInfo[]
  dailyTargetHours: number
  todayStr: string
  nowMs: number
} {
  const nowMs = input.nowMs ?? Date.now()
  const todayStr = input.todayStr ?? todayYmd(input.timeZone)
  const dailyTargetHours = resolveDailyTargetHours(wc)

  const profileMap = new Map<string, ShiftProfile>()
  for (const p of input.profiles) {
    profileMap.set(p.id, p)
  }

  const days = new Map<string, DayAccumulator>()
  const resolvedEvents: ResolvedEventInfo[] = []

  for (const ev of input.events) {
    if (ev.personId && ev.personId !== input.person.id) continue
    const profile = profileMap.get(ev.profileId)
    const category = ev.entryType === 'special_shift' ? 'work' : inferProfileCategory(
      profile ?? { id: ev.profileId, shortCode: ev.shortCode, name: ev.summary },
    )
    resolvedEvents.push({ event: ev, profile, category })

    if (category === 'off') {
      continue
    }

    if (category === 'work') {
      if (ev.isAllDay) {
        const hrs = computeEventNetHours(ev, profile, wc)
        if (hrs > 0) {
          const span = Math.min(366, Math.max(0, diffDays(ev.startDate, ev.endDate)))
          for (let i = 0; i <= span; i += 1) {
            const d = addDays(ev.startDate, i)
            const day = getOrCreateDay(days, d)
            if (d < todayStr) {
              day.actualWorkHours += hrs
              day.hasActualWork = true
            } else {
              day.plannedWorkHours += hrs
              day.hasPlannedWork = true
            }
          }
        }
        continue
      }

      const totalNetHours = computeEventNetHours(ev, profile, wc)
      const isMultiDayTimed =
        ev.endDate > ev.startDate ||
        ev.isNightShift ||
        isNightShiftTimes(ev.startTime, ev.endTime)

      if (wc.nightShiftBoundaryMode === 'split_midnight' && isMultiDayTimed) {
        const nextDay = addDays(ev.startDate, 1)
        const startIso = ev.rawStart.includes('T')
          ? ev.rawStart
          : zonedDateTimeToIso(ev.startDate, ev.startTime ?? '22:00', input.timeZone)
        const endIso = ev.rawEnd.includes('T')
          ? ev.rawEnd
          : zonedDateTimeToIso(nextDay, ev.endTime ?? '06:00', input.timeZone)
        const startMs = ev.startTimestampMs ?? Date.parse(startIso)
        const endMs = ev.endTimestampMs ?? Date.parse(endIso)
        const midnightMs = Date.parse(zonedDateTimeToIso(nextDay, '00:00', input.timeZone))

        const totalSpanMs = Math.max(1, endMs - startMs)
        const part1Ms = Math.max(0, Math.min(totalSpanMs, midnightMs - startMs))
        const part2Ms = Math.max(0, totalSpanMs - part1Ms)

        const part1Hours = (totalNetHours * part1Ms) / totalSpanMs
        const part2Hours = (totalNetHours * part2Ms) / totalSpanMs

        if (part1Hours > 0) {
          const d1 = getOrCreateDay(days, ev.startDate)
          if (midnightMs <= nowMs) {
            d1.actualWorkHours += part1Hours
            d1.hasActualWork = true
          } else {
            d1.plannedWorkHours += part1Hours
            d1.hasPlannedWork = true
          }
        }
        if (part2Hours > 0) {
          const d2 = getOrCreateDay(days, nextDay)
          if (endMs <= nowMs) {
            d2.actualWorkHours += part2Hours
            d2.hasActualWork = true
          } else {
            d2.plannedWorkHours += part2Hours
            d2.hasPlannedWork = true
          }
        }
      } else {
        const workDate = wc.nightShiftBoundaryMode === 'end_day' ? ev.endDate : ev.startDate
        const d = getOrCreateDay(days, workDate)
        const endMs = ev.endTimestampMs ?? Date.parse(ev.rawEnd)
        const isActual = Number.isFinite(endMs) ? endMs <= nowMs : ev.endDate < todayStr
        if (isActual) {
          d.actualWorkHours += totalNetHours
          d.hasActualWork = true
        } else {
          d.plannedWorkHours += totalNetHours
          d.hasPlannedWork = true
        }
      }
      continue
    }

    // Absence / Comp-time categories: iterate inclusive dates
    const span = Math.min(366, Math.max(0, diffDays(ev.startDate, ev.endDate)))
    for (let i = 0; i <= span; i += 1) {
      const d = addDays(ev.startDate, i)
      const day = getOrCreateDay(days, d)
      const isTakenOrActual = ev.isAllDay
        ? d <= todayStr
        : typeof ev.endTimestampMs === 'number'
          ? ev.endTimestampMs <= nowMs
          : d <= todayStr

      if (category === 'vacation') {
        const weight = profile?.vacationWeight === 0.5 ? 0.5 : 1
        if (isTakenOrActual) {
          day.vacationActualWeight += weight
        } else {
          day.vacationPlannedWeight += weight
        }
      } else if (category === 'sick') {
        if (isTakenOrActual) {
          day.hasSickActual = true
        } else {
          day.hasSickPlanned = true
        }
      } else if (category === 'special_leave') {
        if (isTakenOrActual) {
          day.hasSpecialLeaveActual = true
        } else {
          day.hasSpecialLeavePlanned = true
        }
      } else if (category === 'comp_time') {
        const hours = ev.isAllDay ? dailyTargetHours : computeEventNetHours(ev, profile, wc)
        if (isTakenOrActual) {
          day.compTimeActualHours += hours
        } else {
          day.compTimePlannedHours += hours
        }
      }
    }
  }

  return { days, resolvedEvents, dailyTargetHours, todayStr, nowMs }
}

interface DayResolved {
  actualWorkHours: number
  plannedWorkHours: number
  actualWorkDays: number
  plannedWorkDays: number
  actualCreditedAbsenceHours: number
  plannedCreditedAbsenceHours: number
  compTimeHours: number
  vacationTakenDays: number
  vacationPlannedDays: number
  sickWorkDays: number
  sickCalendarDays: number
  sickTakenWorkDays: number
  sickTakenCalendarDays: number
  isWorkday: boolean
  isHoliday: boolean
}

function resolveDayValues(
  dateStr: string,
  acc: DayAccumulator | undefined,
  wc: PersonWorkConfig,
  holidayDates: Set<string>,
  dailyTargetHours: number,
): DayResolved {
  const isoWeekday = getWeekdayIndexMonday(dateStr) + 1
  const allowed =
    wc.workdaysOfWeek.length > 0 ? wc.workdaysOfWeek : [1, 2, 3, 4, 5, 6, 7]
  const inScheduleWeekdays = allowed.includes(isoWeekday)
  const isHoliday = inScheduleWeekdays && holidayDates.has(dateStr)
  const isWorkday = isTargetWorkday(dateStr, wc, holidayDates)

  if (!acc) {
    return {
      actualWorkHours: 0,
      plannedWorkHours: 0,
      actualWorkDays: 0,
      plannedWorkDays: 0,
      actualCreditedAbsenceHours: 0,
      plannedCreditedAbsenceHours: 0,
      compTimeHours: 0,
      vacationTakenDays: 0,
      vacationPlannedDays: 0,
      sickWorkDays: 0,
      sickCalendarDays: 0,
      sickTakenWorkDays: 0,
      sickTakenCalendarDays: 0,
      isWorkday,
      isHoliday,
    }
  }

  const sickAny = acc.hasSickActual || acc.hasSickPlanned
  const sickCalendarDays = sickAny ? 1 : 0
  const sickWorkDays = sickAny && isWorkday ? 1 : 0
  const sickTakenCalendarDays = acc.hasSickActual ? 1 : 0
  const sickTakenWorkDays = acc.hasSickActual && isWorkday ? 1 : 0

  // Section 9 BUrlG: sick day overrides vacation on the same date
  let vacationTakenDays = 0
  let vacationPlannedDays = 0
  if (!sickAny && isWorkday) {
    vacationTakenDays = Math.min(1, acc.vacationActualWeight)
    const remCap = Math.max(0, 1 - vacationTakenDays)
    vacationPlannedDays = Math.min(remCap, acc.vacationPlannedWeight)
  }

  let actualCreditedAbsenceHours = 0
  let plannedCreditedAbsenceHours = 0

  if (wc.absenceCreditMode === 'daily_target' && isWorkday && dailyTargetHours > 0) {
    const workedTotal = acc.actualWorkHours + acc.plannedWorkHours
    const remainingTargetToday = Math.max(0, dailyTargetHours - workedTotal)

    if (sickAny) {
      if (acc.hasSickActual) {
        actualCreditedAbsenceHours = remainingTargetToday
      } else {
        plannedCreditedAbsenceHours = remainingTargetToday
      }
    } else if (acc.hasSpecialLeaveActual || acc.hasSpecialLeavePlanned) {
      if (acc.hasSpecialLeaveActual) {
        actualCreditedAbsenceHours = remainingTargetToday
      } else {
        plannedCreditedAbsenceHours = remainingTargetToday
      }
    } else if (vacationTakenDays > 0 || vacationPlannedDays > 0) {
      const takenShare = Math.min(remainingTargetToday, vacationTakenDays * dailyTargetHours)
      const plannedShare = Math.min(
        Math.max(0, remainingTargetToday - takenShare),
        vacationPlannedDays * dailyTargetHours,
      )
      actualCreditedAbsenceHours = takenShare
      plannedCreditedAbsenceHours = plannedShare
    }
  }

  return {
    actualWorkHours: acc.actualWorkHours,
    plannedWorkHours: acc.plannedWorkHours,
    actualWorkDays: acc.hasActualWork ? 1 : 0,
    plannedWorkDays: !acc.hasActualWork && acc.hasPlannedWork ? 1 : 0,
    actualCreditedAbsenceHours,
    plannedCreditedAbsenceHours,
    compTimeHours: acc.compTimeActualHours + acc.compTimePlannedHours,
    vacationTakenDays,
    vacationPlannedDays,
    sickWorkDays,
    sickCalendarDays,
    sickTakenWorkDays,
    sickTakenCalendarDays,
    isWorkday,
    isHoliday,
  }
}

export function computePeriodWorkStats(input: PeriodStatsInput): PeriodWorkStats {
  const wc = resolvePersonWorkConfig(input.person)
  const holidayDates = holidaysForPeriod(input, parseYmd(input.startDate).year, parseYmd(input.endDate).year)
  const ledger = buildDayLedger(input, wc)

  let actualWorkHours = 0
  let plannedWorkHours = 0
  let actualWorkDays = 0
  let plannedWorkDays = 0
  let actualCreditedAbsenceHours = 0
  let plannedCreditedAbsenceHours = 0
  let compTimeHours = 0
  let vacationDays = 0
  let sickWorkDays = 0
  let sickCalendarDays = 0
  let holidayDays = 0
  let workdayCount = 0

  const span = Math.min(400, Math.max(0, diffDays(input.startDate, input.endDate)))
  for (let i = 0; i <= span; i += 1) {
    const d = addDays(input.startDate, i)
    const r = resolveDayValues(
      d,
      ledger.days.get(d),
      wc,
      holidayDates,
      ledger.dailyTargetHours,
    )
    if (r.isWorkday) workdayCount += 1
    if (r.isHoliday) holidayDays += 1
    actualWorkHours += r.actualWorkHours
    plannedWorkHours += r.plannedWorkHours
    actualWorkDays += r.actualWorkDays
    plannedWorkDays += r.plannedWorkDays
    actualCreditedAbsenceHours += r.actualCreditedAbsenceHours
    plannedCreditedAbsenceHours += r.plannedCreditedAbsenceHours
    compTimeHours += r.compTimeHours
    vacationDays += r.vacationTakenDays + r.vacationPlannedDays
    sickWorkDays += r.sickWorkDays
    sickCalendarDays += r.sickCalendarDays
  }

  let targetDays: number
  let targetHours: number

  if (wc.targetMode === 'monthly_fixed') {
    if (input.periodKind === 'month') {
      targetHours = round2(wc.targetHoursPerMonth ?? 160)
      targetDays = wc.targetDaysPerMonth ?? workdayCount
    } else if (input.periodKind === 'year') {
      targetHours = round2((wc.targetHoursPerMonth ?? 160) * 12)
      targetDays = (wc.targetDaysPerMonth ?? Math.round(workdayCount / 12)) * 12
    } else if (input.periodKind === 'week') {
      targetDays = workdayCount
      targetHours = round2((wc.targetHoursPerMonth ?? 160) / 4.333333)
    } else {
      targetDays = workdayCount
      targetHours = round2(workdayCount * ledger.dailyTargetHours)
    }
  } else {
    targetDays = workdayCount
    targetHours = round2(workdayCount * ledger.dailyTargetHours)
  }

  const rActualWork = round2(actualWorkHours)
  const rPlannedWork = round2(plannedWorkHours)
  const rActualCredit = round2(actualCreditedAbsenceHours)
  const rPlannedCredit = round2(plannedCreditedAbsenceHours)
  const countedActualHours = round2(rActualWork + rActualCredit)
  const countedPlannedHours = round2(rPlannedWork + rPlannedCredit)
  const countedTotalHours = round2(countedActualHours + countedPlannedHours)
  const rVacDays = round2(vacationDays)

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    actualWorkHours: rActualWork,
    plannedWorkHours: rPlannedWork,
    totalWorkHours: round2(rActualWork + rPlannedWork),
    actualWorkDays,
    plannedWorkDays,
    totalWorkDays: actualWorkDays + plannedWorkDays,
    actualCreditedAbsenceHours: rActualCredit,
    plannedCreditedAbsenceHours: rPlannedCredit,
    creditedAbsenceHours: round2(rActualCredit + rPlannedCredit),
    compTimeHours: round2(compTimeHours),
    countedActualHours,
    countedPlannedHours,
    countedTotalHours,
    targetHours,
    targetDays,
    balanceHours: round2(countedTotalHours - targetHours),
    actualVsTargetHours: round2(countedActualHours - targetHours),
    holidayDays,
    vacationDays: rVacDays,
    vacationHours: round2(rVacDays * ledger.dailyTargetHours),
    sickWorkDays,
    sickCalendarDays,
  }
}

export function getMonthRange(year: number, month: number): { startDate: string; endDate: string } {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    startDate: formatYmd(year, month, 1),
    endDate: formatYmd(year, month, daysInMonth),
  }
}

export function getIsoWeekRange(anchorDateStr: string): { startDate: string; endDate: string } {
  const offset = getWeekdayIndexMonday(anchorDateStr)
  const monday = addDays(anchorDateStr, -offset)
  return {
    startDate: monday,
    endDate: addDays(monday, 6),
  }
}

export function computeMonthWeeklyBreakdown(
  input: WorkStatsInput & { year: number; month: number },
): WeekBreakdownRow[] {
  const { startDate: monthStart, endDate: monthEnd } = getMonthRange(input.year, input.month)
  const firstMonday = getIsoWeekRange(monthStart).startDate
  const rows: WeekBreakdownRow[] = []

  let cursor = firstMonday
  while (cursor <= monthEnd) {
    const weekEnd = addDays(cursor, 6)
    const clampedStart = cursor < monthStart ? monthStart : cursor
    const clampedEnd = weekEnd > monthEnd ? monthEnd : weekEnd
    // ISO week number from Thursday inside the week
    const thursday = addDays(cursor, 3)
    const jan1 = parseYmd(thursday)
    const target = new Date(Date.UTC(jan1.year, jan1.month - 1, jan1.day))
    const firstThu = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
    const firstDayNr = (firstThu.getUTCDay() + 6) % 7
    firstThu.setUTCDate(firstThu.getUTCDate() - firstDayNr + 3)
    const weekNumber =
      1 + Math.round((target.getTime() - firstThu.getTime()) / (7 * 86_400_000))

    rows.push({
      weekNumber,
      startDate: clampedStart,
      endDate: clampedEnd,
      stats: computePeriodWorkStats({
        ...input,
        startDate: cursor,
        endDate: weekEnd,
        periodKind: 'week',
      }),
    })
    cursor = addDays(cursor, 7)
  }

  return rows
}

export function getOvertimeHandlingLabel(
  mode: OvertimeHandlingMode,
  short = false,
  lang: 'de' | 'en' = 'de',
): string {
  if (lang === 'en') {
    if (mode === 'payout') {
      return short ? 'Pay out' : 'Pay out at month end'
    }
    if (mode === 'unpaid') {
      return short ? 'Unpaid' : 'Unpaid / compensated'
    }
    return short ? 'Time account' : 'To time account'
  }
  if (mode === 'payout') {
    return short ? 'Ausbezahlen' : 'Am Monatsende ausbezahlen'
  }
  if (mode === 'unpaid') {
    return short ? 'Ohne Lohn' : 'Ohne Lohn / abgegolten'
  }
  return short ? 'Stundenkonto' : 'Auf Stundenkonto'
}

export function computeMonthlyWageSummary(
  monthStats: PeriodWorkStats,
  wc: PersonWorkConfig,
): MonthlyWageSummary {
  const overtimeHandling: OvertimeHandlingMode =
    wc.overtimeHandling === 'payout' || wc.overtimeHandling === 'unpaid'
      ? wc.overtimeHandling
      : 'time_account'

  const hourlyWage =
    typeof wc.hourlyWage === 'number' &&
    Number.isFinite(wc.hourlyWage) &&
    wc.hourlyWage > 0
      ? round2(wc.hourlyWage)
      : undefined

  const monthlyOvertimeHours = round2(
    Math.max(0, monthStats.countedTotalHours - monthStats.targetHours),
  )
  const baseWorkedAndCredited = round2(
    Math.min(monthStats.countedTotalHours, monthStats.targetHours),
  )
  const paidCompTimeHours =
    overtimeHandling === 'time_account'
      ? round2(
          Math.min(
            monthStats.compTimeHours,
            Math.max(0, monthStats.targetHours - monthStats.countedTotalHours),
          ),
        )
      : 0

  const paidRegularHours = round2(baseWorkedAndCredited + paidCompTimeHours)
  const paidOvertimeHours =
    overtimeHandling === 'payout' ? monthlyOvertimeHours : 0
  const timeAccountOvertimeHours =
    overtimeHandling === 'time_account' ? monthlyOvertimeHours : 0
  const unpaidOvertimeHours =
    overtimeHandling === 'unpaid' ? monthlyOvertimeHours : 0

  const billableHours = round2(paidRegularHours + paidOvertimeHours)
  const actualBillableHours =
    overtimeHandling === 'payout'
      ? round2(monthStats.countedActualHours)
      : round2(Math.min(monthStats.countedActualHours, monthStats.targetHours))

  const timeAccountDeltaHours =
    overtimeHandling === 'time_account'
      ? monthStats.balanceHours
      : round2(Math.min(0, monthStats.balanceHours))

  const rate = hourlyWage ?? 0
  const baseWage = round2(paidRegularHours * rate)
  const overtimePayoutWage = round2(paidOvertimeHours * rate)
  const projectedWage = round2(billableHours * rate)
  const actualEarnedWage = round2(actualBillableHours * rate)

  return {
    ...(hourlyWage !== undefined ? { hourlyWage } : {}),
    overtimeHandling,
    monthlyOvertimeHours,
    paidRegularHours,
    paidCompTimeHours,
    paidOvertimeHours,
    timeAccountOvertimeHours,
    unpaidOvertimeHours,
    billableHours,
    actualBillableHours,
    timeAccountDeltaHours,
    baseWage,
    overtimePayoutWage,
    projectedWage,
    actualEarnedWage,
  }
}

export function computeAnnualWorkSummary(
  input: WorkStatsInput & { year: number },
): AnnualWorkSummary {
  const wc = resolvePersonWorkConfig(input.person)
  const entitlement = resolveAnnualVacationEntitlement(wc, input.year)
  const holidayDates = holidaysForPeriod(input, input.year, input.year)
  const ledger = buildDayLedger(input, wc)

  const yearStart = `${input.year}-01-01`
  const yearEnd = `${input.year}-12-31`
  const span = diffDays(yearStart, yearEnd)

  let rawTakenVac = 0
  let rawPlannedVac = 0
  let rawSickWorkDays = 0
  let rawSickCalendarDays = 0

  const monthSickWork = new Array<number>(12).fill(0)
  const monthSickCal = new Array<number>(12).fill(0)
  const monthWorkdays = new Array<number>(12).fill(0)
  const monthCountedTotal = new Array<number>(12).fill(0)
  const monthCompTime = new Array<number>(12).fill(0)

  const resolvedByDate = new Map<string, DayResolved>()

  for (let i = 0; i <= span; i += 1) {
    const d = addDays(yearStart, i)
    const r = resolveDayValues(
      d,
      ledger.days.get(d),
      wc,
      holidayDates,
      ledger.dailyTargetHours,
    )
    resolvedByDate.set(d, r)
    rawTakenVac += r.vacationTakenDays
    rawPlannedVac += r.vacationPlannedDays
    rawSickWorkDays += r.sickWorkDays
    rawSickCalendarDays += r.sickCalendarDays

    const mIdx = parseYmd(d).month - 1
    if (r.isWorkday) {
      monthWorkdays[mIdx] += 1
    }
    monthCountedTotal[mIdx] +=
      r.actualWorkHours +
      r.plannedWorkHours +
      r.actualCreditedAbsenceHours +
      r.plannedCreditedAbsenceHours
    monthCompTime[mIdx] += r.compTimeHours

    if (r.sickCalendarDays > 0 || r.sickWorkDays > 0) {
      monthSickWork[mIdx] += r.sickWorkDays
      monthSickCal[mIdx] += r.sickCalendarDays
    }
  }

  const adj = wc.yearAdjustments?.[String(input.year)]
  const vacationUsedOffset =
    typeof adj?.vacationUsedOffset === 'number' && Number.isFinite(adj.vacationUsedOffset)
      ? adj.vacationUsedOffset
      : 0
  const sickDaysOffset =
    typeof adj?.sickDaysOffset === 'number' && Number.isFinite(adj.sickDaysOffset)
      ? adj.sickDaysOffset
      : 0
  const overtimeCarryOverHours =
    typeof adj?.overtimeCarryOverHours === 'number' &&
    Number.isFinite(adj.overtimeCarryOverHours)
      ? round2(adj.overtimeCarryOverHours)
      : 0

  const takenVacationDays = round2(rawTakenVac + vacationUsedOffset)
  const plannedVacationDays = round2(rawPlannedVac)
  const takenVacationHours = round2(takenVacationDays * entitlement.dailyTargetHours)
  const plannedVacationHours = round2(plannedVacationDays * entitlement.dailyTargetHours)
  const remainingVacationDays = round2(
    entitlement.totalDays - takenVacationDays - plannedVacationDays,
  )
  const remainingVacationHours = round2(
    entitlement.totalHours - takenVacationHours - plannedVacationHours,
  )

  const sickWorkDays = round2(rawSickWorkDays + sickDaysOffset)
  const sickCalendarDays = round2(rawSickCalendarDays + sickDaysOffset)

  const sickByMonth: MonthlySickSummary[] = SHORT_MONTHS_DE.map((label, idx) => ({
    month: idx + 1,
    label,
    workDays: monthSickWork[idx],
    calendarDays: monthSickCal[idx],
  }))

  // Extract individual vacation and sick blocks overlapping the year
  const vacationBlocks: VacationBlockSummary[] = []
  const sickBlocks: SickBlockSummary[] = []

  const sortedEvents = [...ledger.resolvedEvents].sort((a, b) =>
    a.event.startDate.localeCompare(b.event.startDate),
  )

  for (const { event, category } of sortedEvents) {
    if (event.endDate < yearStart || event.startDate > yearEnd) continue
    const clampedStart = event.startDate < yearStart ? yearStart : event.startDate
    const clampedEnd = event.endDate > yearEnd ? yearEnd : event.endDate
    const evSpan = Math.min(366, Math.max(0, diffDays(clampedStart, clampedEnd)))

    if (category === 'vacation') {
      let blockDays = 0
      for (let i = 0; i <= evSpan; i += 1) {
        const d = addDays(clampedStart, i)
        const r = resolvedByDate.get(d)
        if (r) {
          blockDays += r.vacationTakenDays + r.vacationPlannedDays
        }
      }
      const status: VacationBlockSummary['status'] =
        clampedEnd < ledger.todayStr
          ? 'taken'
          : clampedStart <= ledger.todayStr
            ? 'active'
            : 'planned'
      vacationBlocks.push({
        id: event.id,
        startDate: clampedStart,
        endDate: clampedEnd,
        summary: event.summary,
        days: round2(blockDays),
        hours: round2(blockDays * entitlement.dailyTargetHours),
        status,
      })
    } else if (category === 'sick') {
      let workD = 0
      let calD = 0
      for (let i = 0; i <= evSpan; i += 1) {
        const d = addDays(clampedStart, i)
        const r = resolvedByDate.get(d)
        if (r) {
          workD += r.sickWorkDays
          calD += r.sickCalendarDays
        }
      }
      sickBlocks.push({
        id: event.id,
        startDate: clampedStart,
        endDate: clampedEnd,
        summary: event.summary,
        workDays: workD,
        calendarDays: calD,
      })
    }
  }

  const yearPeriodStats = computePeriodWorkStats({
    ...input,
    startDate: yearStart,
    endDate: yearEnd,
    periodKind: 'year',
  })

  const overtimeHandling: OvertimeHandlingMode =
    wc.overtimeHandling === 'payout' || wc.overtimeHandling === 'unpaid'
      ? wc.overtimeHandling
      : 'time_account'
  const hourlyWage =
    typeof wc.hourlyWage === 'number' &&
    Number.isFinite(wc.hourlyWage) &&
    wc.hourlyWage > 0
      ? round2(wc.hourlyWage)
      : undefined

  let paidOutOvertimeHours = 0
  let unpaidOvertimeHours = 0
  let annualBillableHours = 0

  for (let mIdx = 0; mIdx < 12; mIdx += 1) {
    const mTarget =
      wc.targetMode === 'monthly_fixed'
        ? round2(wc.targetHoursPerMonth ?? 160)
        : round2(monthWorkdays[mIdx] * ledger.dailyTargetHours)
    const mTotal = round2(monthCountedTotal[mIdx])
    const mComp = round2(monthCompTime[mIdx])
    const mOvertime = round2(Math.max(0, mTotal - mTarget))
    const mPaidComp =
      overtimeHandling === 'time_account'
        ? Math.min(mComp, Math.max(0, mTarget - mTotal))
        : 0
    const mBase = round2(Math.min(mTotal, mTarget) + mPaidComp)

    if (overtimeHandling === 'payout') {
      paidOutOvertimeHours += mOvertime
      annualBillableHours += mBase + mOvertime
    } else if (overtimeHandling === 'unpaid') {
      unpaidOvertimeHours += mOvertime
      annualBillableHours += mBase
    } else {
      annualBillableHours += mBase
    }
  }

  paidOutOvertimeHours = round2(paidOutOvertimeHours)
  unpaidOvertimeHours = round2(unpaidOvertimeHours)
  annualBillableHours = round2(annualBillableHours)

  const settledOvertime =
    overtimeHandling === 'payout'
      ? paidOutOvertimeHours
      : overtimeHandling === 'unpaid'
        ? unpaidOvertimeHours
        : 0

  const annualProjectedWage =
    hourlyWage !== undefined ? round2(annualBillableHours * hourlyWage) : undefined
  const annualOvertimePayoutWage =
    hourlyWage !== undefined ? round2(paidOutOvertimeHours * hourlyWage) : undefined

  return {
    year: input.year,
    entitlement,
    takenVacationDays,
    takenVacationHours,
    plannedVacationDays,
    plannedVacationHours,
    remainingVacationDays,
    remainingVacationHours,
    vacationBlocks,
    sickWorkDays,
    sickCalendarDays,
    sickByMonth,
    sickBlocks,
    yearPeriodStats,
    overtimeCarryOverHours,
    annualBalanceHours: round2(
      yearPeriodStats.balanceHours - settledOvertime + overtimeCarryOverHours,
    ),
    overtimeHandling,
    paidOutOvertimeHours,
    unpaidOvertimeHours,
    annualBillableHours,
    ...(annualProjectedWage !== undefined ? { annualProjectedWage } : {}),
    ...(annualOvertimePayoutWage !== undefined ? { annualOvertimePayoutWage } : {}),
  }
}

export function formatCurrency(amount: number, lang: 'de' | 'en' = 'de'): string {
  const rounded = round2(amount)
  const neg = rounded < 0
  const abs = Math.abs(rounded)
  const [intPart, decPart] = abs.toFixed(2).split('.')
  if (lang === 'en') {
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    return `${neg ? '−' : ''}€${grouped}.${decPart}`
  }
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${neg ? '−' : ''}${grouped},${decPart} €`
}

export function formatCurrencyDe(amount: number, lang: 'de' | 'en' = 'de'): string {
  return formatCurrency(amount, lang)
}

export function formatHours(hours: number, lang: 'de' | 'en' = 'de'): string {
  const fixed = round2(hours)
  const decimals = Math.abs(fixed % 1) < 0.01 ? 1 : Number.isInteger(fixed * 10) ? 1 : 2
  const num = fixed.toFixed(decimals)
  return `${lang === 'en' ? num : num.replace('.', ',')} h`
}

export function formatHoursDe(hours: number, lang: 'de' | 'en' = 'de'): string {
  return formatHours(hours, lang)
}

export function formatSignedHours(hours: number, lang: 'de' | 'en' = 'de'): string {
  const rounded = round2(hours)
  if (Math.abs(rounded) < 0.01) return lang === 'en' ? '±0.0 h' : '±0,0 h'
  const sign = rounded > 0 ? '+' : '−'
  const abs = Math.abs(rounded)
  const decimals = Math.abs(abs % 1) < 0.01 ? 1 : Number.isInteger(abs * 10) ? 1 : 2
  const num = abs.toFixed(decimals)
  return `${sign}${lang === 'en' ? num : num.replace('.', ',')} h`
}

export function formatSignedHoursDe(hours: number, lang: 'de' | 'en' = 'de'): string {
  return formatSignedHours(hours, lang)
}

export function formatDays(days: number, short = false, lang: 'de' | 'en' = 'de'): string {
  const rounded = round2(days)
  const raw = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  const str = lang === 'en' ? raw : raw.replace('.', ',')
  if (lang === 'en') {
    if (short) return `${str} d`
    return Math.abs(rounded - 1) < 0.01 ? `${str} day` : `${str} days`
  }
  if (short) return `${str} T`
  return Math.abs(rounded - 1) < 0.01 ? `${str} Tag` : `${str} Tage`
}

export function formatDaysDe(days: number, short = false, lang: 'de' | 'en' = 'de'): string {
  return formatDays(days, short, lang)
}
