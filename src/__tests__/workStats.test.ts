import { describe, expect, it } from 'vitest'
import {
  createDefaultPersonWorkConfig,
  DEFAULT_PROFILES,
} from '../data/defaults'
import { normalizePersonWorkConfig } from '../services/storage'
import type {
  CalendarShiftEvent,
  HouseholdPerson,
  OverlayCalendarConfig,
  OverlayEvent,
  ShiftProfile,
} from '../types'
import { buildEventTimestamps } from '../utils/timezone'
import {
  computeAnnualWorkSummary,
  computeEventNetHours,
  computeMonthlyWageSummary,
  computeMonthWeeklyBreakdown,
  computePeriodWorkStats,
  formatCurrencyDe,
  formatDaysDe,
  formatHoursDe,
  formatSignedHoursDe,
  getOvertimeHandlingLabel,
  resolveAnnualVacationEntitlement,
} from '../utils/workStats'

const TZ = 'Europe/Berlin'

function makePerson(overrides?: Partial<HouseholdPerson>): HouseholdPerson {
  return {
    id: 'viktor',
    name: 'Viktor',
    initials: 'VK',
    color: '#2563EB',
    calendarEntityId: 'calendar.schicht_viktor',
    workConfig: createDefaultPersonWorkConfig(),
    ...overrides,
  }
}

function makeShiftEvent(params: {
  personId?: string
  profile: ShiftProfile
  startDate: string
  endDateInclusive?: string
  startTime?: string
  endTime?: string
  breakMin?: number
}): CalendarShiftEvent {
  const {
    personId = 'viktor',
    profile,
    startDate,
    endDateInclusive = startDate,
    startTime = profile.startTime,
    endTime = profile.endTime,
    breakMin,
  } = params
  const ts = buildEventTimestamps({
    dateStr: startDate,
    endDateInclusive,
    isAllDay: profile.isAllDay,
    startTime,
    endTime,
    timeZone: TZ,
  })
  return {
    id: `${personId}::${profile.id}::${startDate}`,
    calendarEntityId: `calendar.schicht_${personId}`,
    personId,
    summary: `${profile.shortCode} - ${profile.name}`,
    startDate: ts.startDate,
    endDate: ts.endDateInclusive,
    isAllDay: profile.isAllDay,
    startTime: profile.isAllDay ? undefined : startTime,
    endTime: profile.isAllDay ? undefined : endTime,
    isNightShift: ts.isNightShift,
    rawStart: ts.dtstart,
    rawEnd: ts.dtend,
    startTimestampMs: profile.isAllDay ? undefined : Date.parse(ts.dtstart),
    endTimestampMs: profile.isAllDay ? undefined : Date.parse(ts.dtend),
    profileId: profile.id,
    shortCode: profile.shortCode,
    commuteBeforeMin: profile.commuteBeforeMin,
    commuteAfterMin: profile.commuteAfterMin,
    isHomePresence: profile.isHomePresence,
    notes: '',
    breakMin: breakMin ?? profile.breakMin,
    hasStructuredPayload: true,
    rawDescription: '',
  }
}

describe('workStats engine', () => {
  const early = DEFAULT_PROFILES.find((p) => p.id === 'early')!
  const homeoffice = DEFAULT_PROFILES.find((p) => p.id === 'homeoffice')!
  const night = DEFAULT_PROFILES.find((p) => p.id === 'night')!
  const vacAway = DEFAULT_PROFILES.find((p) => p.id === 'vacation_away')!
  const sick = DEFAULT_PROFILES.find((p) => p.id === 'sick')!

  it('splits Ist vs. Geplant at nowMs and deducts profile/event breakMin', () => {
    const person = makePerson()
    const nowMs = Date.parse('2026-12-16T10:00:00+01:00')
    const events: CalendarShiftEvent[] = [
      // Mon Dec 14: 06:00-14:00 (0m break -> 8.0h Ist)
      makeShiftEvent({ profile: early, startDate: '2026-12-14' }),
      // Tue Dec 15: 08:30-17:00 Homeoffice (30m break -> 8.0h Ist)
      makeShiftEvent({ profile: homeoffice, startDate: '2026-12-15' }),
      // Wed Dec 16: 06:00-14:00 (ends 14:00 > 10:00 now -> 8.0h Geplant)
      makeShiftEvent({ profile: early, startDate: '2026-12-16' }),
      // Thu Dec 17: 08:30-17:00 with single-day 45m break override -> 7.75h Geplant
      makeShiftEvent({ profile: homeoffice, startDate: '2026-12-17', breakMin: 45 }),
    ]

    expect(computeEventNetHours(events[1], homeoffice)).toBe(8)
    expect(computeEventNetHours(events[3], homeoffice)).toBe(7.75)

    const weekStats = computePeriodWorkStats({
      person,
      events,
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs,
      todayStr: '2026-12-16',
      startDate: '2026-12-14',
      endDate: '2026-12-20',
      periodKind: 'week',
    })

    expect(weekStats.actualWorkHours).toBe(16)
    expect(weekStats.plannedWorkHours).toBe(15.75)
    expect(weekStats.totalWorkHours).toBe(31.75)
    expect(weekStats.actualWorkDays).toBe(2)
    expect(weekStats.plannedWorkDays).toBe(2)
    expect(weekStats.targetHours).toBe(40)
    expect(weekStats.targetDays).toBe(5)
    expect(weekStats.balanceHours).toBe(-8.25)
  })

  it('handles night-shift boundary modes (start_day vs. split_midnight) and DST transitions', () => {
    const startDayPerson = makePerson({
      workConfig: createDefaultPersonWorkConfig({ nightShiftBoundaryMode: 'start_day' }),
    })
    const splitPerson = makePerson({
      workConfig: createDefaultPersonWorkConfig({ nightShiftBoundaryMode: 'split_midnight' }),
    })

    // Month-crossing night shift: Nov 30 22:00 -> Dec 01 06:00 (8h) with 30m break (7.5h net)
    const novCross = makeShiftEvent({
      profile: night,
      startDate: '2026-11-30',
      breakMin: 30,
    })

    const nowMs = Date.parse('2026-12-05T12:00:00+01:00')
    const decStartDay = computePeriodWorkStats({
      person: startDayPerson,
      events: [novCross],
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs,
      todayStr: '2026-12-05',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodKind: 'month',
    })
    expect(decStartDay.actualWorkHours).toBe(0)

    const novSplit = computePeriodWorkStats({
      person: splitPerson,
      events: [novCross],
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs,
      todayStr: '2026-12-05',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      periodKind: 'month',
    })
    const decSplit = computePeriodWorkStats({
      person: splitPerson,
      events: [novCross],
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs,
      todayStr: '2026-12-05',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodKind: 'month',
    })
    expect(novSplit.actualWorkHours).toBe(1.88)
    expect(decSplit.actualWorkHours).toBe(5.63)

    // DST spring forward (Mar 28 22:00 CET -> Mar 29 06:00 CEST = 7h real work)
    const dstSpring = makeShiftEvent({ profile: night, startDate: '2026-03-28' })
    expect(computeEventNetHours(dstSpring, night)).toBe(7)

    // DST fall back (Oct 24 22:00 CEST -> Oct 25 06:00 CET = 9h real work)
    const dstFall = makeShiftEvent({ profile: night, startDate: '2026-10-24' })
    expect(computeEventNetHours(dstFall, night)).toBe(9)
  })

  it('computes calendar-accurate weekly targets with holiday exclusion while ignoring school holidays, plus monthly_fixed', () => {
    const person = makePerson()
    const overlayConfigs: OverlayCalendarConfig[] = [
      {
        entityId: 'calendar.feiertage_bayern',
        name: 'Feiertage (Bayern)',
        color: '#D97706',
        enabled: true,
        isHolidayCalendar: true,
      },
      {
        entityId: 'calendar.schulferien_bayern',
        name: 'Schulferien (Bayern)',
        color: '#0284C7',
        enabled: true,
        isHolidayCalendar: false,
      },
    ]
    const overlayEvents: OverlayEvent[] = [
      {
        id: 'karfreitag',
        calendarEntityId: 'calendar.feiertage_bayern',
        calendarName: 'Feiertage (Bayern)',
        color: '#D97706',
        summary: 'Karfreitag',
        startDate: '2026-04-03',
        endDate: '2026-04-03',
        isAllDay: true,
      },
      {
        id: 'osterferien',
        calendarEntityId: 'calendar.schulferien_bayern',
        calendarName: 'Schulferien (Bayern)',
        color: '#0284C7',
        summary: 'Osterferien',
        startDate: '2026-03-30',
        endDate: '2026-04-10',
        isAllDay: true,
      },
    ]

    // Easter week 2026: Mon Mar 30 .. Sun Apr 5 -> Karfreitag reduces 5d/40h to 4d/32h
    const easterWeek = computePeriodWorkStats({
      person,
      events: [],
      profiles: DEFAULT_PROFILES,
      overlayEvents,
      overlayConfigs,
      timeZone: TZ,
      nowMs: Date.parse('2026-04-01T12:00:00+02:00'),
      todayStr: '2026-04-01',
      startDate: '2026-03-30',
      endDate: '2026-04-05',
      periodKind: 'week',
    })
    expect(easterWeek.targetDays).toBe(4)
    expect(easterWeek.targetHours).toBe(32)
    expect(easterWeek.holidayDays).toBe(1)

    const fixedPerson = makePerson({
      workConfig: createDefaultPersonWorkConfig({
        targetMode: 'monthly_fixed',
        targetHoursPerMonth: 160,
        targetDaysPerMonth: 20,
      }),
    })
    const febFixed = computePeriodWorkStats({
      person: fixedPerson,
      events: [],
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs: Date.parse('2026-02-15T12:00:00+01:00'),
      todayStr: '2026-02-15',
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      periodKind: 'month',
    })
    expect(febFixed.targetHours).toBe(160)
    expect(febFixed.targetDays).toBe(20)
  })

  it('scales vacation entitlement by workdays, supports carry-over, half-day vacation, and skips weekends/holidays', () => {
    const partTimeWc = createDefaultPersonWorkConfig({
      targetHoursPerWeek: 32,
      targetDaysPerWeek: 4,
      workdaysOfWeek: [1, 2, 3, 4],
      annualVacationBaseDays: 30,
      autoScaleVacationByWorkdays: true,
      vacationCarryOverByYear: { '2026': 3 },
    })
    const entDays = resolveAnnualVacationEntitlement(partTimeWc, 2026)
    expect(entDays.dailyTargetHours).toBe(8)
    expect(entDays.baseDays).toBe(24)
    expect(entDays.carryOverDays).toBe(3)
    expect(entDays.totalDays).toBe(27)
    expect(entDays.totalHours).toBe(216)

    const hoursWc = createDefaultPersonWorkConfig({
      vacationUnit: 'hours',
      annualVacationHoursOverride: 200,
      targetHoursPerWeek: 40,
      targetDaysPerWeek: 5,
    })
    const entHours = resolveAnnualVacationEntitlement(hoursWc, 2026)
    expect(entHours.totalHours).toBe(200)
    expect(entHours.totalDays).toBe(25)

    // Full-time person takes Mon-Sun over Karfreitag + 1 half-day planned vacation
    const halfVacProfile: ShiftProfile = {
      id: 'vac_half',
      name: 'Halber Urlaub',
      shortCode: 'U½',
      color: '#FB7185',
      isAllDay: true,
      isNightShift: false,
      commuteBeforeMin: 0,
      commuteAfterMin: 0,
      isHomePresence: true,
      category: 'vacation',
      vacationWeight: 0.5,
    }
    const person = makePerson({
      workConfig: createDefaultPersonWorkConfig({
        vacationCarryOverByYear: { '2026': 2 },
      }),
    })
    const overlayConfigs: OverlayCalendarConfig[] = [
      {
        entityId: 'calendar.feiertage_bayern',
        name: 'Feiertage',
        color: '#D97706',
        enabled: true,
        isHolidayCalendar: true,
      },
    ]
    const overlayEvents: OverlayEvent[] = [
      {
        id: 'kf',
        calendarEntityId: 'calendar.feiertage_bayern',
        calendarName: 'Feiertage',
        color: '#D97706',
        summary: 'Karfreitag',
        startDate: '2026-04-03',
        endDate: '2026-04-03',
        isAllDay: true,
      },
    ]

    const events: CalendarShiftEvent[] = [
      // Past Mon Mar 30 .. Sun Apr 5 -> Karfreitag skipped + Sat/Sun skipped = 4 days taken!
      makeShiftEvent({
        profile: vacAway,
        startDate: '2026-03-30',
        endDateInclusive: '2026-04-05',
      }),
      // Future Dec 21 -> 0.5 planned + 4h work shift on Dec 21
      makeShiftEvent({
        profile: halfVacProfile,
        startDate: '2026-12-21',
      }),
      makeShiftEvent({
        profile: early,
        startDate: '2026-12-21',
        startTime: '08:00',
        endTime: '12:00',
      }),
    ]

    const summary = computeAnnualWorkSummary({
      person,
      events,
      profiles: [...DEFAULT_PROFILES, halfVacProfile],
      overlayEvents,
      overlayConfigs,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-18T10:00:00+01:00'),
      todayStr: '2026-12-18',
      year: 2026,
    })

    expect(summary.entitlement.totalDays).toBe(32) // 30 + 2 carry-over
    expect(summary.takenVacationDays).toBe(4)
    expect(summary.plannedVacationDays).toBe(0.5)
    expect(summary.remainingVacationDays).toBe(27.5)
    expect(summary.remainingVacationHours).toBe(220)

    // Verify Dec 21 half-day vacation + 4h work = 8h counted (no minus hours)
    const decWeek = computePeriodWorkStats({
      person,
      events,
      profiles: [...DEFAULT_PROFILES, halfVacProfile],
      overlayEvents,
      overlayConfigs,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-18T10:00:00+01:00'),
      todayStr: '2026-12-18',
      startDate: '2026-12-21',
      endDate: '2026-12-27',
      periodKind: 'week',
    })
    expect(decWeek.plannedWorkHours).toBe(4)
    expect(decWeek.plannedCreditedAbsenceHours).toBe(4)
    expect(decWeek.countedPlannedHours).toBe(8)
  })

  it('tracks sick workdays vs calendar days, overrides vacation on sick days (§ 9 BUrlG), and applies yearAdjustments', () => {
    const person = makePerson({
      workConfig: createDefaultPersonWorkConfig({
        yearAdjustments: {
          '2026': {
            overtimeCarryOverHours: 5.5,
            vacationUsedOffset: 2,
            sickDaysOffset: 1,
          },
        },
      }),
    })

    const events: CalendarShiftEvent[] = [
      // Vacation Mon-Fri (Dec 7 - Dec 11 = 5 workdays), but sick on Wed Dec 9!
      makeShiftEvent({
        profile: vacAway,
        startDate: '2026-12-07',
        endDateInclusive: '2026-12-11',
      }),
      makeShiftEvent({
        profile: sick,
        startDate: '2026-12-09',
      }),
      // Separate sick block Fri-Sun (Nov 13 - Nov 15): 1 workday, 3 calendar days
      makeShiftEvent({
        profile: sick,
        startDate: '2026-11-13',
        endDateInclusive: '2026-11-15',
      }),
    ]

    const annual = computeAnnualWorkSummary({
      person,
      events,
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-18T10:00:00+01:00'),
      todayStr: '2026-12-18',
      year: 2026,
    })

    // 4 days taken from calendar (Wed sick excluded) + 2 offset = 6
    expect(annual.takenVacationDays).toBe(6)
    // 1 (Nov Fri) + 1 (Dec Wed) + 1 offset = 3 workdays
    expect(annual.sickWorkDays).toBe(3)
    // 3 (Nov Fri-Sun) + 1 (Dec Wed) + 1 offset = 5 calendar days
    expect(annual.sickCalendarDays).toBe(5)
    expect(annual.overtimeCarryOverHours).toBe(5.5)
    expect(annual.sickByMonth[10].calendarDays).toBe(3) // Nov (index 10)
    expect(annual.sickByMonth[11].workDays).toBe(1) // Dec (index 11)
  })

  it('prevents minus hours for credited vacation and reduces overtime balance for comp_time', () => {
    const compTimeProfile: ShiftProfile = {
      id: 'comp_time',
      name: 'Überstundenabbau',
      shortCode: 'ZA',
      color: '#64748B',
      isAllDay: true,
      isNightShift: false,
      commuteBeforeMin: 0,
      commuteAfterMin: 0,
      isHomePresence: true,
      category: 'comp_time',
    }
    const person = makePerson()
    const profiles = [...DEFAULT_PROFILES, compTimeProfile]

    // 4 work shifts + 1 vacation day -> balance 0
    const vacWeek = computePeriodWorkStats({
      person,
      profiles,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-20T20:00:00+01:00'),
      todayStr: '2026-12-20',
      startDate: '2026-12-14',
      endDate: '2026-12-20',
      periodKind: 'week',
      events: [
        makeShiftEvent({ profile: early, startDate: '2026-12-14' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-15' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-16' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-17' }),
        makeShiftEvent({ profile: vacAway, startDate: '2026-12-18' }),
      ],
    })
    expect(vacWeek.actualWorkHours).toBe(32)
    expect(vacWeek.creditedAbsenceHours).toBe(8)
    expect(vacWeek.balanceHours).toBe(0)

    // 4 work shifts + 1 comp_time day -> balance -8 (consumes overtime)
    const compWeek = computePeriodWorkStats({
      person,
      profiles,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-20T20:00:00+01:00'),
      todayStr: '2026-12-20',
      startDate: '2026-12-14',
      endDate: '2026-12-20',
      periodKind: 'week',
      events: [
        makeShiftEvent({ profile: early, startDate: '2026-12-14' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-15' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-16' }),
        makeShiftEvent({ profile: early, startDate: '2026-12-17' }),
        makeShiftEvent({ profile: compTimeProfile, startDate: '2026-12-18' }),
      ],
    })
    expect(compWeek.actualWorkHours).toBe(32)
    expect(compWeek.compTimeHours).toBe(8)
    expect(compWeek.creditedAbsenceHours).toBe(0)
    expect(compWeek.balanceHours).toBe(-8)

    // Weekly breakdown in Dec 2026 should cover KW 49..53
    const rows = computeMonthWeeklyBreakdown({
      person,
      events: [],
      profiles,
      timeZone: TZ,
      year: 2026,
      month: 12,
    })
    expect(rows.length).toBeGreaterThanOrEqual(5)
    expect(rows[0].weekNumber).toBe(49)
  })

  it('formats German hours, signed hours, days, and EUR currency cleanly', () => {
    expect(formatHoursDe(168)).toBe('168,0 h')
    expect(formatHoursDe(38.75)).toBe('38,75 h')
    expect(formatSignedHoursDe(4.5)).toBe('+4,5 h')
    expect(formatSignedHoursDe(-2)).toBe('−2,0 h')
    expect(formatSignedHoursDe(0)).toBe('±0,0 h')
    expect(formatDaysDe(1)).toBe('1 Tag')
    expect(formatDaysDe(12.5)).toBe('12,5 Tage')
    expect(formatDaysDe(12.5, true)).toBe('12,5 T')
    expect(formatCurrencyDe(0)).toBe('0,00 €')
    expect(formatCurrencyDe(2840.5)).toBe('2.840,50 €')
    expect(formatCurrencyDe(-12.3)).toBe('−12,30 €')
    expect(formatCurrencyDe(12345.67)).toBe('12.345,67 €')
    expect(getOvertimeHandlingLabel('time_account')).toBe('Auf Stundenkonto')
    expect(getOvertimeHandlingLabel('payout', true)).toBe('Ausbezahlen')
    expect(getOvertimeHandlingLabel('unpaid', true)).toBe('Ohne Lohn')
  })

  it('computes monthly wage and overtime handling across time_account, payout, and unpaid modes', () => {
    const baseMonthStats = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      actualWorkHours: 130,
      plannedWorkHours: 42,
      totalWorkHours: 172,
      actualWorkDays: 16,
      plannedWorkDays: 5,
      totalWorkDays: 21,
      actualCreditedAbsenceHours: 0,
      plannedCreditedAbsenceHours: 0,
      creditedAbsenceHours: 0,
      compTimeHours: 0,
      countedActualHours: 130,
      countedPlannedHours: 42,
      countedTotalHours: 172,
      targetHours: 160,
      targetDays: 20,
      balanceHours: 12,
      actualVsTargetHours: -30,
      holidayDays: 0,
      vacationDays: 0,
      vacationHours: 0,
      sickWorkDays: 0,
      sickCalendarDays: 0,
    }

    // 1. Over-target month in 'time_account'
    const timeAcc = computeMonthlyWageSummary(
      baseMonthStats,
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'time_account' }),
    )
    expect(timeAcc.projectedWage).toBe(3600)
    expect(timeAcc.baseWage).toBe(3600)
    expect(timeAcc.overtimePayoutWage).toBe(0)
    expect(timeAcc.timeAccountOvertimeHours).toBe(12)
    expect(timeAcc.paidOvertimeHours).toBe(0)
    expect(timeAcc.timeAccountDeltaHours).toBe(12)
    expect(timeAcc.actualEarnedWage).toBe(2925)

    // 2. Over-target month in 'payout'
    const payout = computeMonthlyWageSummary(
      baseMonthStats,
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'payout' }),
    )
    expect(payout.projectedWage).toBe(3870)
    expect(payout.baseWage).toBe(3600)
    expect(payout.overtimePayoutWage).toBe(270)
    expect(payout.paidOvertimeHours).toBe(12)
    expect(payout.timeAccountOvertimeHours).toBe(0)
    expect(payout.timeAccountDeltaHours).toBe(0)
    expect(payout.actualEarnedWage).toBe(2925)

    // Verify actualEarnedWage is uncapped in payout vs capped in time_account/unpaid
    const highActualStats = {
      ...baseMonthStats,
      countedActualHours: 172,
      countedPlannedHours: 0,
    }
    expect(
      computeMonthlyWageSummary(
        highActualStats,
        createDefaultPersonWorkConfig({ hourlyWage: 20, overtimeHandling: 'payout' }),
      ).actualEarnedWage,
    ).toBe(3440)
    expect(
      computeMonthlyWageSummary(
        highActualStats,
        createDefaultPersonWorkConfig({ hourlyWage: 20, overtimeHandling: 'time_account' }),
      ).actualEarnedWage,
    ).toBe(3200)
    expect(
      computeMonthlyWageSummary(
        highActualStats,
        createDefaultPersonWorkConfig({ hourlyWage: 20, overtimeHandling: 'unpaid' }),
      ).actualEarnedWage,
    ).toBe(3200)

    // 3. Over-target month in 'unpaid'
    const unpaid = computeMonthlyWageSummary(
      baseMonthStats,
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'unpaid' }),
    )
    expect(unpaid.projectedWage).toBe(3600)
    expect(unpaid.unpaidOvertimeHours).toBe(12)
    expect(unpaid.paidOvertimeHours).toBe(0)
    expect(unpaid.timeAccountDeltaHours).toBe(0)

    // 4. Under-target month + comp_time credit
    const underStats = {
      ...baseMonthStats,
      countedActualHours: 120,
      countedPlannedHours: 0,
      countedTotalHours: 120,
      compTimeHours: 8,
      balanceHours: -40,
    }
    const underTimeAcc = computeMonthlyWageSummary(
      underStats,
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'time_account' }),
    )
    expect(underTimeAcc.paidCompTimeHours).toBe(8)
    expect(underTimeAcc.paidRegularHours).toBe(128)
    expect(underTimeAcc.projectedWage).toBe(2880)
    expect(underTimeAcc.timeAccountDeltaHours).toBe(-40)

    const underNoComp = computeMonthlyWageSummary(
      { ...underStats, compTimeHours: 0 },
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'payout' }),
    )
    expect(underNoComp.projectedWage).toBe(2700)
    expect(underNoComp.timeAccountDeltaHours).toBe(-40)

    const underUnpaid = computeMonthlyWageSummary(
      { ...underStats, compTimeHours: 0 },
      createDefaultPersonWorkConfig({ hourlyWage: 22.5, overtimeHandling: 'unpaid' }),
    )
    expect(underUnpaid.projectedWage).toBe(2700)
    expect(underUnpaid.timeAccountDeltaHours).toBe(-40)

    // 5. Unset or zero hourlyWage
    const noWage = computeMonthlyWageSummary(
      baseMonthStats,
      createDefaultPersonWorkConfig({ hourlyWage: 0, overtimeHandling: 'payout' }),
    )
    expect(noWage.hourlyWage).toBeUndefined()
    expect(noWage.projectedWage).toBe(0)
    expect(noWage.actualEarnedWage).toBe(0)
    expect(noWage.paidOvertimeHours).toBe(12)
  })

  it('settles monthly overtime in computeAnnualWorkSummary for payout and unpaid modes', () => {
    // Use monthly_fixed 160h so a single month with 176h (22x 8h shifts) creates +16h monthly overtime
    const events: CalendarShiftEvent[] = []
    // Work all 22 Mon-Fri workdays in December 2026 except Dec 25? Wait: Dec 2026 has 23 weekdays (1..31, 23 weekdays).
    // Schedule 22 shifts x 8h = 176h in Dec 2026 against targetHoursPerMonth=160h -> +16h monthly overtime.
    for (let day = 1; day <= 30; day += 1) {
      const dd = String(day).padStart(2, '0')
      const dateStr = `2026-12-${dd}`
      const dow = new Date(Date.UTC(2026, 11, day)).getUTCDay()
      if (dow !== 0 && dow !== 6) {
        events.push(makeShiftEvent({ profile: early, startDate: dateStr }))
      }
    }

    const common = {
      events,
      profiles: DEFAULT_PROFILES,
      timeZone: TZ,
      nowMs: Date.parse('2026-12-31T23:59:00+01:00'),
      todayStr: '2026-12-31',
      year: 2026,
    }

    // Annual monthly_fixed target = 160 * 12 = 1920h; total worked = 176h -> baseline year balance = -1744h.
    // December alone has 176h - 160h = +16h monthly overtime.
    const baseCfg = {
      targetMode: 'monthly_fixed' as const,
      targetHoursPerMonth: 160,
      targetDaysPerMonth: 20,
      hourlyWage: 25,
    }

    const timeAccAnnual = computeAnnualWorkSummary({
      ...common,
      person: makePerson({
        workConfig: createDefaultPersonWorkConfig({
          ...baseCfg,
          overtimeHandling: 'time_account',
        }),
      }),
    })
    expect(timeAccAnnual.paidOutOvertimeHours).toBe(0)
    expect(timeAccAnnual.unpaidOvertimeHours).toBe(0)
    expect(timeAccAnnual.annualBalanceHours).toBe(-1744)
    expect(timeAccAnnual.annualBillableHours).toBe(160)
    expect(timeAccAnnual.annualProjectedWage).toBe(4000)

    const payoutAnnual = computeAnnualWorkSummary({
      ...common,
      person: makePerson({
        workConfig: createDefaultPersonWorkConfig({
          ...baseCfg,
          overtimeHandling: 'payout',
        }),
      }),
    })
    expect(payoutAnnual.paidOutOvertimeHours).toBe(16)
    expect(payoutAnnual.unpaidOvertimeHours).toBe(0)
    expect(payoutAnnual.annualBalanceHours).toBe(-1760)
    expect(payoutAnnual.annualBillableHours).toBe(176)
    expect(payoutAnnual.annualProjectedWage).toBe(4400)
    expect(payoutAnnual.annualOvertimePayoutWage).toBe(400)

    const unpaidAnnual = computeAnnualWorkSummary({
      ...common,
      person: makePerson({
        workConfig: createDefaultPersonWorkConfig({
          ...baseCfg,
          overtimeHandling: 'unpaid',
        }),
      }),
    })
    expect(unpaidAnnual.paidOutOvertimeHours).toBe(0)
    expect(unpaidAnnual.unpaidOvertimeHours).toBe(16)
    expect(unpaidAnnual.annualBalanceHours).toBe(-1760)
    expect(unpaidAnnual.annualBillableHours).toBe(160)
    expect(unpaidAnnual.annualProjectedWage).toBe(4000)
    expect(unpaidAnnual.annualOvertimePayoutWage).toBe(0)
  })

  it('normalizes hourlyWage and overtimeHandling safely in normalizePersonWorkConfig', () => {
    const valid = normalizePersonWorkConfig({
      hourlyWage: 22.546,
      overtimeHandling: 'payout',
    })
    expect(valid.hourlyWage).toBe(22.55)
    expect(valid.overtimeHandling).toBe('payout')

    const unpaidCfg = normalizePersonWorkConfig({
      hourlyWage: 18,
      overtimeHandling: 'unpaid',
    })
    expect(unpaidCfg.hourlyWage).toBe(18)
    expect(unpaidCfg.overtimeHandling).toBe('unpaid')

    const cleanedZero = normalizePersonWorkConfig({
      hourlyWage: 0,
      overtimeHandling: 'invalid' as never,
    })
    expect(cleanedZero.hourlyWage).toBeUndefined()
    expect(cleanedZero.overtimeHandling).toBe('time_account')

    const cleanedNeg = normalizePersonWorkConfig({
      hourlyWage: -5,
    })
    expect(cleanedNeg.hourlyWage).toBeUndefined()
    expect(cleanedNeg.overtimeHandling).toBe('time_account')

    const cleanedNaN = normalizePersonWorkConfig({
      hourlyWage: Number.NaN,
    })
    expect(cleanedNaN.hourlyWage).toBeUndefined()
  })
})
