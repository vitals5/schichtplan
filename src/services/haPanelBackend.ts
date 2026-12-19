import { getOverlayBatch } from './overlays'
import { getActiveRuntimeLanguage, getLocaleTag, translate } from '../i18n'
import type {
  AppConfig,
  HAConnectionTestResult,
  HADiscoveredEntity,
  ManagedCalendarInfo,
  RawHACalendarEvent,
  Stage2HASensorStates,
} from '../types'
import { addDays } from '../utils/timezone'
import type {
  CalendarBackend,
  ExistingEventRef,
  LiveStage2StatesResult,
  WriteEventInput,
} from './backendTypes'
import type { HAPanelBridge, HAPanelRawState } from './haPanelBridge'

function isUnknownCommandError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const candidate = err as { code?: unknown; message?: unknown }
  if (candidate.code === 'unknown_command') return true
  if (typeof candidate.message === 'string') {
    const lower = candidate.message.toLowerCase()
    return lower.includes('unknown_command') || lower.includes('unknown command')
  }
  return false
}

export type PanelErrorWithMeta = Error & { status?: number; code?: string }

export function toPanelError(err: unknown, fallback: string): PanelErrorWithMeta {
  if (err instanceof Error && err.message) {
    return err as PanelErrorWithMeta
  }
  if (err && typeof err === 'object') {
    const obj = err as {
      message?: unknown
      error?: unknown
      status?: unknown
      status_code?: unknown
      statusCode?: unknown
      code?: unknown
      body?: unknown
    }
    const rawStatus = obj.status_code ?? obj.statusCode ?? obj.status
    const status =
      typeof rawStatus === 'number' && Number.isFinite(rawStatus) ? rawStatus : undefined
    const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : undefined

    let detail = ''
    if (typeof obj.message === 'string' && obj.message.trim()) {
      detail = obj.message.trim()
    } else if (typeof obj.error === 'string' && obj.error.trim()) {
      detail = obj.error.trim()
    } else if (typeof obj.body === 'string' && obj.body.trim()) {
      detail = obj.body.trim().slice(0, 160)
    } else if (obj.body && typeof obj.body === 'object') {
      const bMsg = (obj.body as { message?: unknown }).message
      if (typeof bMsg === 'string' && bMsg.trim()) {
        detail = bMsg.trim()
      }
    }

    const lang = getActiveRuntimeLanguage()
    const msg = status
      ? detail && !detail.includes(String(status))
        ? translate(lang, 'err.apiErrorDetail', { status, detail })
        : translate(lang, 'err.apiErrorStatus', { status })
      : detail || fallback

    const out: PanelErrorWithMeta = new Error(msg)
    if (status !== undefined) out.status = status
    if (code !== undefined) out.code = code
    return out
  }
  if (typeof err === 'string' && err.trim()) {
    return new Error(err.trim())
  }
  return new Error(fallback)
}

function isEntityNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const candidate = err as { code?: unknown; message?: unknown }
  if (candidate.code === 'entity_not_found') return true
  if (typeof candidate.message === 'string') {
    const lower = candidate.message.toLowerCase()
    return lower.includes('nicht gefunden') || lower.includes('not found')
  }
  return false
}

interface HAPanelStatusWSResponse {
  status?: {
    presence_status?: string
    presence_reason?: string
    heating_status?: string
    heating_reason?: string
    is_planned_empty_now?: boolean
    is_anyone_real_home?: boolean
    next_departure?: string | null
    next_return?: string | null
    current_or_next_duration_min?: number
  } | null
}

function normalizePresenceStatus(raw?: string): string | undefined {
  if (!raw) return undefined
  switch (raw) {
    case 'Komfort':
      return 'Anwesend'
    case 'Absenkung':
      return 'Abwesend'
    case 'Wiederaufheizen':
      return 'Rueckkehr_bald'
    default:
      return raw
  }
}

function findFirstEntity(
  byId: Map<string, HAPanelRawState>,
  ids: string[],
): HAPanelRawState | undefined {
  for (const id of ids) {
    const found = byId.get(id)
    if (found) return found
  }
  return undefined
}

export class HAPanelBackend implements CalendarBackend {
  private bridge: HAPanelBridge

  constructor(bridge: HAPanelBridge) {
    this.bridge = bridge
  }

  private async triggerSensorRefresh(): Promise<void> {
    try {
      await this.bridge.callWS({ type: 'schichtplan/refresh' })
    } catch {
      // Refresh is non-fatal when running against mock or older HA hosts
    }
  }

  async triggerRefresh(): Promise<void> {
    await this.triggerSensorRefresh()
  }

  async subscribeEvents(
    eventType: string,
    cb: (event: unknown) => void,
  ): Promise<() => void> {
    if (!this.bridge.subscribeEvents) {
      return () => undefined
    }
    return this.bridge.subscribeEvents(eventType, cb)
  }

  async testConnection(): Promise<HAConnectionTestResult> {
    try {
      await this.bridge.waitForHass()
      const haCfg = this.bridge.getConfig()
      const states = this.bridge.getStates()

      const calendars: HADiscoveredEntity[] = []
      const persons: HADiscoveredEntity[] = []

      for (const item of states) {
        if (item.entity_id.startsWith('calendar.')) {
          calendars.push({
            entityId: item.entity_id,
            domain: 'calendar',
            friendlyName: item.attributes?.friendly_name ?? item.entity_id,
            state: item.state,
            supportedFeatures: item.attributes?.supported_features,
          })
        } else if (item.entity_id.startsWith('person.')) {
          persons.push({
            entityId: item.entity_id,
            domain: 'person',
            friendlyName: item.attributes?.friendly_name ?? item.entity_id,
            state: item.state,
          })
        }
      }

      const locale = getLocaleTag(getActiveRuntimeLanguage())
      calendars.sort((a, b) => a.friendlyName.localeCompare(b.friendlyName, locale))
      persons.sort((a, b) => a.friendlyName.localeCompare(b.friendlyName, locale))

      return {
        ok: true,
        version: haCfg?.version,
        locationName: haCfg?.location_name,
        timeZone: haCfg?.time_zone,
        calendars,
        persons,
        climates: [],
      }
    } catch (err) {
      return {
        ok: false,
        calendars: [],
        persons: [],
        climates: [],
        error: err instanceof Error ? err.message : 'Home Assistant Panel-Bridge nicht bereit',
      }
    }
  }

  async fetchLiveStage2States(personEntityIds: string[]): Promise<LiveStage2StatesResult> {
    await this.bridge.waitForHass()
    const states = this.bridge.getStates()
    const byId = new Map<string, HAPanelRawState>()

    for (const item of states) {
      byId.set(item.entity_id, item)
    }

    const personStates: Record<string, string> = {}
    for (const pid of personEntityIds) {
      if (pid) {
        personStates[pid] = byId.get(pid)?.state ?? 'unknown'
      }
    }

    const presenceSensor = findFirstEntity(byId, [
      'sensor.schichtplan_presence_status',
      'sensor.schichtplan_heating_comfort_status',
    ])
    const plannedEmptySensor = findFirstEntity(byId, [
      'binary_sensor.schichtplan_house_planned_empty',
      'binary_sensor.schichtplan_haus_geplant_leer',
    ])
    const realHomeSensor = findFirstEntity(byId, [
      'binary_sensor.schichtplan_anyone_real_home',
      'binary_sensor.schichtplan_jemand_real_zuhause',
    ])
    const nextDepSensor = findFirstEntity(byId, [
      'sensor.schichtplan_next_departure',
      'sensor.schichtplan_naechste_abfahrt',
    ])
    const nextRetSensor = findFirstEntity(byId, [
      'sensor.schichtplan_next_return',
      'sensor.schichtplan_naechste_rueckkehr',
    ])
    const durationSensor = findFirstEntity(byId, [
      'sensor.schichtplan_empty_phase_duration',
      'sensor.schichtplan_leerphase_dauer',
    ])

    let wsStatus: HAPanelStatusWSResponse['status'] = null
    try {
      const wsRes = await this.bridge.callWS<HAPanelStatusWSResponse>({
        type: 'schichtplan/get_status',
      })
      wsStatus = wsRes?.status ?? null
    } catch {
      wsStatus = null
    }

    const haSensors: Stage2HASensorStates = {
      installedInHA: Boolean(wsStatus || presenceSensor || plannedEmptySensor),
      presenceStatus: normalizePresenceStatus(
        wsStatus?.presence_status ?? wsStatus?.heating_status ?? presenceSensor?.state,
      ),
      plannedEmpty:
        wsStatus?.is_planned_empty_now !== undefined
          ? wsStatus.is_planned_empty_now
            ? 'on'
            : 'off'
          : plannedEmptySensor?.state,
      realAnyoneHome:
        wsStatus?.is_anyone_real_home !== undefined
          ? wsStatus.is_anyone_real_home
            ? 'on'
            : 'off'
          : realHomeSensor?.state,
      nextDeparture: wsStatus?.next_departure ?? nextDepSensor?.state,
      nextReturn: wsStatus?.next_return ?? nextRetSensor?.state,
      emptyDurationMin:
        wsStatus?.current_or_next_duration_min !== undefined
          ? String(wsStatus.current_or_next_duration_min)
          : durationSensor?.state,
      reason:
        wsStatus?.presence_reason ??
        wsStatus?.heating_reason ??
        presenceSensor?.attributes?.grund,
    }

    return {
      personStates,
      climates: [],
      haSensors,
    }
  }

  async fetchOverlayBatch(ids:string[],start:string,end:string) {
    await this.bridge.waitForHass()
    return getOverlayBatch(msg=>this.bridge.callWS(msg),ids,start,end)
  }

  async fetchEvents(
    entityId: string,
    startIso: string,
    endIso: string,
  ): Promise<RawHACalendarEvent[]> {
    await this.bridge.waitForHass()
    const cleanId = entityId.trim().toLowerCase()
    const query = `start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
    try {
      return await this.bridge.callApi<RawHACalendarEvent[]>(
        'GET',
        `calendars/${encodeURIComponent(cleanId)}?${query}`,
      )
    } catch (rawErr) {
      const lang = getActiveRuntimeLanguage()
      const restErr = toPanelError(
        rawErr,
        translate(lang, 'err.calendarLoadFailed', { entityId: cleanId }),
      )
      if (restErr.status === 400 || restErr.status === 404 || restErr.status === undefined) {
        try {
          const wsRes = await this.bridge.callWS<{ events?: RawHACalendarEvent[] }>({
            type: 'schichtplan/get_events',
            entity_id: cleanId,
            start: startIso,
            end: endIso,
          })
          if (Array.isArray(wsRes?.events)) {
            return wsRes.events
          }
        } catch (wsErr) {
          const panelWsErr = toPanelError(wsErr, '')
          if (
            restErr.status === 400 ||
            isEntityNotFoundError(wsErr) ||
            isEntityNotFoundError(panelWsErr)
          ) {
            throw new Error(
              translate(lang, 'err.calendarNotFound400', { entityId: cleanId }),
            )
          }
        }
      }
      throw new Error(
        translate(lang, 'err.calendarError', {
          entityId: cleanId,
          message: restErr.message,
        }),
      )
    }
  }

  async createEvent(entityId: string, input: WriteEventInput): Promise<void> {
    await this.bridge.waitForHass()
    try {
      await this.bridge.callWS({
        type: 'calendar/event/create',
        entity_id: entityId,
        event: {
          summary: input.summary,
          description: input.description,
          dtstart: input.dtstart,
          dtend: input.dtend,
        },
      })
    } catch {
      const serviceBody: Record<string, string> = {
        entity_id: entityId,
        summary: input.summary,
        description: input.description,
      }
      if (input.isAllDay) {
        serviceBody.start_date = input.startDate
        serviceBody.end_date = input.endDateExclusive ?? addDays(input.endDateInclusive, 1)
      } else {
        serviceBody.start_date_time = input.dtstart
        serviceBody.end_date_time = input.dtend
      }
      await this.bridge.callService('calendar', 'create_event', serviceBody)
    }
    void this.triggerSensorRefresh()
  }

  private async resolveEventIdentity(
    entityId: string,
    existing: ExistingEventRef,
  ): Promise<{ uid: string; recurrenceId?: string }> {
    if (existing.uid) {
      return { uid: existing.uid, recurrenceId: existing.recurrenceId }
    }

    const baseDate = existing.rawStart.slice(0, 10)
    const searchStart = `${addDays(baseDate, -1)}T00:00:00Z`
    const searchEnd = `${addDays(baseDate, 2)}T23:59:59Z`
    const candidates = await this.fetchEvents(entityId, searchStart, searchEnd)

    const match = candidates.find((ev) => {
      const evStart = ev.start.dateTime ?? ev.start.date ?? ''
      return (
        ev.summary === existing.summary &&
        (evStart === existing.rawStart || evStart.slice(0, 10) === baseDate)
      )
    })

    if (!match?.uid) {
      throw new Error(
        translate(getActiveRuntimeLanguage(), 'err.eventUidMissing', {
          summary: existing.summary,
        }),
      )
    }

    return { uid: match.uid, recurrenceId: match.recurrence_id }
  }

  async deleteEvent(entityId: string, existing: ExistingEventRef): Promise<void> {
    await this.bridge.waitForHass()
    const { uid, recurrenceId } = await this.resolveEventIdentity(entityId, existing)
    await this.bridge.callWS({
      type: 'calendar/event/delete',
      entity_id: entityId,
      uid,
      ...(recurrenceId
        ? { recurrence_id: recurrenceId, recurrence_range: '' }
        : {}),
    })
    void this.triggerSensorRefresh()
  }

  async updateEvent(
    entityId: string,
    existing: ExistingEventRef,
    input: WriteEventInput,
    supportedFeatures?: number,
  ): Promise<'updated' | 'replaced'> {
    await this.bridge.waitForHass()
    const supportsDirectUpdate =
      supportedFeatures === undefined || (supportedFeatures & 4) !== 0

    if (supportsDirectUpdate) {
      try {
        const { uid, recurrenceId } = await this.resolveEventIdentity(entityId, existing)
        await this.bridge.callWS({
          type: 'calendar/event/update',
          entity_id: entityId,
          uid,
          ...(recurrenceId
            ? { recurrence_id: recurrenceId, recurrence_range: '' }
            : {}),
          event: {
            summary: input.summary,
            description: input.description,
            dtstart: input.dtstart,
            dtend: input.dtend,
          },
        })
        void this.triggerSensorRefresh()
        return 'updated'
      } catch {
        // Fallback to delete + create
      }
    }

    await this.deleteEvent(entityId, existing)
    await this.createEvent(entityId, input)
    return 'replaced'
  }

  async loadRemoteConfig(_configEntityId: string): Promise<AppConfig | null> {
    await this.bridge.waitForHass()
    try {
      const res = await this.bridge.callWS<{ config?: AppConfig }>({
        type: 'schichtplan/get_config',
      })
      return res?.config ?? null
    } catch (err) {
      throw toPanelError(
        err,
        translate(getActiveRuntimeLanguage(), 'err.configLoadFailed'),
      )
    }
  }

  async saveRemoteConfig(_configEntityId: string, config: AppConfig): Promise<void> {
    await this.bridge.waitForHass()
    try {
      await this.bridge.callWS({
        type: 'schichtplan/save_config',
        config: config as unknown as Record<string, unknown>,
      })
    } catch (err) {
      throw toPanelError(
        err,
        translate(getActiveRuntimeLanguage(), 'err.configSaveGeneric'),
      )
    }
  }

  async listManagedCalendars(): Promise<ManagedCalendarInfo[]> {
    await this.bridge.waitForHass()
    try {
      const res = await this.bridge.callWS<{ calendars?: ManagedCalendarInfo[] }>({
        type: 'schichtplan/list_calendars',
      })
      return Array.isArray(res?.calendars) ? res.calendars : []
    } catch (err) {
      if (isUnknownCommandError(err)) {
        return []
      }
      throw err
    }
  }

  async createCalendar(name: string, color?: string): Promise<ManagedCalendarInfo> {
    await this.bridge.waitForHass()
    const lang = getActiveRuntimeLanguage()
    try {
      const res = await this.bridge.callWS<{ calendar?: ManagedCalendarInfo }>({
        type: 'schichtplan/create_calendar',
        name,
        ...(color ? { color } : {}),
      })
      if (!res?.calendar?.entityId) {
        throw new Error(translate(lang, 'err.invalidCalendarReturned'))
      }
      void this.triggerSensorRefresh()
      return res.calendar
    } catch (err) {
      if (isUnknownCommandError(err)) {
        throw new Error(translate(lang, 'err.calendarCreateRequiresIntegrationPanel'))
      }
      throw toPanelError(err, translate(lang, 'err.calendarCreateFailed'))
    }
  }

  async deleteCalendar(entityId: string): Promise<void> {
    await this.bridge.waitForHass()
    const lang = getActiveRuntimeLanguage()
    try {
      await this.bridge.callWS({
        type: 'schichtplan/delete_calendar',
        entity_id: entityId,
      })
      void this.triggerSensorRefresh()
    } catch (err) {
      if (isUnknownCommandError(err)) {
        throw new Error(translate(lang, 'err.calendarDeleteRequiresIntegration'))
      }
      throw toPanelError(err, translate(lang, 'err.calendarDeleteFailed'))
    }
  }
}
