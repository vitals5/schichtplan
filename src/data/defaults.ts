import type {
  AppConfig,
  HAConnectionConfig,
  HeatingAutomationConfig,
  HouseholdPerson,
  OverlayCalendarConfig,
  RotationPattern,
  ShiftProfile,
} from '../types'

export const DEFAULT_TIME_ZONE = 'Europe/Berlin'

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
  },
]

export const DEFAULT_OVERLAYS: OverlayCalendarConfig[] = [
  {
    entityId: 'calendar.feiertage_bayern',
    name: 'Feiertage (Bayern)',
    color: '#D97706',
    enabled: true,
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
    timeZone: DEFAULT_TIME_ZONE,
    profiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
    persons: DEFAULT_PERSONS.map((p) => ({ ...p })),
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

export function createDefaultConnectionConfig(): HAConnectionConfig {
  return {
    mode: 'demo',
    baseUrl: 'https://homeassistant.local:8123',
    accessToken: '',
  }
}
