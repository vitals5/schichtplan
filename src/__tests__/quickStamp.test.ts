import { describe, expect, it } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import type { WriteEventInput } from '../services/backendTypes'
import type { CalendarShiftEvent, ShiftProfile } from '../types'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  rawHAEventToShiftEvent,
  serializeShiftPayload,
} from '../utils/eventCodec'
import { applyOptimisticStamp, resolveQuickStampAction } from '../utils/quickStamp'
import { buildEventTimestamps } from '../utils/timezone'

function makeWriteInput(
  profile: ShiftProfile,
  personId: string,
  startDate: string,
  endDateInclusive = startDate,
): WriteEventInput {
  const ts = buildEventTimestamps({
    dateStr: startDate,
    endDateInclusive,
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
    notes: '',
  })
  return {
    summary: buildShiftSummary(profile.shortCode, profile.name),
    description: serializeShiftPayload(payload),
    isAllDay: profile.isAllDay,
    dtstart: ts.dtstart,
    dtend: ts.dtend,
    startDate: ts.startDate,
    endDateInclusive: ts.endDateInclusive,
    endDateExclusive: ts.endDateExclusive,
  }
}

describe('quickStamp helper (Schnell-Modus)', () => {
  const cfg = createDefaultAppConfig()
  const early = cfg.profiles.find((p) => p.id === 'early')!
  const late = cfg.profiles.find((p) => p.id === 'late')!
  const night = cfg.profiles.find((p) => p.id === 'night')!
  const vacation = cfg.profiles.find((p) => p.id === 'vacation_away')!

  it('creates an optimistic shift on an empty day including night-shift rollover', () => {
    const writeInput = makeWriteInput(night, 'viktor', '2026-12-26')
    const res = applyOptimisticStamp({
      currentList: [],
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-26',
      stampProfileId: night.id,
      profile: night,
      writeInput,
      timeZone: 'Europe/Berlin',
    })

    expect(res.action).toBe('create')
    expect(res.existingOwned).toHaveLength(0)
    expect(res.nextList).toHaveLength(1)
    expect(res.nextList[0].profileId).toBe('night')
    expect(res.nextList[0].startDate).toBe('2026-12-26')
    expect(res.nextList[0].endDate).toBe('2026-12-27')
    expect(res.nextList[0].isNightShift).toBe(true)
  })

  it('toggles off an identical existing shift with one tap', () => {
    const writeInput = makeWriteInput(early, 'viktor', '2026-12-26')
    const first = applyOptimisticStamp({
      currentList: [],
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-26',
      stampProfileId: early.id,
      profile: early,
      writeInput,
      timeZone: 'Europe/Berlin',
    })
    expect(first.nextList).toHaveLength(1)

    const second = applyOptimisticStamp({
      currentList: first.nextList,
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-26',
      stampProfileId: early.id,
      profile: early,
      writeInput,
      timeZone: 'Europe/Berlin',
    })

    expect(second.action).toBe('toggle_remove')
    expect(second.existingOwned).toHaveLength(1)
    expect(second.nextList).toHaveLength(0)
  })

  it('replaces a different shift on the same day directly', () => {
    const earlyInput = makeWriteInput(early, 'viktor', '2026-12-26')
    const lateInput = makeWriteInput(late, 'viktor', '2026-12-26')
    const first = applyOptimisticStamp({
      currentList: [],
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-26',
      stampProfileId: early.id,
      profile: early,
      writeInput: earlyInput,
      timeZone: 'Europe/Berlin',
    })

    const replaced = applyOptimisticStamp({
      currentList: first.nextList,
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-26',
      stampProfileId: late.id,
      profile: late,
      writeInput: lateInput,
      timeZone: 'Europe/Berlin',
    })

    expect(replaced.action).toBe('replace')
    expect(replaced.nextList).toHaveLength(1)
    expect(replaced.nextList[0].profileId).toBe('late')
    expect(replaced.nextList[0].shortCode).toBe(late.shortCode)
  })

  it('splits a 5-day all-day vacation when stamping or erasing the middle day', () => {
    const vacInput = makeWriteInput(vacation, 'viktor', '2026-12-21', '2026-12-25')
    const vacEvent = rawHAEventToShiftEvent(
      {
        uid: 'vac-1',
        summary: vacInput.summary,
        description: vacInput.description,
        start: { date: vacInput.dtstart },
        end: { date: vacInput.dtend },
      },
      'calendar.schicht_viktor',
      'viktor',
      'Europe/Berlin',
      cfg.profiles,
    ) as CalendarShiftEvent

    const earlyInput = makeWriteInput(early, 'viktor', '2026-12-23')
    const stamped = applyOptimisticStamp({
      currentList: [vacEvent],
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-23',
      stampProfileId: early.id,
      profile: early,
      writeInput: earlyInput,
      timeZone: 'Europe/Berlin',
    })

    expect(stamped.action).toBe('replace')
    expect(stamped.nextList).toHaveLength(3)
    expect(stamped.nextList[0]).toMatchObject({
      profileId: 'vacation_away',
      startDate: '2026-12-21',
      endDate: '2026-12-22',
    })
    expect(stamped.nextList[1]).toMatchObject({
      profileId: 'early',
      startDate: '2026-12-23',
    })
    expect(stamped.nextList[2]).toMatchObject({
      profileId: 'vacation_away',
      startDate: '2026-12-24',
      endDate: '2026-12-25',
    })

    const erased = applyOptimisticStamp({
      currentList: [vacEvent],
      personId: 'viktor',
      calendarEntityId: 'calendar.schicht_viktor',
      dateStr: '2026-12-23',
      stampProfileId: 'eraser',
      timeZone: 'Europe/Berlin',
    })

    expect(erased.action).toBe('erase')
    expect(erased.nextList).toHaveLength(2)
    expect(erased.nextList[0].endDate).toBe('2026-12-22')
    expect(erased.nextList[1].startDate).toBe('2026-12-24')
  })

  it('treats eraser on an empty day as noop', () => {
    expect(resolveQuickStampAction([], 'eraser')).toBe('noop')
  })
})
