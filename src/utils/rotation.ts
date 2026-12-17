import type {
  CalendarShiftEvent,
  HouseholdPerson,
  RotationPattern,
  ShiftProfile,
} from '../types'
import { addDays, buildEventTimestamps, diffDays } from './timezone'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  serializeShiftPayload,
  trimAllDayEventExcludingDates,
} from './eventCodec'

export interface PlannedWritePayload {
  summary: string
  description: string
  isAllDay: boolean
  dtstart: string
  dtend: string
  startDate: string
  endDateInclusive: string
  endDateExclusive?: string
}

export interface PlannedBatchPlan {
  /** Individual dates handled */
  creates: PlannedWritePayload[]
  deletes: CalendarShiftEvent[]
  /** Remaining segments of partially overwritten multi-day all-day events */
  splitCreates: PlannedWritePayload[]
  createdCount: number
  replacedCount: number
  clearedCount: number
  skippedDays: Array<{ dateStr: string; reason: string; existingSummary: string }>
}

/**
 * Returns true if the event is owned by `dateStr`.
 * - All-day events own every date in [startDate, endDate]
 * - Timed events (including night shifts) own ONLY `startDate` so the next morning
 *   remains free for the next shift or isn't falsely treated as occupied.
 */
export function doesEventOwnDate(event: CalendarShiftEvent, dateStr: string): boolean {
  if (event.isAllDay) {
    return event.startDate <= dateStr && dateStr <= event.endDate
  }
  return event.startDate === dateStr
}

function buildPayloadFromExistingTrimmed(
  ev: CalendarShiftEvent,
  startDate: string,
  endDateInclusive: string,
  timeZone: string,
): PlannedWritePayload {
  const ts = buildEventTimestamps({
    dateStr: startDate,
    endDateInclusive,
    isAllDay: true,
    timeZone,
  })
  const payload = buildShiftDescriptionPayload({
    profileId: ev.profileId,
    personId: ev.personId,
    shortCode: ev.shortCode,
    commuteBeforeMin: ev.commuteBeforeMin,
    commuteAfterMin: ev.commuteAfterMin,
    isHomePresence: ev.isHomePresence,
    isAllDay: true,
    notes: ev.notes,
    seriesId: ev.seriesId,
  })
  return {
    summary: ev.summary,
    description: serializeShiftPayload(payload),
    isAllDay: true,
    dtstart: ts.dtstart,
    dtend: ts.dtend,
    startDate: ts.startDate,
    endDateInclusive: ts.endDateInclusive,
    endDateExclusive: ts.endDateExclusive,
  }
}

function buildPayloadForProfileDay(
  profile: ShiftProfile,
  person: HouseholdPerson,
  startDate: string,
  endDateInclusive: string,
  timeZone: string,
  notes: string,
  seriesId?: string,
): PlannedWritePayload {
  const commuteBefore =
    profile.isAllDay || profile.isHomePresence
      ? 0
      : profile.commuteBeforeMin
  const commuteAfter =
    profile.isAllDay || profile.isHomePresence
      ? 0
      : profile.commuteAfterMin

  const ts = buildEventTimestamps({
    dateStr: startDate,
    endDateInclusive,
    isAllDay: profile.isAllDay,
    startTime: profile.startTime,
    endTime: profile.endTime,
    timeZone,
  })

  const payload = buildShiftDescriptionPayload({
    profileId: profile.id,
    personId: person.id,
    shortCode: profile.shortCode,
    commuteBeforeMin: commuteBefore,
    commuteAfterMin: commuteAfter,
    isHomePresence: profile.isHomePresence,
    isAllDay: profile.isAllDay,
    notes,
    seriesId,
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

function computeDeleteAndSplitList(
  existingEvents: CalendarShiftEvent[],
  overwrittenDates: Set<string>,
  timeZone: string,
): { deletes: CalendarShiftEvent[]; splitCreates: PlannedWritePayload[] } {
  const deletes: CalendarShiftEvent[] = []
  const splitCreates: PlannedWritePayload[] = []

  if (overwrittenDates.size === 0) {
    return { deletes, splitCreates }
  }

  for (const ev of existingEvents) {
    if (ev.isAllDay) {
      let touches = false
      for (const d of overwrittenDates) {
        if (ev.startDate <= d && d <= ev.endDate) {
          touches = true
          break
        }
      }
      if (touches) {
        deletes.push(ev)
        const remaining = trimAllDayEventExcludingDates(ev, overwrittenDates)
        for (const seg of remaining) {
          splitCreates.push(
            buildPayloadFromExistingTrimmed(ev, seg.startDate, seg.endDate, timeZone),
          )
        }
      }
    } else if (overwrittenDates.has(ev.startDate)) {
      deletes.push(ev)
    }
  }

  return { deletes, splitCreates }
}

export interface PlanRotationInput {
  pattern: RotationPattern
  startDate: string
  endDate: string
  existingEventsForPerson: CalendarShiftEvent[]
  overwriteExisting: boolean
  person: HouseholdPerson
  profiles: ShiftProfile[]
  timeZone: string
  seriesId?: string
}

export function planRotationOperations(input: PlanRotationInput): PlannedBatchPlan {
  const totalDays = Math.min(366, Math.max(0, diffDays(input.startDate, input.endDate) + 1))
  const creates: PlannedWritePayload[] = []
  const skippedDays: Array<{ dateStr: string; reason: string; existingSummary: string }> = []
  const overwrittenDates = new Set<string>()
  let replacedCount = 0
  let clearedCount = 0

  if (totalDays === 0 || input.pattern.sequence.length === 0) {
    return {
      creates: [],
      deletes: [],
      splitCreates: [],
      createdCount: 0,
      replacedCount: 0,
      clearedCount: 0,
      skippedDays: [],
    }
  }

  for (let i = 0; i < totalDays; i++) {
    const dateStr = addDays(input.startDate, i)
    const profileId = input.pattern.sequence[i % input.pattern.sequence.length]
    const existingOnDay = input.existingEventsForPerson.filter((ev) =>
      doesEventOwnDate(ev, dateStr),
    )

    if (profileId === null) {
      if (input.overwriteExisting && existingOnDay.length > 0) {
        overwrittenDates.add(dateStr)
        clearedCount += 1
      }
      continue
    }

    const profile = input.profiles.find((p) => p.id === profileId)
    if (!profile) continue

    if (existingOnDay.length > 0 && !input.overwriteExisting) {
      skippedDays.push({
        dateStr,
        reason: 'Bestehender Eintrag geschützt',
        existingSummary: existingOnDay.map((e) => e.summary).join(', '),
      })
      continue
    }

    if (existingOnDay.length > 0 && input.overwriteExisting) {
      overwrittenDates.add(dateStr)
      replacedCount += 1
    }

    creates.push(
      buildPayloadForProfileDay(
        profile,
        input.person,
        dateStr,
        dateStr,
        input.timeZone,
        '',
        input.seriesId,
      ),
    )
  }

  const { deletes, splitCreates } = computeDeleteAndSplitList(
    input.existingEventsForPerson,
    overwrittenDates,
    input.timeZone,
  )

  return {
    creates,
    deletes,
    splitCreates,
    createdCount: creates.length - replacedCount,
    replacedCount,
    clearedCount,
    skippedDays,
  }
}

export interface PlanRangeInput {
  profile: ShiftProfile
  startDate: string
  endDate: string
  existingEventsForPerson: CalendarShiftEvent[]
  overwriteExisting: boolean
  person: HouseholdPerson
  timeZone: string
  notes?: string
  seriesId?: string
}

export function planRangeOperations(input: PlanRangeInput): PlannedBatchPlan {
  const totalDays = Math.min(366, Math.max(0, diffDays(input.startDate, input.endDate) + 1))
  const creates: PlannedWritePayload[] = []
  const skippedDays: Array<{ dateStr: string; reason: string; existingSummary: string }> = []
  const overwrittenDates = new Set<string>()
  const freeDates: string[] = []
  let replacedCount = 0

  if (totalDays === 0) {
    return {
      creates: [],
      deletes: [],
      splitCreates: [],
      createdCount: 0,
      replacedCount: 0,
      clearedCount: 0,
      skippedDays: [],
    }
  }

  for (let i = 0; i < totalDays; i++) {
    const dateStr = addDays(input.startDate, i)
    const existingOnDay = input.existingEventsForPerson.filter((ev) =>
      doesEventOwnDate(ev, dateStr),
    )

    if (existingOnDay.length > 0 && !input.overwriteExisting) {
      skippedDays.push({
        dateStr,
        reason: 'Bestehender Eintrag geschützt',
        existingSummary: existingOnDay.map((e) => e.summary).join(', '),
      })
      continue
    }

    if (existingOnDay.length > 0 && input.overwriteExisting) {
      overwrittenDates.add(dateStr)
      replacedCount += 1
    }

    freeDates.push(dateStr)
  }

  if (input.profile.isAllDay) {
    // Group contiguous free dates into clean multi-day all-day events
    let segStart: string | null = null
    let prevDate: string | null = null
    for (const d of freeDates) {
      if (!segStart) {
        segStart = d
        prevDate = d
      } else if (prevDate && addDays(prevDate, 1) === d) {
        prevDate = d
      } else {
        creates.push(
          buildPayloadForProfileDay(
            input.profile,
            input.person,
            segStart,
            prevDate ?? segStart,
            input.timeZone,
            input.notes ?? '',
            input.seriesId,
          ),
        )
        segStart = d
        prevDate = d
      }
    }
    if (segStart) {
      creates.push(
        buildPayloadForProfileDay(
          input.profile,
          input.person,
          segStart,
          prevDate ?? segStart,
          input.timeZone,
          input.notes ?? '',
          input.seriesId,
        ),
      )
    }
  } else {
    for (const d of freeDates) {
      creates.push(
        buildPayloadForProfileDay(
          input.profile,
          input.person,
          d,
          d,
          input.timeZone,
          input.notes ?? '',
          input.seriesId,
        ),
      )
    }
  }

  const { deletes, splitCreates } = computeDeleteAndSplitList(
    input.existingEventsForPerson,
    overwrittenDates,
    input.timeZone,
  )

  return {
    creates,
    deletes,
    splitCreates,
    createdCount: freeDates.length - replacedCount,
    replacedCount,
    clearedCount: 0,
    skippedDays,
  }
}
