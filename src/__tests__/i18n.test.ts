import { describe, expect, it } from 'vitest'
import { createLocalizedDefaultAppConfig, inferProfileCategory } from '../data/defaults'
import { de, type TranslationKey } from '../i18n/de'
import { en } from '../i18n/en'
import {
  getLocaleTag,
  getPresenceStatusLabel,
  getProfileCategoryLabel,
  resolveAppLanguage,
  translate,
} from '../i18n'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { computeHouseholdEmptyWindows } from '../utils/presenceForecast'
import {
  formatDateShort,
  formatDayMonth,
  formatDurationMinutes,
  formatMonthYear,
  formatWeekLabel,
} from '../utils/timezone'
import {
  formatCurrency,
  formatDays,
  formatHours,
  formatSignedHours,
  getOvertimeHandlingLabel,
} from '../utils/workStats'

function extractPlaceholders(text: string): string[] {
  return Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort()
}

describe('i18n dictionaries', () => {
  it('has 100% key parity, non-empty values, and matching placeholders between de and en', () => {
    const deKeys = Object.keys(de).sort() as TranslationKey[]
    const enKeys = Object.keys(en).sort() as TranslationKey[]

    expect(enKeys).toEqual(deKeys)

    for (const key of deKeys) {
      expect(de[key].trim().length, `de[${key}] empty`).toBeGreaterThan(0)
      expect(en[key].trim().length, `en[${key}] empty`).toBeGreaterThan(0)
      expect(
        extractPlaceholders(en[key]),
        `placeholder mismatch for key "${key}"`,
      ).toEqual(extractPlaceholders(de[key]))
    }
  })

  it('interpolates parameters accurately in both languages', () => {
    expect(translate('de', 'toast.swapped', { a: 'Viktor', b: 'Anna' })).toBe(
      'Schicht zwischen Viktor und Anna getauscht.',
    )
    expect(translate('en', 'toast.swapped', { a: 'Viktor', b: 'Anna' })).toBe(
      'Swapped shift between Viktor and Anna.',
    )
  })
})

describe('resolveAppLanguage', () => {
  it('respects explicit preference over HA and browser languages', () => {
    expect(resolveAppLanguage('en', 'de-DE', 'de')).toBe('en')
    expect(resolveAppLanguage('de', 'en-US', 'en')).toBe('de')
  })

  it('falls back through haLanguage -> browserLanguage -> en in auto mode', () => {
    expect(resolveAppLanguage('auto', 'de-DE', 'en-US')).toBe('de')
    expect(resolveAppLanguage('auto', 'de', 'en')).toBe('de')
    expect(resolveAppLanguage('auto', 'en-US', 'de-DE')).toBe('en')
    expect(resolveAppLanguage('auto', 'fr-FR', 'de-AT')).toBe('de')
    expect(resolveAppLanguage('auto', null, 'en-GB')).toBe('en')
    expect(resolveAppLanguage('auto', 'fr-FR', 'es-ES')).toBe('en')
    expect(resolveAppLanguage('auto', undefined, undefined)).toBe('en')
  })

  it('returns expected BCP 47 locale tags', () => {
    expect(getLocaleTag('de')).toBe('de-DE')
    expect(getLocaleTag('en')).toBe('en-GB')
  })
})

describe('localized labels and formatters', () => {
  it('translates presence enum labels while preserving internal enum values', () => {
    expect(getPresenceStatusLabel('Anwesend', 'de')).toBe('Anwesend')
    expect(getPresenceStatusLabel('Anwesend', 'en')).toBe('Present')
    expect(getPresenceStatusLabel('Abwesend', 'en')).toBe('Away')
    expect(getPresenceStatusLabel('Rueckkehr_bald', 'en')).toBe('Returning soon')
    expect(getPresenceStatusLabel('Urlaub_abwesend', 'en')).toBe('Vacation (away)')
  })

  it('translates profile category labels', () => {
    expect(getProfileCategoryLabel('vacation', 'en')).toBe('Vacation')
    expect(getProfileCategoryLabel('comp_time', 'en', true)).toBe(
      'Comp time (overtime off)',
    )
    expect(getProfileCategoryLabel('special_leave', 'de')).toBe('Sonderurlaub')
  })

  it('formats dates, durations, weeks, currency, hours, and days per language', () => {
    expect(formatDateShort('2026-03-09', 'de')).toBe('Mo, 09.03.2026')
    expect(formatDateShort('2026-03-09', 'en')).toBe('Mon, 09 Mar 2026')
    expect(formatDayMonth('2026-03-09', 'de')).toBe('Mo 09.03.')
    expect(formatDayMonth('2026-03-09', 'en')).toBe('Mon 09 Mar')
    expect(formatMonthYear(2026, 3, 'de')).toBe('März 2026')
    expect(formatMonthYear(2026, 3, 'en')).toBe('March 2026')
    expect(formatWeekLabel(11, 'de')).toBe('KW 11')
    expect(formatWeekLabel(11, 'en')).toBe('W11')
    expect(formatDurationMinutes(95, 'de')).toBe('1 Std. 35 Min.')
    expect(formatDurationMinutes(95, 'en')).toBe('1 hr 35 min')
    expect(formatDurationMinutes(120, 'en')).toBe('2 hr')
    expect(formatDurationMinutes(30, 'en')).toBe('30 min')

    expect(formatCurrency(1234.5, 'de')).toBe('1.234,50 €')
    expect(formatCurrency(1234.5, 'en')).toBe('€1,234.50')
    expect(formatHours(7.5, 'de')).toBe('7,5 h')
    expect(formatHours(7.5, 'en')).toBe('7.5 h')
    expect(formatSignedHours(2.5, 'en')).toBe('+2.5 h')
    expect(formatSignedHours(0, 'en')).toBe('±0.0 h')
    expect(formatDays(1, false, 'de')).toBe('1 Tag')
    expect(formatDays(1, false, 'en')).toBe('1 day')
    expect(formatDays(12.5, false, 'en')).toBe('12.5 days')
    expect(formatDays(3, true, 'en')).toBe('3 d')
    expect(getOvertimeHandlingLabel('time_account', false, 'de')).toBe('Auf Stundenkonto')
    expect(getOvertimeHandlingLabel('time_account', false, 'en')).toBe('To time account')
    expect(getOvertimeHandlingLabel('payout', true, 'en')).toBe('Pay out')
    expect(getOvertimeHandlingLabel('unpaid', true, 'en')).toBe('Unpaid')
  })
})

describe('localized engines and defaults', () => {
  it('localizes computeStage2Snapshot reasons while keeping stable HA enum states', () => {
    const empty = computeStage2Snapshot({
      nowMs: Date.parse('2026-06-01T10:00:00Z'),
      persons: [],
      eventsByCalendar: {},
      realPersonStates: {},
      timeZone: 'Europe/Berlin',
      lang: 'en',
    })
    expect(empty.presenceStatus).toBe('Anwesend')
    expect(empty.presenceReason).toBe('No household members configured')

    const withPerson = computeStage2Snapshot({
      nowMs: Date.parse('2026-06-01T10:00:00Z'),
      persons: [
        {
          id: 'alice',
          name: 'Alice',
          initials: 'AL',
          color: '#2563EB',
          calendarEntityId: 'calendar.alice',
          personEntityId: 'person.alice',
          defaultCommuteBeforeMin: 0,
          defaultCommuteAfterMin: 0,
        },
      ],
      eventsByCalendar: { 'calendar.alice': [] },
      realPersonStates: { 'person.alice': 'home' },
      timeZone: 'Europe/Berlin',
      lang: 'en',
    })
    expect(withPerson.presenceStatus).toBe('Anwesend')
    expect(withPerson.presenceReason).toContain('currently home')
  })

  it('localizes computeHouseholdEmptyWindows labels', () => {
    const none = computeHouseholdEmptyWindows('2026-06-01', [], {}, 'Europe/Berlin', 'en')
    expect(none.formattedLabel).toBe('No persons configured')

    const home = computeHouseholdEmptyWindows(
      '2026-06-01',
      [
        {
          id: 'alice',
          name: 'Alice',
          initials: 'AL',
          color: '#2563EB',
          calendarEntityId: 'calendar.alice',
          defaultCommuteBeforeMin: 0,
          defaultCommuteAfterMin: 0,
        },
      ],
      { 'calendar.alice': [] },
      'Europe/Berlin',
      'en',
    )
    expect(home.formattedLabel).toContain('At least 1 person home')
  })

  it('infers profile categories from English names', () => {
    expect(inferProfileCategory({ id: 'p1', shortCode: 'X', name: 'Sick leave' })).toBe('sick')
    expect(inferProfileCategory({ id: 'p2', shortCode: 'X', name: 'Summer Vacation' })).toBe(
      'vacation',
    )
    expect(inferProfileCategory({ id: 'p3', shortCode: 'X', name: 'Day off' })).toBe('off')
    expect(inferProfileCategory({ id: 'p4', shortCode: 'X', name: 'Comp time' })).toBe('comp_time')
    expect(inferProfileCategory({ id: 'p5', shortCode: 'X', name: 'Special leave' })).toBe(
      'special_leave',
    )
  })

  it('returns localized English defaults from createLocalizedDefaultAppConfig', () => {
    const enCfg = createLocalizedDefaultAppConfig('en')
    expect(enCfg.profiles.find((p) => p.id === 'early')?.name).toBe('Early shift')
    expect(enCfg.profiles.find((p) => p.id === 'vacation_away')?.name).toBe('Vacation (away)')
    expect(enCfg.overlays[0]?.name).toBe('Public Holidays (Bavaria)')
    expect(enCfg.rotationPatterns.find((r) => r.id === 'mo_fr_early')?.name).toBe(
      'Mon–Fri Early (5+2)',
    )
  })
})
