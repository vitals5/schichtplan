import { describe, it, expect } from 'vitest'
import { createDefaultAppConfig } from '../data/defaults'
import { normalizeAppConfig } from '../services/storage'
import type { ShiftRule } from '../types'
import { fromProfile, changeRule, occurs, projectPlan, templateRules } from '../utils/rules'
import {
  rawHAEventToShiftEvent,
  serializeConfigForHASentinel,
  parseConfigFromHASentinel,
} from '../utils/eventCodec'

const config = createDefaultAppConfig()
const { id: personId, calendarEntityId: cal } = config.persons[0]
const night: ShiftRule = {
  id: 'n',
  personId,
  type: 'shift',
  title: 'Nacht',
  shortCode: 'N',
  color: '#112233',
  startDate: '2026-03-01',
  startTime: '22:00',
  endTime: '06:00',
  recurrence: { frequency: 'weekly', interval: 3, byWeekday: [0, 1, 2, 3, 4], until: '2026-03-26' },
}
function plan(rules: ShiftRule[], first = '2026-03-01', last = '2026-04-30') {
  return projectPlan({ ...config, rules }, {}, first, last)
}
describe('Schichtserien', () => {
  it('So bis Do alle drei Wochen mit inklusivem Ende und Auslauf am Freitag', () => {
    const list = plan([night]).active[cal]
    expect(list.map((e) => Number(e.startDate.slice(-2)))).toEqual([
      1, 2, 3, 4, 5, 22, 23, 24, 25, 26,
    ])
    expect(list.at(-1)).toMatchObject({
      endDate: '2026-03-27',
      endTime: '06:00',
      isNightShift: true,
    })
  })
  it.each([
    ['2026-03-28', 7],
    ['2026-10-24', 9],
  ] as const)('lokale Nacht %s', (date, hours) => {
    const rule = {
      ...night,
      startDate: '2026-03-07',
      recurrence: { frequency: 'weekly' as const, interval: 1, byWeekday: [6] },
    }
    const [ev] = plan([rule], date, date).active[cal]
    expect(ev).toMatchObject({ startDate: date, startTime: '22:00', endTime: '06:00' })
    expect((ev.endTimestampMs! - ev.startTimestampMs!) / 3600000).toBe(hours)
    expect(ev.rawStart).toContain(date + 'T22:00')
    expect(ev.rawEnd).toContain('T06:00')
  })
  it('Einzeltermin und Split erhalten Phase und spätere Ausnahmen', () => {
    const [old] = changeRule([night], night, '2026-03-25', 'one')
    expect(old.exdates).toEqual(['2026-03-25'])
    expect(plan([old]).active[cal]).toHaveLength(9)
    const split = changeRule([old], old, '2026-03-04', 'future', { ...old, title: 'Neu' })
    expect(split[0].recurrence?.until).toBe('2026-03-03')
    expect(split[1].startDate).toBe('2026-03-04')
    expect(plan(split).active[cal].map((e) => e.startDate)).toEqual(
      plan([old]).active[cal].map((e) => e.startDate),
    )
    const edited = changeRule([night], night, '2026-03-02', 'one', { ...night, title: 'Ersatz' })
    expect(edited[1].parentRuleId).toBe(night.id)
    expect(plan(edited).active[cal]).toHaveLength(10)
  })
  it('Urlaub überdeckt die Schicht ohne sie zu löschen', () => {
    const absence: ShiftRule = {
      ...night,
      type: 'absence',
      id: 'u',
      title: 'Urlaub',
      startTime: undefined,
      endTime: undefined,
      recurrence: undefined,
    }
    const { display, active } = plan([night, absence])
    expect(display[cal][0]).toMatchObject({ ruleId: 'n', suppressedBy: 'u@2026-03-01' })
    expect(active[cal]).not.toContain(display[cal][0])
  })
  it('migriert V1 verlustfrei und speichert Regeln auch im HA-Sentinel', () => {
    const legacy = JSON.parse(JSON.stringify(config))
    delete legacy.rules
    delete legacy.holidayRegion
    const old = normalizeAppConfig(legacy)
    expect(old.rules).toEqual([])
    const event = rawHAEventToShiftEvent(
      {
        uid: 'legacy-42',
        summary: 'N - Nacht',
        start: { dateTime: '2026-03-01T22:00:00+01:00' },
        end: { dateTime: '2026-03-02T06:00:00+01:00' },
        description: JSON.stringify({
          schema: 1,
          profileId: 'night',
          personId,
          shortCode: 'N',
          seriesId: 'rot-42',
          notes: 'Altplan',
          commuteBeforeMin: 15,
          commuteAfterMin: 15,
          isHomePresence: false,
          plannedAwayStartOffsetMin: -15,
          plannedAwayEndOffsetMin: 15,
        }),
      },
      cal,
      personId,
      old.timeZone,
      old.profiles,
    )!
    const projected = projectPlan(old, { [cal]: [event] }, '2026-03-01', '2026-03-31')
    expect(projected.active[cal]).toHaveLength(1)
    expect(projected.active[cal][0]).toMatchObject({
      uid: 'legacy-42',
      seriesId: 'rot-42',
      notes: 'Altplan',
      isNightShift: true,
    })
    const vacation = fromProfile(
      old.profiles.find((p) => p.id === 'vacation_home')!,
      personId,
      night.startDate,
    )
    const covered = projectPlan(
      { ...old, rules: [vacation] },
      { [cal]: [event] },
      '2026-03-01',
      '2026-03-31',
    )
    expect(covered.active[cal]).toHaveLength(1)
    expect(covered.display[cal][0].uid).toBe('legacy-42')
    expect(event.suppressedBy).toBeUndefined()
    expect(old.rotationPatterns).toEqual(config.rotationPatterns)
    const rules = templateRules(
      old.rotationPatterns[0].sequence,
      old.profiles,
      personId,
      '2026-03-02',
    )
    expect(rules).toHaveLength(1)
    expect(rules[0].recurrence?.byWeekday).toEqual([1, 2, 3, 4, 5])
    expect(occurs(rules[0], '2026-03-09')).toBe(true)
    const saved = serializeConfigForHASentinel({ ...old, rules, holidayRegion: 'BE' })
    expect(normalizeAppConfig(parseConfigFromHASentinel(saved))).toMatchObject({
      rules,
      holidayRegion: 'BE',
    })
  })
  it('erhält den Acht-Tage-Rhythmus und löscht spätere Ersatztage beim Kürzen', () => {
    const eight = templateRules(
      config.rotationPatterns[1].sequence,
      config.profiles,
      personId,
      '2026-03-01',
    )
    expect(eight).toHaveLength(8)
    expect(eight.every((r) => r.recurrence?.interval === 8)).toBe(true)
    const replacement = changeRule([night], night, '2026-03-23', 'one', {
      ...night,
      title: 'Ersatz',
    })
    const cut = changeRule(replacement, replacement[0], '2026-03-22', 'future')
    expect(plan(cut).active[cal]).toHaveLength(5)
    expect(changeRule(replacement, replacement[0], night.startDate, 'all')).toEqual([])
  })
  it('alle zwei Tage mit regionalen Feiertagen', () => {
    const r = {
      ...night,
      recurrence: { frequency: 'daily' as const, interval: 2, skipHolidays: true },
      startDate: '2026-01-04',
    }
    expect(occurs(r, '2026-01-05', 'BE')).toBe(false)
    expect(occurs(r, '2026-01-06', 'BW')).toBe(false)
    expect(occurs(r, '2026-01-06', 'BE')).toBe(true)
  })
})
