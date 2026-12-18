import type {
  AppLanguage,
  CalendarShiftEvent,
  DayEmptyForecast,
  DayEmptyWindow,
  HouseholdPerson,
} from '../types'
import {
  addDays,
  formatDayMonth,
  isoToZonedParts,
  zonedDateTimeToIso,
} from './timezone'

type Interval = [number, number]

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return []
  const sorted = [...intervals].sort((a, b) => a[0] - b[0])
  const merged: Interval[] = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1]
    const curr = sorted[i]
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1])
    } else {
      merged.push([curr[0], curr[1]])
    }
  }
  return merged
}

function subtractIntervals(base: Interval[], subtract: Interval[]): Interval[] {
  if (base.length === 0) return []
  if (subtract.length === 0) return base

  let result = mergeIntervals(base)
  const subs = mergeIntervals(subtract)

  for (const [subStart, subEnd] of subs) {
    const next: Interval[] = []
    for (const [bStart, bEnd] of result) {
      if (subEnd <= bStart || subStart >= bEnd) {
        next.push([bStart, bEnd])
      } else {
        if (subStart > bStart) {
          next.push([bStart, subStart])
        }
        if (subEnd < bEnd) {
          next.push([subEnd, bEnd])
        }
      }
    }
    result = next
  }

  return result
}

function intersectIntervals(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i][0], b[j][0])
    const end = Math.min(a[i][1], b[j][1])
    if (end > start) {
      out.push([start, end])
    }
    if (a[i][1] < b[j][1]) {
      i++
    } else {
      j++
    }
  }
  return out
}

function computePersonAwayIntervalsForDay(
  dateStr: string,
  dayStartMs: number,
  dayEndMs: number,
  events: CalendarShiftEvent[],
): Interval[] {
  const away: Interval[] = []
  const homeOverrides: Interval[] = []
  const prevDateStr = addDays(dateStr, -1)

  for (const ev of events) {
    if (ev.isAllDay) {
      if (ev.startDate <= dateStr && dateStr <= ev.endDate) {
        if (ev.isHomePresence) {
          homeOverrides.push([dayStartMs, dayEndMs])
        } else {
          away.push([dayStartMs, dayEndMs])
        }
      }
      continue
    }

    // Check timed events starting on dateStr or previous day (night shift tail)
    if (ev.startDate !== dateStr && ev.startDate !== prevDateStr) {
      continue
    }
    const startMs =
      ev.startTimestampMs ?? (ev.rawStart ? Date.parse(ev.rawStart) : Number.NaN)
    const endMs =
      ev.endTimestampMs ?? (ev.rawEnd ? Date.parse(ev.rawEnd) : Number.NaN)
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue

    if (ev.isHomePresence) {
      const s = Math.max(dayStartMs, startMs)
      const e = Math.min(dayEndMs, endMs)
      if (e > s) {
        homeOverrides.push([s, e])
      }
    } else {
      const effectiveStart = startMs - ev.commuteBeforeMin * 60_000
      const effectiveEnd = endMs + ev.commuteAfterMin * 60_000
      const s = Math.max(dayStartMs, effectiveStart)
      const e = Math.min(dayEndMs, effectiveEnd)
      if (e > s) {
        away.push([s, e])
      }
    }
  }

  return subtractIntervals(away, homeOverrides)
}

/**
 * Computes predicted empty-house windows on `dateStr` by intersecting
 * all household members' planned away intervals (including commute buffers
 * and overnight night-shift tails) minus explicit `isHomePresence` overrides.
 */
export function computeHouseholdEmptyWindows(
  dateStr: string,
  persons: HouseholdPerson[],
  eventsByCalendar: Record<string, CalendarShiftEvent[]>,
  timeZone: string,
  lang: AppLanguage = 'de',
): DayEmptyForecast {
  if (persons.length === 0) {
    return {
      dateStr,
      status: 'no_persons',
      windows: [],
      totalEmptyMin: 0,
      formattedLabel: lang === 'en' ? 'No persons configured' : 'Keine Personen konfiguriert',
    }
  }

  const dayStartMs = Date.parse(zonedDateTimeToIso(dateStr, '00:00', timeZone))
  const dayEndMs = Date.parse(zonedDateTimeToIso(addDays(dateStr, 1), '00:00', timeZone))

  let intersection: Interval[] | null = null

  for (const person of persons) {
    const personEvents = eventsByCalendar[person.calendarEntityId] ?? []
    const personAway = computePersonAwayIntervalsForDay(
      dateStr,
      dayStartMs,
      dayEndMs,
      personEvents,
    )
    if (intersection === null) {
      intersection = personAway
    } else {
      intersection = intersectIntervals(intersection, personAway)
    }
    if (intersection.length === 0) {
      break
    }
  }

  const finalIntervals = intersection ?? []
  const windows: DayEmptyWindow[] = finalIntervals
    .filter(([s, e]) => e - s >= 60_000)
    .map(([s, e]) => {
      const startTime = s <= dayStartMs ? '00:00' : isoToZonedParts(new Date(s).toISOString(), timeZone).time
      const endTime = e >= dayEndMs ? '24:00' : isoToZonedParts(new Date(e).toISOString(), timeZone).time
      const durationMin = Math.round((e - s) / 60_000)
      const isFullDay = s <= dayStartMs && e >= dayEndMs
      return {
        startTime,
        endTime,
        durationMin,
        isFullDay,
      }
    })

  const totalEmptyMin = windows.reduce((acc, w) => acc + w.durationMin, 0)
  const dayLabel = formatDayMonth(dateStr, lang)

  if (windows.length === 0) {
    return {
      dateStr,
      status: 'always_home',
      windows: [],
      totalEmptyMin: 0,
      formattedLabel:
        lang === 'en'
          ? `${dayLabel}: At least 1 person home`
          : `${dayLabel}: Mind. 1 Person zu Hause`,
    }
  }

  if (windows.length === 1 && windows[0].isFullDay) {
    return {
      dateStr,
      status: 'empty_full',
      windows,
      totalEmptyMin,
      formattedLabel:
        lang === 'en'
          ? `${dayLabel}: Expected empty all day`
          : `${dayLabel}: Ganztägig voraussichtlich leer`,
    }
  }

  const rangeText = windows.map((w) => `${w.startTime}–${w.endTime}`).join(', ')
  return {
    dateStr,
    status: 'empty_partial',
    windows,
    totalEmptyMin,
    formattedLabel:
      lang === 'en'
        ? `House empty ${dayLabel.split(' ')[0]} ${rangeText}`
        : `Haus leer ${dayLabel.split(' ')[0]} ${rangeText}`,
  }
}
