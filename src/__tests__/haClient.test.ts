import { describe, expect, it } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { HAClient } from '../services/haClient'
import { HAWebSocketClient } from '../services/haWebSocket'

class FakeWebSocket {
  readyState = 1
  onmessage: ((ev: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  sentMessages: Array<Record<string, unknown>> = []
  private handler: (msg: Record<string, unknown>) => { success: boolean; result?: unknown; error?: { code: string; message: string } }

  constructor(
    handler: (msg: Record<string, unknown>) => { success: boolean; result?: unknown; error?: { code: string; message: string } },
  ) {
    this.handler = handler
    queueMicrotask(() => {
      this.onmessage?.({ data: JSON.stringify({ type: 'auth_required' }) })
    })
  }

  send(raw: string): void {
    const msg = JSON.parse(raw) as Record<string, unknown>
    this.sentMessages.push(msg)
    if (msg.type === 'auth') {
      queueMicrotask(() => {
        this.onmessage?.({ data: JSON.stringify({ type: 'auth_ok' }) })
      })
      return
    }
    const resp = this.handler(msg)
    queueMicrotask(() => {
      this.onmessage?.({
        data: JSON.stringify({
          id: msg.id,
          type: 'result',
          ...resp,
        }),
      })
    })
  }

  close(): void {
    this.readyState = 3
  }
}

describe('HAClient REST + WebSocket + Fallback integration', () => {
  it('tests connection and extracts calendar.* and person.* entities', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url.endsWith('/api/')) {
        return new Response(JSON.stringify({ message: 'API running.' }), { status: 200 })
      }
      if (url.endsWith('/api/config')) {
        return new Response(
          JSON.stringify({
            version: '2026.12.1',
            location_name: 'Zuhause',
            time_zone: 'Europe/Berlin',
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/api/states')) {
        return new Response(
          JSON.stringify([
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
            { entity_id: 'light.flur', state: 'on', attributes: {} },
          ]),
          { status: 200 },
        )
      }
      return new Response('Not found', { status: 404 })
    }

    const client = new HAClient({
      baseUrl: 'https://ha.example.com/',
      accessToken: 'test-token',
      fetchFn: fakeFetch,
      createWebSocket: () => new FakeWebSocket(() => ({ success: true })) as unknown as WebSocket,
    })

    const res = await client.testConnection()
    expect(res.ok).toBe(true)
    expect(res.version).toBe('2026.12.1')
    expect(res.calendars).toHaveLength(1)
    expect(res.calendars[0].entityId).toBe('calendar.schicht_viktor')
    expect(res.persons).toHaveLength(1)
    expect(res.persons[0].entityId).toBe('person.viktor')
  })

  it('falls back to delete + create when calendar/event/update fails or is unsupported', async () => {
    const wsCalls: string[] = []
    const client = new HAClient({
      baseUrl: 'https://ha.example.com',
      accessToken: 'test-token',
      fetchFn: async () => new Response('[]', { status: 200 }),
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          wsCalls.push(String(msg.type))
          if (msg.type === 'calendar/event/update') {
            return {
              success: false,
              error: { code: 'not_supported', message: 'Update not supported' },
            }
          }
          return { success: true, result: null }
        }) as unknown as WebSocket,
    })

    const outcome = await client.updateEvent(
      'calendar.schicht_viktor',
      {
        uid: 'uid-123',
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
    expect(wsCalls).toEqual([
      'calendar/event/update',
      'calendar/event/delete',
      'schichtplan/refresh',
      'calendar/event/create',
      'schichtplan/refresh',
    ])
  })

  it('round-trips remote config sentinel event without storing accessToken', async () => {
    let storedEvents: Array<{
      uid: string
      summary: string
      description: string
      start: { date?: string }
      end: { date?: string }
    }> = []

    const client = new HAClient({
      baseUrl: 'https://ha.example.com',
      accessToken: 'SUPER-SECRET-TOKEN',
      fetchFn: async (input) => {
        const url = String(input)
        if (url.includes('/api/calendars/')) {
          return new Response(JSON.stringify(storedEvents), { status: 200 })
        }
        return new Response('[]', { status: 200 })
      },
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          if (msg.type === 'calendar/event/create') {
            const ev = msg.event as {
              summary: string
              description: string
              dtstart: string
              dtend: string
            }
            storedEvents.push({
              uid: 'cfg-uid-1',
              summary: ev.summary,
              description: ev.description,
              start: { date: ev.dtstart },
              end: { date: ev.dtend },
            })
          }
          return { success: true }
        }) as unknown as WebSocket,
    })

    const cfg = createDefaultAppConfig()
    await client.saveRemoteConfig('calendar.schicht_viktor', cfg)

    expect(storedEvents).toHaveLength(1)
    expect(storedEvents[0].description).not.toContain('SUPER-SECRET-TOKEN')

    const loaded = await client.loadRemoteConfig('calendar.schicht_viktor')
    expect(loaded).not.toBeNull()
    expect(loaded!.profiles).toHaveLength(cfg.profiles.length)
    expect(loaded!.persons).toHaveLength(cfg.persons.length)
  })

  it('prefers schichtplan/save_config and schichtplan/get_config when integration is installed', async () => {
    const wsCommands: string[] = []
    let storedConfig: Record<string, unknown> | null = null

    const client = new HAClient({
      baseUrl: 'https://ha.local:8123',
      accessToken: 'SUPER-SECRET-TOKEN',
      fetchFn: (async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch,
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          wsCommands.push(String(msg.type))
          if (msg.type === 'schichtplan/save_config') {
            storedConfig = msg.config as Record<string, unknown>
            return { success: true, result: { config: storedConfig } }
          }
          if (msg.type === 'schichtplan/get_config') {
            return { success: true, result: { config: storedConfig } }
          }
          if (String(msg.type).startsWith('calendar/')) {
            throw new Error('Sentinel calendar fallback should not run when integration WS is available')
          }
          return { success: true }
        }) as unknown as WebSocket,
    })

    const cfg = createDefaultAppConfig()
    await client.saveRemoteConfig('', cfg)

    expect(wsCommands).toContain('schichtplan/save_config')
    expect(storedConfig).not.toBeNull()
    expect(JSON.stringify(storedConfig)).not.toContain('SUPER-SECRET-TOKEN')

    const loaded = await client.loadRemoteConfig('')
    expect(wsCommands).toContain('schichtplan/get_config')
    expect(loaded).not.toBeNull()
    expect(loaded!.profiles).toHaveLength(cfg.profiles.length)
    expect(loaded!.persons).toHaveLength(cfg.persons.length)
  })

  it('triggers schichtplan/refresh over WebSocket after createEvent and deleteEvent', async () => {
    const wsCommands: string[] = []

    const client = new HAClient({
      baseUrl: 'https://ha.local:8123',
      accessToken: 'token',
      fetchFn: (async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch,
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          wsCommands.push(String(msg.type))
          return { success: true, result: {} }
        }) as unknown as WebSocket,
    })

    await client.createEvent('calendar.schicht_viktor', {
      summary: 'F - Frühschicht',
      description: '{"schema":1}',
      isAllDay: false,
      startDate: '2026-12-20',
      endDateInclusive: '2026-12-20',
      dtstart: '2026-12-20T06:00:00+01:00',
      dtend: '2026-12-20T14:00:00+01:00',
    })
    await new Promise((r) => setTimeout(r, 15))
    expect(wsCommands).toContain('calendar/event/create')
    expect(wsCommands).toContain('schichtplan/refresh')

    wsCommands.length = 0
    await client.deleteEvent('calendar.schicht_viktor', {
      uid: 'uid-123',
      rawStart: '2026-12-20T06:00:00+01:00',
      rawEnd: '2026-12-20T14:00:00+01:00',
      isAllDay: false,
      summary: 'F - Frühschicht',
    })
    await new Promise((r) => setTimeout(r, 15))
    expect(wsCommands).toContain('calendar/event/delete')
    expect(wsCommands).toContain('schichtplan/refresh')
  })

  it('subscribes and unsubscribes to HA bus events via HAWebSocketClient.subscribeEvents', async () => {
    let activeSocket: FakeWebSocket | null = null
    const ws = new HAWebSocketClient({
      baseUrl: 'https://ha.local:8123',
      accessToken: 'token',
      createWebSocket: () => {
        activeSocket = new FakeWebSocket(() => ({ success: true, result: null }))
        return activeSocket as unknown as WebSocket
      },
    })

    const events: unknown[] = []
    const unsub = await ws.subscribeEvents('schichtplan_config_updated', (ev) => {
      events.push(ev)
    })

    const subMsg = activeSocket!.sentMessages.find((m) => m.type === 'subscribe_events')
    expect(subMsg).toBeDefined()
    expect(subMsg!.event_type).toBe('schichtplan_config_updated')

    activeSocket!.onmessage?.({
      data: JSON.stringify({
        id: subMsg!.id,
        type: 'event',
        event: { event_type: 'schichtplan_config_updated', data: { source: 'websocket' } },
      }),
    })

    expect(events).toHaveLength(1)
    expect(events[0]).toEqual({ event_type: 'schichtplan_config_updated', data: { source: 'websocket' } })

    unsub()
    await new Promise((r) => setTimeout(r, 10))
    const unsubMsg = activeSocket!.sentMessages.find((m) => m.type === 'unsubscribe_events')
    expect(unsubMsg).toBeDefined()
    expect(unsubMsg!.subscription).toBe(subMsg!.id)

    ws.close()
  })

  it('lists, creates, and deletes managed HA calendars via WS and handles unknown_command', async () => {
    const wsCommands: string[] = []
    let failUnknown = false

    const client = new HAClient({
      baseUrl: 'https://ha.local:8123',
      accessToken: 'token',
      fetchFn: (async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch,
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          wsCommands.push(String(msg.type))
          if (failUnknown && String(msg.type).startsWith('schichtplan/')) {
            return {
              success: false,
              error: { code: 'unknown_command', message: 'Unknown command.' },
            }
          }
          if (msg.type === 'schichtplan/list_calendars') {
            return {
              success: true,
              result: {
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
              },
            }
          }
          if (msg.type === 'schichtplan/create_calendar') {
            return {
              success: true,
              result: {
                calendar: {
                  id: 'schicht_max',
                  entityId: 'calendar.schicht_max',
                  name: msg.name,
                  color: msg.color ?? '#0F766E',
                  managed: true,
                  supportedFeatures: 7,
                },
              },
            }
          }
          if (msg.type === 'schichtplan/delete_calendar') {
            return {
              success: true,
              result: {
                deleted: true,
                id: 'schicht_max',
                entityId: msg.entity_id,
              },
            }
          }
          return { success: true, result: {} }
        }) as unknown as WebSocket,
    })

    const listed = await client.listManagedCalendars()
    expect(listed).toHaveLength(1)
    expect(listed[0].entityId).toBe('calendar.schicht_lisa')

    const created = await client.createCalendar('Schicht Max', '#0F766E')
    expect(created.entityId).toBe('calendar.schicht_max')
    expect(created.name).toBe('Schicht Max')

    await client.deleteCalendar('calendar.schicht_max')
    await new Promise((r) => setTimeout(r, 15))
    expect(wsCommands).toContain('schichtplan/list_calendars')
    expect(wsCommands).toContain('schichtplan/create_calendar')
    expect(wsCommands).toContain('schichtplan/delete_calendar')
    expect(wsCommands).toContain('schichtplan/refresh')

    failUnknown = true
    await expect(client.listManagedCalendars()).resolves.toEqual([])
    await expect(client.createCalendar('Schicht Neu')).rejects.toThrow(/v1\.5\.0/)
    await expect(client.deleteCalendar('calendar.schicht_neu')).rejects.toThrow(/v1\.5\.0/)
    client.close()
  })

  it('falls back to schichtplan/get_events when REST /api/calendars returns HTTP 400', async () => {
    const wsCalls: Array<Record<string, unknown>> = []
    let failWSUnknown = false

    const client = new HAClient({
      baseUrl: 'https://ha.example.com',
      accessToken: 'token',
      fetchFn: async () => new Response('', { status: 400 }),
      createWebSocket: () =>
        new FakeWebSocket((msg) => {
          wsCalls.push(msg)
          if (msg.type === 'schichtplan/get_events') {
            if (failWSUnknown) {
              return {
                success: false,
                error: { code: 'unknown_command', message: 'Unknown command.' },
              }
            }
            return {
              success: true,
              result: {
                events: [
                  {
                    uid: 'rest-fallback-1',
                    summary: 'S - Spätschicht',
                    start: { dateTime: '2026-12-18T14:00:00+01:00' },
                    end: { dateTime: '2026-12-18T22:00:00+01:00' },
                  },
                ],
                entity_id: 'calendar.schicht_viktoria',
              },
            }
          }
          return { success: true, result: {} }
        }) as unknown as WebSocket,
    })

    const events = await client.fetchEvents(
      'calendar.schicht_viktoria',
      '2026-12-01T00:00:00Z',
      '2026-12-31T23:59:59Z',
    )
    expect(events).toHaveLength(1)
    expect(events[0].summary).toBe('S - Spätschicht')
    expect(wsCalls.some((m) => m.type === 'schichtplan/get_events')).toBe(true)

    failWSUnknown = true
    await expect(
      client.fetchEvents(
        'calendar.nicht_da',
        '2026-12-01T00:00:00Z',
        '2026-12-31T23:59:59Z',
      ),
    ).rejects.toThrow(/calendar\.nicht_da.*HTTP 400.*Haushalt/i)

    client.close()
  })
})
