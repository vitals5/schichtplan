import { describe, expect, it } from 'vitest'
import {
  addDays,
  buildEventTimestamps,
  isNightShiftTimes,
  zonedDateTimeToIso,
} from '../utils/timezone'

describe('timezone & DST handling (Europe/Berlin)', () => {
  it('detects night shifts when endTime <= startTime', () => {
    expect(isNightShiftTimes('22:00', '06:00')).toBe(true)
    expect(isNightShiftTimes('23:00', '23:00')).toBe(true)
    expect(isNightShiftTimes('06:00', '14:00')).toBe(false)
  })

  it('produces exact winter (+01:00) and summer (+02:00) offsets', () => {
    expect(zonedDateTimeToIso('2026-01-15', '06:00', 'Europe/Berlin')).toBe(
      '2026-01-15T06:00:00+01:00',
    )
    expect(zonedDateTimeToIso('2026-07-15', '06:00', 'Europe/Berlin')).toBe(
      '2026-07-15T06:00:00+02:00',
    )
  })

  it('handles spring-forward DST night shift (2026-03-28 -> 2026-03-29)', () => {
    const ts = buildEventTimestamps({
      dateStr: '2026-03-28',
      isAllDay: false,
      startTime: '22:00',
      endTime: '06:00',
      timeZone: 'Europe/Berlin',
    })
    expect(ts.isNightShift).toBe(true)
    expect(ts.dtstart).toBe('2026-03-28T22:00:00+01:00')
    expect(ts.dtend).toBe('2026-03-29T06:00:00+02:00')
    expect(ts.endDateInclusive).toBe('2026-03-29')
  })

  it('handles fall-back DST night shift (2026-10-24 -> 2026-10-25)', () => {
    const ts = buildEventTimestamps({
      dateStr: '2026-10-24',
      isAllDay: false,
      startTime: '22:00',
      endTime: '06:00',
      timeZone: 'Europe/Berlin',
    })
    expect(ts.isNightShift).toBe(true)
    expect(ts.dtstart).toBe('2026-10-24T22:00:00+02:00')
    expect(ts.dtend).toBe('2026-10-25T06:00:00+01:00')
  })

  it('uses exclusive RFC 5545 dtend for all-day events', () => {
    const single = buildEventTimestamps({
      dateStr: '2026-12-18',
      isAllDay: true,
      timeZone: 'Europe/Berlin',
    })
    expect(single.dtstart).toBe('2026-12-18')
    expect(single.dtend).toBe('2026-12-19')

    const multi = buildEventTimestamps({
      dateStr: '2026-12-20',
      endDateInclusive: '2026-12-24',
      isAllDay: true,
      timeZone: 'Europe/Berlin',
    })
    expect(multi.dtstart).toBe('2026-12-20')
    expect(multi.dtend).toBe('2026-12-25')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})
