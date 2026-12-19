import { useRef } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { eligible, conflicts } from '../services/overlays'
import type { HouseholdPerson, OverlayEvent } from '../types'
import { formatDateShort, isoToZonedParts } from '../utils/timezone'

export function CalendarSettings() {
  const { config, language, discoveredCalendars, upsertOverlay, deleteOverlay, t } = useApp()
  const de = language === 'de'
  const calendars = new Map(
    discoveredCalendars
      .filter((c) => c.domain === 'calendar')
      .map((c) => [c.entityId, c.friendlyName || c.entityId]),
  )
  for (const item of config.overlays)
    if (!calendars.has(item.entityId)) calendars.set(item.entityId, item.name)
  const choices = [...calendars].filter(([id]) => eligible(config, id))
  return (
    <section className="rule-panel space-y-3 rounded-2xl">
      <h2 className="text-base font-bold">
        {de ? 'Home Assistant Kalender · Nur lesen' : 'Home Assistant calendars · Read only'}
      </h2>
      <p>{t('household.overlaysDesc')}</p>
      {!choices.length && (
        <p>{de ? 'Keine weiteren Kalender gefunden.' : 'No other calendars found.'}</p>
      )}
      {choices.map(([entityId, name]) => {
        const stored = config.overlays.find((o) => o.entityId === entityId)
        const item = stored ?? {
          entityId,
          name,
          color: '#0284c7',
          enabled: false,
          isHolidayCalendar: false,
        }
        return (
          <div key={entityId} className="border-t border-[var(--sp-border)] pt-2">
            <label>
              <input
                type="checkbox"
                checked={item.enabled}
                onChange={(e) => upsertOverlay({ ...item, enabled: e.target.checked })}
              />{' '}
              {name} <small className="break-all opacity-70">{entityId}</small>
            </label>
            {stored && (
              <div className="flex items-center gap-2">
                <label>
                  <input
                    aria-label={de ? 'Kurzname' : 'Short name'}
                    placeholder={name}
                    value={item.name === name ? '' : item.name}
                    onChange={(e) => upsertOverlay({ ...item, name: e.target.value || name })}
                  />
                </label>
                <div className="w-12">
                  <input
                    type="color"
                    aria-label={de ? 'Farbe' : 'Color'}
                    value={item.color}
                    onChange={(e) => upsertOverlay({ ...item, color: e.target.value })}
                  />
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={!!item.isHolidayCalendar}
                    onChange={(e) =>
                      upsertOverlay({ ...item, isHolidayCalendar: e.target.checked })
                    }
                  />{' '}
                  {de ? 'Feiertage' : 'Holidays'}
                </label>
                <button
                  aria-label={t('household.removeOverlayAria', { name })}
                  onClick={() => deleteOverlay(entityId)}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

export function OverlayBadges({
  events,
  date,
  persons,
}: {
  events: OverlayEvent[]
  date: string
  persons: HouseholdPerson[]
}) {
  const { config, eventsByCalendar, language, t } = useApp()
  const dialog = useRef<HTMLDialogElement>(null)
  if (!events.length) return null
  const shifts = persons.flatMap((p) => eventsByCalendar[p.calendarEntityId] ?? [])
  const warnings = events.map((ev) => conflicts(ev, shifts, date, config.timeZone))
  const warning = language === 'de' ? 'Zeitkonflikt' : 'Time conflict'
  return (
    <>
      <button
        type="button"
        className="flex min-w-0 max-w-full items-center gap-1 overflow-hidden px-1 py-1 text-[10px] sm:text-xs"
        title={events.map((e) => e.summary).join(' · ')}
        onClick={() => dialog.current?.showModal()}
      >
        {warnings.includes(true) && (
          <TriangleAlert className="shrink-0 text-amber-600" size={14} aria-label={warning} />
        )}
        {events.slice(0, 3).map((ev, i) => (
          <span
            key={i}
            style={{ background: ev.color }}
            className="h-2 w-2 shrink-0 rounded-full"
          />
        ))}
        <span className="truncate">{events[0].summary}</span>
        {events.length > 1 && <span>+{events.length - 1}</span>}
      </button>
      <dialog
        ref={dialog}
        className="rule-panel m-auto w-[min(94vw,26rem)] space-y-3 rounded-2xl shadow-xl backdrop:bg-black/50"
      >
        <div className="flex items-center justify-between">
          <strong>{formatDateShort(date, language)}</strong>
          <button onClick={() => dialog.current?.close()}>{t('common.close')}</button>
        </div>
        {events.map((ev, i) => {
          const end = ev.endTimestampMs
            ? isoToZonedParts(new Date(ev.endTimestampMs).toISOString(), config.timeZone).date
            : ev.endDate
          return (
            <article
              className="space-y-1 border-l-4 pl-3 break-words"
              key={i}
              style={{ borderColor: ev.color }}
            >
              <p>
                {ev.calendarName}{' '}
                {warnings[i] && <strong className="text-amber-600">⚠ {warning}</strong>}
              </p>
              <h3 className="text-base font-bold">{ev.summary}</h3>
              <p>
                {ev.startDate} {ev.isAllDay ? t('common.allDay') : ev.startTime}
                {(end !== ev.startDate || !ev.isAllDay) && (
                  <>
                    {' '}
                    – {end !== ev.startDate && end} {ev.endTime}
                  </>
                )}
              </p>
              {ev.location && <p>{ev.location}</p>}
              {ev.description && <p className="whitespace-pre-line opacity-75">{ev.description}</p>}
            </article>
          )
        })}
      </dialog>
    </>
  )
}
