import { DEFAULT_HEATING_CONFIG } from '../data/defaults'
import type {
  AppLanguage,
  CalendarShiftEvent,
  EmptyPhaseInterval,
  HeatingAutomationConfig,
  HouseholdPerson,
  PersonLivePresence,
  PresenceStatus,
  Stage2HASensorStates,
  Stage2PresenceSnapshot,
} from '../types'
import { addDays, zonedDateTimeToIso } from './timezone'

type Interval = [number, number]

interface PersonHorizonData {
  awayIntervals: Interval[]
  homeIntervals: Interval[]
  vacIntervals: Interval[]
  plannedState: 'home' | 'away' | 'unscheduled'
  activeEventSummary?: string
}

function inAnyInterval(ts: number, intervals: Interval[]): boolean {
  for (const [s, e] of intervals) {
    if (ts >= s && ts < e) return true
  }
  return false
}

function buildPersonHorizonData(
  nowMs: number,
  lookbackStartMs: number,
  horizonEndMs: number,
  events: CalendarShiftEvent[],
  timeZone: string,
): PersonHorizonData {
  const awayIntervals: Interval[] = []
  const homeIntervals: Interval[] = []
  const vacIntervals: Interval[] = []

  let nowHomeSummary: string | undefined
  let nowAwaySummary: string | undefined

  for (const ev of events) {
    let rawStartMs: number
    let rawEndMs: number

    if (ev.isAllDay) {
      rawStartMs = Date.parse(zonedDateTimeToIso(ev.startDate, '00:00', timeZone))
      rawEndMs = Date.parse(zonedDateTimeToIso(addDays(ev.endDate, 1), '00:00', timeZone))
    } else {
      rawStartMs = ev.startTimestampMs ?? Date.parse(ev.rawStart)
      rawEndMs = ev.endTimestampMs ?? Date.parse(ev.rawEnd)
    }

    if (Number.isNaN(rawStartMs) || Number.isNaN(rawEndMs) || rawEndMs <= rawStartMs) {
      continue
    }

    if (ev.isHomePresence) {
      if (nowMs >= rawStartMs && nowMs < rawEndMs && !nowHomeSummary) {
        nowHomeSummary = ev.summary
      }
      const s = Math.max(lookbackStartMs, rawStartMs)
      const e = Math.min(horizonEndMs, rawEndMs)
      if (e > s) {
        homeIntervals.push([s, e])
      }
    } else {
      const effStart = ev.isAllDay ? rawStartMs : rawStartMs - ev.commuteBeforeMin * 60_000
      const effEnd = ev.isAllDay ? rawEndMs : rawEndMs + ev.commuteAfterMin * 60_000
      if (nowMs >= effStart && nowMs < effEnd && !nowAwaySummary) {
        nowAwaySummary = ev.summary
      }
      const s = Math.max(lookbackStartMs, effStart)
      const e = Math.min(horizonEndMs, effEnd)
      if (e > s) {
        awayIntervals.push([s, e])
        if (ev.isAllDay) {
          vacIntervals.push([s, e])
        }
      }
    }
  }

  let plannedState: 'home' | 'away' | 'unscheduled' = 'unscheduled'
  let activeEventSummary: string | undefined
  if (nowHomeSummary) {
    plannedState = 'home'
    activeEventSummary = nowHomeSummary
  } else if (nowAwaySummary) {
    plannedState = 'away'
    activeEventSummary = nowAwaySummary
  }

  return {
    awayIntervals,
    homeIntervals,
    vacIntervals,
    plannedState,
    activeEventSummary,
  }
}

export interface ComputeStage2Input {
  nowMs: number
  persons: HouseholdPerson[]
  eventsByCalendar: Record<string, CalendarShiftEvent[]>
  realPersonStates: Record<string, string>
  heating?: HeatingAutomationConfig
  timeZone: string
  haLiveSensors?: Stage2HASensorStates | null
  lang?: AppLanguage
}

/**
 * Evaluates household occupancy & presence status over a continuous
 * horizon `[nowMs, nowMs + forecastHorizonHours]` using sweep-line
 * midpoint intersection mirrored in the Home Assistant integration.
 */
export function computeStage2Snapshot(input: ComputeStage2Input): Stage2PresenceSnapshot {
  const lang: AppLanguage = input.lang ?? 'de'
  const heating = input.heating ?? DEFAULT_HEATING_CONFIG
  const nowMs = input.nowMs
  const lookbackStartMs = nowMs - Math.max(24, heating.vacationThresholdHours) * 3_600_000
  const horizonEndMs = nowMs + Math.max(1, heating.forecastHorizonHours) * 3_600_000

  const perPersonData = input.persons.map((person) => {
    const events = input.eventsByCalendar[person.calendarEntityId] ?? []
    const horizon = buildPersonHorizonData(
      nowMs,
      lookbackStartMs,
      horizonEndMs,
      events,
      input.timeZone,
    )
    const realState = person.personEntityId
      ? (input.realPersonStates[person.personEntityId] ?? 'unknown')
      : 'unmapped'
    const isRealHome = realState === 'home'

    const live: PersonLivePresence = {
      personId: person.id,
      name: person.name,
      initials: person.initials,
      color: person.color,
      calendarEntityId: person.calendarEntityId,
      personEntityId: person.personEntityId,
      realState,
      isRealHome,
      plannedState: horizon.plannedState,
      activeEventSummary: horizon.activeEventSummary,
    }

    return { person, horizon, live }
  })

  const personPresences = perPersonData.map((d) => d.live)
  const isAnyoneRealHome = personPresences.some((p) => p.isRealHome)

  if (input.persons.length === 0) {
    return {
      evaluatedAtIso: new Date(nowMs).toISOString(),
      isPlannedEmptyNow: false,
      isAnyoneRealHome: false,
      realPresenceOverrideActive: false,
      presenceStatus: 'Anwesend',
      presenceReason:
        lang === 'en'
          ? 'No household members configured'
          : 'Keine Haushaltsmitglieder konfiguriert',
      nextDepartureIso: null,
      nextReturnIso: null,
      minutesUntilDeparture: null,
      minutesUntilReturn: null,
      currentOrNextDurationMin: 0,
      upcomingWindows: [],
      personPresences: [],
      haLiveSensors: input.haLiveSensors,
    }
  }

  // Sweep-line boundary points
  const pointSet = new Set<number>([lookbackStartMs, nowMs, horizonEndMs])
  for (const { horizon } of perPersonData) {
    for (const [s, e] of horizon.awayIntervals) {
      pointSet.add(s)
      pointSet.add(e)
    }
    for (const [s, e] of horizon.homeIntervals) {
      pointSet.add(s)
      pointSet.add(e)
    }
    for (const [s, e] of horizon.vacIntervals) {
      pointSet.add(s)
      pointSet.add(e)
    }
  }

  const pts = Array.from(pointSet).sort((a, b) => a - b)
  const mergedRaw: Array<{ startMs: number; endMs: number; isVacation: boolean }> = []

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    if (b - a < 1_000) continue
    const mid = (a + b) / 2

    let allAway = true
    let allVac = true

    for (const { horizon } of perPersonData) {
      const away = inAnyInterval(mid, horizon.awayIntervals)
      const homeOverride = inAnyInterval(mid, horizon.homeIntervals)
      if (!away || homeOverride) {
        allAway = false
        allVac = false
        break
      }
      if (!inAnyInterval(mid, horizon.vacIntervals)) {
        allVac = false
      }
    }

    if (allAway) {
      const prev = mergedRaw[mergedRaw.length - 1]
      if (prev && Math.abs(prev.endMs - a) < 1_000) {
        prev.endMs = b
        prev.isVacation = prev.isVacation && allVac
      } else {
        mergedRaw.push({ startMs: a, endMs: b, isVacation: allVac })
      }
    }
  }

  const upcomingWindows: EmptyPhaseInterval[] = mergedRaw
    .filter((seg) => seg.endMs > nowMs && seg.endMs - seg.startMs >= 60_000)
    .map((seg) => ({
      startMs: seg.startMs,
      endMs: seg.endMs,
      startIso: new Date(seg.startMs).toISOString(),
      endIso: new Date(seg.endMs).toISOString(),
      durationMin: Math.round((seg.endMs - seg.startMs) / 60_000),
      isActiveNow: seg.startMs <= nowMs && nowMs < seg.endMs,
      isVacation: seg.isVacation,
    }))

  const activeWindow = upcomingWindows.find((w) => w.isActiveNow)
  const nextWindow = upcomingWindows.find((w) => w.startMs > nowMs)

  const isPlannedEmptyNow = Boolean(activeWindow)
  const nextDepartureIso = activeWindow ? null : (nextWindow?.startIso ?? null)
  const nextReturnIso = activeWindow
    ? activeWindow.endIso
    : (nextWindow?.endIso ?? null)
  const currentOrNextDurationMin = activeWindow
    ? activeWindow.durationMin
    : (nextWindow?.durationMin ?? 0)
  const minutesUntilDeparture =
    !activeWindow && nextWindow
      ? Math.max(0, Math.round((nextWindow.startMs - nowMs) / 60_000))
      : null
  const minutesUntilReturn = activeWindow
    ? Math.max(0, Math.round((activeWindow.endMs - nowMs) / 60_000))
    : null

  const realPresenceOverrideActive = isAnyoneRealHome && isPlannedEmptyNow

  let presenceStatus: PresenceStatus
  let presenceReason: string

  if (isAnyoneRealHome) {
    presenceStatus = 'Anwesend'
    presenceReason = isPlannedEmptyNow
      ? lang === 'en'
        ? 'Live presence overrides schedule (at least 1 person.* = home)'
        : 'Reale Anwesenheit überstimmt Planung (mind. 1 person.* = home)'
      : lang === 'en'
        ? 'At least one person is currently home (person.* = home)'
        : 'Mindestens eine Person ist real zu Hause (person.* = home)'
  } else if (!activeWindow) {
    presenceStatus = 'Anwesend'
    presenceReason =
      lang === 'en'
        ? 'At least one person is scheduled to be home'
        : 'Mindestens eine Person ist laut Schichtplan zu Hause'
  } else if (activeWindow.durationMin < heating.minSetbackDurationMin) {
    presenceStatus = 'Anwesend'
    presenceReason =
      lang === 'en'
        ? `Short empty phase (${activeWindow.durationMin} min < ${heating.minSetbackDurationMin} min threshold) → staying present`
        : `Kurze Leerphase (${activeWindow.durationMin} Min. < ${heating.minSetbackDurationMin} Min. Schwelle) → bleibt anwesend`
  } else if (
    heating.preheatLeadMin > 0 &&
    minutesUntilReturn !== null &&
    minutesUntilReturn <= heating.preheatLeadMin
  ) {
    presenceStatus = 'Rueckkehr_bald'
    presenceReason =
      lang === 'en'
        ? `Scheduled return in ${minutesUntilReturn} min (≤ ${heating.preheatLeadMin} min lead time)`
        : `Geplante Rückkehr in ${minutesUntilReturn} Min. (≤ ${heating.preheatLeadMin} Min. Vorlaufzeit)`
  } else if (
    activeWindow.isVacation ||
    activeWindow.durationMin >= heating.vacationThresholdHours * 60
  ) {
    presenceStatus = 'Urlaub_abwesend'
    presenceReason =
      lang === 'en'
        ? `Extended absence / vacation (≥ ${heating.vacationThresholdHours} hr)`
        : `Längere Abwesenheit / Urlaub (≥ ${heating.vacationThresholdHours} Std.)`
  } else {
    presenceStatus = 'Abwesend'
    presenceReason =
      lang === 'en'
        ? `House scheduled empty (total ${activeWindow.durationMin} min, return in ${minutesUntilReturn} min)`
        : `Haus geplant leer (Gesamtdauer ${activeWindow.durationMin} Min., Rückkehr in ${minutesUntilReturn} Min.)`
  }

  return {
    evaluatedAtIso: new Date(nowMs).toISOString(),
    isPlannedEmptyNow,
    isAnyoneRealHome,
    realPresenceOverrideActive,
    presenceStatus,
    presenceReason,
    nextDepartureIso,
    nextReturnIso,
    minutesUntilDeparture,
    minutesUntilReturn,
    currentOrNextDurationMin,
    upcomingWindows,
    personPresences,
    haLiveSensors: input.haLiveSensors,
  }
}
