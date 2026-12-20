import { holidayLabel } from '../utils/holidays'
import { OverlayBadges } from './CalendarOverlay'
import { useMemo, useRef, type PointerEvent } from 'react'
import { Car, Home, Moon, Plus } from 'lucide-react'
import { useApp } from '../context/AppContext'
import type { CalendarShiftEvent, HouseholdPerson, ShiftProfile } from '../types'
import { hexToRgba } from '../utils/colors'
import { computeHouseholdEmptyWindows } from '../utils/presenceForecast'
import { doesEventOwnDate } from '../utils/rotation'
import {
  addDays,
  formatDateShort,
  getWeekDays,
  timeStrToMinutes,
  todayYmd,
} from '../utils/timezone'

interface WeekViewProps {
  onSelectDay: (dateStr: string) => void
}

export function WeekView({ onSelectDay }: WeekViewProps) {
  const {
    config,
    language,
    t,
    currentDate,
    scopeMode,
    selectedPersonId,
    setSelectedPersonId,
    displayEvents,
    eventsByCalendar,
    overlayEvents,
    paintMode,
    stampDay,
  } = useApp()

  const longPressTimerRef = useRef<number | null>(null)
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const suppressNextClickRef = useRef<boolean>(false)

  const weekCells = useMemo(() => getWeekDays(currentDate), [currentDate])
  const today = useMemo(() => todayYmd(config.timeZone), [config.timeZone])

  const visiblePersons: HouseholdPerson[] = useMemo(() => {
    if (scopeMode === 'single') {
      const found = config.persons.find((p) => p.id === selectedPersonId)
      return found ? [found] : config.persons.slice(0, 1)
    }
    return config.persons
  }, [config.persons, scopeMode, selectedPersonId])

  const activePaintPersonId =
    scopeMode === 'single'
      ? visiblePersons[0]?.id
      : (config.persons.find((p) => p.id === selectedPersonId)?.id ??
        config.persons[0]?.id)

  const profileMap = useMemo(() => {
    const map = new Map<string, ShiftProfile>()
    for (const p of config.profiles) map.set(p.id, p)
    return map
  }, [config.profiles])

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    pressOriginRef.current = null
  }

  const handleRowPointerDown = (dateStr: string, e: PointerEvent<HTMLDivElement>) => {
    if (!paintMode || e.pointerType !== 'touch') return
    clearLongPress()
    pressOriginRef.current = { x: e.clientX, y: e.clientY }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null
      pressOriginRef.current = null
      suppressNextClickRef.current = true
      onSelectDay(dateStr)
    }, 450)
  }

  const handleRowPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (longPressTimerRef.current === null || !pressOriginRef.current) return
    if (
      Math.hypot(
        e.clientX - pressOriginRef.current.x,
        e.clientY - pressOriginRef.current.y,
      ) > 10
    ) {
      clearLongPress()
    }
  }

  const handleRowClick = (personId: string, dateStr: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      return
    }
    if (paintMode) {
      void stampDay(personId || activePaintPersonId || '', dateStr)
      return
    }
    setSelectedPersonId(personId)
    onSelectDay(dateStr)
  }

  return (
    <div className="space-y-2.5">
      {/* 24h scale header (desktop) */}
      <div className="hidden items-center justify-between rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-4 py-2 text-[11px] text-[#71717A] lg:flex dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]">
        <span>{t('week.timelineHeader')}</span>
        <div className="flex w-1/2 justify-between font-mono tabular-nums">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>

      {weekCells.map((cell) => {
        const isToday = cell.dateStr === today
        const dayOverlays = overlayEvents.filter(
          (ov) => ov.startDate <= cell.dateStr && cell.dateStr <= ov.endDate,
        )
        const holiday = holidayLabel(cell.dateStr, config, dayOverlays, language)
        const forecast = computeHouseholdEmptyWindows(
          cell.dateStr,
          config.persons,
          eventsByCalendar,
          config.timeZone,
          language,
        )
        const prevDate = addDays(cell.dateStr, -1)

        return (
          <div
            key={cell.dateStr}
            className={`overflow-hidden rounded-2xl border bg-[#FFFFFF] transition dark:bg-[#191B1F] ${
              isToday
                ? 'border-[#2563EB]/60 shadow-xs dark:border-[#3B82F6]/60'
                : 'border-[#E5E4DF] dark:border-[#2C3038]'
            }`}
          >
            {/* Day Header */}
            <div
              data-sunday={cell.weekdayIndex === 6 || undefined}
              data-holiday={holiday}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E4DF] bg-[#F7F7F5]/75 px-3.5 py-2.5 dark:border-[#2C3038] dark:bg-[#14161A]"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDay(cell.dateStr)}
                  className="flex items-center gap-2 text-left hover:underline"
                >
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                      isToday
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#E5E4DF]/70 text-[#18181B] dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    }`}
                  >
                    {formatDateShort(cell.dateStr, language)}
                  </span>
                </button>
                {holiday && dayOverlays[0]?.summary !== holiday && (
                  <span className="max-w-full truncate text-xs font-semibold text-amber-900 dark:text-amber-300">
                    {holiday}
                  </span>
                )}
                <OverlayBadges events={dayOverlays} date={cell.dateStr} persons={visiblePersons}/>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                  {forecast.formattedLabel}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectDay(cell.dateStr)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('week.detailsBtn')}</span>
                </button>
              </div>
            </div>

            {/* Person Rows */}
            <div className="divide-y divide-[#E5E4DF] dark:divide-[#2C3038]">
              {visiblePersons.map((person) => {
                const allEvents = displayEvents[person.calendarEntityId] ?? []
                const owned: CalendarShiftEvent[] = allEvents.filter((ev) =>
                  doesEventOwnDate(ev, cell.dateStr),
                )
                const tails = allEvents
                  .filter((ev) => !ev.suppressedBy)
                  .filter(
                    (ev) =>
                      !ev.isAllDay &&
                      ev.isNightShift &&
                      ev.startDate === prevDate &&
                      ev.endDate === cell.dateStr,
                  )

                return (
                  <div
                    key={person.id}
                    onClick={() => handleRowClick(person.id, cell.dateStr)}
                    onContextMenu={(e) => {
                      if (!paintMode) return
                      e.preventDefault()
                      onSelectDay(cell.dateStr)
                    }}
                    onPointerDown={(e) => handleRowPointerDown(cell.dateStr, e)}
                    onPointerMove={handleRowPointerMove}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    className={`flex flex-col gap-2 px-3.5 py-2.5 transition lg:flex-row lg:items-center lg:justify-between ${
                      paintMode
                        ? 'cursor-crosshair hover:bg-[#2563EB]/[0.05]'
                        : 'cursor-pointer hover:bg-[#F7F7F5]/60 dark:hover:bg-[#22252B]/60'
                    }`}
                  >
                    {/* Left: Person & Shift Summary */}
                    <div className="flex min-w-0 items-center gap-2.5 lg:w-[46%]">
                      <span
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: person.color }}
                      >
                        {person.initials}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold">{person.name}</span>
                          {tails.map((tail) => (
                            <span
                              key={`tail-${tail.id}`}
                              className="inline-flex items-center gap-1 rounded bg-[#22252B]/8 px-1.5 py-0.5 font-mono text-[11px] text-[#52525B] tabular-nums dark:bg-white/10 dark:text-[#A1A1AA]"
                            >
                              {t('week.nightTail', { time: tail.endTime ?? '' })}
                            </span>
                          ))}
                          {owned.length === 0 && tails.length === 0 && (
                            <span className="text-xs text-[#71717A] dark:text-[#71717A]">
                              {t('week.noEntry')}
                            </span>
                          )}
                        </div>

                        {owned.map((ev) => {
                          const chipColor =
                            ev.color ?? profileMap.get(ev.profileId)?.color ?? person.color
                          return (
                            <div
                              key={ev.id}
                              className={`mt-0.5 flex flex-wrap items-center gap-2 text-xs ${ev.suppressedBy?'opacity-50 grayscale line-through':''}`}
                            >
                              <span
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold"
                                style={{
                                  backgroundColor: hexToRgba(chipColor, 0.14),
                                  color: chipColor,
                                }}
                              >
                                {ev.isNightShift && <Moon className="h-3 w-3" />}
                                {ev.isHomePresence && <Home className="h-3 w-3" />}
                                <span>{ev.summary}</span>
                              </span>
                              <span className="font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                                {ev.isAllDay
                                  ? t('common.allDay')
                                  : `${ev.startTime}–${ev.endTime}${ev.isNightShift ? t('week.plusOneShort') : ''}`}
                              </span>
                              {(ev.commuteBeforeMin > 0 || ev.commuteAfterMin > 0) && (
                                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                                  <Car className="h-3 w-3" />
                                  -{ev.commuteBeforeMin}m / +{ev.commuteAfterMin}m
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Right: 24h Timeline Bar */}
                    <div className="relative h-6 w-full overflow-hidden rounded-lg bg-[#F7F7F5] lg:w-1/2 dark:bg-[#111214]">
                      {/* Quarter-day vertical hairlines */}
                      <div className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[#E5E4DF] dark:bg-[#2C3038]" />
                      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#E5E4DF] dark:bg-[#2C3038]" />
                      <div className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[#E5E4DF] dark:bg-[#2C3038]" />

                      {/* Overnight tail from prev day (00:00 -> endTime + commuteAfter) */}
                      {tails.map((tail) => {
                        const chipColor =
                          tail.color ?? profileMap.get(tail.profileId)?.color ?? '#0F766E'
                        const endMin = timeStrToMinutes(tail.endTime ?? '06:00')
                        const afterEnd = Math.min(1440, endMin + tail.commuteAfterMin)
                        return (
                          <div key={`bar-tail-${tail.id}`}>
                            {tail.commuteAfterMin > 0 && !tail.isHomePresence && (
                              <div
                                className="absolute inset-y-1 rounded-r"
                                style={{
                                  left: `${(endMin / 1440) * 100}%`,
                                  width: `${((afterEnd - endMin) / 1440) * 100}%`,
                                  backgroundColor: hexToRgba(chipColor, 0.25),
                                }}
                              />
                            )}
                            <div
                              className="absolute inset-y-1 rounded-r"
                              style={{
                                left: '0%',
                                width: `${(endMin / 1440) * 100}%`,
                                backgroundColor: chipColor,
                                opacity: 0.72,
                              }}
                            />
                          </div>
                        )
                      })}

                      {/* Owned event bars */}
                      {owned.filter(ev=>!ev.suppressedBy).map((ev) => {
                        const chipColor =
                          ev.color ?? profileMap.get(ev.profileId)?.color ?? person.color
                        if (ev.isAllDay) {
                          return (
                            <div
                              key={`bar-${ev.id}`}
                              className="absolute inset-1 flex items-center justify-center rounded text-[10px] font-semibold"
                              style={{
                                backgroundColor: hexToRgba(chipColor, 0.22),
                                border: `1px solid ${hexToRgba(chipColor, 0.45)}`,
                                color: chipColor,
                              }}
                            >
                              {ev.shortCode} · {ev.isHomePresence ? t('common.home') : t('common.away')}
                            </div>
                          )
                        }

                        const startMin = timeStrToMinutes(ev.startTime ?? '06:00')
                        const endMinRaw = timeStrToMinutes(ev.endTime ?? '14:00')
                        const endMin = ev.isNightShift ? 1440 : Math.max(startMin + 15, endMinRaw)
                        const beforeStart = Math.max(0, startMin - (ev.isHomePresence ? 0 : ev.commuteBeforeMin))
                        const afterEnd = ev.isNightShift
                          ? 1440
                          : Math.min(1440, endMin + (ev.isHomePresence ? 0 : ev.commuteAfterMin))

                        return (
                          <div key={`bar-${ev.id}`}>
                            {/* Commute buffer */}
                            {!ev.isHomePresence && (beforeStart < startMin || afterEnd > endMin) && (
                              <div
                                className="absolute inset-y-1.5 rounded"
                                style={{
                                  left: `${(beforeStart / 1440) * 100}%`,
                                  width: `${((afterEnd - beforeStart) / 1440) * 100}%`,
                                  backgroundColor: hexToRgba(chipColor, 0.26),
                                }}
                              />
                            )}
                            {/* Core shift block */}
                            <div
                              className="absolute inset-y-1 flex items-center justify-center overflow-hidden rounded px-1 text-[10px] font-bold text-white"
                              style={{
                                left: `${(startMin / 1440) * 100}%`,
                                width: `${Math.max(2, ((endMin - startMin) / 1440) * 100)}%`,
                                backgroundColor: chipColor,
                              }}
                            >
                              {ev.shortCode}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
