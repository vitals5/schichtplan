import { getActiveRuntimeLanguage, getLocaleTag, translate } from '../i18n'
import { HAOAuthExpiredError } from './haOAuth'
import type {
  AppConfig,
  HAConnectionTestResult,
  HADiscoveredEntity,
  RawHACalendarEvent,
  Stage2HASensorStates,
} from '../types'
import {
  CONFIG_SENTINEL_DATE,
  CONFIG_SENTINEL_SUMMARY,
  parseConfigFromHASentinel,
  serializeConfigForHASentinel,
} from '../utils/eventCodec'
import { addDays } from '../utils/timezone'
import type {
  CalendarBackend,
  ExistingEventRef,
  LiveStage2StatesResult,
  WriteEventInput,
} from './backendTypes'
import { HAWebSocketClient, type WebSocketFactory } from './haWebSocket'

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function isMixedContentBlocked(baseUrl: string): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.location.protocol === 'https:' &&
    normalizeBaseUrl(baseUrl).toLowerCase().startsWith('http://')
  )
}

interface HAStateItem {
  entity_id: string
  state: string
  attributes?: {
    friendly_name?: string
    supported_features?: number
    grund?: string
  }
}

interface HAConfigResponse {
  location_name?: string
  time_zone?: string
  version?: string
}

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

export class HAClientError extends Error {
  status?: number
  hint?: string

  constructor(message: string, status?: number, hint?: string) {
    super(message)
    this.name = 'HAClientError'
    this.status = status
    this.hint = hint
  }
}

export class HAClient implements CalendarBackend {
  private baseUrl: string
  private accessToken: string
  private getAccessToken?: (forceRefresh?: boolean) => Promise<string>
  private onAuthExpired?: () => void
  private preferWebSocket: boolean
  private fetchFn: typeof fetch
  private wsClient: HAWebSocketClient

  constructor(options: {
    baseUrl: string
    accessToken: string
    getAccessToken?: (forceRefresh?: boolean) => Promise<string>
    onAuthExpired?: () => void
    preferWebSocket?: boolean
    fetchFn?: typeof fetch
    createWebSocket?: WebSocketFactory
  }) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.accessToken = options.accessToken.trim()
    this.getAccessToken = options.getAccessToken
    this.onAuthExpired = options.onAuthExpired
    this.preferWebSocket = Boolean(options.preferWebSocket)
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
    this.wsClient = new HAWebSocketClient({
      baseUrl: this.baseUrl,
      accessToken: this.accessToken,
      getAccessToken: this.getAccessToken
        ? async (forceRefresh) => {
            try {
              const token = await this.resolveAccessToken(Boolean(forceRefresh))
              return token
            } catch (err) {
              if (err instanceof HAOAuthExpiredError) {
                this.onAuthExpired?.()
              }
              throw err
            }
          }
        : undefined,
      createWebSocket: options.createWebSocket,
    })
  }

  private async resolveAccessToken(forceRefresh = false): Promise<string> {
    if (!this.getAccessToken) return this.accessToken
    const token = await this.getAccessToken(forceRefresh)
    this.accessToken = token
    return token
  }

  private async triggerSensorRefresh(): Promise<void> {
    try {
      await this.wsClient.sendCommand({ type: 'schichtplan/refresh' })
    } catch {
      // Refresh is non-fatal when integration WS command is unavailable
    }
  }

  async triggerRefresh(): Promise<void> {
    await this.triggerSensorRefresh()
  }

  async subscribeEvents(
    eventType: string,
    cb: (event: unknown) => void,
  ): Promise<() => void> {
    return this.wsClient.subscribeEvents(eventType, cb)
  }

  async listManagedCalendars(): Promise<import('../types').ManagedCalendarInfo[]> {
    try {
      const res = await this.wsClient.sendCommand<{
        calendars?: import('../types').ManagedCalendarInfo[]
      }>({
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

  async createCalendar(
    name: string,
    color?: string,
  ): Promise<import('../types').ManagedCalendarInfo> {
    try {
      const res = await this.wsClient.sendCommand<{
        calendar?: import('../types').ManagedCalendarInfo
      }>({
        type: 'schichtplan/create_calendar',
        name,
        ...(color ? { color } : {}),
      })
      if (!res?.calendar?.entityId) {
        throw new HAClientError(translate(getActiveRuntimeLanguage(), 'err.invalidCalendarReturned'))
      }
      void this.triggerSensorRefresh()
      return res.calendar
    } catch (err) {
      if (isUnknownCommandError(err)) {
        const lang = getActiveRuntimeLanguage()
        throw new HAClientError(
          translate(lang, 'err.calendarCreateRequiresIntegration'),
          undefined,
          translate(lang, 'err.calendarCreateRequiresIntegrationHint'),
        )
      }
      throw err
    }
  }

  async deleteCalendar(entityId: string): Promise<void> {
    try {
      await this.wsClient.sendCommand({
        type: 'schichtplan/delete_calendar',
        entity_id: entityId,
      })
      void this.triggerSensorRefresh()
    } catch (err) {
      if (isUnknownCommandError(err)) {
        const lang = getActiveRuntimeLanguage()
        throw new HAClientError(
          translate(lang, 'err.calendarDeleteRequiresIntegration'),
          undefined,
          translate(lang, 'err.calendarDeleteRequiresIntegrationHint'),
        )
      }
      throw err
    }
  }

  close(): void {
    this.wsClient.close()
  }

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const lang = getActiveRuntimeLanguage()
    if (!this.baseUrl) {
      throw new HAClientError(translate(lang, 'err.missingUrl'))
    }
    let token: string
    try {
      token = await this.resolveAccessToken(false)
    } catch (err) {
      if (err instanceof HAOAuthExpiredError) {
        this.onAuthExpired?.()
        throw new HAClientError(err.message, 401)
      }
      throw err
    }
    if (!token) {
      throw new HAClientError(translate(lang, 'err.missingToken'))
    }
    if (isMixedContentBlocked(this.baseUrl)) {
      throw new HAClientError(
        lang === 'en'
          ? 'HTTPS app cannot call an insecure http:// Home Assistant URL (Mixed Content).'
          : 'HTTPS-App kann keine unsichere http://-Home-Assistant-URL aufrufen (Mixed Content).',
        undefined,
        translate(lang, 'err.httpsRequiredHint'),
      )
    }

    const url = `${this.baseUrl}${path}`
    const doFetch = async (bearer: string): Promise<Response> => {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${bearer}`)
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
      }
      try {
        return await this.fetchFn(url, { ...init, headers })
      } catch (err) {
        const origin =
          typeof window !== 'undefined' ? window.location.origin : 'https://ha.example.com'
        throw new HAClientError(
          err instanceof Error
            ? translate(lang, 'err.networkCors', { message: err.message })
            : translate(lang, 'err.networkGeneric'),
          undefined,
          translate(lang, 'err.corsHint', { origin }),
        )
      }
    }

    let response = await doFetch(token)

    if (response.status === 401 && this.getAccessToken) {
      try {
        const refreshed = await this.resolveAccessToken(true)
        if (refreshed) {
          response = await doFetch(refreshed)
        }
      } catch (err) {
        if (err instanceof HAOAuthExpiredError) {
          this.onAuthExpired?.()
          throw new HAClientError(err.message, 401)
        }
        throw err
      }
    }

    if (response.status === 401) {
      throw new HAClientError(
        lang === 'en'
          ? 'Authentication failed (HTTP 401).'
          : 'Authentifizierung fehlgeschlagen (HTTP 401).',
        401,
        translate(lang, 'err.authTokenHint'),
      )
    }
    if (response.status === 403) {
      throw new HAClientError(
        lang === 'en' ? 'Access denied (HTTP 403).' : 'Zugriff verweigert (HTTP 403).',
        403,
        translate(lang, 'err.forbiddenHint'),
      )
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new HAClientError(
        text
          ? translate(lang, 'err.apiErrorDetail', {
              status: response.status,
              detail: text.slice(0, 160),
            })
          : translate(lang, 'err.apiErrorStatus', { status: response.status }),
        response.status,
      )
    }

    if (response.status === 204) {
      return undefined as T
    }
    return (await response.json()) as T
  }

  async testConnection(): Promise<HAConnectionTestResult> {
    try {
      let haCfg: HAConfigResponse
      let states: HAStateItem[]
      if (this.preferWebSocket) {
        ;[haCfg, states] = await Promise.all([
          this.wsClient.sendCommand<HAConfigResponse>({ type: 'get_config' }),
          this.wsClient.sendCommand<HAStateItem[]>({ type: 'get_states' }),
        ])
      } else {
        await this.requestJson<{ message?: string }>('/api/')
        ;[haCfg, states] = await Promise.all([
          this.requestJson<HAConfigResponse>('/api/config'),
          this.requestJson<HAStateItem[]>('/api/states'),
        ])
      }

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
        version: haCfg.version,
        locationName: haCfg.location_name,
        timeZone: haCfg.time_zone,
        calendars,
        persons,
        climates: [],
      }
    } catch (err) {
      if (err instanceof HAClientError) {
        return {
          ok: false,
          calendars: [],
          persons: [],
          climates: [],
          error: err.message,
          hint: err.hint,
        }
      }
      return {
        ok: false,
        calendars: [],
        persons: [],
        climates: [],
        error:
          err instanceof Error
            ? err.message
            : translate(getActiveRuntimeLanguage(), 'err.unknownConnectionError'),
      }
    }
  }

  async fetchLiveStage2States(personEntityIds: string[]): Promise<LiveStage2StatesResult> {
    const states = this.preferWebSocket
      ? await this.wsClient.sendCommand<HAStateItem[]>({ type: 'get_states' })
      : await this.requestJson<HAStateItem[]>('/api/states')
    const byId = new Map<string, HAStateItem>()

    for (const item of states) {
      byId.set(item.entity_id, item)
    }

    const personStates: Record<string, string> = {}
    for (const pid of personEntityIds) {
      if (pid) {
        personStates[pid] = byId.get(pid)?.state ?? 'unknown'
      }
    }

    const presenceSensor =
      byId.get('sensor.schichtplan_presence_status') ??
      byId.get('sensor.schichtplan_heating_comfort_status')
    const plannedEmptySensor =
      byId.get('binary_sensor.schichtplan_house_planned_empty') ??
      byId.get('binary_sensor.schichtplan_haus_geplant_leer')
    const realHomeSensor =
      byId.get('binary_sensor.schichtplan_anyone_real_home') ??
      byId.get('binary_sensor.schichtplan_jemand_real_zuhause')
    const nextDepSensor =
      byId.get('sensor.schichtplan_next_departure') ??
      byId.get('sensor.schichtplan_naechste_abfahrt')
    const nextRetSensor =
      byId.get('sensor.schichtplan_next_return') ??
      byId.get('sensor.schichtplan_naechste_rueckkehr')
    const durationSensor =
      byId.get('sensor.schichtplan_empty_phase_duration') ??
      byId.get('sensor.schichtplan_leerphase_dauer')

    interface WSStatusShape {
      presence_status?: string
      presence_reason?: string
      heating_status?: string
      heating_reason?: string
      is_planned_empty_now?: boolean
      is_anyone_real_home?: boolean
      next_departure?: string | null
      next_return?: string | null
      current_or_next_duration_min?: number
    }

    let wsStatus: WSStatusShape | null = null
    try {
      const wsRes = await this.wsClient.sendCommand<{ status?: WSStatusShape | null }>({
        type: 'schichtplan/get_status',
      })
      if (wsRes && typeof wsRes === 'object' && 'status' in wsRes) {
        wsStatus = wsRes.status ?? null
      }
    } catch {
      wsStatus = null
    }

    const rawStatus = wsStatus?.presence_status ?? wsStatus?.heating_status ?? presenceSensor?.state
    const presenceStatus =
      rawStatus === 'Komfort'
        ? 'Anwesend'
        : rawStatus === 'Absenkung'
          ? 'Abwesend'
          : rawStatus === 'Wiederaufheizen'
            ? 'Rueckkehr_bald'
            : rawStatus

    const haSensors: Stage2HASensorStates = {
      installedInHA: Boolean(wsStatus || presenceSensor || plannedEmptySensor),
      presenceStatus,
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

  private normalizeWsCalendarEvents(rawEvents: unknown[]): RawHACalendarEvent[] {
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

  private async fetchEventsViaWebSocket(
    cleanId: string,
    startIso: string,
    endIso: string,
  ): Promise<RawHACalendarEvent[]> {
    try {
      const wsRes = await this.wsClient.sendCommand<{ events?: unknown[] }>({
        type: 'schichtplan/get_events',
        entity_id: cleanId,
        start: startIso,
        end: endIso,
      })
      if (Array.isArray(wsRes?.events)) {
        return this.normalizeWsCalendarEvents(wsRes.events)
      }
      return []
    } catch (wsErr) {
      const code =
        wsErr && typeof wsErr === 'object' && 'code' in wsErr
          ? String((wsErr as { code?: unknown }).code ?? '')
          : ''
      const wsMsg = wsErr instanceof Error ? wsErr.message : ''
      if (code === 'entity_not_found' || /nicht gefunden|not found/i.test(wsMsg)) {
        throw new HAClientError(
          translate(getActiveRuntimeLanguage(), 'err.calendarNotFound400', {
            entityId: cleanId,
          }),
          400,
        )
      }
      if (!isUnknownCommandError(wsErr)) {
        throw wsErr
      }
      const svcRes = await this.wsClient.sendCommand<{
        response?: Record<string, { events?: unknown[] }>
      }>({
        type: 'call_service',
        domain: 'calendar',
        service: 'get_events',
        service_data: {
          start_date_time: startIso,
          end_date_time: endIso,
        },
        target: { entity_id: cleanId },
        return_response: true,
      })
      const events = svcRes?.response?.[cleanId]?.events
      return Array.isArray(events) ? this.normalizeWsCalendarEvents(events) : []
    }
  }

  async fetchEvents(
    entityId: string,
    startIso: string,
    endIso: string,
  ): Promise<RawHACalendarEvent[]> {
    const cleanId = entityId.trim().toLowerCase()
    if (this.preferWebSocket) {
      try {
        return await this.fetchEventsViaWebSocket(cleanId, startIso, endIso)
      } catch (err) {
        const lang = getActiveRuntimeLanguage()
        if (err instanceof HAClientError) throw err
        throw new HAClientError(
          err instanceof Error
            ? translate(lang, 'err.calendarError', {
                entityId: cleanId,
                message: err.message,
              })
            : translate(lang, 'err.calendarLoadFailed', { entityId: cleanId }),
        )
      }
    }
    const query = `start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
    try {
      return await this.requestJson<RawHACalendarEvent[]>(
        `/api/calendars/${encodeURIComponent(cleanId)}?${query}`,
      )
    } catch (restErr) {
      const status = restErr instanceof HAClientError ? restErr.status : undefined
      if (status === 400 || status === 404 || status === undefined) {
        try {
          const wsRes = await this.wsClient.sendCommand<{ events?: RawHACalendarEvent[] }>({
            type: 'schichtplan/get_events',
            entity_id: cleanId,
            start: startIso,
            end: endIso,
          })
          if (Array.isArray(wsRes?.events)) {
            return wsRes.events
          }
        } catch (wsErr) {
          const code =
            wsErr && typeof wsErr === 'object' && 'code' in wsErr
              ? String((wsErr as { code?: unknown }).code ?? '')
              : ''
          const wsMsg = wsErr instanceof Error ? wsErr.message : ''
          if (
            code === 'entity_not_found' ||
            status === 400 ||
            /nicht gefunden|not found/i.test(wsMsg)
          ) {
            throw new HAClientError(
              translate(getActiveRuntimeLanguage(), 'err.calendarNotFound400', {
                entityId: cleanId,
              }),
              400,
              restErr instanceof HAClientError ? restErr.hint : undefined,
            )
          }
        }
      }
      const lang = getActiveRuntimeLanguage()
      if (restErr instanceof HAClientError) {
        if (!restErr.message.includes(cleanId)) {
          throw new HAClientError(
            translate(lang, 'err.calendarError', {
              entityId: cleanId,
              message: restErr.message,
            }),
            restErr.status,
            restErr.hint,
          )
        }
        throw restErr
      }
      throw new HAClientError(
        restErr instanceof Error
          ? translate(lang, 'err.calendarError', {
              entityId: cleanId,
              message: restErr.message,
            })
          : translate(lang, 'err.calendarLoadFailed', { entityId: cleanId }),
        status,
      )
    }
  }

  async createEvent(entityId: string, input: WriteEventInput): Promise<void> {
    // Prefer native HA WebSocket calendar/event/create, fallback to REST service
    try {
      await this.wsClient.sendCommand({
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
      // Fallback to calendar.create_event service (over WS in WebSocket-only mode, else REST)
      const serviceBody: Record<string, string> = {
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
      if (this.preferWebSocket) {
        await this.wsClient.sendCommand({
          type: 'call_service',
          domain: 'calendar',
          service: 'create_event',
          service_data: serviceBody,
          target: { entity_id: entityId },
        })
      } else {
        await this.requestJson('/api/services/calendar/create_event', {
          method: 'POST',
          body: JSON.stringify({ entity_id: entityId, ...serviceBody }),
        })
      }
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
      const lang = getActiveRuntimeLanguage()
      throw new HAClientError(
        translate(lang, 'err.eventUidMissing', { summary: existing.summary }),
        undefined,
        translate(lang, 'err.eventUidMissingHint'),
      )
    }

    return { uid: match.uid, recurrenceId: match.recurrence_id }
  }

  async deleteEvent(entityId: string, existing: ExistingEventRef): Promise<void> {
    const { uid, recurrenceId } = await this.resolveEventIdentity(entityId, existing)
    await this.wsClient.sendCommand({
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
    // Bitmask 4 = CalendarEntityFeature.UPDATE_EVENT
    const supportsDirectUpdate =
      supportedFeatures === undefined || (supportedFeatures & 4) !== 0

    if (supportsDirectUpdate) {
      try {
        const { uid, recurrenceId } = await this.resolveEventIdentity(entityId, existing)
        await this.wsClient.sendCommand({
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
        // Fall through to delete + create fallback strategy (Section 3)
      }
    }

    await this.deleteEvent(entityId, existing)
    await this.createEvent(entityId, input)
    return 'replaced'
  }

  async loadRemoteConfig(configEntityId: string): Promise<AppConfig | null> {
    let wsHandledEmpty = false
    try {
      const res = await this.wsClient.sendCommand<{ config?: AppConfig | null }>({
        type: 'schichtplan/get_config',
      })
      if (res && typeof res === 'object' && 'config' in res) {
        const cfg = res.config
        if (
          cfg &&
          typeof cfg === 'object' &&
          (Array.isArray(cfg.profiles) || Array.isArray(cfg.persons))
        ) {
          return cfg
        }
        wsHandledEmpty = true
      }
    } catch {
      // Integration WS endpoint not available — fall back to Sentinel-Event
    }

    if (!configEntityId) return null

    try {
      const events = await this.fetchEvents(
        configEntityId,
        '2000-01-01T00:00:00Z',
        '2000-01-03T00:00:00Z',
      )
      const sentinel = events.find((e) => e.summary === CONFIG_SENTINEL_SUMMARY)
      if (!sentinel) return null
      return parseConfigFromHASentinel(sentinel.description)
    } catch (err) {
      if (wsHandledEmpty) return null
      throw err
    }
  }

  async saveRemoteConfig(configEntityId: string, config: AppConfig): Promise<void> {
    try {
      const res = await this.wsClient.sendCommand<{ config?: unknown }>({
        type: 'schichtplan/save_config',
        config: config as unknown as Record<string, unknown>,
      })
      if (res && typeof res === 'object' && 'config' in res) {
        return
      }
    } catch {
      // Integration WS endpoint not available — fall back to Sentinel-Event
    }

    if (!configEntityId) {
      throw new HAClientError(
        translate(getActiveRuntimeLanguage(), 'err.noConfigCalendar'),
      )
    }

    const events = await this.fetchEvents(
      configEntityId,
      '2000-01-01T00:00:00Z',
      '2000-01-03T00:00:00Z',
    )
    const existing = events.filter((e) => e.summary === CONFIG_SENTINEL_SUMMARY)
    const serialized = serializeConfigForHASentinel(config)

    const writeInput: WriteEventInput = {
      summary: CONFIG_SENTINEL_SUMMARY,
      description: serialized,
      isAllDay: true,
      dtstart: CONFIG_SENTINEL_DATE,
      dtend: addDays(CONFIG_SENTINEL_DATE, 1),
      startDate: CONFIG_SENTINEL_DATE,
      endDateInclusive: CONFIG_SENTINEL_DATE,
      endDateExclusive: addDays(CONFIG_SENTINEL_DATE, 1),
    }

    if (existing.length === 1 && existing[0].uid) {
      await this.updateEvent(
        configEntityId,
        {
          uid: existing[0].uid,
          recurrenceId: existing[0].recurrence_id,
          summary: existing[0].summary,
          rawStart: existing[0].start.date ?? CONFIG_SENTINEL_DATE,
          rawEnd: existing[0].end.date ?? addDays(CONFIG_SENTINEL_DATE, 1),
          isAllDay: true,
        },
        writeInput,
      )
      return
    }

    for (const stale of existing) {
      await this.deleteEvent(configEntityId, {
        uid: stale.uid,
        recurrenceId: stale.recurrence_id,
        summary: stale.summary,
        rawStart: stale.start.date ?? CONFIG_SENTINEL_DATE,
        rawEnd: stale.end.date ?? addDays(CONFIG_SENTINEL_DATE, 1),
        isAllDay: true,
      })
    }

    await this.createEvent(configEntityId, writeInput)
  }
}
