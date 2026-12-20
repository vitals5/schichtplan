import { publicHoliday } from './holidays'
import type {
  AppConfig,
  CalendarShiftEvent,
  HolidayRegion,
  NightShiftBoundaryMode,
  ShiftProfile,
  ShiftRule,
} from '../types'
import { inferProfileCategory } from '../data/defaults'
import {
  addDays,
  buildEventTimestamps,
  diffDays,
  getWeekdayIndexMonday,
  isNightShiftTimes,
} from './timezone'

export const regions: Record<HolidayRegion, string> = {
  BUND: 'Deutschland',
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
}

// V1 stored applied rotations as real calendar events. Keep those IDs and the
// template sequences intact. Replaying a template here would duplicate shifts.
export function migratePlan(raw: Partial<AppConfig>) {
  return {
    rules: Array.isArray(raw.rules) ? raw.rules : [],
    holidayRegion:
      raw.holidayRegion && Object.hasOwn(regions, raw.holidayRegion)
        ? raw.holidayRegion
        : ('BUND' as const),
  }
}

export function occurs(
  rule: ShiftRule,
  date: string,
  region?: HolidayRegion,
  mode: NightShiftBoundaryMode = 'start_day',
) {
  if (date < rule.startDate || rule.exdates?.includes(date)) return false
  const r = rule.recurrence
  if (!r) return date === rule.startDate
  if (r.until && date > r.until) return false
  if (r.skipHolidays) {
    // Recurrence, exclusions and the inclusive limit always refer to the shift start.
    const useEnd =
      mode === 'end_day' &&
      rule.type !== 'absence' &&
      isNightShiftTimes(rule.startTime, rule.endTime)
    if (publicHoliday(useEnd ? addDays(date, 1) : date, region)) return false
  }
  const days = diffDays(r.anchor ?? rule.startDate, date)
  if (r.frequency === 'daily') return days % r.interval === 0
  // Week zero starts on the selected day (including Sunday).
  return (
    Math.floor(days / 7) % r.interval === 0 &&
    (r.byWeekday ?? [weekday(rule.startDate)]).includes(weekday(date))
  )
}

export const weekday = (date: string) => (getWeekdayIndexMonday(date) + 1) % 7
export const ruleId = () =>
  crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)

export type Scope = 'one' | 'future' | 'all'
export function changeRule(
  rules: ShiftRule[],
  original: ShiftRule,
  date: string,
  scope: Scope,
  next?: ShiftRule,
): ShiftRule[] {
  const rest = rules.filter((r) => {
    if (r.id === original.id) return false
    if (!next && r.parentRuleId === original.id)
      return scope === 'one' || (scope === 'future' && r.startDate < date)
    return true
  })
  if (!original.recurrence || scope === 'all') return next ? [...rest, next] : rest
  const exclusions = original.exdates ?? []
  if (scope === 'one') {
    rest.push({ ...original, exdates: [...new Set([...exclusions, date])] })
    if (next)
      rest.push({
        ...next,
        id: ruleId(),
        parentRuleId: original.id,
        startDate: date,
        recurrence: undefined,
        exdates: [],
      })
    return rest
  }
  if (date > original.startDate)
    rest.push({
      ...original,
      recurrence: { ...original.recurrence, until: addDays(date, -1) },
      exdates: exclusions.filter((d) => d < date),
    })
  if (next) {
    const recurrence = next.recurrence && { ...next.recurrence }
    if (
      recurrence?.frequency === 'weekly' &&
      recurrence.interval === original.recurrence.interval &&
      original.recurrence.frequency === 'weekly' &&
      String(recurrence.byWeekday) === String(original.recurrence.byWeekday)
    ) {
      recurrence.anchor = original.recurrence.anchor ?? original.startDate
    } else if (recurrence) delete recurrence.anchor
    const id = ruleId()
    for (const [i, r] of rest.entries()) {
      if (r.parentRuleId === original.id && r.startDate >= date)
        rest[i] = { ...r, parentRuleId: id }
    }
    rest.push({
      ...next,
      id,
      startDate: date,
      recurrence,
      exdates: exclusions.filter((d) => d >= date),
    })
  }
  return rest
}

export function fromProfile(p: ShiftProfile, personId: string, startDate: string): ShiftRule {
  return {
    id: ruleId(),
    personId,
    profileId: p.id,
    startDate,
    title: p.name,
    color: p.color,
    shortCode: p.shortCode,
    type: inferProfileCategory(p) === 'work' ? 'shift' : 'absence',
    startTime: p.isAllDay ? undefined : p.startTime,
    endTime: p.isAllDay ? undefined : p.endTime,
  }
}

export function templateRules(
  sequence: (string | null)[],
  profiles: ShiftProfile[],
  personId: string,
  start: string,
  until?: string,
) {
  // Combine weekdays of the same shift in whole-week templates. For a
  // non-weekly cycle (e.g. 8 days), each position repeats every N days.
  const result: ShiftRule[] = []
  const grouped = new Map<string, ShiftRule>()
  for (const [i, id] of sequence.entries()) {
    const p = profiles.find((p) => p.id === id)
    const date = addDays(start, i)
    if (!p || (until && date > until)) continue
    const key = Math.floor(i / 7) + '/' + id
    const previous = grouped.get(key)
    if (previous) {
      previous.recurrence!.byWeekday!.push(weekday(date))
      continue
    }
    const rule = fromProfile(p, personId, date)
    if (sequence.length % 7 === 0) {
      rule.recurrence = {
        frequency: 'weekly',
        interval: sequence.length / 7,
        byWeekday: [weekday(date)],
        anchor: addDays(start, i - (i % 7)),
      }
      grouped.set(key, rule)
    } else {
      rule.recurrence = { frequency: 'daily', interval: sequence.length }
    }
    if (until) rule.recurrence.until = until
    result.push(rule)
  }
  return result
}

type Agenda = Record<string, CalendarShiftEvent[]>
export function projectPlan(config: AppConfig, stored: Agenda, first: string, last: string) {
  const display: Agenda = {},
    active: Agenda = {}
  const profiles = new Map(config.profiles.map((p) => [p.id, p]))
  for (const person of config.persons) {
    const cal = person.calendarEntityId
    const list: CalendarShiftEvent[] = (stored[cal] ?? []).map((ev) => {
      const profile = profiles.get(ev.profileId)
      return {
        ...ev,
        entryType: profile && inferProfileCategory(profile) !== 'work' ? 'absence' : 'shift',
      }
    })
    for (const rule of config.rules ?? []) {
      if (rule.personId !== person.id) continue
      const profile = profiles.get(rule.profileId ?? '')
      const isAllDay = !rule.startTime
      const from = addDays(first, -1)
      const stop = rule.recurrence ? (rule.recurrence.until ?? last) : rule.startDate
      for (
        let date = rule.startDate > from ? rule.startDate : from;
        date <= last && date <= stop;
        date = addDays(date, 1)
      ) {
        if (!occurs(rule, date, config.holidayRegion, person.workConfig?.nightShiftBoundaryMode))
          continue
        const ts = buildEventTimestamps({
          ...rule,
          dateStr: date,
          isAllDay,
          timeZone: config.timeZone,
        })
        list.push({
          id: rule.id + '@' + date,
          ruleId: rule.id,
          entryType: rule.type,
          color: rule.color,
          calendarEntityId: cal,
          personId: person.id,
          summary: rule.title,
          shortCode: rule.shortCode,
          startDate: date,
          endDate: ts.endDateInclusive,
          startTime: rule.startTime,
          endTime: rule.endTime,
          isAllDay,
          isNightShift: ts.isNightShift,
          rawStart: ts.dtstart,
          rawEnd: ts.dtend,
          startTimestampMs: isAllDay ? undefined : Date.parse(ts.dtstart),
          endTimestampMs: isAllDay ? undefined : Date.parse(ts.dtend),
          profileId: rule.profileId ?? 'custom',
          breakMin: profile?.breakMin,
          commuteBeforeMin: profile?.commuteBeforeMin ?? 0,
          commuteAfterMin: profile?.commuteAfterMin ?? 0,
          isHomePresence: profile?.isHomePresence ?? rule.type === 'absence',
          notes: '',
          rawDescription: '',
          hasStructuredPayload: true,
        })
      }
    }
    const absences = list.filter((e) => e.entryType === 'absence')
    for (const ev of list) {
      if (ev.entryType !== 'absence')
        ev.suppressedBy = absences.find(
          (a) => a.startDate <= ev.startDate && ev.startDate <= a.endDate,
        )?.id
    }
    display[cal] = list.sort(
      (a, b) =>
        a.startDate.localeCompare(b.startDate) ||
        Number(a.entryType === 'absence') - Number(b.entryType === 'absence'),
    )
    active[cal] = list.filter((e) => !e.suppressedBy)
  }
  return { display, active }
}
