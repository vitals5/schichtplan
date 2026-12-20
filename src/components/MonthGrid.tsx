import { holidayLabel } from '../utils/holidays'
import { OverlayBadges } from './CalendarOverlay'
import { useMemo, useRef, type PointerEvent } from 'react'
import { Home, Moon } from 'lucide-react'
import { useApp } from '../context/AppContext'
import type { CalendarShiftEvent, HouseholdPerson, ShiftProfile } from '../types'
import { hexToRgba } from '../utils/colors'
import { doesEventOwnDate } from '../utils/rotation'
import {
  addDays,
  formatWeekLabel,
  getMonthGridDays,
  getWeekdayShorts,
  parseYmd,
  todayYmd,
} from '../utils/timezone'

interface MonthGridProps {
  onSelectDay: (dateStr: string) => void
}

export function MonthGrid({ onSelectDay }: MonthGridProps) {
  const {
    config,
    language,
    t,
    currentDate,
    scopeMode,
    selectedPersonId,
    setSelectedPersonId,
    displayEvents: eventsByCalendar,
    overlayEvents,
    paintMode,
    stampDay,
    lastStampedKey,
  } = useApp()

  const longPressTimerRef = useRef<number | null>(null)
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const suppressNextClickRef = useRef<boolean>(false)

  const { year, month } = useMemo(() => parseYmd(currentDate), [currentDate])
  const gridCells = useMemo(() => getMonthGridDays(year, month), [year, month])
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
      : (config.persons.find((p) => p.id === selectedPersonId)?.id ?? config.persons[0]?.id)

  const profileMap = useMemo(() => {
    const map = new Map<string, ShiftProfile>()
    for (const p of config.profiles) map.set(p.id, p)
    return map
  }, [config.profiles])

  const getOverlaysForDate = (dateStr: string) =>
    overlayEvents.filter((ov) => ov.startDate <= dateStr && dateStr <= ov.endDate)

  const getOwnedEvents = (person: HouseholdPerson, dateStr: string): CalendarShiftEvent[] => {
    const list = eventsByCalendar[person.calendarEntityId] ?? []
    return list.filter((ev) => doesEventOwnDate(ev, dateStr))
  }

  /**
   * Returns overnight shift tails from `dateStr - 1` ending on `dateStr` morning
   * so users see e.g. `↳ bis 06:00` without counting the shift twice!
   */
  const getOvernightTails = (person: HouseholdPerson, dateStr: string): CalendarShiftEvent[] => {
    const prevDate = addDays(dateStr, -1)
    const list = eventsByCalendar[person.calendarEntityId] ?? []
    return list.filter(
      (ev) =>
        !ev.suppressedBy &&
        !ev.isAllDay &&
        ev.isNightShift &&
        ev.startDate === prevDate &&
        ev.endDate === dateStr,
    )
  }

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    pressOriginRef.current = null
  }

  const handlePointerDown = (dateStr: string, e: PointerEvent<HTMLButtonElement>) => {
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

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (longPressTimerRef.current === null || !pressOriginRef.current) return
    if (
      Math.hypot(e.clientX - pressOriginRef.current.x, e.clientY - pressOriginRef.current.y) > 10
    ) {
      clearLongPress()
    }
  }

  const handleCellClick = (dateStr: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      return
    }
    if (paintMode && activePaintPersonId) {
      void stampDay(activePaintPersonId, dateStr)
      return
    }
    onSelectDay(dateStr)
  }

  const weekdays = useMemo(() => getWeekdayShorts(language), [language])

  return (
    <div className="overflow-hidden rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] shadow-xs dark:border-[#2C3038] dark:bg-[#191B1F]">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 border-b border-[#E5E4DF] bg-[#F7F7F5]/80 dark:border-[#2C3038] dark:bg-[#14161A]">
        {weekdays.map((day, idx) => (
          <div
            key={day}
            className={`px-1.5 py-2 text-center text-[11px] font-semibold tracking-wide uppercase sm:px-3 sm:text-xs ${
              idx === 6
                ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                : idx === 5
                  ? 'text-[#71717A] dark:text-[#A1A1AA]'
                  : 'text-[#52525B] dark:text-[#D4D4D8]'
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7">
        {gridCells.map((cell, index) => {
          const isToday = cell.dateStr === today
          const isWeekend = cell.weekdayIndex >= 5
          const dayOverlays = getOverlaysForDate(cell.dateStr)
          const holiday = holidayLabel(cell.dateStr, config, dayOverlays, language)
          const showWeekBadge = cell.weekdayIndex === 0
          const isLastRow = index >= gridCells.length - 7

          return (
            <div
              key={cell.dateStr}
              data-sunday={cell.weekdayIndex === 6 || undefined}
              data-holiday={holiday}
              className={`group relative flex min-w-0 overflow-hidden min-h-[82px] flex-col items-stretch border-r border-b border-[#E5E4DF] text-left transition last:border-r-0 sm:min-h-[116px]  dark:border-[#2C3038] ${
                (index + 1) % 7 === 0 ? 'border-r-0' : ''
              } ${isLastRow ? 'border-b-0' : ''} ${
                !cell.isCurrentMonth
                  ? 'bg-[#F7F7F5]/60 opacity-55 dark:bg-[#111214]/60'
                  : isWeekend
                    ? 'bg-[#FAFAF9] dark:bg-[#16181C]'
                    : 'bg-[#FFFFFF] dark:bg-[#191B1F]'
              } ${
                paintMode
                  ? 'cursor-crosshair hover:bg-[#2563EB]/[0.05] active:bg-[#2563EB]/[0.1] dark:hover:bg-[#3B82F6]/[0.08]'
                  : 'hover:bg-[#F7F7F5] dark:hover:bg-[#22252B]'
              }`}
            >
              <button
                type="button"
                data-date={cell.dateStr}
                title={holiday}
                onClick={(e) => {
                  const personId = (e.target as HTMLElement).closest<HTMLElement>('[data-person]')
                    ?.dataset.person
                  if (!paintMode && personId) setSelectedPersonId(personId)
                  handleCellClick(cell.dateStr)
                }}
                onContextMenu={(e) => {
                  if (!paintMode) return
                  e.preventDefault()
                  onSelectDay(cell.dateStr)
                }}
                onPointerDown={(e) => handlePointerDown(cell.dateStr, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                aria-label={[...new Set([cell.dateStr, holiday, dayOverlays[0]?.summary])]
                  .filter(Boolean)
                  .join(' · ')}
                className="flex flex-1 flex-col items-stretch p-1 text-left sm:p-2"
              >
                {/* Top Row: Day number + optional KW + Holiday indicator */}
                <div className="mb-1 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <span
                      className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 font-mono text-xs font-semibold tabular-nums ${
                        isToday
                          ? 'bg-[#2563EB] text-white'
                          : cell.isCurrentMonth
                            ? 'text-[#18181B] dark:text-[#F4F4F5]'
                            : 'text-[#71717A] dark:text-[#71717A]'
                      }`}
                    >
                      {cell.dayOfMonth}
                    </span>
                    {showWeekBadge && (
                      <span className="hidden font-mono text-[10px] text-[#71717A] lg:inline dark:text-[#71717A]">
                        {formatWeekLabel(cell.isoWeek, language).replace(' ', '')}
                      </span>
                    )}
                  </div>
                </div>

                {holiday && dayOverlays[0]?.summary !== holiday && (
                  <span className="mb-1 hidden truncate text-[10px] font-semibold text-amber-900 sm:block dark:text-amber-300">
                    {holiday}
                  </span>
                )}

                {/* Shifts per visible person */}
                <div className="flex flex-1 flex-col gap-1">
                  {visiblePersons.map((person) => {
                    const owned = getOwnedEvents(person, cell.dateStr)
                    const tails = getOvernightTails(person, cell.dateStr)
                    const wasJustStamped = lastStampedKey === `${person.id}::${cell.dateStr}`

                    return (
                      <div
                        key={person.id}
                        data-person={person.id}
                        className={`flex flex-col gap-0.5 ${wasJustStamped ? 'animate-stamp-pop' : ''}`}
                      >
                        {/* Subtle morning tail indicator from yesterday's night shift */}
                        {tails.map((tail) => {
                          const tailColor =
                            tail.color ?? profileMap.get(tail.profileId)?.color ?? '#0F766E'
                          return (
                            <div
                              key={`tail-${tail.id}`}
                              title={t('month.tailTooltip', {
                                name: person.name,
                                time: tail.endTime ?? '',
                              })}
                              className="flex items-center gap-0.5 rounded px-0.5 py-0.5 font-mono text-[8.5px] tracking-tighter tabular-nums opacity-85 sm:gap-1 sm:px-1 sm:text-[10px] sm:tracking-normal"
                              style={{
                                borderLeft: `2px dashed ${tailColor}`,
                                backgroundColor: hexToRgba(tailColor, 0.06),
                              }}
                            >
                              {scopeMode === 'household' && (
                                <span
                                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full sm:hidden"
                                  style={{ backgroundColor: person.color }}
                                />
                              )}
                              <span className="truncate sm:hidden">
                                ↳
                                {tail.endTime?.endsWith(':00')
                                  ? `${tail.endTime.slice(0, 2)}h`
                                  : tail.endTime}
                              </span>
                              <span className="hidden truncate sm:inline">
                                {scopeMode === 'household' ? `${person.initials} ` : ''}
                                {t('month.tailUntil', { time: tail.endTime ?? '' })}
                              </span>
                            </div>
                          )
                        })}

                        {/* Owned shift(s) starting/covering this day */}
                        {owned.map((ev) => {
                          const profile = profileMap.get(ev.profileId)
                          const chipColor = ev.color ?? profile?.color ?? person.color
                          return (
                            <div
                              key={ev.id}
                              title={ev.summary}
                              className={`flex flex-wrap items-center justify-between gap-0.5 rounded-md px-0.5 py-0.5 text-[10px] sm:px-1 sm:py-1 sm:text-xs ${ev.suppressedBy ? 'opacity-50 grayscale line-through' : ''}`}
                              style={{
                                backgroundColor: hexToRgba(chipColor, 0.14),
                                borderLeft: `3px solid ${chipColor}`,
                              }}
                            >
                              <div className="flex min-w-0 items-center gap-1">
                                {scopeMode === 'household' && (
                                  <span
                                    className="hidden h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white sm:inline-flex"
                                    style={{ backgroundColor: person.color }}
                                  >
                                    {person.initials.slice(0, 2)}
                                  </span>
                                )}
                                {scopeMode === 'household' && (
                                  <span
                                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full sm:hidden"
                                    style={{ backgroundColor: person.color }}
                                  />
                                )}
                                <span className="font-mono font-bold" style={{ color: chipColor }}>
                                  {ev.shortCode}
                                </span>
                                {(scopeMode === 'single' || ev.entryType === 'absence') && (
                                  <span className="hidden truncate font-medium text-[#18181B] sm:inline dark:text-[#F4F4F5]">
                                    {ev.summary.includes(' - ')
                                      ? ev.summary.split(' - ').slice(1).join(' - ')
                                      : ev.summary}
                                  </span>
                                )}
                              </div>

                              <div className="flex min-w-0 max-w-full items-center gap-1">
                                {ev.isNightShift && (
                                  <Moon
                                    className="hidden h-3 w-3 shrink-0 lg:block"
                                    style={{ color: chipColor }}
                                  />
                                )}
                                {ev.isHomePresence && (
                                  <Home className="hidden h-3 w-3 shrink-0 text-emerald-600 lg:inline dark:text-emerald-400" />
                                )}
                                {!ev.isAllDay && ev.startTime && (
                                  <span className="font-mono text-[8px] leading-tight text-[#52525B] tabular-nums sm:text-[10px] dark:text-[#A1A1AA]">
                                    {ev.startTime}–<wbr />
                                    {ev.endTime}
                                  </span>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              </button>
              <OverlayBadges events={dayOverlays} date={cell.dateStr} persons={visiblePersons} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
