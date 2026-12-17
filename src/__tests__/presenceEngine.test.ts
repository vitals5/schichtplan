import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HEATING_CONFIG,
  DEFAULT_PERSONS,
  DEFAULT_PROFILES,
} from '../data/defaults'
import type { CalendarShiftEvent } from '../types'
import {
  buildShiftDescriptionPayload,
  rawHAEventToShiftEvent,
  serializeShiftPayload,
} from '../utils/eventCodec'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { buildEventTimestamps, zonedDateTimeToIso } from '../utils/timezone'

function makeEvent(
  personId: string,
  calendarEntityId: string,
  profileId: string,
  dateStr: string,
  endDateInclusive?: string,
): CalendarShiftEvent {
  const profile = DEFAULT_PROFILES.find((p) => p.id === profileId)!
  const ts = buildEventTimestamps({
    dateStr,
    endDateInclusive: endDateInclusive ?? dateStr,
    isAllDay: profile.isAllDay,
    startTime: profile.startTime,
    endTime: profile.endTime,
    timeZone: 'Europe/Berlin',
  })
  const payload = buildShiftDescriptionPayload({
    profileId: profile.id,
    personId,
    shortCode: profile.shortCode,
    commuteBeforeMin: profile.commuteBeforeMin,
    commuteAfterMin: profile.commuteAfterMin,
    isHomePresence: profile.isHomePresence,
    isAllDay: profile.isAllDay,
  })
  return rawHAEventToShiftEvent(
    {
      uid: `${personId}-${dateStr}-${profileId}`,
      summary: `${profile.shortCode} - ${profile.name}`,
      description: serializeShiftPayload(payload),
      start: profile.isAllDay ? { date: ts.dtstart } : { dateTime: ts.dtstart },
      end: profile.isAllDay ? { date: ts.dtend } : { dateTime: ts.dtend },
    },
    calendarEntityId,
    personId,
    'Europe/Berlin',
    DEFAULT_PROFILES,
  )!
}

function berlinMs(dateStr: string, timeStr: string): number {
  return Date.parse(zonedDateTimeToIso(dateStr, timeStr, 'Europe/Berlin'))
}

describe('presenceEngine Stage 2 lookahead & heating state logic', () => {
  const [viktor, anna] = DEFAULT_PERSONS

  it('transitions cleanly through Komfort -> Absenkung -> Wiederaufheizen', () => {
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'early', '2026-12-18'),
      ],
    }
    const realStates = { 'person.viktor': 'not_home', 'person.anna': 'not_home' }

    // 05:00 CET: both still at home (commute starts 05:35)
    const beforeDep = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '05:00'),
      persons: [viktor, anna],
      eventsByCalendar: events,
      realPersonStates: realStates,
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(beforeDep.isPlannedEmptyNow).toBe(false)
    expect(beforeDep.heatingStatus).toBe('Komfort')
    expect(beforeDep.minutesUntilDeparture).toBe(35)
    expect(beforeDep.currentOrNextDurationMin).toBe(530)

    // 10:00 CET: mid-shift -> Absenkung
    const midShift = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '10:00'),
      persons: [viktor, anna],
      eventsByCalendar: events,
      realPersonStates: realStates,
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(midShift.isPlannedEmptyNow).toBe(true)
    expect(midShift.heatingStatus).toBe('Absenkung')
    expect(midShift.currentOrNextDurationMin).toBe(530)
    expect(midShift.minutesUntilReturn).toBe(265)

    // 13:45 CET: 40 min before 14:25 return -> Wiederaufheizen (total dur 530 >= 90)
    const preheat = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '13:45'),
      persons: [viktor, anna],
      eventsByCalendar: events,
      realPersonStates: realStates,
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(preheat.isPlannedEmptyNow).toBe(true)
    expect(preheat.currentOrNextDurationMin).toBe(530)
    expect(preheat.minutesUntilReturn).toBe(40)
    expect(preheat.heatingStatus).toBe('Wiederaufheizen')
  })

  it('gives real person.* home presence immediate priority over planned empty phase', () => {
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'early', '2026-12-18'),
      ],
    }

    const res = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '10:00'),
      persons: [viktor, anna],
      eventsByCalendar: events,
      realPersonStates: { 'person.viktor': 'home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })

    expect(res.isPlannedEmptyNow).toBe(true)
    expect(res.isAnyoneRealHome).toBe(true)
    expect(res.realPresenceOverrideActive).toBe(true)
    expect(res.heatingStatus).toBe('Komfort')
  })

  it('keeps Komfort (Durchheizen) during short gaps below minSetbackDurationMin', () => {
    // Viktor Früh 05:35-14:25 + Anna Spät 13:35-22:25 => 50 min overlap (< 90 min default)
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'late', '2026-12-18'),
      ],
    }

    const res = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '13:50'),
      persons: [viktor, anna],
      eventsByCalendar: events,
      realPersonStates: { 'person.viktor': 'not_home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })

    expect(res.isPlannedEmptyNow).toBe(true)
    expect(res.currentOrNextDurationMin).toBe(50)
    expect(res.heatingStatus).toBe('Komfort')
    expect(res.heatingReason).toContain('Durchheizen')
  })

  it('detects Urlaub_abwesend when everyone is away on all-day vacation, but Absenkung when mixed with normal shift', () => {
    const bothVacation = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-20', '12:00'),
      persons: [viktor, anna],
      eventsByCalendar: {
        [viktor.calendarEntityId]: [
          makeEvent(viktor.id, viktor.calendarEntityId, 'vacation_away', '2026-12-20', '2026-12-21'),
        ],
        [anna.calendarEntityId]: [
          makeEvent(anna.id, anna.calendarEntityId, 'vacation_away', '2026-12-20', '2026-12-21'),
        ],
      },
      realPersonStates: { 'person.viktor': 'not_home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(bothVacation.heatingStatus).toBe('Urlaub_abwesend')

    const mixedShiftAndVac = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-20', '10:00'),
      persons: [viktor, anna],
      eventsByCalendar: {
        [viktor.calendarEntityId]: [
          makeEvent(viktor.id, viktor.calendarEntityId, 'vacation_away', '2026-12-20', '2026-12-21'),
        ],
        [anna.calendarEntityId]: [
          makeEvent(anna.id, anna.calendarEntityId, 'early', '2026-12-20'),
        ],
      },
      realPersonStates: { 'person.viktor': 'not_home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(mixedShiftAndVac.isPlannedEmptyNow).toBe(true)
    expect(mixedShiftAndVac.currentOrNextDurationMin).toBe(530)
    expect(mixedShiftAndVac.heatingStatus).toBe('Absenkung')
  })

  it('handles night-shift midnight rollover and respects isHomePresence protection', () => {
    const nightEvents = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'night', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'night', '2026-12-18'),
      ],
    }

    const nightRes = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-19', '02:30'),
      persons: [viktor, anna],
      eventsByCalendar: nightEvents,
      realPersonStates: { 'person.viktor': 'not_home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(nightRes.isPlannedEmptyNow).toBe(true)
    expect(nightRes.heatingStatus).toBe('Absenkung')
    expect(nightRes.currentOrNextDurationMin).toBe(530)

    const homeProtRes = computeStage2Snapshot({
      nowMs: berlinMs('2026-12-18', '10:00'),
      persons: [viktor, anna],
      eventsByCalendar: {
        [viktor.calendarEntityId]: [
          makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
        ],
        [anna.calendarEntityId]: [
          makeEvent(anna.id, anna.calendarEntityId, 'vacation_home', '2026-12-18'),
        ],
      },
      realPersonStates: { 'person.viktor': 'not_home', 'person.anna': 'not_home' },
      heating: DEFAULT_HEATING_CONFIG,
      timeZone: 'Europe/Berlin',
    })
    expect(homeProtRes.isPlannedEmptyNow).toBe(false)
    expect(homeProtRes.heatingStatus).toBe('Komfort')
  })
})
