import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES } from '../data/defaults'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  CONFIG_SENTINEL_SUMMARY,
  parseShiftPayload,
  rawHAEventToShiftEvent,
  serializeShiftPayload,
  splitMultiDayAllDayEvent,
} from '../utils/eventCodec'
import { doesEventOwnDate } from '../utils/rotation'

describe('eventCodec & Section 2.5 HA schema', () => {
  it('generates exact Section 2.5 JSON payload for away shift', () => {
    const payload = buildShiftDescriptionPayload({
      profileId: 'early',
      personId: 'viktor',
      shortCode: 'F',
      commuteBeforeMin: 25,
      commuteAfterMin: 25,
      isHomePresence: false,
      isAllDay: false,
      notes: '',
    })

    expect(payload).toEqual({
      schema: 1,
      profileId: 'early',
      personId: 'viktor',
      shortCode: 'F',
      commuteBeforeMin: 25,
      commuteAfterMin: 25,
      isHomePresence: false,
      plannedAwayStartOffsetMin: -25,
      plannedAwayEndOffsetMin: 25,
      notes: '',
    })

    expect(buildShiftSummary('F', 'Frühschicht')).toBe('F - Frühschicht')
    expect(parseShiftPayload(serializeShiftPayload(payload))).toEqual(payload)
  })

  it('sets zero away offsets when isHomePresence is true', () => {
    const payload = buildShiftDescriptionPayload({
      profileId: 'vacation_home',
      personId: 'anna',
      shortCode: 'UH',
      commuteBeforeMin: 20,
      commuteAfterMin: 20,
      isHomePresence: true,
      isAllDay: true,
      notes: 'Bleibe zu Hause',
    })
    expect(payload.commuteBeforeMin).toBe(0)
    expect(payload.commuteAfterMin).toBe(0)
    expect(payload.plannedAwayStartOffsetMin).toBe(0)
    expect(payload.plannedAwayEndOffsetMin).toBe(0)
  })

  it('parses night shift without double-counting the following morning', () => {
    const payload = buildShiftDescriptionPayload({
      profileId: 'night',
      personId: 'viktor',
      shortCode: 'N',
      commuteBeforeMin: 25,
      commuteAfterMin: 25,
      isHomePresence: false,
      isAllDay: false,
    })

    const parsed = rawHAEventToShiftEvent(
      {
        uid: 'night-uid-1',
        summary: 'N - Nachtschicht',
        description: serializeShiftPayload(payload),
        start: { dateTime: '2026-03-28T22:00:00+01:00' },
        end: { dateTime: '2026-03-29T06:00:00+02:00' },
      },
      'calendar.schicht_viktor',
      'viktor',
      'Europe/Berlin',
      DEFAULT_PROFILES,
    )

    expect(parsed).not.toBeNull()
    expect(parsed!.isNightShift).toBe(true)
    expect(parsed!.startDate).toBe('2026-03-28')
    expect(parsed!.endDate).toBe('2026-03-29')
    expect(doesEventOwnDate(parsed!, '2026-03-28')).toBe(true)
    expect(doesEventOwnDate(parsed!, '2026-03-29')).toBe(false)
  })

  it('ignores sentinel config events and splits multi-day all-day events cleanly', () => {
    const sentinel = rawHAEventToShiftEvent(
      {
        uid: 'cfg-1',
        summary: CONFIG_SENTINEL_SUMMARY,
        description: '{}',
        start: { date: '2000-01-01' },
        end: { date: '2000-01-02' },
      },
      'calendar.schicht_viktor',
      'viktor',
      'Europe/Berlin',
    )
    expect(sentinel).toBeNull()

    const vac = rawHAEventToShiftEvent(
      {
        uid: 'vac-1',
        summary: 'U - Urlaub (abwesend)',
        description: '',
        start: { date: '2026-12-20' },
        end: { date: '2026-12-25' },
      },
      'calendar.schicht_viktor',
      'viktor',
      'Europe/Berlin',
    )!

    expect(vac.startDate).toBe('2026-12-20')
    expect(vac.endDate).toBe('2026-12-24')

    const split = splitMultiDayAllDayEvent(vac, '2026-12-22')
    expect(split.before).toEqual({ startDate: '2026-12-20', endDate: '2026-12-21' })
    expect(split.after).toEqual({ startDate: '2026-12-23', endDate: '2026-12-24' })
  })
})
