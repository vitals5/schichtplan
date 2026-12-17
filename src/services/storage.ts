import {
  createDefaultAppConfig,
  createDefaultConnectionConfig,
  DEFAULT_HEATING_CONFIG,
} from '../data/defaults'
import type {
  AppConfig,
  CalendarShiftEvent,
  HAConnectionConfig,
  HeatingAutomationConfig,
  OverlayEvent,
  ThemePreference,
} from '../types'

const CONFIG_KEY = 'schichtplan_app_config_v1'
const CONNECTION_KEY = 'schichtplan_ha_connection_v1'
const THEME_KEY = 'schichtplan_theme_pref_v1'
const EVENTS_CACHE_KEY = 'schichtplan_events_cache_v1'
const OVERLAY_CACHE_KEY = 'schichtplan_overlay_cache_v1'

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
      const defaults = createDefaultAppConfig()
      return {
        version: 1,
        timeZone: parsed.timeZone || defaults.timeZone,
        profiles: parsed.profiles.length > 0 ? parsed.profiles : defaults.profiles,
        persons: parsed.persons,
        overlays: Array.isArray(parsed.overlays) ? parsed.overlays : defaults.overlays,
        rotationPatterns: Array.isArray(parsed.rotationPatterns)
          ? parsed.rotationPatterns
          : defaults.rotationPatterns,
        configSyncEntityId: parsed.configSyncEntityId ?? defaults.configSyncEntityId,
        lastConfigSyncedAt: parsed.lastConfigSyncedAt,
        heating: mergeHeatingConfig(parsed.heating),
      }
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
    return {
      mode: parsed.mode === 'ha' ? 'ha' : 'demo',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : 'https://homeassistant.local:8123',
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : '',
    }
  } catch {
    return createDefaultConnectionConfig()
  }
}

export function saveStoredConnection(conn: HAConnectionConfig): void {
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

export interface ExportedBackupEnvelope {
  app: 'schichtplan-pwa'
  exportedAt: string
  config: AppConfig
}

/**
 * Serializes AppConfig into a clean JSON backup file.
 * Explicitly NEVER includes HA accessToken!
 */
export function buildBackupJsonString(config: AppConfig): string {
  const envelope: ExportedBackupEnvelope = {
    app: 'schichtplan-pwa',
    exportedAt: new Date().toISOString(),
    config: {
      version: 1,
      timeZone: config.timeZone,
      profiles: config.profiles,
      persons: config.persons,
      overlays: config.overlays,
      rotationPatterns: config.rotationPatterns,
      configSyncEntityId: config.configSyncEntityId,
      lastConfigSyncedAt: config.lastConfigSyncedAt,
      heating: mergeHeatingConfig(config.heating),
    },
  }
  return JSON.stringify(envelope, null, 2)
}

export function downloadConfigBackup(config: AppConfig): void {
  const json = buildBackupJsonString(config)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const today = new Date().toISOString().slice(0, 10)
  const a = document.createElement('a')
  a.href = url
  a.download = `schichtplan-backup-${today}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function parseImportedConfigJson(rawText: string): AppConfig {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('Die Datei enthält kein gültiges JSON.')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Ungültiges Backup-Format.')
  }

  const record = parsed as Record<string, unknown>
  const candidate =
    record.app === 'schichtplan-pwa' && record.config && typeof record.config === 'object'
      ? (record.config as Partial<AppConfig>)
      : (record as Partial<AppConfig>)

  if (
    candidate.version !== 1 ||
    !Array.isArray(candidate.profiles) ||
    !Array.isArray(candidate.persons)
  ) {
    throw new Error(
      'Fehlende oder ungültige Konfigurationsfelder (erwartet version: 1, profiles, persons).',
    )
  }

  return {
    version: 1,
    timeZone: typeof candidate.timeZone === 'string' ? candidate.timeZone : 'Europe/Berlin',
    profiles: candidate.profiles,
    persons: candidate.persons,
    overlays: Array.isArray(candidate.overlays) ? candidate.overlays : [],
    rotationPatterns: Array.isArray(candidate.rotationPatterns)
      ? candidate.rotationPatterns
      : [],
    configSyncEntityId: candidate.configSyncEntityId,
    lastConfigSyncedAt: candidate.lastConfigSyncedAt,
    heating: mergeHeatingConfig(candidate.heating),
  }
}
