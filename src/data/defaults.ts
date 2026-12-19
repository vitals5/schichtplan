import type {
  AppConfig,
  AppLanguage,
  HAConnectionConfig,
  HeatingAutomationConfig,
  HouseholdPerson,
  OverlayCalendarConfig,
  PersonWorkConfig,
  RotationPattern,
  ShiftProfile,
  ShiftProfileCategory,
} from '../types'

export const DEFAULT_TIME_ZONE = 'Europe/Berlin'

export const DEFAULT_PERSON_WORK_CONFIG: PersonWorkConfig = {
  targetMode: 'weekly',
  targetHoursPerWeek: 40,
  targetDaysPerWeek: 5,
  targetHoursPerMonth: 173.33,
  targetDaysPerMonth: 21,
  workdaysOfWeek: [1, 2, 3, 4, 5],
  excludeOverlayHolidaysFromTarget: true,
  vacationUnit: 'days',
  annualVacationBaseDays: 30,
  autoScaleVacationByWorkdays: true,
  vacationCarryOverByYear: {},
  absenceCreditMode: 'daily_target',
  nightShiftBoundaryMode: 'start_day',
  overtimeHandling: 'time_account',
  yearAdjustments: {},
}

export function createDefaultPersonWorkConfig(
  overrides?: Partial<PersonWorkConfig>,
): PersonWorkConfig {
  const overtimeHandling =
    overrides?.overtimeHandling === 'payout' || overrides?.overtimeHandling === 'unpaid'
      ? overrides.overtimeHandling
      : DEFAULT_PERSON_WORK_CONFIG.overtimeHandling
  return {
    ...DEFAULT_PERSON_WORK_CONFIG,
    ...(overrides ?? {}),
    overtimeHandling,
    workdaysOfWeek: [
      ...(overrides?.workdaysOfWeek ?? DEFAULT_PERSON_WORK_CONFIG.workdaysOfWeek),
    ],
    vacationCarryOverByYear: { ...(overrides?.vacationCarryOverByYear ?? {}) },
    yearAdjustments: { ...(overrides?.yearAdjustments ?? {}) },
  }
}

export function inferProfileCategory(
  profile: Partial<ShiftProfile> & { id?: string; shortCode?: string; name?: string },
): ShiftProfileCategory {
  if (profile.category) return profile.category
  const id = String(profile.id ?? '').toLowerCase()
  const code = String(profile.shortCode ?? '').toUpperCase()
  const name = String(profile.name ?? '').toLowerCase()
  if (id.includes('sick') || code === 'K' || name.includes('krank') || name.includes('sick') || name.includes('ill')) return 'sick'
  if (id.includes('sonderurlaub') || name.includes('sonderurlaub') || name.includes('special leave') || name.includes('special')) return 'special_leave'
  if (
    id.includes('vacation') ||
    code === 'U' ||
    code === 'UH' ||
    name.includes('urlaub') ||
    name.includes('vacation') ||
    name.includes('holiday')
  ) {
    return 'vacation'
  }
  if (
    id === 'comp_time' ||
    code === 'ZA' ||
    name.includes('überstunden') ||
    name.includes('gleit') ||
    name.includes('zeitausgleich') ||
    name.includes('comp') ||
    name.includes('overtime') ||
    name.includes('flex')
  ) {
    return 'comp_time'
  }
  if (
    id === 'off' ||
    code === 'FR' ||
    name === 'frei' ||
    name.startsWith('frei ') ||
    name === 'off' ||
    name.startsWith('off ') ||
    name === 'free' ||
    name.startsWith('day off')
  ) {
    return 'off'
  }
  return 'work'
}

export function inferIsHolidayOverlay(
  overlay: Pick<OverlayCalendarConfig, 'entityId' | 'name' | 'isHolidayCalendar'>,
): boolean {
  if (typeof overlay.isHolidayCalendar === 'boolean') {
    return overlay.isHolidayCalendar
  }
  const text = `${overlay.entityId} ${overlay.name}`.toLowerCase()
  if (/ferien|schulferien|school/.test(text)) return false
  if (/feiertag|holiday|public_holiday/.test(text)) return true
  return false
}

export const DEFAULT_HEATING_CONFIG: HeatingAutomationConfig = {
  minSetbackDurationMin: 90,
  preheatLeadMin: 60,
  vacationThresholdHours: 24,
  forecastHorizonHours: 72,
  refreshIntervalMin: 5,
  comfortTempC: 21.0,
  setbackTempC: 18.0,
  vacationTempC: 15.5,
  climateEntities: [],
}

export const PROFILE_COLOR_SWATCHES = [
  '#2563EB', // Kobaltblau (Früh)
  '#D97706', // Warmes Amber (Spät)
  '#0F766E', // Tiefes Teal (Nacht)
  '#059669', // Smaragd (Homeoffice)
  '#E11D48', // Korallrot (Urlaub abwesend)
  '#0284C7', // Himmelblau (Urlaub zu Hause)
  '#64748B', // Schiefer (Frei)
  '#DC2626', // Rot (Krank)
  '#7C3AED', // Indigo/Violett optional für Profilwahl
  '#EA580C', // Orange
]

export const PERSON_COLOR_SWATCHES = [
  '#2563EB',
  '#0F766E',
  '#D97706',
  '#E11D48',
  '#059669',
  '#0284C7',
]

export const DEFAULT_PROFILES: ShiftProfile[] = [
  {
    id: 'early',
    name: 'Frühschicht',
    shortCode: 'F',
    color: '#2563EB',
    isAllDay: false,
    startTime: '06:00',
    endTime: '14:00',
    isNightShift: false,
    commuteBeforeMin: 25,
    commuteAfterMin: 25,
    isHomePresence: false,
    category: 'work',
    breakMin: 0,
  },
  {
    id: 'late',
    name: 'Spätschicht',
    shortCode: 'S',
    color: '#D97706',
    isAllDay: false,
    startTime: '14:00',
    endTime: '22:00',
    isNightShift: false,
    commuteBeforeMin: 25,
    commuteAfterMin: 25,
    isHomePresence: false,
    category: 'work',
    breakMin: 0,
  },
  {
    id: 'night',
    name: 'Nachtschicht',
    shortCode: 'N',
    color: '#0F766E',
    isAllDay: false,
    startTime: '22:00',
    endTime: '06:00',
    isNightShift: true,
    commuteBeforeMin: 25,
    commuteAfterMin: 25,
    isHomePresence: false,
    category: 'work',
    breakMin: 0,
  },
  {
    id: 'homeoffice',
    name: 'Homeoffice',
    shortCode: 'HO',
    color: '#059669',
    isAllDay: false,
    startTime: '08:30',
    endTime: '17:00',
    isNightShift: false,
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: true,
    category: 'work',
    breakMin: 30,
  },
  {
    id: 'vacation_away',
    name: 'Urlaub (abwesend)',
    shortCode: 'U',
    color: '#E11D48',
    isAllDay: true,
    isNightShift: false,
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: false,
    category: 'vacation',
    breakMin: 0,
    vacationWeight: 1,
  },
  {
    id: 'vacation_home',
    name: 'Urlaub (zu Hause)',
    shortCode: 'UH',
    color: '#0284C7',
    isAllDay: true,
    isNightShift: false,
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: true,
    category: 'vacation',
    breakMin: 0,
    vacationWeight: 1,
  },
  {
    id: 'off',
    name: 'Frei',
    shortCode: 'FR',
    color: '#64748B',
    isAllDay: true,
    isNightShift: false,
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: true,
    category: 'off',
    breakMin: 0,
  },
  {
    id: 'sick',
    name: 'Krank',
    shortCode: 'K',
    color: '#DC2626',
    isAllDay: true,
    isNightShift: false,
    commuteBeforeMin: 0,
    commuteAfterMin: 0,
    isHomePresence: true,
    category: 'sick',
    breakMin: 0,
  },
]

export const DEFAULT_PERSONS: HouseholdPerson[] = [
  {
    id: 'viktor',
    name: 'Viktor',
    initials: 'VK',
    color: '#2563EB',
    calendarEntityId: 'calendar.schicht_viktor',
    personEntityId: 'person.viktor',
    defaultCommuteBeforeMin: 25,
    defaultCommuteAfterMin: 25,
    workConfig: createDefaultPersonWorkConfig({
      targetHoursPerWeek: 40,
      targetDaysPerWeek: 5,
      workdaysOfWeek: [1, 2, 3, 4, 5],
      annualVacationBaseDays: 30,
      autoScaleVacationByWorkdays: true,
    }),
  },
  {
    id: 'anna',
    name: 'Anna',
    initials: 'AN',
    color: '#0F766E',
    calendarEntityId: 'calendar.schicht_anna',
    personEntityId: 'person.anna',
    defaultCommuteBeforeMin: 20,
    defaultCommuteAfterMin: 20,
    workConfig: createDefaultPersonWorkConfig({
      targetHoursPerWeek: 32,
      targetDaysPerWeek: 4,
      targetHoursPerMonth: 138.67,
      targetDaysPerMonth: 17,
      workdaysOfWeek: [1, 2, 3, 4],
      annualVacationBaseDays: 30,
      autoScaleVacationByWorkdays: true,
    }),
  },
]

export const DEFAULT_OVERLAYS: OverlayCalendarConfig[] = [
  {
    entityId: 'calendar.feiertage_bayern',
    name: 'Feiertage (Bayern)',
    color: '#D97706',
    enabled: true,
    isHolidayCalendar: true,
  },
]

export const DEFAULT_ROTATION_PATTERNS: RotationPattern[] = [
  {
    id: 'mo_fr_early',
    name: 'Mo–Fr Früh (5+2)',
    sequence: ['early', 'early', 'early', 'early', 'early', null, null],
  },
  {
    id: 'conti_8',
    name: 'Kontischicht (F-F-S-S-N-N-Frei-Frei)',
    sequence: ['early', 'early', 'late', 'late', 'night', 'night', 'off', 'off'],
  },
  {
    id: 'weekly_fs',
    name: 'Wochenwechsel Früh / Spät',
    sequence: [
      'early',
      'early',
      'early',
      'early',
      'early',
      null,
      null,
      'late',
      'late',
      'late',
      'late',
      'late',
      null,
      null,
    ],
  },
]

export function createDefaultAppConfig(): AppConfig {
  return {
    version: 1,
    rules: [],
    holidayRegion: 'BUND',
    timeZone: DEFAULT_TIME_ZONE,
    profiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
    persons: DEFAULT_PERSONS.map((p) => ({
      ...p,
      workConfig: p.workConfig ? createDefaultPersonWorkConfig(p.workConfig) : undefined,
    })),
    overlays: DEFAULT_OVERLAYS.map((o) => ({ ...o })),
    rotationPatterns: DEFAULT_ROTATION_PATTERNS.map((r) => ({
      ...r,
      sequence: [...r.sequence],
    })),
    configSyncEntityId: 'calendar.schicht_viktor',
    heating: {
      ...DEFAULT_HEATING_CONFIG,
      climateEntities: [...DEFAULT_HEATING_CONFIG.climateEntities],
    },
  }
}

export function createLocalizedDefaultAppConfig(lang: AppLanguage = 'de'): AppConfig {
  const base = createDefaultAppConfig()
  if (lang !== 'en') return base
  const profileNames: Record<string, { name: string; shortCode?: string }> = {
    early: { name: 'Early shift', shortCode: 'E' },
    late: { name: 'Late shift', shortCode: 'L' },
    night: { name: 'Night shift', shortCode: 'N' },
    homeoffice: { name: 'Home office', shortCode: 'HO' },
    vacation_away: { name: 'Vacation (away)', shortCode: 'V' },
    vacation_home: { name: 'Vacation (home)', shortCode: 'VH' },
    off: { name: 'Day off', shortCode: 'OFF' },
    sick: { name: 'Sick', shortCode: 'S' },
  }
  const patternNames: Record<string, string> = {
    mo_fr_early: 'Mon–Fri Early (5+2)',
    conti_8: 'Continuous (E-E-L-L-N-N-Off-Off)',
    weekly_fs: 'Weekly Early / Late',
  }
  return {
    ...base,
    profiles: base.profiles.map((p) => {
      const override = profileNames[p.id]
      return override
        ? { ...p, name: override.name, shortCode: override.shortCode ?? p.shortCode }
        : p
    }),
    overlays: base.overlays.map((o) =>
      o.entityId === 'calendar.feiertage_bayern' ? { ...o, name: 'Public Holidays (Bavaria)' } : o,
    ),
    rotationPatterns: base.rotationPatterns.map((r) =>
      patternNames[r.id] ? { ...r, name: patternNames[r.id] } : r,
    ),
  }
}

export function createDefaultConnectionConfig(): HAConnectionConfig {
  return {
    mode: 'demo',
    baseUrl: 'https://homeassistant.local:8123',
    accessToken: '',
  }
}
