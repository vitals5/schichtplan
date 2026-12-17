import { describe, expect, it } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { HAClient } from '../services/haClient'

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
      'calendar/event/create',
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
})
