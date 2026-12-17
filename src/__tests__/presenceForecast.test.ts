import { describe, expect, it } from 'vitest'
import { DEFAULT_PERSONS, DEFAULT_PROFILES } from '../data/defaults'
import type { CalendarShiftEvent } from '../types'
import { rawHAEventToShiftEvent, serializeShiftPayload, buildShiftDescriptionPayload } from '../utils/eventCodec'
import { computeHouseholdEmptyWindows } from '../utils/presenceForecast'
import { buildEventTimestamps } from '../utils/timezone'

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

describe('presenceForecast household empty-window calculation', () => {
  it('computes intersection including commute offsets across household members', () => {
    const [viktor, anna] = DEFAULT_PERSONS
    // Viktor: Früh 06:00-14:00 +/- 25m -> away 05:35-14:25
    // Anna: Spät 14:00-22:00 +/- 25m -> away 13:35-22:25
    // Overlap: 13:35 - 14:25 (50 Min.)
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'late', '2026-12-18'),
      ],
    }

    const res = computeHouseholdEmptyWindows(
      '2026-12-18',
      [viktor, anna],
      events,
      'Europe/Berlin',
    )
    expect(res.status).toBe('empty_partial')
    expect(res.windows).toEqual([
      {
        startTime: '13:35',
        endTime: '14:25',
        durationMin: 50,
        isFullDay: false,
      },
    ])
  })

  it('keeps house occupied when one person has Homeoffice or Urlaub (zu Hause)', () => {
    const [viktor, anna] = DEFAULT_PERSONS
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'early', '2026-12-18'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'vacation_home', '2026-12-18'),
      ],
    }

    const res = computeHouseholdEmptyWindows(
      '2026-12-18',
      [viktor, anna],
      events,
      'Europe/Berlin',
    )
    expect(res.status).toBe('always_home')
    expect(res.windows).toHaveLength(0)
  })

  it('handles overnight night-shift spillover + commute on the following morning', () => {
    const [viktor, anna] = DEFAULT_PERSONS
    // Viktor: Nacht 22:00 on Dec 17 -> 06:00 on Dec 18 (+25m -> 06:25)
    // Anna: Früh 06:00-14:00 on Dec 18 (-25m -> starts away at 05:35)
    // Overlap on Dec 18 morning: 05:35 - 06:25 (50 Min.)
    const events = {
      [viktor.calendarEntityId]: [
        makeEvent(viktor.id, viktor.calendarEntityId, 'night', '2026-12-17'),
      ],
      [anna.calendarEntityId]: [
        makeEvent(anna.id, anna.calendarEntityId, 'early', '2026-12-18'),
      ],
    }

    const res = computeHouseholdEmptyWindows(
      '2026-12-18',
      [viktor, anna],
      events,
      'Europe/Berlin',
    )
    expect(res.status).toBe('empty_partial')
    expect(res.windows[0]).toEqual({
      startTime: '05:35',
      endTime: '06:25',
      durationMin: 50,
      isFullDay: false,
    })
  })
})
