import { describe, expect, it } from 'vitest'
import { DEFAULT_PERSONS, DEFAULT_PROFILES } from '../data/defaults'
import type { CalendarShiftEvent, RotationPattern } from '../types'
import { planRotationOperations } from '../utils/rotation'

const viktor = DEFAULT_PERSONS[0]

function makeExistingVacation(startDate: string, endDate: string): CalendarShiftEvent {
  return {
    id: `vac-${startDate}`,
    uid: `vac-${startDate}`,
    calendarEntityId: viktor.calendarEntityId,
    personId: viktor.id,
    summary: 'U - Urlaub (abwesend)',
    startDate,
    endDate,
    isAllDay: true,
    isNightShift: false,
    rawStart: startDate,
    rawEnd: endDate,
    profileId: 'vacation_away',
    shortCode: 'U',
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: false,
    notes: '',
    hasStructuredPayload: true,
    rawDescription: '',
  }
}

describe('rotation planner & overwrite protection', () => {
  const pattern: RotationPattern = {
    id: 'test-rot',
    name: 'Test',
    sequence: ['early', 'early', 'late', 'late', 'night', 'night', null, null],
  }

  it('protects existing vacation days when overwriteExisting is false', () => {
    const existing = [makeExistingVacation('2026-12-22', '2026-12-24')]
    const plan = planRotationOperations({
      pattern,
      startDate: '2026-12-21',
      endDate: '2026-12-28',
      existingEventsForPerson: existing,
      overwriteExisting: false,
      person: viktor,
      profiles: DEFAULT_PROFILES,
      timeZone: 'Europe/Berlin',
      seriesId: 'rot-1',
    })

    // 21 (F), 22-24 skipped (3 days), 25 (N), 26 (N), 27-28 (null)
    expect(plan.skippedDays.map((s) => s.dateStr)).toEqual([
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
    ])
    expect(plan.deletes).toHaveLength(0)
    expect(plan.creates.map((c) => c.startDate)).toEqual([
      '2026-12-21',
      '2026-12-25',
      '2026-12-26',
    ])
  })

  it('preserves untouched outer vacation days via splitCreates when partially overwriting', () => {
    const existing = [makeExistingVacation('2026-12-20', '2026-12-25')]
    const plan = planRotationOperations({
      pattern: { id: 'p', name: 'F', sequence: ['early'] },
      startDate: '2026-12-22',
      endDate: '2026-12-23',
      existingEventsForPerson: existing,
      overwriteExisting: true,
      person: viktor,
      profiles: DEFAULT_PROFILES,
      timeZone: 'Europe/Berlin',
    })

    expect(plan.deletes).toHaveLength(1)
    expect(plan.splitCreates.map((s) => `${s.startDate}..${s.endDateInclusive}`)).toEqual([
      '2026-12-20..2026-12-21',
      '2026-12-24..2026-12-25',
    ])
    expect(plan.creates.map((c) => c.startDate)).toEqual(['2026-12-22', '2026-12-23'])
  })
})
