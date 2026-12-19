export interface MonthGridCell {
  dateStr: string
  dayOfMonth: number
  isCurrentMonth: boolean
  weekdayIndex: number // 0 = Mo .. 6 = So
  isoWeek: number
}

const PAD = (n: number) => String(n).padStart(2, '0')

import type { AppLanguage } from '../types'

export const GERMAN_MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]

export const ENGLISH_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const ENGLISH_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export const GERMAN_WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
export const ENGLISH_WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function getMonthNames(lang: AppLanguage = 'de'): string[] {
  return lang === 'en' ? ENGLISH_MONTHS : GERMAN_MONTHS
}

export function getMonthNamesShort(lang: AppLanguage = 'de'): string[] {
  return lang === 'en'
    ? ENGLISH_MONTHS_SHORT
    : ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
}

export function getWeekdayShorts(lang: AppLanguage = 'de'): string[] {
  return lang === 'en' ? ENGLISH_WEEKDAYS_SHORT : GERMAN_WEEKDAYS_SHORT
}

export function parseYmd(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  if (!match) {
    throw new Error(`Ungültiges Datumsformat (erwartet YYYY-MM-DD): ${dateStr}`)
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  }
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${PAD(month)}-${PAD(day)}`
}

/**
 * Pure Gregorian calendar arithmetic using UTC so adding days never shifts
 * around DST boundaries.
 */
export function addDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(dateStr)
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

export function diffDays(startDateStr: string, endDateStr: string): number {
  const a = parseYmd(startDateStr)
  const b = parseYmd(endDateStr)
  const msA = Date.UTC(a.year, a.month - 1, a.day)
  const msB = Date.UTC(b.year, b.month - 1, b.day)
  return Math.round((msB - msA) / 86_400_000)
}

/** 0 = Monday .. 6 = Sunday */
export function getWeekdayIndexMonday(dateStr: string): number {
  const { year, month, day } = parseYmd(dateStr)
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (jsDay + 6) % 7
}

export function getIsoWeekNumber(dateStr: string): number {
  const { year, month, day } = parseYmd(dateStr)
  const target = new Date(Date.UTC(year, month - 1, day))
  const dayNr = (target.getUTCDay() + 6) % 7
  target.setUTCDate(target.getUTCDate() - dayNr + 3)
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3)
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000))
}

export function getMonthGridDays(year: number, month: number): MonthGridCell[] {
  const firstOfMonth = formatYmd(year, month, 1)
  const startOffset = getWeekdayIndexMonday(firstOfMonth)
  const gridStart = addDays(firstOfMonth, -startOffset)

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const totalSlotsNeeded = startOffset + daysInMonth
  const totalCells = totalSlotsNeeded > 35 ? 42 : 35

  const cells: MonthGridCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const dateStr = addDays(gridStart, i)
    const parsed = parseYmd(dateStr)
    cells.push({
      dateStr,
      dayOfMonth: parsed.day,
      isCurrentMonth: parsed.year === year && parsed.month === month,
      weekdayIndex: i % 7,
      isoWeek: getIsoWeekNumber(dateStr),
    })
  }
  return cells
}

export function getWeekDays(anchorDateStr: string): MonthGridCell[] {
  const offset = getWeekdayIndexMonday(anchorDateStr)
  const monday = addDays(anchorDateStr, -offset)
  const anchorParsed = parseYmd(anchorDateStr)
  const cells: MonthGridCell[] = []
  for (let i = 0; i < 7; i++) {
    const dateStr = addDays(monday, i)
    const parsed = parseYmd(dateStr)
    cells.push({
      dateStr,
      dayOfMonth: parsed.day,
      isCurrentMonth: parsed.year === anchorParsed.year && parsed.month === anchorParsed.month,
      weekdayIndex: i,
      isoWeek: getIsoWeekNumber(dateStr),
    })
  }
  return cells
}

export function todayYmd(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  } catch {
    const now = new Date()
    return formatYmd(now.getFullYear(), now.getMonth() + 1, now.getDate())
  }
}

export function isNightShiftTimes(startTime?: string, endTime?: string): boolean {
  if (!startTime || !endTime) return false
  return endTime <= startTime
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone)
  if (cached) return cached
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  })
  formatters.set(timeZone, formatter)
  return formatter
}

function extractLocalWallClockParts(
  utcMs: number,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = getFormatter(timeZone).formatToParts(new Date(utcMs))
  const get = (type: Intl.DateTimeFormatPartTypes) => {
    const found = parts.find((p) => p.type === type)?.value
    return found ? Number(found) : 0
  }
  const rawHour = get('hour')
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: get('minute'),
    second: get('second'),
  }
}

/**
 * Returns the UTC offset in minutes for `utcMs` in `timeZone`
 * (e.g. +60 for CET, +120 for CEST).
 */
export function getTimezoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const wall = extractLocalWallClockParts(utcMs, timeZone)
  const wallAsUtcMs = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  )
  // Zero out sub-second jitter from input utcMs
  const truncatedUtcMs = Math.floor(utcMs / 1000) * 1000
  return Math.round((wallAsUtcMs - truncatedUtcMs) / 60_000)
}

export function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `${sign}${PAD(h)}:${PAD(m)}`
}

/**
 * Converts a local wall-clock date + time (`YYYY-MM-DD`, `HH:mm`) in an IANA
 * timezone (e.g. `Europe/Berlin`) into an ISO 8601 timestamp with exact
 * DST-aware offset (never hardcoded `+01:00`).
 */
export function zonedDateTimeToIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string {
  const { year, month, day } = parseYmd(dateStr)
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!timeMatch) {
    throw new Error(`Ungültige Uhrzeit (erwartet HH:mm): ${timeStr}`)
  }
  const hour = Number(timeMatch[1])
  const minute = Number(timeMatch[2])

  const naiveUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0)
  // Two-pass fixed-point resolution handles DST transitions accurately
  const offset1 = getTimezoneOffsetMinutes(naiveUtcMs, timeZone)
  const candidateUtcMs = naiveUtcMs - offset1 * 60_000
  const offset2 = getTimezoneOffsetMinutes(candidateUtcMs, timeZone)
  const resolvedUtcMs = naiveUtcMs - offset2 * 60_000
  const finalOffset = getTimezoneOffsetMinutes(resolvedUtcMs, timeZone)

  const resolvedWall = extractLocalWallClockParts(resolvedUtcMs, timeZone)
  const resolvedDate = formatYmd(resolvedWall.year, resolvedWall.month, resolvedWall.day)
  const resolvedTime = `${PAD(resolvedWall.hour)}:${PAD(resolvedWall.minute)}`

  return `${resolvedDate}T${resolvedTime}:00${formatOffset(finalOffset)}`
}

export function isoToZonedParts(
  isoString: string,
  timeZone: string,
): { date: string; time: string; timestampMs: number } {
  const ms = Date.parse(isoString)
  if (Number.isNaN(ms)) {
    throw new Error(`Ungültiger ISO-Zeitstempel: ${isoString}`)
  }
  const wall = extractLocalWallClockParts(ms, timeZone)
  return {
    date: formatYmd(wall.year, wall.month, wall.day),
    time: `${PAD(wall.hour)}:${PAD(wall.minute)}`,
    timestampMs: ms,
  }
}

export interface BuildTimestampsInput {
  dateStr: string
  endDateInclusive?: string
  isAllDay: boolean
  startTime?: string
  endTime?: string
  timeZone: string
}

export interface BuiltTimestamps {
  dtstart: string
  dtend: string
  isNightShift: boolean
  startDate: string
  endDateInclusive: string
  endDateExclusive?: string
}

/**
 * Generates Home Assistant compatible timestamps:
 * - All-day events use RFC 5545 exclusive `dtend` (e.g. single day 2026-12-18 -> dtend 2026-12-19)
 * - Timed events use DST-accurate ISO strings and roll night shifts onto `dateStr + 1`.
 */
export function buildEventTimestamps(input: BuildTimestampsInput): BuiltTimestamps {
  const endInclusive = input.endDateInclusive ?? input.dateStr
  if (input.isAllDay) {
    const exclusive = addDays(endInclusive, 1)
    return {
      dtstart: input.dateStr,
      dtend: exclusive,
      isNightShift: false,
      startDate: input.dateStr,
      endDateInclusive: endInclusive,
      endDateExclusive: exclusive,
    }
  }

  const startTime = input.startTime ?? '06:00'
  const endTime = input.endTime ?? '14:00'
  const night = isNightShiftTimes(startTime, endTime)
  const effectiveEndDay = night ? addDays(input.dateStr, 1) : input.dateStr

  return {
    dtstart: zonedDateTimeToIso(input.dateStr, startTime, input.timeZone),
    dtend: zonedDateTimeToIso(effectiveEndDay, endTime, input.timeZone),
    isNightShift: night,
    startDate: input.dateStr,
    endDateInclusive: effectiveEndDay,
  }
}

export function formatDurationMinutes(minutes: number, lang: AppLanguage = 'de'): string {
  const rounded = Math.max(0, Math.round(minutes))
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  if (lang === 'en') {
    if (h === 0) return `${m} min`
    if (m === 0) return `${h} hr`
    return `${h} hr ${m} min`
  }
  if (h === 0) return `${m} Min.`
  if (m === 0) return `${h} Std.`
  return `${h} Std. ${m} Min.`
}

export function formatDateShort(dateStr: string, lang: AppLanguage = 'de'): string {
  const { year, month, day } = parseYmd(dateStr)
  const wd = getWeekdayShorts(lang)[getWeekdayIndexMonday(dateStr)]
  if (lang === 'en') {
    return `${wd}, ${PAD(day)} ${ENGLISH_MONTHS_SHORT[month - 1] ?? ''} ${year}`
  }
  return `${wd}, ${PAD(day)}.${PAD(month)}.${year}`
}

export function formatGermanDateShort(dateStr: string): string {
  return formatDateShort(dateStr, 'de')
}

export function formatDayMonth(dateStr: string, lang: AppLanguage = 'de'): string {
  const { month, day } = parseYmd(dateStr)
  const wd = getWeekdayShorts(lang)[getWeekdayIndexMonday(dateStr)]
  if (lang === 'en') {
    return `${wd} ${PAD(day)} ${ENGLISH_MONTHS_SHORT[month - 1] ?? ''}`
  }
  return `${wd} ${PAD(day)}.${PAD(month)}.`
}

export function formatGermanDayMonth(dateStr: string): string {
  return formatDayMonth(dateStr, 'de')
}

export function formatMonthYear(year: number, month: number, lang: AppLanguage = 'de'): string {
  return `${getMonthNames(lang)[month - 1] ?? ''} ${year}`
}

export function formatGermanMonthYear(year: number, month: number): string {
  return formatMonthYear(year, month, 'de')
}

export function formatWeekLabel(isoWeek: number, lang: AppLanguage = 'de'): string {
  return lang === 'en' ? `W${isoWeek}` : `KW ${isoWeek}`
}

export function timeStrToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function minutesToTimeStr(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${PAD(h)}:${PAD(m)}`
}
