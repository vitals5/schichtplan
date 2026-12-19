import { invalidateOverlays, loadOverlays } from '../services/overlays'
import { projectPlan } from '../utils/rules'
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  createLocalizedDefaultAppConfig,
  inferProfileCategory,
  DEFAULT_HEATING_CONFIG,
  PERSON_COLOR_SWATCHES,
} from '../data/defaults'
import {
  resolveAppLanguage,
  setActiveRuntimeLanguage,
  translate,
  type TranslationKey,
} from '../i18n'
import type { CalendarBackend, ExistingEventRef, WriteEventInput } from '../services/backendTypes'
import { DemoBackend } from '../services/demoBackend'
import { HAClient, normalizeBaseUrl } from '../services/haClient'
import { HAPanelBackend } from '../services/haPanelBackend'
import { getHAPanelBridge, isStandaloneAndroidApp } from '../services/haPanelBridge'
import {
  buildOAuthAuthorizeUrl,
  clearStoredOAuthTokens,
  createAndStoreOAuthState,
  exchangeOAuthCode,
  extractHaUrlParam,
  extractOAuthCallbackParams,
  getOAuthRedirectUri,
  getValidOAuthAccessToken,
  isHostedPwaOrigin,
  isSameOriginHAPwa,
  isValidHaOAuthUrl,
  loadStoredOAuthTargetUrl,
  loadStoredOAuthTokens,
  revokeOAuthTokens,
  saveStoredOAuthTargetUrl,
  verifyAndConsumeOAuthStateWithContext,
} from '../services/haOAuth'
import {
  loadCachedEvents,
  loadStoredAppConfig,
  loadStoredConnection,
  loadStoredLanguage,
  loadStoredTheme,
  normalizeAppConfig,
  saveCachedEvents,
  saveStoredAppConfig,
  saveStoredConnection,
  saveStoredLanguage,
  saveStoredTheme,
} from '../services/storage'
import type {
  AppConfig,
  AppLanguage,
  CalendarShiftEvent,
  HAConnectionConfig,
  HAConnectionTestResult,
  HADiscoveredEntity,
  HouseholdPerson,
  LanguagePreference,
  ManagedCalendarInfo,
  OverlayCalendarConfig,
  OverlayEvent,
  RotationPattern,
  ShiftProfile,
  Stage2HASensorStates,
  Stage2PresenceSnapshot,
  SyncStatus,
  ThemePreference,
} from '../types'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  rawHAEventToShiftEvent,
  serializeShiftPayload,
  splitMultiDayAllDayEvent,
} from '../utils/eventCodec'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { applyOptimisticStamp } from '../utils/quickStamp'
import { doesEventOwnDate, type PlannedBatchPlan } from '../utils/rotation'
import {
  addDays,
  buildEventTimestamps,
  formatYmd,
  parseYmd,
  todayYmd,
  zonedDateTimeToIso,
} from '../utils/timezone'

export type AppTab = 'planner' | 'stats' | 'profiles' | 'household' | 'presence' | 'settings'
export type PlannerViewMode = 'month' | 'week'
export type PlannerScopeMode = 'household' | 'single'
export type OAuthStatus = 'idle' | 'authenticating' | 'authenticated' | 'unauthenticated'

export interface ToastItem {
  id: string
  kind: 'success' | 'error' | 'info'
  message: string
}

export interface SingleDayEditInput {
  personId: string
  dateStr: string
  profileId: string
  summary: string
  shortCode: string
  isAllDay: boolean
  startTime: string
  endTime: string
  commuteBeforeMin: number
  commuteAfterMin: number
  breakMin?: number
  isHomePresence: boolean
  notes: string
  existingEvent?: CalendarShiftEvent
  scope: 'single' | 'series'
}

interface AppContextValue {
  config: AppConfig
  connection: HAConnectionConfig
  isHAPanel: boolean
  isSameOriginPwa: boolean
  isHostedPwa: boolean
  isOAuthPwa: boolean
  isAndroidApp: boolean
  oauthStatus: OAuthStatus
  oauthError: string | null
  oauthTargetUrl: string
  setOauthTargetUrl: (url: string) => void
  startOAuthLogin: (targetUrlOverride?: string) => void
  logoutOAuth: () => Promise<void>
  haPanelNarrow: boolean
  theme: ThemePreference
  languagePreference: LanguagePreference
  haPanelLanguage: string | null
  haExternalUrl: string | null
  language: AppLanguage
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  managedCalendars: ManagedCalendarInfo[]
  canCreateCalendars: boolean
  createCalendar: (name: string, color?: string) => Promise<ManagedCalendarInfo | null>
  deleteManagedCalendar: (entityId: string) => Promise<boolean>
  resolvedDark: boolean
  activeTab: AppTab
  viewMode: PlannerViewMode
  scopeMode: PlannerScopeMode
  selectedPersonId: string
  currentDate: string
  statsYear: number
  paintMode: boolean
  activeStampProfileId: string | 'eraser' | null
  displayEvents: Record<string, CalendarShiftEvent[]>
  storedEvents: Record<string, CalendarShiftEvent[]>
  eventsByCalendar: Record<string, CalendarShiftEvent[]>
  overlayFailures: string[]
  overlayEvents: OverlayEvent[]
  yearEventsByCalendar: Record<string, CalendarShiftEvent[]>
  yearOverlayEvents: OverlayEvent[]
  yearStatsLoading: boolean
  syncStatus: SyncStatus
  syncError: string | null
  lastSyncedAt: string | null
  discoveredCalendars: HADiscoveredEntity[]
  discoveredPersons: HADiscoveredEntity[]
  realPersonStates: Record<string, string>
  haLiveSensors: Stage2HASensorStates | null
  stage2Snapshot: Stage2PresenceSnapshot
  toasts: ToastItem[]
  lastStampedKey: string | null

  setActiveTab: (tab: AppTab) => void
  setViewMode: (mode: PlannerViewMode) => void
  setScopeMode: (mode: PlannerScopeMode) => void
  setSelectedPersonId: (personId: string) => void
  setCurrentDate: (dateStr: string) => void
  setStatsYear: (year: number) => void
  navigatePeriod: (delta: number) => void
  goToday: () => void
  setPaintMode: (enabled: boolean) => void
  setActiveStampProfileId: (id: string | 'eraser' | null) => void
  setTheme: (theme: ThemePreference) => void
  setLanguagePreference: (pref: LanguagePreference) => void
  toggleHASidebar: () => void
  forceRefreshHASensors: () => Promise<void>
  dismissToast: (id: string) => void
  addToast: (kind: ToastItem['kind'], message: string) => void

  refreshCalendars: () => Promise<void>
  refreshYearCalendars: (yearOverride?: number) => Promise<void>
  syncNow: (options?: { showToast?: boolean; refreshDiscovery?: boolean }) => Promise<void>
  testConnectionAndDiscover: (overrideConn?: HAConnectionConfig) => Promise<HAConnectionTestResult>
  connectToHomeAssistant: (baseUrl: string, accessToken: string) => Promise<HAConnectionTestResult>
  updateConnection: (next: HAConnectionConfig) => void
  resetDemoData: () => Promise<void>

  // Calendar write actions
  stampDay: (personId: string, dateStr: string) => Promise<void>
  saveSingleDayEvent: (input: SingleDayEditInput) => Promise<void>
  deleteEventWithScope: (
    event: CalendarShiftEvent,
    scope: 'single' | 'series',
    targetDateStr: string,
  ) => Promise<void>
  swapPersonShiftsOnDay: (dateStr: string, personAId: string, personBId: string) => Promise<void>
  quickTodayHomeOrSick: (personId: string, profileId: string) => Promise<void>
  executeBatchPlan: (
    person: HouseholdPerson,
    plan: PlannedBatchPlan,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<void>

  // Config CRUD & Settings
  upsertProfile: (profile: ShiftProfile) => void
  deleteProfile: (profileId: string) => void
  upsertPerson: (person: HouseholdPerson) => void
  deletePerson: (personId: string) => void
  upsertOverlay: (overlay: OverlayCalendarConfig) => void
  deleteOverlay: (entityId: string) => void
  upsertRotationPattern: (pattern: RotationPattern) => void
  deleteRotationPattern: (patternId: string) => void
  updateAppSettings: (
    patch: Partial<Pick<AppConfig, 'timeZone' | 'rules' | 'holidayRegion'>>,
  ) => void
  toggleDemoPersonState: (entityId: string, nextState?: 'home' | 'not_home') => void
}

const AppContext = createContext<AppContextValue | null>(null)

function toExistingRef(ev: CalendarShiftEvent): ExistingEventRef {
  return {
    uid: ev.uid,
    recurrenceId: ev.recurrenceId,
    summary: ev.summary,
    rawStart: ev.rawStart,
    rawEnd: ev.rawEnd,
    isAllDay: ev.isAllDay,
  }
}

function serializeComparableConfig(cfg: AppConfig): string {
  const copy: AppConfig = { ...cfg }
  delete copy.lastConfigSyncedAt
  return JSON.stringify(copy)
}

function resolveConfigSyncEntityId(cfg: AppConfig, calendars: HADiscoveredEntity[]): string {
  const calSet = new Set(calendars.map((c) => c.entityId))
  if (cfg.configSyncEntityId && (calSet.size === 0 || calSet.has(cfg.configSyncEntityId))) {
    return cfg.configSyncEntityId
  }
  const firstPersonCal = cfg.persons.find(
    (p) => p.calendarEntityId && (calSet.size === 0 || calSet.has(p.calendarEntityId)),
  )?.calendarEntityId
  if (firstPersonCal) return firstPersonCal
  const candidate = calendars.find(
    (c) =>
      c.entityId.startsWith('calendar.schicht_') &&
      !cfg.overlays.some((o) => o.entityId === c.entityId) &&
      (c.supportedFeatures === undefined || (c.supportedFeatures & 1) !== 0),
  )
  return candidate?.entityId ?? ''
}

function deriveDisplayName(entity: HADiscoveredEntity): string {
  const friendly = entity.friendlyName?.trim()
  if (friendly) return friendly
  const slug = entity.entityId.split('.').slice(1).join('.')
  return (
    slug
      .replace(/^schicht_/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase()) || entity.entityId
  )
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  const clean = name.replace(/[^A-Za-z0-9ÄÖÜäöü]/g, '')
  return (clean.slice(0, 2) || 'SP').toUpperCase()
}

function deriveSlugId(calendarEntityId: string, usedIds: Set<string>): string {
  const rawSlug = calendarEntityId.split('.').slice(1).join('.')
  const base =
    rawSlug
      .replace(/^schicht_/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'person'
  let candidate = base
  let idx = 2
  while (usedIds.has(candidate)) {
    candidate = `${base}_${idx}`
    idx += 1
  }
  usedIds.add(candidate)
  return candidate
}

function buildPersonsFromDiscoveredCalendars(
  calendars: HADiscoveredEntity[],
  persons: HADiscoveredEntity[],
): HouseholdPerson[] {
  const writable = calendars.filter(
    (c) => c.supportedFeatures === undefined || (c.supportedFeatures & 1) !== 0,
  )
  const targetCalendars = writable.filter((c) => c.entityId.startsWith('calendar.schicht_'))
  const usedIds = new Set<string>()
  const usedPersons = new Set<string>()
  const paired = new Map<string, HADiscoveredEntity | undefined>()

  for (const cal of targetCalendars) {
    const calSlug = cal.entityId
      .split('.')
      .slice(1)
      .join('.')
      .toLowerCase()
      .replace(/^schicht_/, '')
    const calName = deriveDisplayName(cal).toLowerCase()
    const match = persons.find((p) => {
      if (usedPersons.has(p.entityId)) return false
      const pSlug = p.entityId.split('.').slice(1).join('.').toLowerCase()
      const pName = deriveDisplayName(p).toLowerCase()
      return (
        pSlug === calSlug ||
        pSlug.includes(calSlug) ||
        calSlug.includes(pSlug) ||
        (Boolean(pName) && (pName.includes(calName) || calName.includes(pName)))
      )
    })
    if (match) {
      usedPersons.add(match.entityId)
      paired.set(cal.entityId, match)
    }
  }

  const remaining = persons.filter((p) => !usedPersons.has(p.entityId))
  for (const cal of targetCalendars) {
    if (!paired.get(cal.entityId) && remaining.length > 0) {
      paired.set(cal.entityId, remaining.shift())
    }
  }

  return targetCalendars.map((cal, idx) => {
    const personEntity = paired.get(cal.entityId)
    const name = personEntity ? deriveDisplayName(personEntity) : deriveDisplayName(cal)
    return {
      id: deriveSlugId(cal.entityId, usedIds),
      name,
      initials: deriveInitials(name),
      color: PERSON_COLOR_SWATCHES[idx % PERSON_COLOR_SWATCHES.length],
      calendarEntityId: cal.entityId,
      ...(personEntity ? { personEntityId: personEntity.entityId } : {}),
      defaultCommuteBeforeMin: 25,
      defaultCommuteAfterMin: 25,
    }
  })
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const panelBridge = useMemo(() => getHAPanelBridge(), [])
  const isHAPanel = Boolean(panelBridge)
  const isSameOriginPwa = useMemo(() => !panelBridge && isSameOriginHAPwa(), [panelBridge])
  const isHostedPwa = useMemo(() => !panelBridge && isHostedPwaOrigin(), [panelBridge])
  const isOAuthPwa = isSameOriginPwa || isHostedPwa
  const isAndroidApp = useMemo(() => isStandaloneAndroidApp(), [])

  const initialOAuthTargetUrl = useMemo(() => {
    if (typeof window === 'undefined') return ''
    if (isSameOriginPwa) return window.location.origin
    if (!isHostedPwa) return ''
    const fromParam = extractHaUrlParam(window.location.search)
    if (fromParam) {
      saveStoredOAuthTargetUrl(fromParam)
      return fromParam
    }
    const storedTokenBase = loadStoredOAuthTokens()?.baseUrl
    if (storedTokenBase) return storedTokenBase
    return loadStoredOAuthTargetUrl()
  }, [isHostedPwa, isSameOriginPwa])

  const [oauthTargetUrl, setOauthTargetUrl] = useState<string>(initialOAuthTargetUrl)
  const [config, setConfig] = useState<AppConfig>(() => loadStoredAppConfig())
  const [connection, setConnection] = useState<HAConnectionConfig>(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    if (panelBridge) {
      return {
        mode: 'ha_panel',
        baseUrl: origin,
        accessToken: '',
      }
    }
    if (isOAuthPwa) {
      return {
        mode: 'ha_oauth',
        baseUrl: initialOAuthTargetUrl,
        accessToken: '',
      }
    }
    return loadStoredConnection()
  })
  const [oauthStatus, setOauthStatus] = useState<OAuthStatus>(() => {
    if (!isOAuthPwa) return 'idle'
    if (typeof window === 'undefined') return 'unauthenticated'
    const params = extractOAuthCallbackParams(window.location.search)
    if (params.code || params.error) return 'authenticating'
    return initialOAuthTargetUrl && loadStoredOAuthTokens(initialOAuthTargetUrl)
      ? 'authenticated'
      : 'unauthenticated'
  })
  const [oauthError, setOauthError] = useState<string | null>(null)
  const oauthCallbackHandledRef = useRef(false)
  const oauthStatusRef = useRef<OAuthStatus>(oauthStatus)
  oauthStatusRef.current = oauthStatus
  const [connectionEpoch, setConnectionEpoch] = useState(0)
  const [theme, setThemeState] = useState<ThemePreference>(() => loadStoredTheme())
  const [haPanelDarkMode, setHaPanelDarkMode] = useState<boolean>(
    () => panelBridge?.getDarkMode() ?? false,
  )
  const [haPanelNarrow, setHaPanelNarrow] = useState<boolean>(
    () => panelBridge?.isNarrow() ?? false,
  )
  const [haPanelLanguage, setHaPanelLanguage] = useState<string | null>(
    () => panelBridge?.getLanguage?.() ?? null,
  )
  const [haExternalUrl, setHaExternalUrl] = useState<string | null>(
    () => panelBridge?.getConfig()?.external_url ?? null,
  )
  const [languagePreference, setLanguagePreferenceState] = useState<LanguagePreference>(() =>
    loadStoredLanguage(),
  )
  const browserLanguage =
    typeof navigator !== 'undefined' ? (navigator.languages?.[0] ?? navigator.language) : null
  const language: AppLanguage = useMemo(
    () => resolveAppLanguage(languagePreference, haPanelLanguage, browserLanguage),
    [browserLanguage, haPanelLanguage, languagePreference],
  )
  // Keep non-React service layer synchronized immediately during render and updates.
  setActiveRuntimeLanguage(language)
  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(language, key, params),
    [language],
  )
  const isHAConfigured =
    connection.mode === 'ha_panel' ||
    (connection.mode === 'ha_oauth' && oauthStatus === 'authenticated') ||
    (connection.mode === 'ha' &&
      Boolean(connection.baseUrl.trim() && connection.accessToken.trim()))
  const connectionKey = useMemo(() => {
    if (connection.mode === 'ha_panel') return 'ha_panel'
    if (connection.mode === 'demo') return 'demo'
    if (connection.mode === 'ha_oauth') {
      return `ha_oauth::${normalizeBaseUrl(connection.baseUrl)}`
    }
    return `ha::${normalizeBaseUrl(connection.baseUrl)}::${connection.accessToken.trim()}`
  }, [connection.accessToken, connection.baseUrl, connection.mode])

  const [backendReady, setBackendReady] = useState<boolean>(
    () =>
      !panelBridge &&
      !isOAuthPwa &&
      !(connection.mode === 'ha' && connection.baseUrl.trim() && connection.accessToken.trim()),
  )
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })

  const [activeTab, setActiveTab] = useState<AppTab>('planner')
  const [viewMode, setViewMode] = useState<PlannerViewMode>('month')
  const [scopeMode, setScopeMode] = useState<PlannerScopeMode>('household')
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    () => loadStoredAppConfig().persons[0]?.id ?? 'viktor',
  )
  const [currentDate, setCurrentDate] = useState<string>(() =>
    todayYmd(loadStoredAppConfig().timeZone),
  )
  const [statsYear, setStatsYear] = useState<number>(
    () => parseYmd(todayYmd(loadStoredAppConfig().timeZone)).year,
  )
  const [paintMode, setPaintMode] = useState<boolean>(false)
  const [activeStampProfileId, setActiveStampProfileId] = useState<string | 'eraser' | null>(
    () => loadStoredAppConfig().profiles[0]?.id ?? 'early',
  )

  const [eventsByCalendar, setEventsByCalendar] = useState<Record<string, CalendarShiftEvent[]>>(
    () => ((isHAConfigured || isOAuthPwa) && !panelBridge ? {} : loadCachedEvents()),
  )
  const [overlayRevision, setOverlayRevision] = useState(0)
  const [overlayFailures, setOverlayFailures] = useState<string[]>([])
  const [overlayEvents, setOverlayEvents] = useState<OverlayEvent[]>([])
  const [yearEventsByCalendar, setYearEventsByCalendar] = useState<
    Record<string, CalendarShiftEvent[]>
  >(() => ((isHAConfigured || isOAuthPwa) && !panelBridge ? {} : loadCachedEvents()))
  const [yearOverlayEvents, setYearOverlayEvents] = useState<OverlayEvent[]>([])
  const [yearStatsLoading, setYearStatsLoading] = useState<boolean>(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [discoveredCalendars, setDiscoveredCalendars] = useState<HADiscoveredEntity[]>([])
  const [managedCalendars, setManagedCalendars] = useState<ManagedCalendarInfo[]>([])
  const [discoveredPersons, setDiscoveredPersons] = useState<HADiscoveredEntity[]>([])
  const [realPersonStates, setRealPersonStates] = useState<Record<string, string>>({})
  const [haLiveSensors, setHaLiveSensors] = useState<Stage2HASensorStates | null>(null)
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now())
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [lastStampedKey, setLastStampedKey] = useState<string | null>(null)

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTickMs(Date.now())
    }, 60_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const yr = parseYmd(currentDate).year
    setStatsYear((prev) => (prev === yr ? prev : yr))
  }, [currentDate])

  const configRef = useRef<AppConfig>(config)
  configRef.current = config
  const eventsByCalendarRef = useRef<Record<string, CalendarShiftEvent[]>>(eventsByCalendar)
  eventsByCalendarRef.current = eventsByCalendar
  const yearEventsByCalendarRef = useRef<Record<string, CalendarShiftEvent[]>>(yearEventsByCalendar)
  yearEventsByCalendarRef.current = yearEventsByCalendar
  const statsYearRef = useRef<number>(statsYear)
  statsYearRef.current = statsYear

  const demoBackendRef = useRef<DemoBackend>(new DemoBackend())
  const haClientRef = useRef<HAClient | null>(null)
  const haClientKeyRef = useRef<string>('')
  const haPanelBackendRef = useRef<HAPanelBackend | null>(
    panelBridge ? new HAPanelBackend(panelBridge) : null,
  )
  const hydratedKeyRef = useRef<string>('')
  const lastSavedRemoteJsonRef = useRef<string>('')
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const stampQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingStampCountRef = useRef<number>(0)
  const stampRefreshTimerRef = useRef<number | null>(null)
  const lastSyncAtMsRef = useRef<number>(0)
  const syncInFlightRef = useRef<Promise<void> | null>(null)
  const pendingDiscoveryRef = useRef<{ key: string; result: HAConnectionTestResult } | null>(null)
  const prevConnModeRef = useRef<HAConnectionConfig['mode']>(connection.mode)

  const trackedEntityIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const ids = new Set<string>([
      'sensor.schichtplan_presence_status',
      'sensor.schichtplan_heating_comfort_status',
      'binary_sensor.schichtplan_house_planned_empty',
      'binary_sensor.schichtplan_anyone_real_home',
    ])
    for (const p of config.persons) {
      if (p.calendarEntityId) ids.add(p.calendarEntityId)
      if (p.personEntityId) ids.add(p.personEntityId)
    }
    for (const ov of config.overlays) {
      if (ov.enabled && ov.entityId) ids.add(ov.entityId)
    }
    trackedEntityIdsRef.current = ids
  }, [config.overlays, config.persons])

  useEffect(() => {
    if (!panelBridge) return
    return panelBridge.subscribe((snap) => {
      setHaPanelDarkMode(snap.darkMode)
      setHaPanelNarrow(snap.narrow)
      if (snap.language !== undefined) {
        setHaPanelLanguage(snap.language ?? null)
      }
      if (snap.externalUrl !== undefined) {
        setHaExternalUrl(snap.externalUrl ?? null)
      }
    })
  }, [panelBridge])

  useEffect(() => {
    setActiveRuntimeLanguage(language)
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language
      document.title = translate(language, 'app.documentTitle')
    }
  }, [language])

  // System dark mode listener
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolvedDark =
    theme === 'dark' || (theme === 'system' && (isHAPanel ? haPanelDarkMode : systemDark))

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.classList.toggle('dark', resolvedDark)
  }, [resolvedDark])

  // Persist config & connection & theme (standalone modes only)
  useEffect(() => {
    if (isHAPanel) return
    saveStoredAppConfig(config)
  }, [config, isHAPanel])

  useEffect(() => {
    if (connection.mode === 'ha_panel' || connection.mode === 'ha_oauth') return
    saveStoredConnection(connection)
  }, [connection])

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next)
    saveStoredTheme(next)
  }, [])

  const setLanguagePreference = useCallback((next: LanguagePreference) => {
    setLanguagePreferenceState(next)
    saveStoredLanguage(next)
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const addToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4500)
  }, [])

  const handleOAuthExpired = useCallback(() => {
    if (oauthStatusRef.current === 'unauthenticated') return
    clearStoredOAuthTokens()
    haClientRef.current?.close()
    haClientRef.current = null
    haClientKeyRef.current = ''
    hydratedKeyRef.current = ''
    setOauthError(t('pwa.sessionExpired'))
    setOauthStatus('unauthenticated')
    setSyncStatus('idle')
    setSyncError(null)
    addToast('error', t('pwa.sessionExpired'))
  }, [addToast, t])
  const handleOAuthExpiredRef = useRef(handleOAuthExpired)
  handleOAuthExpiredRef.current = handleOAuthExpired

  const startOAuthLogin = useCallback(
    (targetUrlOverride?: string) => {
      if (typeof window === 'undefined') return
      const target = isSameOriginPwa
        ? normalizeBaseUrl(window.location.origin)
        : normalizeBaseUrl(targetUrlOverride ?? oauthTargetUrl)
      if (!isValidHaOAuthUrl(target)) {
        setOauthError(t('pwa.invalidHaUrl'))
        return
      }
      saveStoredOAuthTargetUrl(target)
      setOauthTargetUrl(target)
      const state = createAndStoreOAuthState(target)
      setOauthError(null)
      window.location.assign(
        buildOAuthAuthorizeUrl(target, state, window.location.origin, window.location.pathname),
      )
    },
    [isSameOriginPwa, oauthTargetUrl, t],
  )

  const logoutOAuth = useCallback(async () => {
    const origin =
      connection.baseUrl ||
      oauthTargetUrl ||
      (isSameOriginPwa && typeof window !== 'undefined' ? window.location.origin : '')
    const tokens = origin ? loadStoredOAuthTokens(origin) : loadStoredOAuthTokens()
    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : undefined
    await revokeOAuthTokens({ tokens, clientOrigin })
    haClientRef.current?.close()
    haClientRef.current = null
    haClientKeyRef.current = ''
    hydratedKeyRef.current = ''
    setEventsByCalendar({})
    setOverlayEvents([])
    setYearEventsByCalendar({})
    setYearOverlayEvents([])
    setRealPersonStates({})
    setHaLiveSensors(null)
    setManagedCalendars([])
    setOauthError(null)
    setOauthStatus('unauthenticated')
    setSyncStatus('idle')
    setSyncError(null)
    addToast('info', t('pwa.signedOutToast'))
  }, [addToast, connection.baseUrl, isSameOriginPwa, oauthTargetUrl, t])

  useEffect(() => {
    if (!isHostedPwa || typeof window === 'undefined') return
    const params = extractOAuthCallbackParams(window.location.search)
    if (params.code || params.error) return
    const haParam = extractHaUrlParam(window.location.search)
    if (!haParam) return
    saveStoredOAuthTargetUrl(haParam)
    setOauthTargetUrl(haParam)
    const cleanUrl = getOAuthRedirectUri(window.location.origin, window.location.pathname)
    window.history.replaceState({}, '', cleanUrl)
  }, [isHostedPwa])

  useEffect(() => {
    if (!isOAuthPwa || typeof window === 'undefined') return
    if (oauthCallbackHandledRef.current) return
    const params = extractOAuthCallbackParams(window.location.search)
    if (!params.code && !params.error) return
    oauthCallbackHandledRef.current = true
    const cleanUrl = getOAuthRedirectUri(window.location.origin, window.location.pathname)
    window.history.replaceState({}, '', cleanUrl)

    if (params.error) {
      verifyAndConsumeOAuthStateWithContext(params.state)
      setOauthError(t('pwa.oauthDenied', { error: params.error }))
      setOauthStatus('unauthenticated')
      return
    }

    const verified = verifyAndConsumeOAuthStateWithContext(params.state)
    if (!verified.valid) {
      setOauthError(t('pwa.oauthStateMismatch'))
      setOauthStatus('unauthenticated')
      return
    }

    const haBase = isSameOriginPwa
      ? normalizeBaseUrl(window.location.origin)
      : normalizeBaseUrl(verified.haBaseUrl || oauthTargetUrl || loadStoredOAuthTargetUrl())
    if (!isValidHaOAuthUrl(haBase)) {
      setOauthError(t('pwa.invalidHaUrl'))
      setOauthStatus('unauthenticated')
      return
    }

    setOauthStatus('authenticating')
    setOauthError(null)
    void exchangeOAuthCode({
      origin: haBase,
      code: params.code!,
      clientOrigin: window.location.origin,
    })
      .then(() => {
        saveStoredOAuthTargetUrl(haBase)
        setOauthTargetUrl(haBase)
        setConnection({
          mode: 'ha_oauth',
          baseUrl: haBase,
          accessToken: '',
        })
        setOauthError(null)
        setOauthStatus('authenticated')
        setConnectionEpoch((n) => n + 1)
      })
      .catch((err) => {
        setOauthError(err instanceof Error ? err.message : t('pwa.oauthExchangeFailed'))
        setOauthStatus('unauthenticated')
      })
    // Run once per mount to avoid double-exchanging single-use OAuth codes in StrictMode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOAuthPwa])

  const getBackend = useCallback(
    (override?: HAConnectionConfig): CalendarBackend => {
      const target = override ?? connection
      if (target.mode === 'ha_panel' && haPanelBackendRef.current) {
        return haPanelBackendRef.current
      }
      if (target.mode === 'demo') {
        return demoBackendRef.current
      }
      if (target.mode === 'ha_oauth') {
        const origin = normalizeBaseUrl(target.baseUrl)
        const clientKey = `ha_oauth::${origin}`
        if (haClientRef.current && haClientKeyRef.current === clientKey) {
          return haClientRef.current
        }
        haClientRef.current?.close()
        const client = new HAClient({
          baseUrl: origin,
          accessToken: '',
          preferWebSocket: true,
          getAccessToken: (forceRefresh) =>
            getValidOAuthAccessToken({
              origin,
              forceRefresh,
              clientOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
            }),
          onAuthExpired: () => handleOAuthExpiredRef.current(),
        })
        haClientRef.current = client
        haClientKeyRef.current = clientKey
        return client
      }
      const clientKey = `${normalizeBaseUrl(target.baseUrl)}::${target.accessToken.trim()}`
      if (haClientRef.current && haClientKeyRef.current === clientKey) {
        return haClientRef.current
      }
      haClientRef.current?.close()
      const client = new HAClient({
        baseUrl: target.baseUrl,
        accessToken: target.accessToken,
      })
      haClientRef.current = client
      haClientKeyRef.current = clientKey
      return client
    },
    [connection],
  )

  useEffect(() => {
    return () => {
      if (stampRefreshTimerRef.current !== null) {
        window.clearTimeout(stampRefreshTimerRef.current)
        stampRefreshTimerRef.current = null
      }
      haClientRef.current?.close()
      haClientKeyRef.current = ''
    }
  }, [])

  const activeWindowRange = useMemo(() => {
    const { year, month } = parseYmd(currentDate)
    const firstOfMonth = formatYmd(year, month, 1)
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const lastOfMonth = formatYmd(year, month, daysInMonth)
    return {
      startIso: zonedDateTimeToIso(addDays(firstOfMonth, -7), '00:00', config.timeZone),
      endIso: zonedDateTimeToIso(addDays(lastOfMonth, 8), '00:00', config.timeZone),
    }
  }, [currentDate, config.timeZone])

  // Overlay errors and slow external providers must never gate the shift agenda.
  useEffect(() => {
    if (
      !backendReady ||
      (connection.mode === 'ha_oauth' && oauthStatus !== 'authenticated') ||
      (connection.mode === 'ha' && !isHAConfigured)
    )
      return
    let cancelled = false
    const refresh = async () => {
      const result = await loadOverlays(
        getBackend(),
        configRef.current,
        activeWindowRange.startIso,
        activeWindowRange.endIso,
      )
      if (!cancelled) {
        setOverlayEvents(result.events)
        setOverlayFailures(result.failures)
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 300000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [
    overlayRevision,
    backendReady,
    connection.mode,
    oauthStatus,
    isHAConfigured,
    config.overlays,
    config.persons,
    config.configSyncEntityId,
    activeWindowRange,
    getBackend,
  ])

  const monthRequest = useRef(0)
  const refreshCalendars = useCallback(async () => {
    const request = ++monthRequest.current
    if (!backendReady) return
    if (connection.mode === 'ha_oauth' && oauthStatus !== 'authenticated') return
    if (
      connection.mode === 'ha' &&
      (!connection.baseUrl.trim() || !connection.accessToken.trim())
    ) {
      setSyncStatus('offline')
      setSyncError(t('err.missingUrlOrToken'))
      return
    }

    setSyncStatus('syncing')
    setSyncError(null)
    const backend = getBackend()

    try {
      const nextEventsByCalendar: Record<string, CalendarShiftEvent[]> = {}
      const calendarFailures: Array<{
        personName: string
        calendarEntityId: string
        message: string
      }> = []

      await Promise.all(
        config.persons.map(async (person) => {
          if (!person.calendarEntityId) return
          try {
            const rawEvents = await backend.fetchEvents(
              person.calendarEntityId,
              activeWindowRange.startIso,
              activeWindowRange.endIso,
            )
            const parsed: CalendarShiftEvent[] = []
            for (const raw of rawEvents) {
              const ev = rawHAEventToShiftEvent(
                raw,
                person.calendarEntityId,
                person.id,
                config.timeZone,
                config.profiles,
              )
              if (ev) parsed.push(ev)
            }
            nextEventsByCalendar[person.calendarEntityId] = parsed
          } catch (personErr) {
            const msg =
              personErr instanceof Error && personErr.message
                ? personErr.message
                : t('err.calendarLoadFailed', { entityId: person.calendarEntityId })
            calendarFailures.push({
              personName: person.name,
              calendarEntityId: person.calendarEntityId,
              message: msg,
            })
            const cached = eventsByCalendarRef.current[person.calendarEntityId]
            if (cached) {
              nextEventsByCalendar[person.calendarEntityId] = cached
            }
          }
        }),
      )

      if (request !== monthRequest.current) return
      setEventsByCalendar(nextEventsByCalendar)
      saveCachedEvents(nextEventsByCalendar)

      try {
        const personEntityIds = config.persons
          .map((p) => p.personEntityId)
          .filter((id): id is string => Boolean(id))
        const liveStage2 = await backend.fetchLiveStage2States(personEntityIds)
        setRealPersonStates(liveStage2.personStates)
        setHaLiveSensors(liveStage2.haSensors)
      } catch {
        // Optional Stage-2 sensor lookup failure must not block planner sync
      }

      if (calendarFailures.length > 0) {
        const combined =
          calendarFailures.length === 1
            ? `${calendarFailures[0].personName}: ${calendarFailures[0].message}`
            : calendarFailures.map((f) => `${f.personName}: ${f.message}`).join(' · ')
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
        setSyncError(combined)
      } else {
        const nowIso = new Date().toISOString()
        lastSyncAtMsRef.current = Date.now()
        setSyncStatus('synced')
        setLastSyncedAt(nowIso)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('err.calendarsLoadFailed')
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
      setSyncError(msg)
    }
  }, [
    activeWindowRange.endIso,
    activeWindowRange.startIso,
    backendReady,
    config.persons,
    config.profiles,
    config.timeZone,
    connection.accessToken,
    connection.baseUrl,
    connection.mode,
    getBackend,
    oauthStatus,
  ])

  useEffect(() => {
    void refreshCalendars()
  }, [refreshCalendars])

  // The annual statistics view needs holiday calendars only.
  useEffect(() => {
    if (
      activeTab !== 'stats' ||
      !backendReady ||
      (connection.mode === 'ha_oauth' && oauthStatus !== 'authenticated') ||
      (connection.mode === 'ha' && !isHAConfigured)
    )
      return
    const start = zonedDateTimeToIso(statsYear + '-01-01', '00:00', config.timeZone)
    const end = zonedDateTimeToIso(statsYear + 1 + '-01-01', '00:00', config.timeZone)
    let cancelled = false
    const holidays = {
      ...configRef.current,
      overlays: config.overlays.filter((o) => o.isHolidayCalendar),
    }
    void loadOverlays(getBackend(), holidays, start, end).then((result) => {
      if (!cancelled) setYearOverlayEvents(result.events)
    })
    return () => {
      cancelled = true
    }
  }, [
    overlayRevision,
    activeTab,
    statsYear,
    backendReady,
    connection.mode,
    oauthStatus,
    isHAConfigured,
    config.overlays,
    config.persons,
    config.configSyncEntityId,
    config.timeZone,
    getBackend,
  ])

  const refreshYearCalendars = useCallback(
    async (yearOverride?: number) => {
      if (!backendReady) return
      if (connection.mode === 'ha_oauth' && oauthStatus !== 'authenticated') return
      if (
        connection.mode === 'ha' &&
        (!connection.baseUrl.trim() || !connection.accessToken.trim())
      ) {
        return
      }
      const targetYear = yearOverride ?? statsYearRef.current
      const startIso = zonedDateTimeToIso(
        addDays(`${targetYear}-01-01`, -6),
        '00:00',
        config.timeZone,
      )
      const endIso = zonedDateTimeToIso(addDays(`${targetYear}-12-31`, 7), '00:00', config.timeZone)
      const backend = getBackend()

      setYearStatsLoading(true)
      try {
        const nextYearEvents: Record<string, CalendarShiftEvent[]> = {}
        await Promise.all(
          config.persons.map(async (person) => {
            if (!person.calendarEntityId) return
            try {
              const rawEvents = await backend.fetchEvents(person.calendarEntityId, startIso, endIso)
              const parsed: CalendarShiftEvent[] = []
              for (const raw of rawEvents) {
                const ev = rawHAEventToShiftEvent(
                  raw,
                  person.calendarEntityId,
                  person.id,
                  config.timeZone,
                  config.profiles,
                )
                if (ev) parsed.push(ev)
              }
              nextYearEvents[person.calendarEntityId] = parsed
            } catch {
              const cachedYear = yearEventsByCalendarRef.current[person.calendarEntityId]
              if (cachedYear) {
                nextYearEvents[person.calendarEntityId] = cachedYear
              }
            }
          }),
        )

        if (targetYear === statsYearRef.current) {
          yearEventsByCalendarRef.current = nextYearEvents
          setYearEventsByCalendar(nextYearEvents)
        }
      } catch {
        // Non-fatal; active month refresh reports connectivity state
      } finally {
        setYearStatsLoading(false)
      }
    },
    [
      backendReady,
      config.persons,
      config.profiles,
      config.timeZone,
      connection.accessToken,
      connection.baseUrl,
      connection.mode,
      oauthStatus,
      getBackend,
    ],
  )

  useEffect(() => {
    void refreshYearCalendars(statsYear)
  }, [refreshYearCalendars, statsYear])

  const refreshYearCalendarsRef = useRef(refreshYearCalendars)
  refreshYearCalendarsRef.current = refreshYearCalendars

  const testConnectionAndDiscover = useCallback(
    async (overrideConn?: HAConnectionConfig): Promise<HAConnectionTestResult> => {
      const backend = getBackend(overrideConn)
      const [res, managed] = await Promise.all([
        backend.testConnection(),
        backend.listManagedCalendars
          ? backend.listManagedCalendars().catch(() => [] as ManagedCalendarInfo[])
          : Promise.resolve([] as ManagedCalendarInfo[]),
      ])
      if (res.ok) {
        const seen = new Set(res.calendars.map((c) => c.entityId))
        const mergedCalendars = [...res.calendars]
        for (const item of managed) {
          if (!seen.has(item.entityId)) {
            seen.add(item.entityId)
            mergedCalendars.push({
              entityId: item.entityId,
              domain: 'calendar',
              friendlyName: item.name,
              state: 'off',
              supportedFeatures: item.supportedFeatures ?? 7,
            })
          }
        }
        setDiscoveredCalendars(mergedCalendars)
        setDiscoveredPersons(res.persons)
        setManagedCalendars(managed)
        return { ...res, calendars: mergedCalendars }
      }
      return res
    },
    [getBackend],
  )

  // Unified startup & connection-switch hydration (both HA Panel and Standalone HA modes)
  useEffect(() => {
    if (connection.mode === 'demo') {
      if (prevConnModeRef.current === 'ha' || prevConnModeRef.current === 'ha_oauth') {
        haClientRef.current?.close()
        haClientRef.current = null
        haClientKeyRef.current = ''
      }
      prevConnModeRef.current = 'demo'
      hydratedKeyRef.current = 'demo'
      setBackendReady(true)
      setHaLiveSensors(null)
      void testConnectionAndDiscover({
        mode: 'demo',
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        explicitDemo: true,
      })
      return
    }

    if (connection.mode === 'ha_oauth' && oauthStatus !== 'authenticated') {
      prevConnModeRef.current = 'ha_oauth'
      hydratedKeyRef.current = ''
      setBackendReady(false)
      return
    }

    if (
      connection.mode === 'ha' &&
      (!connection.baseUrl.trim() || !connection.accessToken.trim())
    ) {
      prevConnModeRef.current = 'ha'
      hydratedKeyRef.current = ''
      setBackendReady(true)
      setSyncStatus('offline')
      setSyncError(t('err.missingUrlOrToken'))
      setManagedCalendars([])
      return
    }

    if (prevConnModeRef.current === 'demo') {
      setEventsByCalendar({})
      setOverlayEvents([])
      setRealPersonStates({})
      setHaLiveSensors(null)
      setManagedCalendars([])
    }
    prevConnModeRef.current = connection.mode

    let cancelled = false
    void (async () => {
      setBackendReady(false)
      setSyncStatus('syncing')
      setSyncError(null)
      try {
        const backend = getBackend(connection)
        if (connection.mode === 'ha_panel' && panelBridge) {
          await panelBridge.waitForHass()
        }

        const cachedDisc =
          pendingDiscoveryRef.current?.key === connectionKey
            ? pendingDiscoveryRef.current.result
            : null
        if (cachedDisc) {
          pendingDiscoveryRef.current = null
        }
        const disc = cachedDisc ?? (await testConnectionAndDiscover(connection))
        if (cancelled) return

        if (!disc.ok) {
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
          setSyncError(disc.error ?? t('err.haConnectionFailed'))
          setBackendReady(true)
          return
        }

        const initialSyncTarget = resolveConfigSyncEntityId(configRef.current, disc.calendars)
        const remote = await backend.loadRemoteConfig(initialSyncTarget)
        if (cancelled) return

        if (remote) {
          const normalized = normalizeAppConfig(remote)
          if (!normalized.configSyncEntityId && initialSyncTarget) {
            normalized.configSyncEntityId = initialSyncTarget
          }
          lastSavedRemoteJsonRef.current = serializeComparableConfig(normalized)
          setConfig(normalized)
        } else {
          let initial = normalizeAppConfig(configRef.current)
          const calIds = new Set(disc.calendars.map((c) => c.entityId))
          const hasMatchingPerson = initial.persons.some((p) => calIds.has(p.calendarEntityId))
          if (!hasMatchingPerson && disc.calendars.length > 0) {
            const seeded = buildPersonsFromDiscoveredCalendars(
              disc.calendars.filter(
                (c) => !initial.overlays.some((o) => o.entityId === c.entityId),
              ),
              disc.persons,
            )
            // Never use arbitrary discovered private calendars for shift writes.
            if (
              seeded.length ||
              initial.persons.every((p) =>
                ['calendar.schicht_viktor', 'calendar.schicht_anna'].includes(p.calendarEntityId),
              )
            ) {
              initial = { ...initial, persons: seeded, configSyncEntityId: undefined }
            }
          }
          if (disc.timeZone) {
            initial = { ...initial, timeZone: disc.timeZone }
          }
          const targetEntity = resolveConfigSyncEntityId(initial, disc.calendars)
          if (targetEntity) {
            initial = { ...initial, configSyncEntityId: targetEntity }
          }
          try {
            await backend.saveRemoteConfig(targetEntity, initial)
            if (cancelled) return
            lastSavedRemoteJsonRef.current = serializeComparableConfig(initial)
          } catch {
            // Defer remote config write until a target calendar exists
          }
          setConfig(initial)
        }

        hydratedKeyRef.current = connectionKey
        setBackendReady(true)
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : t('err.haConnectionFailed')
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
          setSyncError(msg)
          addToast('error', msg)
          setBackendReady(true)
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionKey, connectionEpoch, oauthStatus])

  // Immediate auto-save of configuration changes directly to Home Assistant
  useEffect(() => {
    if (!isHAConfigured || !backendReady || hydratedKeyRef.current !== connectionKey) {
      return
    }
    const comparable = serializeComparableConfig(config)
    if (comparable === lastSavedRemoteJsonRef.current) return

    const targetEntity = resolveConfigSyncEntityId(config, discoveredCalendars)
    const snapshot = config
    const timer = window.setTimeout(() => {
      const backend = getBackend()
      saveQueueRef.current = saveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          setSyncStatus('syncing')
          setSyncError(null)
          try {
            const syncedAt = new Date().toISOString()
            const nextToSave: AppConfig = {
              ...snapshot,
              ...(targetEntity ? { configSyncEntityId: targetEntity } : {}),
              lastConfigSyncedAt: syncedAt,
            }
            await backend.saveRemoteConfig(targetEntity, nextToSave)
            lastSavedRemoteJsonRef.current = comparable
            lastSyncAtMsRef.current = Date.now()
            setLastSyncedAt(syncedAt)
            setSyncStatus('synced')
          } catch (err) {
            const msg =
              err instanceof Error
                ? t('err.configSaveFailed', { message: err.message })
                : t('err.configSaveGeneric')
            setSyncStatus(
              typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
            )
            setSyncError(msg)
            addToast('error', msg)
          }
        })
    }, 120)

    return () => window.clearTimeout(timer)
  }, [
    addToast,
    backendReady,
    config,
    connectionKey,
    discoveredCalendars,
    getBackend,
    isHAConfigured,
  ])

  const syncNow = useCallback(
    async (options?: { showToast?: boolean; refreshDiscovery?: boolean }) => {
      if (syncInFlightRef.current) {
        return syncInFlightRef.current
      }
      const run = (async () => {
        if (options?.refreshDiscovery) {
          invalidateOverlays(getBackend())
          setOverlayRevision((v) => v + 1)
          await testConnectionAndDiscover().catch(() => undefined)
        } else {
          const backend = getBackend()
          if (backend.listManagedCalendars) {
            try {
              const nextManaged = await backend.listManagedCalendars()
              setManagedCalendars(nextManaged)
            } catch {
              // Non-fatal on transient offline state
            }
          }
        }
        if (isHAConfigured && backendReady && hydratedKeyRef.current === connectionKey) {
          try {
            const backend = getBackend()
            const targetEntity = resolveConfigSyncEntityId(configRef.current, discoveredCalendars)
            const remote = await backend.loadRemoteConfig(targetEntity)
            if (remote) {
              const normalized = normalizeAppConfig(remote)
              const remoteComparable = serializeComparableConfig(normalized)
              const localComparable = serializeComparableConfig(configRef.current)
              const hasUnsavedLocal = localComparable !== lastSavedRemoteJsonRef.current
              if (!hasUnsavedLocal && remoteComparable !== localComparable) {
                lastSavedRemoteJsonRef.current = remoteComparable
                setConfig(normalized)
              }
            }
          } catch {
            // Non-fatal; refreshCalendars reports overall connectivity state
          }
        }
        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        if (options?.showToast) {
          addToast('success', t('toast.synced'))
        }
      })().finally(() => {
        syncInFlightRef.current = null
      })

      syncInFlightRef.current = run
      return run
    },
    [
      addToast,
      backendReady,
      connectionKey,
      discoveredCalendars,
      getBackend,
      isHAConfigured,
      refreshCalendars,
      refreshYearCalendars,
      testConnectionAndDiscover,
    ],
  )

  const syncNowRef = useRef(syncNow)
  syncNowRef.current = syncNow
  const refreshCalendarsRef = useRef(refreshCalendars)
  refreshCalendarsRef.current = refreshCalendars
  const testConnectionAndDiscoverRef = useRef(testConnectionAndDiscover)
  testConnectionAndDiscoverRef.current = testConnectionAndDiscover

  // Live Home Assistant push subscriptions (config updates + calendar registry + entity state changes)
  useEffect(() => {
    if (!isHAConfigured || !backendReady || hydratedKeyRef.current !== connectionKey) {
      return
    }
    const backend = getBackend()
    if (!backend.subscribeEvents) return

    let disposed = false
    let configTimer: number | null = null
    let calendarsTimer: number | null = null
    let stateTimer: number | null = null
    const unsubs: Array<() => void> = []

    const scheduleConfigSync = () => {
      if (configTimer !== null) window.clearTimeout(configTimer)
      configTimer = window.setTimeout(() => {
        void syncNowRef.current()
      }, 350)
    }

    const scheduleCalendarsRefresh = () => {
      if (calendarsTimer !== null) window.clearTimeout(calendarsTimer)
      calendarsTimer = window.setTimeout(() => {
        void testConnectionAndDiscoverRef
          .current()
          .catch(() => undefined)
          .then(() =>
            Promise.all([refreshCalendarsRef.current(), refreshYearCalendarsRef.current()]),
          )
      }, 350)
    }

    const scheduleStateRefresh = () => {
      if (stateTimer !== null) window.clearTimeout(stateTimer)
      stateTimer = window.setTimeout(() => {
        if (pendingStampCountRef.current === 0) {
          void Promise.all([refreshCalendarsRef.current(), refreshYearCalendarsRef.current()])
        }
      }, 450)
    }

    void backend
      .subscribeEvents('schichtplan_config_updated', () => {
        scheduleConfigSync()
      })
      .then((unsub) => {
        if (disposed) {
          unsub()
        } else {
          unsubs.push(unsub)
        }
      })
      .catch(() => undefined)

    void backend
      .subscribeEvents('schichtplan_calendars_updated', () => {
        scheduleCalendarsRefresh()
      })
      .then((unsub) => {
        if (disposed) {
          unsub()
        } else {
          unsubs.push(unsub)
        }
      })
      .catch(() => undefined)

    void backend
      .subscribeEvents('state_changed', (ev) => {
        const entityId = (ev as { data?: { entity_id?: string } } | null)?.data?.entity_id
        if (entityId && trackedEntityIdsRef.current.has(entityId)) {
          scheduleStateRefresh()
        }
      })
      .then((unsub) => {
        if (disposed) {
          unsub()
        } else {
          unsubs.push(unsub)
        }
      })
      .catch(() => undefined)

    return () => {
      disposed = true
      if (configTimer !== null) window.clearTimeout(configTimer)
      if (calendarsTimer !== null) window.clearTimeout(calendarsTimer)
      if (stateTimer !== null) window.clearTimeout(stateTimer)
      while (unsubs.length > 0) {
        const fn = unsubs.pop()
        try {
          fn?.()
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }, [backendReady, connectionKey, getBackend, isHAConfigured])

  // Visibility, focus, online recovery, and 60s safety poll for instant sync across devices
  useEffect(() => {
    if (!isHAConfigured || !backendReady || hydratedKeyRef.current !== connectionKey) {
      return
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncNowRef.current()
      }
    }
    const onFocus = () => {
      if (Date.now() - lastSyncAtMsRef.current >= 5_000) {
        void syncNowRef.current()
      }
    }
    const onOnline = () => {
      void syncNowRef.current()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)

    const timer = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void syncNowRef.current()
      }
    }, 60_000)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      window.clearInterval(timer)
    }
  }, [backendReady, connectionKey, isHAConfigured])

  const toggleHASidebar = useCallback(() => {
    panelBridge?.toggleSidebar()
  }, [panelBridge])

  const forceRefreshHASensors = useCallback(async () => {
    const backend = getBackend()
    if (backend.triggerRefresh) {
      await backend.triggerRefresh()
    }
    await syncNow()
    addToast('success', t('toast.haSensorsRefreshed'))
  }, [addToast, getBackend, syncNow])

  useEffect(() => {
    if (config.persons.length > 0 && !config.persons.some((p) => p.id === selectedPersonId)) {
      setSelectedPersonId(config.persons[0].id)
    }
  }, [config.persons, selectedPersonId])

  useEffect(() => {
    if (
      activeStampProfileId !== 'eraser' &&
      config.profiles.length > 0 &&
      !config.profiles.some((p) => p.id === activeStampProfileId)
    ) {
      setActiveStampProfileId(config.profiles[0].id)
    }
  }, [activeStampProfileId, config.profiles])

  const getSupportedFeatures = useCallback(
    (entityId: string): number | undefined => {
      return discoveredCalendars.find((c) => c.entityId === entityId)?.supportedFeatures
    },
    [discoveredCalendars],
  )

  const navigatePeriod = useCallback(
    (delta: number) => {
      if (viewMode === 'week') {
        setCurrentDate((prev) => addDays(prev, delta * 7))
      } else {
        setCurrentDate((prev) => {
          const { year, month } = parseYmd(prev)
          const dt = new Date(Date.UTC(year, month - 1 + delta, 1))
          return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1)
        })
      }
    },
    [viewMode],
  )

  const goToday = useCallback(() => {
    setCurrentDate(todayYmd(config.timeZone))
  }, [config.timeZone])

  const connectToHomeAssistant = useCallback(
    async (baseUrl: string, accessToken: string): Promise<HAConnectionTestResult> => {
      const cleanUrl = normalizeBaseUrl(baseUrl)
      const cleanToken = accessToken.trim()
      if (!cleanUrl || !cleanToken) {
        return {
          ok: false,
          calendars: [],
          persons: [],
          climates: [],
          error: t('err.missingUrlOrToken'),
        }
      }
      const nextConn: HAConnectionConfig = {
        mode: 'ha',
        baseUrl: cleanUrl,
        accessToken: cleanToken,
      }
      const res = await testConnectionAndDiscover(nextConn)
      if (res.ok) {
        pendingDiscoveryRef.current = {
          key: `ha::${cleanUrl}::${cleanToken}`,
          result: res,
        }
      }
      setConnection(nextConn)
      setConnectionEpoch((n) => n + 1)
      return res
    },
    [testConnectionAndDiscover],
  )

  const updateConnection = useCallback((next: HAConnectionConfig) => {
    setConnection(next)
    setConnectionEpoch((n) => n + 1)
  }, [])

  const resetDemoData = useCallback(async () => {
    demoBackendRef.current.resetDemoData()
    const def = createLocalizedDefaultAppConfig(language)
    setConfig(def)
    await Promise.all([refreshCalendars(), refreshYearCalendars()])
    addToast('info', t('toast.demoReset'))
  }, [addToast, language, refreshCalendars, refreshYearCalendars, t])

  const buildWriteInputFromProfile = useCallback(
    (
      profile: ShiftProfile,
      personId: string,
      startDate: string,
      endDateInclusive: string,
      notes = '',
      seriesId?: string,
    ): WriteEventInput => {
      const ts = buildEventTimestamps({
        dateStr: startDate,
        endDateInclusive,
        isAllDay: profile.isAllDay,
        startTime: profile.startTime,
        endTime: profile.endTime,
        timeZone: config.timeZone,
      })
      const payload = buildShiftDescriptionPayload({
        profileId: profile.id,
        personId,
        shortCode: profile.shortCode,
        commuteBeforeMin: profile.commuteBeforeMin,
        commuteAfterMin: profile.commuteAfterMin,
        isHomePresence: profile.isHomePresence,
        isAllDay: profile.isAllDay,
        breakMin: profile.breakMin,
        notes,
        seriesId,
      })
      return {
        summary: buildShiftSummary(profile.shortCode, profile.name),
        description: serializeShiftPayload(payload),
        isAllDay: profile.isAllDay,
        dtstart: ts.dtstart,
        dtend: ts.dtend,
        startDate: ts.startDate,
        endDateInclusive: ts.endDateInclusive,
        endDateExclusive: ts.endDateExclusive,
      }
    },
    [config.timeZone],
  )

  const buildWriteInputFromTrimmedEvent = useCallback(
    (ev: CalendarShiftEvent, startDate: string, endDateInclusive: string): WriteEventInput => {
      const ts = buildEventTimestamps({
        dateStr: startDate,
        endDateInclusive,
        isAllDay: true,
        timeZone: config.timeZone,
      })
      const payload = buildShiftDescriptionPayload({
        profileId: ev.profileId,
        personId: ev.personId,
        shortCode: ev.shortCode,
        commuteBeforeMin: ev.commuteBeforeMin,
        commuteAfterMin: ev.commuteAfterMin,
        isHomePresence: ev.isHomePresence,
        isAllDay: true,
        notes: ev.notes,
        seriesId: ev.seriesId,
      })
      return {
        summary: ev.summary,
        description: serializeShiftPayload(payload),
        isAllDay: true,
        dtstart: ts.dtstart,
        dtend: ts.dtend,
        startDate: ts.startDate,
        endDateInclusive: ts.endDateInclusive,
        endDateExclusive: ts.endDateExclusive,
      }
    },
    [config.timeZone],
  )

  const removeDayFromExistingEvent = useCallback(
    async (
      backend: CalendarBackend,
      entityId: string,
      ev: CalendarShiftEvent,
      targetDateStr: string,
    ) => {
      await backend.deleteEvent(entityId, toExistingRef(ev))
      if (ev.isAllDay && ev.startDate !== ev.endDate) {
        const split = splitMultiDayAllDayEvent(ev, targetDateStr)
        if (split.before) {
          await backend.createEvent(
            entityId,
            buildWriteInputFromTrimmedEvent(ev, split.before.startDate, split.before.endDate),
          )
        }
        if (split.after) {
          await backend.createEvent(
            entityId,
            buildWriteInputFromTrimmedEvent(ev, split.after.startDate, split.after.endDate),
          )
        }
      }
    },
    [buildWriteInputFromTrimmedEvent],
  )

  const stampDay = useCallback(
    async (personId: string, dateStr: string) => {
      if (!activeStampProfileId) return
      const person = config.persons.find((p) => p.id === personId)
      if (!person) return

      const entityId = person.calendarEntityId
      const profile =
        activeStampProfileId === 'eraser'
          ? undefined
          : config.profiles.find((p) => p.id === activeStampProfileId)
      if (activeStampProfileId !== 'eraser' && !profile) return

      const writeInput = profile
        ? buildWriteInputFromProfile(profile, person.id, dateStr, dateStr)
        : undefined

      const currentList = eventsByCalendarRef.current[entityId] ?? []
      const { action, existingOwned, nextList } = applyOptimisticStamp({
        currentList,
        personId: person.id,
        calendarEntityId: entityId,
        dateStr,
        profiles: config.profiles,
        stampProfileId: activeStampProfileId,
        profile,
        writeInput,
        timeZone: config.timeZone,
      })

      if (action === 'noop') return

      const nextMap = {
        ...eventsByCalendarRef.current,
        [entityId]: nextList,
      }
      eventsByCalendarRef.current = nextMap
      setEventsByCalendar(nextMap)
      saveCachedEvents(nextMap)

      const yearCurrentList = yearEventsByCalendarRef.current[entityId] ?? currentList
      const optimisticYear = applyOptimisticStamp({
        currentList: yearCurrentList,
        personId: person.id,
        calendarEntityId: entityId,
        dateStr,
        profiles: config.profiles,
        stampProfileId: activeStampProfileId,
        profile,
        writeInput,
        timeZone: config.timeZone,
      })
      const nextYearMap = {
        ...yearEventsByCalendarRef.current,
        [entityId]: optimisticYear.nextList,
      }
      yearEventsByCalendarRef.current = nextYearMap
      setYearEventsByCalendar(nextYearMap)

      setLastStampedKey(`${person.id}::${dateStr}`)
      setTimeout(() => setLastStampedKey(null), 250)

      if (stampRefreshTimerRef.current !== null) {
        window.clearTimeout(stampRefreshTimerRef.current)
        stampRefreshTimerRef.current = null
      }

      setSyncStatus('syncing')
      setSyncError(null)
      pendingStampCountRef.current += 1
      const backend = getBackend()

      stampQueueRef.current = stampQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          try {
            if (action === 'toggle_remove' || action === 'erase') {
              for (const ev of existingOwned) {
                await removeDayFromExistingEvent(backend, entityId, ev, dateStr)
              }
            } else if (
              existingOwned.length === 1 &&
              (!existingOwned[0].isAllDay ||
                existingOwned[0].startDate === existingOwned[0].endDate)
            ) {
              await backend.updateEvent(
                entityId,
                toExistingRef(existingOwned[0]),
                writeInput!,
                getSupportedFeatures(entityId),
              )
            } else {
              for (const ev of existingOwned) {
                await removeDayFromExistingEvent(backend, entityId, ev, dateStr)
              }
              await backend.createEvent(entityId, writeInput!)
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : t('err.saveFailed')
            setSyncStatus(
              typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
            )
            setSyncError(msg)
            addToast('error', msg)
            await Promise.all([refreshCalendarsRef.current(), refreshYearCalendarsRef.current()])
          } finally {
            pendingStampCountRef.current = Math.max(0, pendingStampCountRef.current - 1)
            if (pendingStampCountRef.current === 0) {
              if (stampRefreshTimerRef.current !== null) {
                window.clearTimeout(stampRefreshTimerRef.current)
              }
              stampRefreshTimerRef.current = window.setTimeout(() => {
                stampRefreshTimerRef.current = null
                if (pendingStampCountRef.current === 0) {
                  void Promise.all([
                    refreshCalendarsRef.current(),
                    refreshYearCalendarsRef.current(),
                  ])
                }
              }, 320)
            }
          }
        })

      await stampQueueRef.current
    },
    [
      activeStampProfileId,
      addToast,
      buildWriteInputFromProfile,
      config.persons,
      config.profiles,
      config.timeZone,
      getBackend,
      getSupportedFeatures,
      removeDayFromExistingEvent,
    ],
  )

  const saveSingleDayEvent = useCallback(
    async (input: SingleDayEditInput) => {
      const person = config.persons.find((p) => p.id === input.personId)
      if (!person) return
      const entityId = person.calendarEntityId
      const backend = getBackend()
      setSyncStatus('syncing')
      setSyncError(null)

      try {
        const makePayloadInput = (
          dateStr: string,
          endDateInclusive: string,
          seriesId?: string,
        ): WriteEventInput => {
          const ts = buildEventTimestamps({
            dateStr,
            endDateInclusive,
            isAllDay: input.isAllDay,
            startTime: input.startTime,
            endTime: input.endTime,
            timeZone: config.timeZone,
          })
          const payload = buildShiftDescriptionPayload({
            profileId: input.profileId,
            personId: person.id,
            shortCode: input.shortCode,
            commuteBeforeMin: input.commuteBeforeMin,
            commuteAfterMin: input.commuteAfterMin,
            isHomePresence: input.isHomePresence,
            isAllDay: input.isAllDay,
            breakMin: input.breakMin,
            notes: input.notes,
            seriesId,
          })
          return {
            summary:
              input.summary.trim() || buildShiftSummary(input.shortCode, t('label.defaultShift')),
            description: serializeShiftPayload(payload),
            isAllDay: input.isAllDay,
            dtstart: ts.dtstart,
            dtend: ts.dtend,
            startDate: ts.startDate,
            endDateInclusive: ts.endDateInclusive,
            endDateExclusive: ts.endDateExclusive,
          }
        }

        const existing = input.existingEvent
        if (!existing) {
          const writeInput = makePayloadInput(input.dateStr, input.dateStr)
          await backend.createEvent(entityId, writeInput)
        } else if (input.scope === 'series' && existing.seriesId) {
          // Update all events sharing this seriesId in loaded calendar
          const siblings = (eventsByCalendar[entityId] ?? []).filter(
            (ev) => ev.seriesId === existing.seriesId,
          )
          for (const sib of siblings) {
            const writeInput = makePayloadInput(sib.startDate, sib.endDate, sib.seriesId)
            await backend.updateEvent(
              entityId,
              toExistingRef(sib),
              writeInput,
              getSupportedFeatures(entityId),
            )
          }
        } else if (
          input.scope === 'series' ||
          !existing.isAllDay ||
          existing.startDate === existing.endDate
        ) {
          // Single-day event OR editing the full multi-day span
          const targetStart = input.scope === 'series' ? existing.startDate : input.dateStr
          const targetEnd = input.scope === 'series' ? existing.endDate : input.dateStr
          const nextSeriesId = input.scope === 'series' ? existing.seriesId : undefined
          const writeInput = makePayloadInput(targetStart, targetEnd, nextSeriesId)
          await backend.updateEvent(
            entityId,
            toExistingRef(existing),
            writeInput,
            getSupportedFeatures(entityId),
          )
        } else {
          // Single day extracted out of a multi-day all-day event
          await removeDayFromExistingEvent(backend, entityId, existing, input.dateStr)
          const writeInput = makePayloadInput(input.dateStr, input.dateStr)
          await backend.createEvent(entityId, writeInput)
        }

        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        addToast('success', t('toast.eventSaved'))
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.saveFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        throw err
      }
    },
    [
      addToast,
      config.persons,
      config.timeZone,
      eventsByCalendar,
      getBackend,
      getSupportedFeatures,
      refreshCalendars,
      refreshYearCalendars,
      removeDayFromExistingEvent,
    ],
  )

  const deleteEventWithScope = useCallback(
    async (event: CalendarShiftEvent, scope: 'single' | 'series', targetDateStr: string) => {
      const entityId = event.calendarEntityId
      const backend = getBackend()
      setSyncStatus('syncing')
      setSyncError(null)

      try {
        if (scope === 'series' && event.seriesId) {
          const siblings = (eventsByCalendar[entityId] ?? []).filter(
            (ev) => ev.seriesId === event.seriesId,
          )
          for (const sib of siblings) {
            await backend.deleteEvent(entityId, toExistingRef(sib))
          }
        } else if (scope === 'series' || !event.isAllDay || event.startDate === event.endDate) {
          await backend.deleteEvent(entityId, toExistingRef(event))
        } else {
          await removeDayFromExistingEvent(backend, entityId, event, targetDateStr)
        }

        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        addToast('success', t('toast.eventDeleted'))
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.deleteFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        throw err
      }
    },
    [
      addToast,
      eventsByCalendar,
      getBackend,
      refreshCalendars,
      refreshYearCalendars,
      removeDayFromExistingEvent,
    ],
  )

  const swapPersonShiftsOnDay = useCallback(
    async (dateStr: string, personAId: string, personBId: string) => {
      const personA = config.persons.find((p) => p.id === personAId)
      const personB = config.persons.find((p) => p.id === personBId)
      if (!personA || !personB || personA.id === personB.id) return

      const evA = (eventsByCalendar[personA.calendarEntityId] ?? []).find((ev) =>
        doesEventOwnDate(ev, dateStr),
      )
      const evB = (eventsByCalendar[personB.calendarEntityId] ?? []).find((ev) =>
        doesEventOwnDate(ev, dateStr),
      )
      if (!evA && !evB) {
        addToast('info', t('toast.noShiftsToSwap'))
        return
      }

      const backend = getBackend()
      setSyncStatus('syncing')

      try {
        const cloneForPerson = (
          ev: CalendarShiftEvent,
          targetPersonId: string,
        ): WriteEventInput => {
          const ts = buildEventTimestamps({
            dateStr,
            endDateInclusive: dateStr,
            isAllDay: ev.isAllDay,
            startTime: ev.startTime,
            endTime: ev.endTime,
            timeZone: config.timeZone,
          })
          const payload = buildShiftDescriptionPayload({
            profileId: ev.profileId,
            personId: targetPersonId,
            shortCode: ev.shortCode,
            commuteBeforeMin: ev.commuteBeforeMin,
            commuteAfterMin: ev.commuteAfterMin,
            isHomePresence: ev.isHomePresence,
            isAllDay: ev.isAllDay,
            breakMin: ev.breakMin,
            notes: ev.notes,
          })
          return {
            summary: ev.summary,
            description: serializeShiftPayload(payload),
            isAllDay: ev.isAllDay,
            dtstart: ts.dtstart,
            dtend: ts.dtend,
            startDate: ts.startDate,
            endDateInclusive: ts.endDateInclusive,
            endDateExclusive: ts.endDateExclusive,
          }
        }

        if (evA) {
          await removeDayFromExistingEvent(backend, personA.calendarEntityId, evA, dateStr)
        }
        if (evB) {
          await removeDayFromExistingEvent(backend, personB.calendarEntityId, evB, dateStr)
        }
        if (evB) {
          await backend.createEvent(personA.calendarEntityId, cloneForPerson(evB, personA.id))
        }
        if (evA) {
          await backend.createEvent(personB.calendarEntityId, cloneForPerson(evA, personB.id))
        }

        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        addToast('success', t('toast.swapped', { a: personA.name, b: personB.name }))
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.swapFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
      }
    },
    [
      addToast,
      config.persons,
      config.timeZone,
      eventsByCalendar,
      getBackend,
      refreshCalendars,
      refreshYearCalendars,
      removeDayFromExistingEvent,
    ],
  )

  const quickTodayHomeOrSick = useCallback(
    async (personId: string, profileId: string) => {
      const person = config.persons.find((p) => p.id === personId)
      const profile = config.profiles.find((p) => p.id === profileId)
      if (!person || !profile) return

      const today = todayYmd(config.timeZone)
      const entityId = person.calendarEntityId
      const existing = (eventsByCalendar[entityId] ?? []).filter(
        (ev) =>
          doesEventOwnDate(ev, today) &&
          (inferProfileCategory(profile) === 'work' ||
            inferProfileCategory(
              config.profiles.find((p) => p.id === ev.profileId) ?? { id: ev.profileId },
            ) !== 'work'),
      )

      const backend = getBackend()
      setSyncStatus('syncing')
      try {
        for (const ev of existing) {
          await removeDayFromExistingEvent(backend, entityId, ev, today)
        }
        const writeInput = buildWriteInputFromProfile(
          profile,
          person.id,
          today,
          today,
          t('label.quickChangeToday'),
        )
        await backend.createEvent(entityId, writeInput)
        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        addToast('success', t('toast.quickHomeSaved', { name: person.name, profile: profile.name }))
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.quickHomeFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
      }
    },
    [
      addToast,
      buildWriteInputFromProfile,
      config.persons,
      config.profiles,
      config.timeZone,
      eventsByCalendar,
      getBackend,
      refreshCalendars,
      refreshYearCalendars,
      removeDayFromExistingEvent,
    ],
  )

  const executeBatchPlan = useCallback(
    async (
      person: HouseholdPerson,
      plan: PlannedBatchPlan,
      onProgress?: (done: number, total: number) => void,
    ) => {
      const entityId = person.calendarEntityId
      const backend = getBackend()
      const total = plan.deletes.length + plan.splitCreates.length + plan.creates.length
      let done = 0
      setSyncStatus('syncing')
      setSyncError(null)

      try {
        for (const ev of plan.deletes) {
          await backend.deleteEvent(entityId, toExistingRef(ev))
          done++
          onProgress?.(done, total)
        }
        for (const item of plan.splitCreates) {
          await backend.createEvent(entityId, item)
          done++
          onProgress?.(done, total)
        }
        for (const item of plan.creates) {
          await backend.createEvent(entityId, item)
          done++
          onProgress?.(done, total)
        }
        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        const skippedNote =
          plan.skippedDays.length > 0
            ? t('toast.seriesSkippedNote', { count: plan.skippedDays.length })
            : ''
        addToast(
          'success',
          t('toast.seriesSaved', {
            count: plan.creates.length,
            name: person.name,
            skippedNote,
          }),
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.seriesImportFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        await Promise.all([refreshCalendars(), refreshYearCalendars()])
        throw err
      }
    },
    [addToast, getBackend, refreshCalendars, refreshYearCalendars],
  )

  const canCreateCalendars = useMemo(() => {
    const backend = getBackend()
    return typeof backend.createCalendar === 'function'
  }, [getBackend])

  const createCalendar = useCallback(
    async (name: string, color?: string): Promise<ManagedCalendarInfo | null> => {
      const cleanName = name.trim()
      if (!cleanName) {
        addToast('error', t('err.calendarNameRequired'))
        return null
      }
      const backend = getBackend()
      if (!backend.createCalendar) {
        addToast('error', t('err.calendarCreateUnsupported'))
        return null
      }
      setSyncStatus('syncing')
      setSyncError(null)
      try {
        const created = await backend.createCalendar(cleanName, color)
        setManagedCalendars((prev) => [
          ...prev.filter((c) => c.entityId !== created.entityId),
          created,
        ])
        setDiscoveredCalendars((prev) => {
          if (prev.some((c) => c.entityId === created.entityId)) return prev
          return [
            ...prev,
            {
              entityId: created.entityId,
              domain: 'calendar',
              friendlyName: created.name,
              state: 'off',
              supportedFeatures: created.supportedFeatures ?? 7,
            },
          ]
        })
        setEventsByCalendar((prev) =>
          prev[created.entityId] ? prev : { ...prev, [created.entityId]: [] },
        )
        setSyncStatus('synced')
        addToast(
          'success',
          t('toast.calendarCreated', { name: created.name, entityId: created.entityId }),
        )
        void testConnectionAndDiscover().catch(() => undefined)
        return created
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.calendarCreateFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        return null
      }
    },
    [addToast, getBackend, testConnectionAndDiscover],
  )

  const deleteManagedCalendar = useCallback(
    async (entityId: string): Promise<boolean> => {
      const clean = entityId.trim()
      if (!clean) return false
      const backend = getBackend()
      if (!backend.deleteCalendar) {
        addToast('error', t('err.calendarDeleteUnsupported'))
        return false
      }
      setSyncStatus('syncing')
      setSyncError(null)
      try {
        await backend.deleteCalendar(clean)
        setManagedCalendars((prev) => prev.filter((c) => c.entityId !== clean && c.id !== clean))
        setDiscoveredCalendars((prev) => prev.filter((c) => c.entityId !== clean))
        setEventsByCalendar((prev) => {
          const next = { ...prev }
          delete next[clean]
          return next
        })
        setConfig((prev) => ({
          ...prev,
          persons: prev.persons.map((p) =>
            p.calendarEntityId === clean ? { ...p, calendarEntityId: '' } : p,
          ),
          overlays: prev.overlays.filter((o) => o.entityId !== clean),
        }))
        setSyncStatus('synced')
        addToast('info', t('toast.calendarDeleted', { entityId: clean }))
        void testConnectionAndDiscover().catch(() => undefined)
        return true
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('err.calendarDeleteFailed')
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        return false
      }
    },
    [addToast, getBackend, testConnectionAndDiscover],
  )

  // Config CRUD
  const upsertProfile = useCallback((profile: ShiftProfile) => {
    setConfig((prev) => {
      const exists = prev.profiles.some((p) => p.id === profile.id)
      const profiles = exists
        ? prev.profiles.map((p) => (p.id === profile.id ? profile : p))
        : [...prev.profiles, profile]
      return { ...prev, profiles }
    })
  }, [])

  const deleteProfile = useCallback((profileId: string) => {
    setConfig((prev) => ({
      ...prev,
      profiles: prev.profiles.filter((p) => p.id !== profileId),
    }))
    setActiveStampProfileId((curr) => (curr === profileId ? null : curr))
  }, [])

  const upsertPerson = useCallback((person: HouseholdPerson) => {
    setConfig((prev) => {
      const exists = prev.persons.some((p) => p.id === person.id)
      const persons = exists
        ? prev.persons.map((p) => (p.id === person.id ? person : p))
        : [...prev.persons, person]
      return { ...prev, persons }
    })
  }, [])

  const deletePerson = useCallback((personId: string) => {
    setConfig((prev) => ({
      ...prev,
      persons: prev.persons.filter((p) => p.id !== personId),
    }))
  }, [])

  const upsertOverlay = useCallback((overlay: OverlayCalendarConfig) => {
    setConfig((prev) => {
      const exists = prev.overlays.some((o) => o.entityId === overlay.entityId)
      const overlays = exists
        ? prev.overlays.map((o) => (o.entityId === overlay.entityId ? overlay : o))
        : [...prev.overlays, overlay]
      return { ...prev, overlays }
    })
  }, [])

  const deleteOverlay = useCallback((entityId: string) => {
    setConfig((prev) => ({
      ...prev,
      overlays: prev.overlays.filter((o) => o.entityId !== entityId),
    }))
  }, [])

  const upsertRotationPattern = useCallback((pattern: RotationPattern) => {
    setConfig((prev) => {
      const exists = prev.rotationPatterns.some((r) => r.id === pattern.id)
      const rotationPatterns = exists
        ? prev.rotationPatterns.map((r) => (r.id === pattern.id ? pattern : r))
        : [...prev.rotationPatterns, pattern]
      return { ...prev, rotationPatterns }
    })
  }, [])

  const deleteRotationPattern = useCallback((patternId: string) => {
    setConfig((prev) => ({
      ...prev,
      rotationPatterns: prev.rotationPatterns.filter((r) => r.id !== patternId),
    }))
  }, [])

  const updateAppSettings = useCallback(
    (patch: Partial<Pick<AppConfig, 'timeZone' | 'rules' | 'holidayRegion'>>) => {
      setConfig((prev) => ({ ...prev, ...patch }))
    },
    [],
  )

  const toggleDemoPersonState = useCallback(
    (entityId: string, nextState?: 'home' | 'not_home') => {
      const current = realPersonStates[entityId] === 'home' ? 'home' : 'not_home'
      const resolved = nextState ?? (current === 'home' ? 'not_home' : 'home')
      if (connection.mode === 'demo') {
        demoBackendRef.current.setDemoPersonState(entityId, resolved)
      }
      setRealPersonStates((prev) => ({ ...prev, [entityId]: resolved }))
    },
    [connection.mode, realPersonStates],
  )

  const agenda = useMemo(
    () =>
      projectPlan(
        config,
        eventsByCalendar,
        activeWindowRange.startIso.slice(0, 10),
        activeWindowRange.endIso.slice(0, 10),
      ),
    [config, eventsByCalendar, activeWindowRange],
  )
  const annualAgenda = useMemo(
    () =>
      projectPlan(
        config,
        yearEventsByCalendar,
        addDays(statsYear + '-01-01', -6),
        addDays(statsYear + '-12-31', 6),
      ),
    [config, yearEventsByCalendar, statsYear],
  )

  const stage2Snapshot = useMemo(
    () =>
      computeStage2Snapshot({
        nowMs: nowTickMs,
        persons: config.persons,
        eventsByCalendar: agenda.active,
        realPersonStates,
        heating: config.heating ?? DEFAULT_HEATING_CONFIG,
        timeZone: config.timeZone,
        haLiveSensors,
        lang: language,
      }),
    [
      config.heating,
      config.persons,
      config.timeZone,
      agenda.active,
      haLiveSensors,
      language,
      nowTickMs,
      realPersonStates,
    ],
  )

  const value: AppContextValue = {
    config,
    connection,
    isHAPanel,
    isSameOriginPwa,
    isHostedPwa,
    isOAuthPwa,
    isAndroidApp,
    oauthStatus,
    oauthError,
    oauthTargetUrl,
    setOauthTargetUrl,
    startOAuthLogin,
    logoutOAuth,
    haPanelNarrow,
    theme,
    languagePreference,
    haPanelLanguage,
    haExternalUrl,
    language,
    t,
    managedCalendars,
    canCreateCalendars,
    createCalendar,
    deleteManagedCalendar,
    resolvedDark,
    activeTab,
    viewMode,
    scopeMode,
    selectedPersonId,
    currentDate,
    statsYear,
    paintMode,
    activeStampProfileId,
    eventsByCalendar: agenda.active,
    storedEvents: eventsByCalendar,
    displayEvents: agenda.display,
    overlayFailures,
    overlayEvents,
    yearEventsByCalendar: annualAgenda.active,
    yearOverlayEvents,
    yearStatsLoading,
    syncStatus,
    syncError,
    lastSyncedAt,
    discoveredCalendars,
    discoveredPersons,
    realPersonStates,
    haLiveSensors,
    stage2Snapshot,
    toasts,
    lastStampedKey,
    setActiveTab,
    setViewMode,
    setScopeMode,
    setSelectedPersonId,
    setCurrentDate,
    setStatsYear,
    navigatePeriod,
    goToday,
    setPaintMode,
    setActiveStampProfileId,
    setTheme,
    setLanguagePreference,
    toggleHASidebar,
    forceRefreshHASensors,
    dismissToast,
    addToast,
    refreshCalendars,
    refreshYearCalendars,
    syncNow,
    testConnectionAndDiscover,
    connectToHomeAssistant,
    updateConnection,
    resetDemoData,
    stampDay,
    saveSingleDayEvent,
    deleteEventWithScope,
    swapPersonShiftsOnDay,
    quickTodayHomeOrSick,
    executeBatchPlan,
    upsertProfile,
    deleteProfile,
    upsertPerson,
    deletePerson,
    upsertOverlay,
    deleteOverlay,
    upsertRotationPattern,
    deleteRotationPattern,
    updateAppSettings,
    toggleDemoPersonState,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider')
  }
  return ctx
}