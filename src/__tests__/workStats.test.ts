import { describe, expect, it } from 'vitest'
import {
  createDefaultPersonWorkConfig,
  DEFAULT_PROFILES,
} from '../data/defaults'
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
  computeMonthWeeklyBreakdown,
  computePeriodWorkStats,
  formatDaysDe,
  formatHoursDe,
  formatSignedHoursDe,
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

  it('formats German hours, signed hours, and days cleanly', () => {
    expect(formatHoursDe(168)).toBe('168,0 h')
    expect(formatHoursDe(38.75)).toBe('38,75 h')
    expect(formatSignedHoursDe(4.5)).toBe('+4,5 h')
    expect(formatSignedHoursDe(-2)).toBe('−2,0 h')
    expect(formatSignedHoursDe(0)).toBe('±0,0 h')
    expect(formatDaysDe(1)).toBe('1 Tag')
    expect(formatDaysDe(12.5)).toBe('12,5 Tage')
    expect(formatDaysDe(12.5, true)).toBe('12,5 T')
  })
})
