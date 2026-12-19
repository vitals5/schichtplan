import { expect, it, vi } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { DemoBackend } from '../services/demoBackend'
import { conflicts, eligible, getOverlayBatch, loadOverlays } from '../services/overlays'
import { projectPlan, fromProfile } from '../utils/rules'
import { rawHAEventToOverlayEvent } from '../utils/eventCodec'

const config = createDefaultAppConfig()
const person = config.persons[0]
const overlay = { entityId: 'calendar.verein', name: 'Verein', color: '#112233', enabled: true }
const night = fromProfile(
  config.profiles.find((p) => p.id === 'night')!,
  person.id,
  '2026-03-01',
)
const mon = '2026-03-02'
const zone = 'Europe/Berlin'
const shifts = projectPlan({ ...config, rules: [night] }, {}, mon, mon).active[
  person.calendarEntityId
]
const appointment = {
  summary: 'Training',
  location: 'Halle',
  start: { dateTime: mon + 'T05:30:00+01:00' },
  end: { dateTime: mon + 'T07:00:00+01:00' },
}

it('erkennt den Überhang am Montag, aber keine Berührung um 06:00 oder inaktive Schicht', () => {
  const event = rawHAEventToOverlayEvent(appointment, overlay, zone)!
  expect(conflicts(event, shifts, mon, zone)).toBe(true)
  expect(conflicts(event, [{ ...shifts[0], suppressedBy: 'u' }], mon, zone)).toBe(false)
  const later = rawHAEventToOverlayEvent(
    { ...appointment, start: { dateTime: mon + 'T06:00:00' } },
    overlay,
    zone,
  )!
  expect(conflicts(later, shifts, mon, zone)).toBe(false)
})
it('zeigt ganztägige Termine bis zum exklusiven Ende konfliktfrei an', () => {
  const event = rawHAEventToOverlayEvent(
    { summary: 'Feier', start: { date: night.startDate }, end: { date: mon } },
    overlay,
    zone,
  )!
  expect(event).toMatchObject({
    startDate: night.startDate,
    endDate: night.startDate,
    isAllDay: true,
    summary: 'Feier',
  })
  expect(conflicts(event, shifts, night.startDate, zone)).toBe(false)
})
it('begrenzt mehrtägige Konflikte auf den jeweiligen lokalen Tag', () => {
  const event = rawHAEventToOverlayEvent(
    { ...appointment, end: { dateTime: '2026-03-04T00:00:00+01:00' } },
    overlay,
    zone,
  )!
  expect(event.endDate).toBe('2026-03-03')
  expect(conflicts(event, shifts, event.endDate, zone)).toBe(false)
})
it('sendet eine Sammelabfrage, puffert pro Zeitraum und isoliert Fehler', async () => {
  const backend = new DemoBackend()
  const b = { ...overlay, entityId: 'calendar.b', name: 'B' }
  const send = vi.fn(async () => ({
    response: {
      [overlay.entityId]: {
        events: [
          { ...appointment, start: appointment.start.dateTime, end: appointment.end.dateTime },
        ],
      },
    },
  }))
  const fetchOverlayBatch = (ids: string[], start: string, end: string) =>
    getOverlayBatch(send, ids, start, end)
  const rest = vi
    .spyOn(backend, 'fetchEvents')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([appointment])
  const client = Object.assign(backend, { fetchOverlayBatch })
  const cfg = {
    ...config,
    overlays: [
      overlay,
      b,
      { ...overlay, entityId: person.calendarEntityId },
      { ...overlay, entityId: 'calendar.c', enabled: false },
    ],
  }
  const first = await loadOverlays(client, cfg, 'start', 'end')
  expect(first.failures).toEqual(['B'])
  expect(first.events[0]).toMatchObject({
    location: 'Halle',
    startTime: '05:30',
    calendarName: 'Verein',
  })
  expect(send).toHaveBeenCalledWith({
    type: 'call_service',
    domain: 'calendar',
    service: 'get_events',
    target: { entity_id: ['calendar.verein', 'calendar.b'] },
    return_response: true,
    service_data: { start_date_time: 'start', end_date_time: 'end' },
  })
  expect((await loadOverlays(client, cfg, 'start', 'end')).events).toHaveLength(2)
  await loadOverlays(client, cfg, 'start', 'end')
  expect(send).toHaveBeenCalledTimes(2)
  expect(rest).toHaveBeenCalledTimes(2)
  await loadOverlays(client, cfg, 'next', 'end')
  expect(send).toHaveBeenCalledTimes(3)
  expect(eligible({ ...cfg, configSyncEntityId: 'calendar.speicher' }, 'calendar.speicher')).toBe(
    false,
  )
})
