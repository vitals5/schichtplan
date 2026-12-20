import { migratePlan } from '../utils/rules'
import {
  createDefaultAppConfig,
  createDefaultConnectionConfig,
  createDefaultPersonWorkConfig,
  DEFAULT_HEATING_CONFIG,
  DEFAULT_PERSON_WORK_CONFIG,
  inferIsHolidayOverlay,
  inferProfileCategory,
} from '../data/defaults'
import type {
  AppConfig,
  CalendarShiftEvent,
  HAConnectionConfig,
  HeatingAutomationConfig,
  OverlayEvent,
  PersonWorkConfig,
  LanguagePreference,
  ThemePreference,
} from '../types'

const CONFIG_KEY = 'schichtplan_app_config_v1'
const CONNECTION_KEY = 'schichtplan_ha_connection_v1'
const THEME_KEY = 'schichtplan_theme_pref_v1'
const LANGUAGE_KEY = 'schichtplan_lang_pref_v1'
const EVENTS_CACHE_KEY = 'schichtplan_events_cache_v1'
const OVERLAY_CACHE_KEY = 'schichtplan_overlay_cache_v1'

export function normalizePersonWorkConfig(
  raw?: Partial<PersonWorkConfig> | null,
): PersonWorkConfig {
  const base = createDefaultPersonWorkConfig()
  if (!raw || typeof raw !== 'object') return base
  const workdays = Array.isArray(raw.workdaysOfWeek)
    ? Array.from(
        new Set(
          raw.workdaysOfWeek
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7),
        ),
      ).sort((a, b) => a - b)
    : base.workdaysOfWeek

  return {
    targetMode: raw.targetMode === 'monthly_fixed' ? 'monthly_fixed' : 'weekly',
    targetHoursPerWeek:
      typeof raw.targetHoursPerWeek === 'number' && Number.isFinite(raw.targetHoursPerWeek)
        ? Math.max(0, raw.targetHoursPerWeek)
        : base.targetHoursPerWeek,
    targetDaysPerWeek:
      typeof raw.targetDaysPerWeek === 'number' && Number.isFinite(raw.targetDaysPerWeek)
        ? Math.min(7, Math.max(0.5, raw.targetDaysPerWeek))
        : base.targetDaysPerWeek,
    targetHoursPerMonth:
      typeof raw.targetHoursPerMonth === 'number' && Number.isFinite(raw.targetHoursPerMonth)
        ? Math.max(0, raw.targetHoursPerMonth)
        : base.targetHoursPerMonth,
    targetDaysPerMonth:
      typeof raw.targetDaysPerMonth === 'number' && Number.isFinite(raw.targetDaysPerMonth)
        ? Math.min(31, Math.max(1, raw.targetDaysPerMonth))
        : base.targetDaysPerMonth,
    workdaysOfWeek: workdays,
    excludeOverlayHolidaysFromTarget:
      typeof raw.excludeOverlayHolidaysFromTarget === 'boolean'
        ? raw.excludeOverlayHolidaysFromTarget
        : base.excludeOverlayHolidaysFromTarget,
    vacationUnit: raw.vacationUnit === 'hours' ? 'hours' : 'days',
    annualVacationBaseDays:
      typeof raw.annualVacationBaseDays === 'number' &&
      Number.isFinite(raw.annualVacationBaseDays)
        ? Math.max(0, raw.annualVacationBaseDays)
        : base.annualVacationBaseDays,
    autoScaleVacationByWorkdays:
      typeof raw.autoScaleVacationByWorkdays === 'boolean'
        ? raw.autoScaleVacationByWorkdays
        : base.autoScaleVacationByWorkdays,
    ...(typeof raw.annualVacationHoursOverride === 'number' &&
    Number.isFinite(raw.annualVacationHoursOverride) &&
    raw.annualVacationHoursOverride >= 0
      ? { annualVacationHoursOverride: raw.annualVacationHoursOverride }
      : {}),
    vacationCarryOverByYear:
      raw.vacationCarryOverByYear && typeof raw.vacationCarryOverByYear === 'object'
        ? { ...raw.vacationCarryOverByYear }
        : { ...DEFAULT_PERSON_WORK_CONFIG.vacationCarryOverByYear },
    ...(typeof raw.carryOverExpiryDate === 'string' && raw.carryOverExpiryDate.trim()
      ? { carryOverExpiryDate: raw.carryOverExpiryDate.trim() }
      : {}),
    absenceCreditMode: raw.absenceCreditMode === 'none' ? 'none' : 'daily_target',
    nightShiftBoundaryMode:
      raw.nightShiftBoundaryMode === 'split_midnight' || raw.nightShiftBoundaryMode === 'end_day'
        ? raw.nightShiftBoundaryMode
        : 'start_day',
    ...(typeof raw.hourlyWage === 'number' &&
    Number.isFinite(raw.hourlyWage) &&
    raw.hourlyWage > 0
      ? { hourlyWage: Math.round(raw.hourlyWage * 100) / 100 }
      : {}),
    overtimeHandling:
      raw.overtimeHandling === 'payout' || raw.overtimeHandling === 'unpaid'
        ? raw.overtimeHandling
        : 'time_account',
    yearAdjustments:
      raw.yearAdjustments && typeof raw.yearAdjustments === 'object'
        ? { ...raw.yearAdjustments }
        : {},
  }
}

function mergeHeatingConfig(
  raw?: Partial<HeatingAutomationConfig>,
): HeatingAutomationConfig {
  return {
    ...DEFAULT_HEATING_CONFIG,
    ...(raw ?? {}),
    climateEntities: Array.isArray(raw?.climateEntities)
      ? raw.climateEntities
      : [...DEFAULT_HEATING_CONFIG.climateEntities],
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function normalizeAppConfig(raw?: Partial<AppConfig> | null): AppConfig {
  const defaults = createDefaultAppConfig()
  if (!raw || typeof raw !== 'object') return defaults
  const rawProfiles =
    Array.isArray(raw.profiles) && raw.profiles.length > 0 ? raw.profiles : defaults.profiles
  const rawPersons = Array.isArray(raw.persons) ? raw.persons : defaults.persons
  const rawOverlays = Array.isArray(raw.overlays) ? raw.overlays : defaults.overlays

  return {
    version: 1,
    ...migratePlan(raw),
    timeZone: typeof raw.timeZone === 'string' && raw.timeZone ? raw.timeZone : defaults.timeZone,
    profiles: rawProfiles.map((p) => {
      const category = inferProfileCategory(p)
      return {
        ...p,
        category,
        breakMin:
          p.isAllDay || typeof p.breakMin !== 'number' || !Number.isFinite(p.breakMin)
            ? p.isAllDay
              ? 0
              : (p.id === 'homeoffice' ? 30 : 0)
            : Math.max(0, Math.round(p.breakMin)),
        ...(category === 'vacation'
          ? { vacationWeight: p.vacationWeight === 0.5 ? 0.5 : 1 }
          : {}),
      }
    }),
    persons: rawPersons.map((person) => ({
      ...person,
      calendarEntityId:
        typeof person.calendarEntityId === 'string'
          ? person.calendarEntityId.trim().toLowerCase()
          : '',
      ...(person.workConfig
        ? { workConfig: normalizePersonWorkConfig(person.workConfig) }
        : {}),
    })),
    overlays: rawOverlays.map((o) => ({
      ...o,
      entityId: typeof o.entityId === 'string' ? o.entityId.trim().toLowerCase() : '',
      isHolidayCalendar: inferIsHolidayOverlay(o),
    })),
    rotationPatterns:
      Array.isArray(raw.rotationPatterns) && raw.rotationPatterns.length > 0
        ? raw.rotationPatterns
        : defaults.rotationPatterns,
    configSyncEntityId: raw.configSyncEntityId ?? defaults.configSyncEntityId,
    lastConfigSyncedAt: raw.lastConfigSyncedAt,
    heating: mergeHeatingConfig(raw.heating),
  }
}

export function loadStoredAppConfig(): AppConfig {
  const s = safeStorage()
  const raw = s?.getItem(CONFIG_KEY)
  if (!raw) return createDefaultAppConfig()
  try {
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.profiles) &&
      Array.isArray(parsed.persons)
    ) {
      return normalizeAppConfig(parsed)
    }
  } catch {
    // fallback
  }
  return createDefaultAppConfig()
}

export function saveStoredAppConfig(config: AppConfig): void {
  safeStorage()?.setItem(CONFIG_KEY, JSON.stringify(config))
}

export function loadStoredConnection(): HAConnectionConfig {
  const s = safeStorage()
  const raw = s?.getItem(CONNECTION_KEY)
  if (!raw) return createDefaultConnectionConfig()
  try {
    const parsed = JSON.parse(raw) as Partial<HAConnectionConfig>
    const baseUrl =
      typeof parsed.baseUrl === 'string' ? parsed.baseUrl : 'https://homeassistant.local:8123'
    const accessToken = typeof parsed.accessToken === 'string' ? parsed.accessToken : ''
    const hasCredentials = Boolean(baseUrl.trim() && accessToken.trim())
    const explicitDemo = Boolean(parsed.explicitDemo)
    const mode = hasCredentials && !explicitDemo ? 'ha' : 'demo'
    return {
      mode,
      baseUrl,
      accessToken,
      ...(explicitDemo ? { explicitDemo: true } : {}),
    }
  } catch {
    return createDefaultConnectionConfig()
  }
}

export function saveStoredConnection(conn: HAConnectionConfig): void {
  if (conn.mode === 'ha_panel' || conn.mode === 'ha_oauth') return
  safeStorage()?.setItem(CONNECTION_KEY, JSON.stringify(conn))
}

export function loadStoredTheme(): ThemePreference {
  const raw = safeStorage()?.getItem(THEME_KEY)
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  return 'system'
}

export function saveStoredTheme(theme: ThemePreference): void {
  safeStorage()?.setItem(THEME_KEY, theme)
}

export function loadStoredLanguage(): LanguagePreference {
  const raw = safeStorage()?.getItem(LANGUAGE_KEY)
  if (raw === 'de' || raw === 'en' || raw === 'auto') return raw
  return 'auto'
}

export function saveStoredLanguage(pref: LanguagePreference): void {
  safeStorage()?.setItem(LANGUAGE_KEY, pref)
}

export function loadCachedEvents(): Record<string, CalendarShiftEvent[]> {
  const raw = safeStorage()?.getItem(EVENTS_CACHE_KEY)
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, CalendarShiftEvent[]>
  } catch {
    return {}
  }
}

export function saveCachedEvents(data: Record<string, CalendarShiftEvent[]>): void {
  safeStorage()?.setItem(EVENTS_CACHE_KEY, JSON.stringify(data))
}

export function loadCachedOverlays(): OverlayEvent[] {
  const raw = safeStorage()?.getItem(OVERLAY_CACHE_KEY)
  if (!raw) return []
  try {
    return JSON.parse(raw) as OverlayEvent[]
  } catch {
    return []
  }
}

export function saveCachedOverlays(data: OverlayEvent[]): void {
  safeStorage()?.setItem(OVERLAY_CACHE_KEY, JSON.stringify(data))
}
