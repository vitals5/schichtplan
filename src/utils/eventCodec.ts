import type {
  AppConfig,
  CalendarShiftEvent,
  OverlayCalendarConfig,
  OverlayEvent,
  RawHACalendarEvent,
  ShiftEventDescriptionPayload,
  ShiftProfile,
} from '../types'
import { addDays, isoToZonedParts, isNightShiftTimes, zonedDateTimeToIso } from './timezone'

export const CONFIG_SENTINEL_SUMMARY = '__SCHICHTPLAN_PWA_CONFIG__'
export const CONFIG_SENTINEL_DATE = '2000-01-01'

export function buildShiftSummary(shortCode: string, name: string): string {
  const code = shortCode.trim()
  const title = name.trim()
  if (!code) return title
  if (!title) return code
  return `${code} - ${title}`
}

export interface BuildPayloadInput {
  profileId: string
  personId: string
  shortCode: string
  commuteBeforeMin: number
  commuteAfterMin: number
  isHomePresence: boolean
  isAllDay: boolean
  notes?: string
  seriesId?: string
  breakMin?: number
}

export function buildShiftDescriptionPayload(
  input: BuildPayloadInput,
): ShiftEventDescriptionPayload {
  const before = input.isAllDay ? 0 : Math.max(0, Math.round(input.commuteBeforeMin))
  const after = input.isAllDay ? 0 : Math.max(0, Math.round(input.commuteAfterMin))
  const isHome = Boolean(input.isHomePresence)

  const payload: ShiftEventDescriptionPayload = {
    schema: 1,
    profileId: input.profileId,
    personId: input.personId,
    shortCode: input.shortCode.trim(),
    commuteBeforeMin: before,
    commuteAfterMin: after,
    isHomePresence: isHome,
    plannedAwayStartOffsetMin: isHome || input.isAllDay ? 0 : -before,
    plannedAwayEndOffsetMin: isHome || input.isAllDay ? 0 : after,
    notes: input.notes ?? '',
  }

  if (input.seriesId) {
    payload.seriesId = input.seriesId
  }

  if (!input.isAllDay && typeof input.breakMin === 'number' && Number.isFinite(input.breakMin)) {
    const cleanBreak = Math.max(0, Math.round(input.breakMin))
    if (cleanBreak > 0) {
      payload.breakMin = cleanBreak
    }
  }

  return payload
}

export function serializeShiftPayload(payload: ShiftEventDescriptionPayload): string {
  return JSON.stringify(payload, null, 2)
}

export function parseShiftPayload(
  description?: string | null,
): ShiftEventDescriptionPayload | null {
  if (!description) return null
  const trimmed = description.trim()
  if (!trimmed.startsWith('{')) return null

  try {
    const parsed = JSON.parse(trimmed) as Partial<ShiftEventDescriptionPayload>
    if (
      parsed &&
      parsed.schema === 1 &&
      typeof parsed.profileId === 'string' &&
      typeof parsed.personId === 'string' &&
      typeof parsed.shortCode === 'string'
    ) {
      return {
        schema: 1,
        profileId: parsed.profileId,
        personId: parsed.personId,
        shortCode: parsed.shortCode,
        commuteBeforeMin:
          typeof parsed.commuteBeforeMin === 'number' ? parsed.commuteBeforeMin : 0,
        commuteAfterMin:
          typeof parsed.commuteAfterMin === 'number' ? parsed.commuteAfterMin : 0,
        isHomePresence: Boolean(parsed.isHomePresence),
        plannedAwayStartOffsetMin:
          typeof parsed.plannedAwayStartOffsetMin === 'number'
            ? parsed.plannedAwayStartOffsetMin
            : 0,
        plannedAwayEndOffsetMin:
          typeof parsed.plannedAwayEndOffsetMin === 'number'
            ? parsed.plannedAwayEndOffsetMin
            : 0,
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
        ...(typeof parsed.seriesId === 'string' && parsed.seriesId
          ? { seriesId: parsed.seriesId }
          : {}),
        ...(typeof parsed.breakMin === 'number' &&
        Number.isFinite(parsed.breakMin) &&
        parsed.breakMin >= 0
          ? { breakMin: Math.round(parsed.breakMin) }
          : {}),
      }
    }
  } catch {
    return null
  }
  return null
}

function inferShortCodeFromSummary(summary: string): string {
  const dashIdx = summary.indexOf(' - ')
  if (dashIdx > 0 && dashIdx <= 4) {
    return summary.slice(0, dashIdx).trim()
  }
  return summary.trim().slice(0, 3).toUpperCase() || '?'
}

export function rawHAEventToShiftEvent(
  raw: RawHACalendarEvent,
  calendarEntityId: string,
  personId: string,
  timeZone: string,
  profiles: ShiftProfile[] = [],
): CalendarShiftEvent | null {
  if (raw.summary === CONFIG_SENTINEL_SUMMARY) {
    return null
  }

  const rawDescription = raw.description ?? ''
  const payload = parseShiftPayload(rawDescription)
  const isAllDay = Boolean(raw.start.date && !raw.start.dateTime)

  let startDate: string
  let endDate: string
  let startTime: string | undefined
  let endTime: string | undefined
  let isNightShift = false
  let rawStart: string
  let rawEnd: string
  let startTimestampMs: number | undefined
  let endTimestampMs: number | undefined

  if (isAllDay && raw.start.date) {
    startDate = raw.start.date
    rawStart = raw.start.date
    rawEnd = raw.end.date ?? addDays(startDate, 1)
    const inclusiveEnd = addDays(rawEnd, -1)
    endDate = inclusiveEnd < startDate ? startDate : inclusiveEnd
  } else if (raw.start.dateTime && raw.end.dateTime) {
    rawStart = raw.start.dateTime
    rawEnd = raw.end.dateTime
    const sParts = calendarTime(rawStart, timeZone)
    const eParts = calendarTime(rawEnd, timeZone)
    startDate = sParts.date
    startTime = sParts.time
    endDate = eParts.date
    endTime = eParts.time
    startTimestampMs = sParts.timestampMs
    endTimestampMs = eParts.timestampMs
    isNightShift =
      eParts.date > sParts.date || isNightShiftTimes(sParts.time, eParts.time)
  } else {
    return null
  }

  const matchedProfile = payload
    ? profiles.find((p) => p.id === payload.profileId)
    : undefined

  const fallbackId = `${calendarEntityId}::${rawStart}::${raw.summary}`
  const id = raw.uid ? `${calendarEntityId}::${raw.uid}::${rawStart}` : fallbackId

  return {
    id,
    uid: raw.uid,
    recurrenceId: raw.recurrence_id,
    calendarEntityId,
    personId: payload?.personId ?? personId,
    summary: raw.summary,
    startDate,
    endDate,
    isAllDay,
    startTime,
    endTime,
    isNightShift,
    rawStart,
    rawEnd,
    startTimestampMs,
    endTimestampMs,
    profileId: payload?.profileId ?? matchedProfile?.id ?? 'custom',
    shortCode: payload?.shortCode ?? inferShortCodeFromSummary(raw.summary),
    commuteBeforeMin: payload?.commuteBeforeMin ?? 0,
    commuteAfterMin: payload?.commuteAfterMin ?? 0,
    isHomePresence: payload?.isHomePresence ?? false,
    notes: payload?.notes ?? (!payload ? rawDescription : ''),
    seriesId: payload?.seriesId,
    breakMin: payload?.breakMin ?? matchedProfile?.breakMin,
    hasStructuredPayload: Boolean(payload),
    rawDescription,
  }
}

function calendarTime(value: string, zone: string) {
  // Some integrations send a local wall clock without a zone.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)) {
    const iso = zonedDateTimeToIso(value.slice(0, 10), value.slice(11, 16), zone)
    value = value.replace(' ', 'T') + iso.slice(-6)
  }
  return isoToZonedParts(value, zone)
}

export function rawHAEventToOverlayEvent(
  raw: RawHACalendarEvent,
  overlay: OverlayCalendarConfig,
  timeZone: string,
): OverlayEvent | null {
  if (raw.summary === CONFIG_SENTINEL_SUMMARY) return null
  const isAllDay = Boolean(raw.start.date && !raw.start.dateTime)

  const times: Partial<OverlayEvent> = {}
  let startDate: string
  let endDate: string
  if (isAllDay && raw.start.date) {
    startDate = raw.start.date
    const rawEnd = raw.end.date ?? addDays(startDate, 1)
    const inclusiveEnd = addDays(rawEnd, -1)
    endDate = inclusiveEnd < startDate ? startDate : inclusiveEnd
  } else if (raw.start.dateTime && raw.end.dateTime) {
    const sParts = calendarTime(raw.start.dateTime, timeZone)
    const eParts = calendarTime(raw.end.dateTime, timeZone)
    startDate = sParts.date
    times.startTime = sParts.time
    times.endTime = eParts.time
    times.startTimestampMs = sParts.timestampMs
    times.endTimestampMs = eParts.timestampMs
    if (eParts.timestampMs <= sParts.timestampMs) return null
    endDate = isoToZonedParts(new Date(eParts.timestampMs - 1).toISOString(), timeZone).date
  } else {
    return null
  }

  return {
    ...times,
    location: raw.location ?? undefined,
    id: `${overlay.entityId}::${raw.uid ?? raw.summary}::${raw.start.dateTime ?? startDate}`,
    calendarEntityId: overlay.entityId,
    calendarName: overlay.name,
    color: overlay.color,
    summary: raw.summary,
    startDate,
    endDate,
    isAllDay,
    description: raw.description ?? undefined,
  }
}

export function splitMultiDayAllDayEvent(
  event: CalendarShiftEvent,
  targetDateStr: string,
): {
  before?: { startDate: string; endDate: string }
  after?: { startDate: string; endDate: string }
} {
  if (!event.isAllDay || event.startDate === event.endDate) {
    return {}
  }
  const res: {
    before?: { startDate: string; endDate: string }
    after?: { startDate: string; endDate: string }
  } = {}

  if (targetDateStr > event.startDate) {
    res.before = {
      startDate: event.startDate,
      endDate: addDays(targetDateStr, -1),
    }
  }
  if (targetDateStr < event.endDate) {
    res.after = {
      startDate: addDays(targetDateStr, 1),
      endDate: event.endDate,
    }
  }
  return res
}

/**
 * Given a multi-day all-day event and a set of dates being overwritten,
 * returns the contiguous sub-ranges of days that should remain untouched.
 */
export function trimAllDayEventExcludingDates(
  event: CalendarShiftEvent,
  excludedDates: Set<string>,
): Array<{ startDate: string; endDate: string }> {
  const ranges: Array<{ startDate: string; endDate: string }> = []
  let cursor = event.startDate
  let currentStart: string | null = null

  while (cursor <= event.endDate) {
    if (!excludedDates.has(cursor)) {
      if (!currentStart) currentStart = cursor
    } else if (currentStart) {
      ranges.push({ startDate: currentStart, endDate: addDays(cursor, -1) })
      currentStart = null
    }
    cursor = addDays(cursor, 1)
  }

  if (currentStart) {
    ranges.push({ startDate: currentStart, endDate: event.endDate })
  }
  return ranges
}

export function serializeConfigForHASentinel(config: AppConfig): string {
  const sanitized: AppConfig = {
    version: 1,
    timeZone: config.timeZone,
    profiles: config.profiles,
    persons: config.persons,
    overlays: config.overlays,
    rotationPatterns: config.rotationPatterns,
    rules: config.rules, holidayRegion: config.holidayRegion,
    configSyncEntityId: config.configSyncEntityId,
    lastConfigSyncedAt: new Date().toISOString(),
    ...(config.heating ? { heating: config.heating } : {}),
  }
  return JSON.stringify(sanitized)
}

export function parseConfigFromHASentinel(description?: string | null): AppConfig | null {
  if (!description) return null
  try {
    const parsed = JSON.parse(description) as Partial<AppConfig>
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.profiles) &&
      Array.isArray(parsed.persons)
    ) {
      return {
        version: 1,
        timeZone: typeof parsed.timeZone === 'string' ? parsed.timeZone : 'Europe/Berlin',
        profiles: parsed.profiles,
        persons: parsed.persons,
        rules: parsed.rules, holidayRegion: parsed.holidayRegion,
        overlays: Array.isArray(parsed.overlays) ? parsed.overlays : [],
        rotationPatterns: Array.isArray(parsed.rotationPatterns)
          ? parsed.rotationPatterns
          : [],
        configSyncEntityId: parsed.configSyncEntityId,
        lastConfigSyncedAt: parsed.lastConfigSyncedAt,
        ...(parsed.heating ? { heating: parsed.heating } : {}),
      }
    }
  } catch {
    return null
  }
  return null
}
