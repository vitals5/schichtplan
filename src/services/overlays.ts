import type { AppConfig, CalendarShiftEvent, OverlayEvent, RawHACalendarEvent } from '../types'
import type { CalendarBackend } from './backendTypes'
import { rawHAEventToOverlayEvent } from '../utils/eventCodec'
import { addDays, zonedDateTimeToIso } from '../utils/timezone'

export function normalizeWsCalendarEvents(rawEvents: unknown[]): RawHACalendarEvent[] {
  const out: RawHACalendarEvent[] = []
  for (const item of rawEvents) {
    if (!item || typeof item !== 'object') continue
    const ev = item as Record<string, unknown>
    const toBound = (val: unknown): { date?: string; dateTime?: string } => {
      if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>
        if (typeof obj.dateTime === 'string') return { dateTime: obj.dateTime }
        if (typeof obj.date === 'string') return { date: obj.date.slice(0, 10) }
      }
      if (typeof val === 'string') {
        const s = val.trim()
        if (s.includes('T') || s.includes(' ')) return { dateTime: s }
        return { date: s.slice(0, 10) }
      }
      return {}
    }
    out.push({
      summary: String(ev.summary ?? ''),
      start: toBound(ev.start),
      end: toBound(ev.end),
      ...(typeof ev.description === 'string' ? { description: ev.description } : {}),
      ...(typeof ev.location === 'string' ? { location: ev.location } : {}),
      ...(typeof ev.uid === 'string' ? { uid: ev.uid } : {}),
      ...(typeof ev.recurrence_id === 'string' ? { recurrence_id: ev.recurrence_id } : {}),
    })
  }
  return out
}

type Response = { response?: Record<string, { events?: unknown[] }> }
export async function getOverlayBatch(
  send: (msg: Record<string, unknown>) => Promise<Response>,
  ids: string[],
  start: string,
  end: string,
) {
  const result = await send({
    type: 'call_service',
    domain: 'calendar',
    service: 'get_events',
    target: { entity_id: ids },
    service_data: { start_date_time: start, end_date_time: end },
    return_response: true,
  })
  const events: Record<string, RawHACalendarEvent[]> = {}
  for (const id of ids) {
    const raw = result.response?.[id]?.events
    if (Array.isArray(raw)) events[id] = normalizeWsCalendarEvents(raw)
  }
  return events
}

export function eligible(config: AppConfig, id: string) {
  return (
    id.startsWith('calendar.') &&
    id !== config.configSyncEntityId &&
    !config.persons.some((p) => p.calendarEntityId === id)
  )
}

type CacheEntry = { expires: number; data: Promise<RawHACalendarEvent[]> }
const caches = new WeakMap<CalendarBackend, Map<string, CacheEntry>>()

export function invalidateOverlays(backend: CalendarBackend) {
  caches.delete(backend)
}

export async function loadOverlays(
  backend: CalendarBackend,
  config: AppConfig,
  start: string,
  end: string,
) {
  const cache = caches.get(backend) ?? new Map<string, CacheEntry>()
  caches.set(backend, cache)
  const key = (id: string) => [start, end, id].join('/')
  const enabled = config.overlays.filter((o) => o.enabled && eligible(config, o.entityId))
  const now = Date.now()
  for (const [k, v] of cache) if (v.expires <= now) cache.delete(k)
  const ids = enabled.map((o) => o.entityId).filter((id) => !cache.has(key(id)))
  if (ids.length) {
    const batch = backend.fetchOverlayBatch?.(ids, start, end).catch(() => undefined)
    for (const id of ids) {
      const data = (async () => {
        const result = await batch
        if (result?.[id]) return result[id]
        return backend.fetchOverlayRest
          ? backend.fetchOverlayRest(id, start, end)
          : backend.fetchEvents(id, start, end)
      })()
      cache.set(key(id), { expires: now + 300000, data })
    }
  }
  const failures: string[] = []
  const results = await Promise.all(
    enabled.map(async (o) => {
      const k = key(o.entityId)
      const item = cache.get(k)!
      const events: OverlayEvent[] = []
      try {
        for (const raw of await item.data) {
          try {
            const event = rawHAEventToOverlayEvent(raw, o, config.timeZone)
            if (event) events.push(event)
          } catch {
            if (!failures.includes(o.name)) failures.push(o.name)
          }
        }
      } catch {
        if (cache.get(k) === item) cache.delete(k)
        failures.push(o.name)
      }
      return events
    }),
  )
  return { events: results.flat(), failures }
}

export function conflicts(
  overlay: OverlayEvent,
  shifts: CalendarShiftEvent[],
  date: string,
  zone: string,
) {
  if (overlay.isAllDay || overlay.startTimestampMs == null || overlay.endTimestampMs == null)
    return false
  const from = Math.max(
    overlay.startTimestampMs,
    Date.parse(zonedDateTimeToIso(date, '00:00', zone)),
  )
  const to = Math.min(
    overlay.endTimestampMs,
    Date.parse(zonedDateTimeToIso(addDays(date, 1), '00:00', zone)),
  )
  return (
    from < to &&
    shifts.some(
      (s) =>
        !s.suppressedBy &&
        s.entryType !== 'absence' &&
        !s.isAllDay &&
        (s.startTimestampMs ?? Date.parse(s.rawStart)) < to &&
        (s.endTimestampMs ?? Date.parse(s.rawEnd)) > from,
    )
  )
}
