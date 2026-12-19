import { inferProfileCategory } from '../data/defaults'
import type { WriteEventInput } from '../services/backendTypes'
import type { CalendarShiftEvent, ShiftProfile } from '../types'
import { doesEventOwnDate } from './rotation'
import { rawHAEventToShiftEvent, splitMultiDayAllDayEvent } from './eventCodec'
import { addDays } from './timezone'

export type QuickStampAction = 'noop' | 'toggle_remove' | 'erase' | 'create' | 'replace'

export function resolveQuickStampAction(
  existingOwned: CalendarShiftEvent[],
  stampProfileId: string | 'eraser',
): QuickStampAction {
  if (stampProfileId === 'eraser') {
    return existingOwned.length === 0 ? 'noop' : 'erase'
  }
  if (existingOwned.length === 1 && existingOwned[0].profileId === stampProfileId) {
    return 'toggle_remove'
  }
  return existingOwned.length === 0 ? 'create' : 'replace'
}

export interface ApplyOptimisticStampInput {
  currentList: CalendarShiftEvent[]
  personId: string
  calendarEntityId: string
  dateStr: string
  stampProfileId: string | 'eraser'
  profiles?: ShiftProfile[]
  profile?: ShiftProfile
  writeInput?: WriteEventInput
  timeZone: string
}

export interface ApplyOptimisticStampResult {
  action: QuickStampAction
  existingOwned: CalendarShiftEvent[]
  nextList: CalendarShiftEvent[]
}

function buildTrimmedFragment(
  ev: CalendarShiftEvent,
  startDate: string,
  endDateInclusive: string,
  seq: number,
): CalendarShiftEvent {
  const endExclusive = addDays(endDateInclusive, 1)
  return {
    ...ev,
    id: `optimistic::split::${ev.personId}::${startDate}::${endDateInclusive}::${seq}`,
    uid: undefined,
    recurrenceId: undefined,
    startDate,
    endDate: endDateInclusive,
    rawStart: startDate,
    rawEnd: endExclusive,
  }
}

export function applyOptimisticStamp({
  currentList,
  personId,
  calendarEntityId,
  dateStr,
  stampProfileId,
  profiles,
  profile,
  writeInput,
  timeZone,
}: ApplyOptimisticStampInput): ApplyOptimisticStampResult {
  const absence = profile && inferProfileCategory(profile) !== 'work'
  const existingOwned = currentList.filter(
    (ev) =>
      doesEventOwnDate(ev, dateStr) &&
      (!absence ||
        inferProfileCategory(
          profiles?.find((p) => p.id === ev.profileId) ?? { id: ev.profileId },
        ) !== 'work'),
  )
  const action = resolveQuickStampAction(existingOwned, stampProfileId)

  if (action === 'noop') {
    return {
      action,
      existingOwned,
      nextList: currentList,
    }
  }

  const ownedSet = new Set(existingOwned)
  const nextList: CalendarShiftEvent[] = []
  let seq = 0

  for (const ev of currentList) {
    if (!ownedSet.has(ev)) {
      nextList.push(ev)
      continue
    }
    if (ev.isAllDay && ev.startDate !== ev.endDate) {
      const split = splitMultiDayAllDayEvent(ev, dateStr)
      if (split.before) {
        seq += 1
        nextList.push(
          buildTrimmedFragment(ev, split.before.startDate, split.before.endDate, seq),
        )
      }
      if (split.after) {
        seq += 1
        nextList.push(
          buildTrimmedFragment(ev, split.after.startDate, split.after.endDate, seq),
        )
      }
    }
  }

  if ((action === 'create' || action === 'replace') && profile && writeInput) {
    const parsed = rawHAEventToShiftEvent(
      {
        summary: writeInput.summary,
        description: writeInput.description,
        start: writeInput.isAllDay
          ? { date: writeInput.dtstart }
          : { dateTime: writeInput.dtstart },
        end: writeInput.isAllDay
          ? { date: writeInput.dtend }
          : { dateTime: writeInput.dtend },
      },
      calendarEntityId,
      personId,
      timeZone,
      [profile],
    )
    if (parsed) {
      nextList.push({
        ...parsed,
        id: `optimistic::${personId}::${dateStr}::${Date.now()}`,
      })
    }
  }

  nextList.sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.rawStart.localeCompare(b.rawStart),
  )

  return {
    action,
    existingOwned,
    nextList,
  }
}
