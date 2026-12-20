import { getHolidays } from 'feiertagejs'
import { inferIsHolidayOverlay } from '../data/defaults'
import type {
  AppConfig,
  AppLanguage,
  HolidayRegion,
  OverlayCalendarConfig,
  OverlayEvent,
} from '../types'

type PublicHoliday = ReturnType<typeof getHolidays>[number]
const byYear = new Map<string, Map<string, PublicHoliday>>()

export function publicHolidays(year: number, region: HolidayRegion = 'BUND') {
  const key = year + region
  let days = byYear.get(key)
  if (!days) {
    days = new Map(getHolidays(year, region).map((h) => [h.dateString, h]))
    byYear.set(key, days)
  }
  return days
}

export function publicHoliday(date: string, region?: HolidayRegion) {
  return publicHolidays(Number(date.slice(0, 4)), region).get(date)
}

export function isHolidayEvent(event: OverlayEvent, calendar?: OverlayCalendarConfig) {
  return calendar
    ? calendar.enabled && inferIsHolidayOverlay(calendar)
    : inferIsHolidayOverlay({ entityId: event.calendarEntityId, name: event.calendarName })
}

// Calendar colours follow civil dates, independent of any person's shift accounting.
export function holidayLabel(
  date: string,
  config: Pick<AppConfig, 'holidayRegion' | 'overlays'>,
  events: OverlayEvent[],
  language: AppLanguage,
) {
  const name = publicHoliday(date, config.holidayRegion)?.translate(language)
  if (name) return name
  const event = events.find(
    (e) =>
      e.startDate <= date &&
      date <= e.endDate &&
      isHolidayEvent(
        e,
        config.overlays.find((c) => c.entityId === e.calendarEntityId),
      ),
  )
  return event && (event.summary || event.calendarName)
}
