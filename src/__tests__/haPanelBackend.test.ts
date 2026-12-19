import { loadOverlays } from '../services/overlays'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { HAPanelBackend } from '../services/haPanelBackend'
import type { HAPanelBridge, HAPanelRawState } from '../services/haPanelBridge'
import { loadStoredConnection, saveStoredConnection } from '../services/storage'

function createMockBridge(options?: {
  failUpdate?: boolean
  states?: HAPanelRawState[]
  remoteConfig?: Record<string, unknown>
}) {
  const wsCalls: Array<Record<string, unknown>> = []
  const apiCalls: Array<{ method: string; path: string }> = []
  let savedConfig: Record<string, unknown> | null = options?.remoteConfig ?? null

  const defaultStates: HAPanelRawState[] = options?.states ?? [
    {
      entity_id: 'calendar.schicht_viktor',
      state: 'off',
      attributes: { friendly_name: 'Schicht Viktor', supported_features: 7 },
    },
    {
      entity_id: 'person.viktor',
      state: 'home',
      attributes: { friendly_name: 'Viktor' },
    },
    {
      entity_id: 'sensor.schichtplan_presence_status',
      state: 'Anwesend',
      attributes: { grund: 'Mindestens eine Person ist real zu Hause' },
    },
    {
      entity_id: 'binary_sensor.schichtplan_house_planned_empty',
      state: 'off',
    },
  ]

  const bridge: HAPanelBridge = {
    isReady: () => true,
    waitForHass: vi.fn(async () => undefined),
    getConfig: () => ({
      version: '2026.12.0',
      location_name: 'Zuhause',
      time_zone: 'Europe/Berlin',
    }),
    getStates: () => defaultStates,
    callApi: vi.fn(async (method, path) => {
      apiCalls.push({ method, path })
      return [] as never
    }),
    callWS: vi.fn(async (msg) => {
      wsCalls.push(msg)
      if (msg.type === 'schichtplan/get_config') {
        return { config: savedConfig } as never
      }
      if (msg.type === 'schichtplan/save_config') {
        savedConfig = msg.config as Record<string, unknown>
        return { config: savedConfig } as never
      }
      if (msg.type === 'schichtplan/get_status') {
        return {
          status: {
            presence_status: 'Anwesend',
            presence_reason: 'Mindestens eine Person ist real zu Hause',
            is_planned_empty_now: false,
            is_anyone_real_home: true,
            next_departure: null,
            next_return: null,
            current_or_next_duration_min: 530,
          },
        } as never
      }
      if (msg.type === 'calendar/event/update' && options?.failUpdate) {
        throw new Error('Update not supported')
      }
      return {} as never
    }),
    callService: vi.fn(async () => undefined),
    getDarkMode: () => true,
    isNarrow: () => false,
    toggleSidebar: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
  }

  return { bridge, wsCalls, apiCalls, getSavedConfig: () => savedConfig }
}

describe('HAPanelBackend WebSocket & frontend bridge integration', () => {
  it('falls back from a missing overlay service response to a read-only REST request', async () => {
    const { bridge, wsCalls, apiCalls } = createMockBridge()
    const backend = new HAPanelBackend(bridge)
    const start = '2026-03-01T00:00:00+01:00'
    const end = '2026-04-01T00:00:00+02:00'
    const cfg = createDefaultAppConfig()
    await loadOverlays(backend, cfg, start, end)
    expect(wsCalls).toHaveLength(1)
    expect(wsCalls[0]).toMatchObject({
      type: 'call_service',
      service: 'get_events',
      return_response: true,
    })
    expect(apiCalls).toEqual([
      {
        method: 'GET',
        path: `calendars/calendar.feiertage_bayern?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
      },
    ])
  })

  it('discovers calendars, persons, and live custom integration sensors', async () => {
    const { bridge } = createMockBridge()
    const backend = new HAPanelBackend(bridge)

    const conn = await backend.testConnection()
    expect(conn.ok).toBe(true)
    expect(conn.version).toBe('2026.12.0')
    expect(conn.calendars.map((c) => c.entityId)).toEqual(['calendar.schicht_viktor'])
    expect(conn.persons.map((p) => p.entityId)).toEqual(['person.viktor'])

    const live = await backend.fetchLiveStage2States(['person.viktor'])
    expect(live.personStates['person.viktor']).toBe('home')
    expect(live.haSensors.installedInHA).toBe(true)
    expect(live.haSensors.presenceStatus).toBe('Anwesend')
    expect(live.haSensors.realAnyoneHome).toBe('on')
  })

  it('normalizes legacy sensor.schichtplan_heating_comfort_status state values cleanly', async () => {
    const { bridge } = createMockBridge({
      states: [
        {
          entity_id: 'sensor.schichtplan_heating_comfort_status',
          state: 'Komfort',
          attributes: { grund: 'Legacy Zustand' },
        },
      ],
    })
    bridge.callWS = vi.fn(async () => ({ status: null }) as never)
    const backend = new HAPanelBackend(bridge)

    const live = await backend.fetchLiveStage2States([])
    expect(live.haSensors.installedInHA).toBe(true)
    expect(live.haSensors.presenceStatus).toBe('Anwesend')
  })

  it('triggers schichtplan/refresh after creating or replacing events', async () => {
    const { bridge, wsCalls } = createMockBridge({ failUpdate: true })
    const backend = new HAPanelBackend(bridge)

    const outcome = await backend.updateEvent(
      'calendar.schicht_viktor',
      {
        uid: 'uid-99',
        summary: 'F - Frühschicht',
        rawStart: '2026-12-18T06:00:00+01:00',
        rawEnd: '2026-12-18T14:00:00+01:00',
        isAllDay: false,
      },
      {
        summary: 'S - Spätschicht',
        description: '{}',
        isAllDay: false,
        dtstart: '2026-12-18T14:00:00+01:00',
        dtend: '2026-12-18T22:00:00+01:00',
        startDate: '2026-12-18',
        endDateInclusive: '2026-12-18',
      },
      7,
    )

    expect(outcome).toBe('replaced')
    expect(wsCalls.map((m) => m.type)).toEqual([
      'calendar/event/update',
      'calendar/event/delete',
      'schichtplan/refresh',
      'calendar/event/create',
      'schichtplan/refresh',
    ])
  })

  it('lists, creates, and deletes managed HA calendars via WebSocket commands', async () => {
    const { bridge, wsCalls } = createMockBridge()
    const origCallWS = bridge.callWS
    bridge.callWS = vi.fn(async (msg: Record<string, unknown>) => {
      wsCalls.push(msg as { type: string; [key: string]: unknown })
      if (msg.type === 'schichtplan/list_calendars') {
        return {
          calendars: [
            {
              id: 'schicht_lisa',
              entityId: 'calendar.schicht_lisa',
              name: 'Schicht Lisa',
              color: '#2563EB',
              managed: true,
              supportedFeatures: 7,
            },
          ],
        }
      }
      if (msg.type === 'schichtplan/create_calendar') {
        return {
          calendar: {
            id: 'schicht_max',
            entityId: 'calendar.schicht_max',
            name: String(msg.name),
            color: String(msg.color ?? '#0F766E'),
            managed: true,
            supportedFeatures: 7,
          },
        }
      }
      if (msg.type === 'schichtplan/delete_calendar') {
        return { deleted: true, id: 'schicht_max', entityId: String(msg.entity_id) }
      }
      return origCallWS(msg)
    }) as unknown as typeof bridge.callWS

    const backend = new HAPanelBackend(bridge)
    const listed = await backend.listManagedCalendars()
    expect(listed).toHaveLength(1)
    expect(listed[0].entityId).toBe('calendar.schicht_lisa')

    const created = await backend.createCalendar('Schicht Max', '#0F766E')
    expect(created.entityId).toBe('calendar.schicht_max')
    expect(created.name).toBe('Schicht Max')

    await backend.deleteCalendar('calendar.schicht_max')

    expect(wsCalls.some((m) => m.type === 'schichtplan/list_calendars')).toBe(true)
    expect(wsCalls.some((m) => m.type === 'schichtplan/create_calendar' && m.name === 'Schicht Max')).toBe(true)
    expect(wsCalls.some((m) => m.type === 'schichtplan/delete_calendar' && m.entity_id === 'calendar.schicht_max')).toBe(true)
    expect(wsCalls.some((m) => m.type === 'schichtplan/refresh')).toBe(true)
  })

  it('handles unknown_command gracefully on older HA integration versions in HAPanelBackend', async () => {
    const { bridge } = createMockBridge()
    bridge.callWS = vi.fn(async () => {
      throw { code: 'unknown_command', message: 'Unknown command.' }
    }) as unknown as typeof bridge.callWS
    const backend = new HAPanelBackend(bridge)

    await expect(backend.listManagedCalendars()).resolves.toEqual([])
    await expect(backend.createCalendar('Schicht Neu')).rejects.toThrow(/v1\.5\.0/)
    await expect(backend.deleteCalendar('calendar.schicht_neu')).rejects.toThrow(/v1\.5\.0/)

    bridge.callWS = vi.fn(async () => {
      throw { code: 'invalid_format', message: 'Kalendername darf nicht leer sein.' }
    }) as unknown as typeof bridge.callWS
    await expect(backend.createCalendar('   ')).rejects.toThrow(
      /Kalendername darf nicht leer sein/,
    )
  })

  it('round-trips configuration through schichtplan/save_config and schichtplan/get_config', async () => {
    const { bridge } = createMockBridge()
    const backend = new HAPanelBackend(bridge)

    const cfg = createDefaultAppConfig()
    await backend.saveRemoteConfig('', cfg)
    const loaded = await backend.loadRemoteConfig('')

    expect(loaded).not.toBeNull()
    expect(loaded!.profiles).toHaveLength(cfg.profiles.length)
    expect(loaded!.persons).toHaveLength(cfg.persons.length)
  })

  it('forwards subscribeEvents calls to the bridge and cleans up on unsubscribe', async () => {
    const { bridge } = createMockBridge()
    const unsubSpy = vi.fn()
    bridge.subscribeEvents = vi.fn(async (_eventType, callback) => {
      callback({ event_type: 'schichtplan_config_updated', data: { source: 'websocket' } })
      return unsubSpy
    })

    const backend = new HAPanelBackend(bridge)
    const received: unknown[] = []
    const unsub = await backend.subscribeEvents('schichtplan_config_updated', (ev) => {
      received.push(ev)
    })

    expect(bridge.subscribeEvents).toHaveBeenCalledTimes(1)
    expect(received).toHaveLength(1)

    unsub()
    expect(unsubSpy).toHaveBeenCalledTimes(1)
  })

  it('falls back to schichtplan/get_events when callApi rejects with plain HTTP 400 object', async () => {
    const { bridge, wsCalls } = createMockBridge()
    bridge.callApi = vi.fn(async () => {
      throw { error: 'Response error: 400', status_code: 400 }
    })
    const origCallWS = bridge.callWS
    bridge.callWS = vi.fn(async (msg: Record<string, unknown>) => {
      wsCalls.push(msg)
      if (msg.type === 'schichtplan/get_events') {
        return {
          events: [
            {
              uid: 'ws-ev-1',
              summary: 'F - Frühschicht',
              start: { dateTime: '2026-12-18T06:00:00+01:00' },
              end: { dateTime: '2026-12-18T14:00:00+01:00' },
            },
          ],
          entity_id: 'calendar.schicht_viktor',
        }
      }
      return origCallWS(msg)
    }) as unknown as typeof bridge.callWS

    const backend = new HAPanelBackend(bridge)
    const events = await backend.fetchEvents(
      '  Calendar.Schicht_Viktor  ',
      '2026-12-01T00:00:00Z',
      '2026-12-31T23:59:59Z',
    )

    expect(events).toHaveLength(1)
    expect(events[0].summary).toBe('F - Frühschicht')
    const wsCall = wsCalls.find((m) => m.type === 'schichtplan/get_events')
    expect(wsCall?.entity_id).toBe('calendar.schicht_viktor')
  })

  it('throws clear Haushalt diagnostic with entity ID when HTTP 400 and WS fallback fail', async () => {
    const { bridge } = createMockBridge()
    bridge.callApi = vi.fn(async () => {
      throw { error: 'Response error: 400', status_code: 400 }
    })
    bridge.callWS = vi.fn(async (msg: Record<string, unknown>) => {
      if (msg.type === 'schichtplan/get_events') {
        throw { code: 'entity_not_found', message: 'not found' }
      }
      return {}
    }) as unknown as typeof bridge.callWS

    const backend = new HAPanelBackend(bridge)
    await expect(
      backend.fetchEvents(
        'calendar.fehlend',
        '2026-12-01T00:00:00Z',
        '2026-12-31T23:59:59Z',
      ),
    ).rejects.toThrow(/calendar\.fehlend.*HTTP 400.*Haushalt/i)

    bridge.callWS = vi.fn(async (msg: Record<string, unknown>) => {
      if (msg.type === 'schichtplan/get_events') {
        throw { code: 'unknown_command', message: 'Unknown command.' }
      }
      return {}
    }) as unknown as typeof bridge.callWS

    await expect(
      backend.fetchEvents(
        'calendar.veraltet',
        '2026-12-01T00:00:00Z',
        '2026-12-31T23:59:59Z',
      ),
    ).rejects.toThrow(/calendar\.veraltet.*HTTP 400.*Haushalt/i)
  })
})

describe('loadStoredConnection auto-HA mode resolution', () => {
  function stubMemoryStorage(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial))
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
    })
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('automatically selects mode "ha" when baseUrl and accessToken are present unless explicitDemo is true', () => {
    stubMemoryStorage({
      schichtplan_ha_connection_v1: JSON.stringify({
        mode: 'demo',
        baseUrl: 'https://ha.example.com',
        accessToken: 'abc-token',
      }),
    })

    expect(loadStoredConnection()).toEqual({
      mode: 'ha',
      baseUrl: 'https://ha.example.com',
      accessToken: 'abc-token',
    })
  })

  it('keeps mode "demo" when explicitDemo is true or credentials are incomplete', () => {
    stubMemoryStorage({
      schichtplan_ha_connection_v1: JSON.stringify({
        mode: 'demo',
        baseUrl: 'https://ha.example.com',
        accessToken: 'abc-token',
        explicitDemo: true,
      }),
    })
    expect(loadStoredConnection().mode).toBe('demo')
    expect(loadStoredConnection().explicitDemo).toBe(true)

    saveStoredConnection({
      mode: 'ha',
      baseUrl: 'https://ha.example.com',
      accessToken: '',
    })
    expect(loadStoredConnection().mode).toBe('demo')
  })
})
