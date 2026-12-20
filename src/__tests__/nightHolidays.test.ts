import { describe, expect, it } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { normalizeAppConfig } from '../services/storage'
import type { NightShiftBoundaryMode, OverlayEvent, ShiftRule } from '../types'
import { holidayLabel } from '../utils/holidays'
import { occurs, projectPlan } from '../utils/rules'
import { computeAnnualWorkSummary, computePeriodWorkStats } from '../utils/workStats'

const config = createDefaultAppConfig()
const person = config.persons[0]
const night: ShiftRule = {
  id: 'year-end',
  personId: person.id,
  type: 'shift',
  title: 'Nacht',
  shortCode: 'N',
  color: '#334455',
  startDate: '2026-12-31',
  startTime: '22:00',
  endTime: '06:00',
  recurrence: { frequency: 'daily', interval: 1, until: '2027-01-01', skipHolidays: true },
}

function plan(mode: NightShiftBoundaryMode, rule = night) {
  const cfg = normalizeAppConfig({
    ...config,
    persons: [{ ...person, workConfig: { ...person.workConfig!, nightShiftBoundaryMode: mode } }],
    rules: [rule],
  })
  const { active } = projectPlan(cfg, {}, '2027-01-01', '2027-01-02')
  return {
    person: cfg.persons[0],
    events: active[person.calendarEntityId],
    profiles: cfg.profiles,
    timeZone: cfg.timeZone,
    nowMs: Date.parse('2027-01-02T12:00:00+01:00'),
  }
}

describe('Nachtschicht und Feiertage', () => {
  it.each([
    ['start_day', '2026-12-31'],
    ['split_midnight', '2026-12-31'],
    ['end_day', '2027-01-01'],
  ] as const)(
    'prüft bei %s den passenden Feiertag, ohne den Start zu verschieben',
    (mode, start) => {
      const { person, events } = plan(mode)
      expect(person.workConfig?.nightShiftBoundaryMode).toBe(mode)
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ startDate: start, startTime: '22:00', endTime: '06:00' })
    },
  )

  it('zählt eine durchlaufende Silvesternacht nur im neuen Jahr und erst nach Feierabend als Ist', () => {
    const input = plan('end_day', { ...night, recurrence: undefined })
    expect(computeAnnualWorkSummary({ ...input, year: 2026 }).yearPeriodStats.actualWorkHours).toBe(
      0,
    )
    expect(computeAnnualWorkSummary({ ...input, year: 2027 }).yearPeriodStats.actualWorkHours).toBe(
      8,
    )
    const day = {
      ...input,
      startDate: '2027-01-01',
      endDate: '2027-01-01',
      periodKind: 'custom' as const,
    }
    expect(computePeriodWorkStats(day)).toMatchObject({
      actualWorkHours: 8,
      actualWorkDays: 1,
      targetHours: 0,
      holidayDays: 1,
    })
    expect(
      computePeriodWorkStats({ ...day, nowMs: Date.parse('2027-01-01T05:30:00+01:00') }),
    ).toMatchObject({ actualWorkHours: 0, plannedWorkHours: 8 })
  })

  it('verschiebt Tagschichten und Ausnahmen nicht auf den Folgetag', () => {
    const day = { ...night, startTime: '06:00', endTime: '14:00' }
    expect(occurs(day, '2026-12-31', 'BY', 'end_day')).toBe(true)
    expect(occurs(day, '2027-01-01', 'BY', 'end_day')).toBe(false)
    expect(plan('end_day', { ...night, exdates: ['2027-01-01'] }).events).toEqual([])
  })

  it('berücksichtigt den regionalen Feiertag für Soll und Urlaub auch ohne HA und zählt ihn nur einmal', () => {
    const date = '2027-01-06'
    const absence = {
      ...night,
      startDate: date,
      type: 'absence' as const,
      profileId: 'vacation_home',
      recurrence: undefined,
      startTime: undefined,
      endTime: undefined,
    }
    const { active } = projectPlan({ ...config, rules: [absence] }, {}, date, date)
    const input = {
      person,
      profiles: config.profiles,
      events: active[person.calendarEntityId],
      timeZone: config.timeZone,
      startDate: date,
      endDate: date,
      periodKind: 'custom' as const,
    }
    const holiday = {
      entityId: 'calendar.extra',
      name: 'Extra',
      color: '#aa4400',
      enabled: true,
      isHolidayCalendar: true,
    }
    const event: OverlayEvent = {
      id: 'three-kings',
      calendarEntityId: holiday.entityId,
      calendarName: holiday.name,
      summary: 'Dreikönigstag',
      color: holiday.color,
      startDate: date,
      endDate: date,
      isAllDay: true,
    }
    const bavaria = { ...input, holidayRegion: 'BY' as const }
    expect(computePeriodWorkStats(bavaria)).toMatchObject({
      holidayDays: 1,
      targetHours: 0,
      vacationDays: 0,
    })
    expect(
      computePeriodWorkStats({ ...bavaria, overlayEvents: [event], overlayConfigs: [holiday] })
        .holidayDays,
    ).toBe(1)
    expect(computePeriodWorkStats({ ...input, holidayRegion: 'BE' })).toMatchObject({
      holidayDays: 0,
      targetHours: 8,
      vacationDays: 1,
    })
    expect(holidayLabel(date, { overlays: [], holidayRegion: 'BY' }, [], 'de')).toBeTruthy()
    expect(holidayLabel(date, { overlays: [holiday] }, [event], 'de')).toBe(event.summary)
    expect(
      holidayLabel(date, { overlays: [{ ...holiday, enabled: false }] }, [event], 'de'),
    ).toBeUndefined()
    expect(
      holidayLabel(date, { overlays: [{ ...holiday, isHolidayCalendar: false }] }, [event], 'de'),
    ).toBeUndefined()
  })
})
