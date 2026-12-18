import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createDefaultAppConfig, DEFAULT_HEATING_CONFIG } from '../data/defaults'
import type { CalendarBackend, ExistingEventRef, WriteEventInput } from '../services/backendTypes'
import { DemoBackend } from '../services/demoBackend'
import { HAClient } from '../services/haClient'
import { HAPanelBackend } from '../services/haPanelBackend'
import { getHAPanelBridge } from '../services/haPanelBridge'
import {
  downloadConfigBackup,
  loadCachedEvents,
  loadCachedOverlays,
  loadStoredAppConfig,
  loadStoredConnection,
  loadStoredTheme,
  normalizeAppConfig,
  saveCachedEvents,
  saveCachedOverlays,
  saveStoredAppConfig,
  saveStoredConnection,
  saveStoredTheme,
} from '../services/storage'
import type {
  AppConfig,
  CalendarShiftEvent,
  HAConnectionConfig,
  HAConnectionTestResult,
  HADiscoveredEntity,
  HeatingAutomationConfig,
  HouseholdPerson,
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
  rawHAEventToOverlayEvent,
  rawHAEventToShiftEvent,
  serializeShiftPayload,
  splitMultiDayAllDayEvent,
} from '../utils/eventCodec'
import { computeStage2Snapshot } from '../utils/presenceEngine'
import { doesEventOwnDate, type PlannedBatchPlan } from '../utils/rotation'
import {
  addDays,
  buildEventTimestamps,
  formatYmd,
  parseYmd,
  todayYmd,
} from '../utils/timezone'

export type AppTab = 'planner' | 'profiles' | 'household' | 'presence' | 'settings'
export type PlannerViewMode = 'month' | 'week'
export type PlannerScopeMode = 'household' | 'single'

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
  isHomePresence: boolean
  notes: string
  existingEvent?: CalendarShiftEvent
  scope: 'single' | 'series'
}

interface AppContextValue {
  config: AppConfig
  connection: HAConnectionConfig
  isHAPanel: boolean
  haPanelNarrow: boolean
  theme: ThemePreference
  resolvedDark: boolean
  activeTab: AppTab
  viewMode: PlannerViewMode
  scopeMode: PlannerScopeMode
  selectedPersonId: string
  currentDate: string
  paintMode: boolean
  activeStampProfileId: string | 'eraser' | null
  eventsByCalendar: Record<string, CalendarShiftEvent[]>
  overlayEvents: OverlayEvent[]
  syncStatus: SyncStatus
  syncError: string | null
  lastSyncedAt: string | null
  discoveredCalendars: HADiscoveredEntity[]
  discoveredPersons: HADiscoveredEntity[]
  discoveredClimates: HADiscoveredEntity[]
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
  navigatePeriod: (delta: number) => void
  goToday: () => void
  setPaintMode: (enabled: boolean) => void
  setActiveStampProfileId: (id: string | 'eraser' | null) => void
  setTheme: (theme: ThemePreference) => void
  toggleHASidebar: () => void
  forceRefreshHASensors: () => Promise<void>
  dismissToast: (id: string) => void
  addToast: (kind: ToastItem['kind'], message: string) => void

  refreshCalendars: () => Promise<void>
  testConnectionAndDiscover: (overrideConn?: HAConnectionConfig) => Promise<HAConnectionTestResult>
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
  swapPersonShiftsOnDay: (
    dateStr: string,
    personAId: string,
    personBId: string,
  ) => Promise<void>
  quickTodayHomeOrSick: (personId: string, profileId: string) => Promise<void>
  executeBatchPlan: (
    person: HouseholdPerson,
    plan: PlannedBatchPlan,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<void>

  // Config CRUD & Sync
  upsertProfile: (profile: ShiftProfile) => void
  deleteProfile: (profileId: string) => void
  upsertPerson: (person: HouseholdPerson) => void
  deletePerson: (personId: string) => void
  upsertOverlay: (overlay: OverlayCalendarConfig) => void
  deleteOverlay: (entityId: string) => void
  upsertRotationPattern: (pattern: RotationPattern) => void
  deleteRotationPattern: (patternId: string) => void
  updateAppSettings: (patch: Partial<Pick<AppConfig, 'timeZone' | 'configSyncEntityId'>>) => void
  updateHeatingConfig: (patch: Partial<HeatingAutomationConfig>) => void
  toggleDemoPersonState: (entityId: string, nextState?: 'home' | 'not_home') => void
  exportBackupJson: () => void
  importBackupConfig: (imported: AppConfig) => void
  pushConfigToHA: () => Promise<void>
  pullConfigFromHA: () => Promise<void>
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

export function AppProvider({ children }: { children: React.ReactNode }) {
  const panelBridge = useMemo(() => getHAPanelBridge(), [])
  const isHAPanel = Boolean(panelBridge)

  const [config, setConfig] = useState<AppConfig>(() => loadStoredAppConfig())
  const [connection, setConnection] = useState<HAConnectionConfig>(() => {
    if (panelBridge) {
      return {
        mode: 'ha_panel',
        baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
        accessToken: '',
      }
    }
    return loadStoredConnection()
  })
  const [theme, setThemeState] = useState<ThemePreference>(() => loadStoredTheme())
  const [haPanelDarkMode, setHaPanelDarkMode] = useState<boolean>(
    () => panelBridge?.getDarkMode() ?? false,
  )
  const [haPanelNarrow, setHaPanelNarrow] = useState<boolean>(
    () => panelBridge?.isNarrow() ?? false,
  )
  const [panelReady, setPanelReady] = useState<boolean>(() => !panelBridge)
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
  const [paintMode, setPaintMode] = useState<boolean>(false)
  const [activeStampProfileId, setActiveStampProfileId] = useState<string | 'eraser' | null>(
    () => loadStoredAppConfig().profiles[0]?.id ?? 'early',
  )

  const [eventsByCalendar, setEventsByCalendar] = useState<Record<string, CalendarShiftEvent[]>>(
    () => loadCachedEvents(),
  )
  const [overlayEvents, setOverlayEvents] = useState<OverlayEvent[]>(() => loadCachedOverlays())
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [discoveredCalendars, setDiscoveredCalendars] = useState<HADiscoveredEntity[]>([])
  const [discoveredPersons, setDiscoveredPersons] = useState<HADiscoveredEntity[]>([])
  const [discoveredClimates, setDiscoveredClimates] = useState<HADiscoveredEntity[]>([])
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

  const demoBackendRef = useRef<DemoBackend>(new DemoBackend())
  const haClientRef = useRef<HAClient | null>(null)
  const haPanelBackendRef = useRef<HAPanelBackend | null>(
    panelBridge ? new HAPanelBackend(panelBridge) : null,
  )
  const panelHydratedRef = useRef(false)
  const lastSavedPanelJsonRef = useRef('')

  useEffect(() => {
    if (!panelBridge) return
    return panelBridge.subscribe((snap) => {
      setHaPanelDarkMode(snap.darkMode)
      setHaPanelNarrow(snap.narrow)
    })
  }, [panelBridge])

  // System dark mode listener
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolvedDark =
    theme === 'dark' ||
    (theme === 'system' && (isHAPanel ? haPanelDarkMode : systemDark))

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
    if (connection.mode === 'ha_panel') return
    saveStoredConnection(connection)
  }, [connection])

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next)
    saveStoredTheme(next)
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

  const getBackend = useCallback(
    (override?: HAConnectionConfig): CalendarBackend => {
      const target = override ?? connection
      if (target.mode === 'ha_panel' && haPanelBackendRef.current) {
        return haPanelBackendRef.current
      }
      if (target.mode === 'demo') {
        return demoBackendRef.current
      }
      haClientRef.current?.close()
      const client = new HAClient({
        baseUrl: target.baseUrl,
        accessToken: target.accessToken,
      })
      haClientRef.current = client
      return client
    },
    [connection],
  )

  useEffect(() => {
    return () => {
      haClientRef.current?.close()
    }
  }, [])

  const activeWindowRange = useMemo(() => {
    const { year, month } = parseYmd(currentDate)
    const firstOfMonth = formatYmd(year, month, 1)
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const lastOfMonth = formatYmd(year, month, daysInMonth)
    return {
      startIso: `${addDays(firstOfMonth, -10)}T00:00:00Z`,
      endIso: `${addDays(lastOfMonth, 10)}T23:59:59Z`,
    }
  }, [currentDate])

  const refreshCalendars = useCallback(async () => {
    if (!panelReady) return
    if (connection.mode === 'ha' && (!connection.baseUrl.trim() || !connection.accessToken.trim())) {
      setSyncStatus('offline')
      setSyncError('Home Assistant URL oder Access Token fehlt in den Einstellungen.')
      return
    }

    setSyncStatus('syncing')
    setSyncError(null)
    const backend = getBackend()

    try {
      const nextEventsByCalendar: Record<string, CalendarShiftEvent[]> = {}

      await Promise.all(
        config.persons.map(async (person) => {
          if (!person.calendarEntityId) return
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
        }),
      )

      const nextOverlays: OverlayEvent[] = []
      await Promise.all(
        config.overlays
          .filter((o) => o.enabled && o.entityId)
          .map(async (overlay) => {
            try {
              const rawEvents = await backend.fetchEvents(
                overlay.entityId,
                activeWindowRange.startIso,
                activeWindowRange.endIso,
              )
              for (const raw of rawEvents) {
                const ev = rawHAEventToOverlayEvent(raw, overlay, config.timeZone)
                if (ev) nextOverlays.push(ev)
              }
            } catch {
              // Individual optional overlay calendar errors should not block main planner
            }
          }),
      )

      setEventsByCalendar(nextEventsByCalendar)
      saveCachedEvents(nextEventsByCalendar)
      setOverlayEvents(nextOverlays)
      saveCachedOverlays(nextOverlays)

      try {
        const personEntityIds = config.persons
          .map((p) => p.personEntityId)
          .filter((id): id is string => Boolean(id))
        const liveStage2 = await backend.fetchLiveStage2States(personEntityIds)
        setRealPersonStates(liveStage2.personStates)
        if (liveStage2.climates.length > 0) {
          setDiscoveredClimates(liveStage2.climates)
        }
        setHaLiveSensors(liveStage2.haSensors)
      } catch {
        // Optional Stage-2 sensor lookup failure must not block planner sync
      }

      setSyncStatus('synced')
      setLastSyncedAt(new Date().toISOString())
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kalender konnten nicht geladen werden'
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
      setSyncError(msg)
    }
  }, [
    activeWindowRange.endIso,
    activeWindowRange.startIso,
    config.overlays,
    config.persons,
    config.profiles,
    config.timeZone,
    connection.accessToken,
    connection.baseUrl,
    connection.mode,
    getBackend,
    panelReady,
  ])

  useEffect(() => {
    void refreshCalendars()
  }, [refreshCalendars])

  // Discover entities on initial mount in Demo mode or when HA credentials are configured
  const testConnectionAndDiscover = useCallback(
    async (overrideConn?: HAConnectionConfig): Promise<HAConnectionTestResult> => {
      const backend = getBackend(overrideConn)
      const res = await backend.testConnection()
      if (res.ok) {
        setDiscoveredCalendars(res.calendars)
        setDiscoveredPersons(res.persons)
        setDiscoveredClimates(res.climates)
      }
      return res
    },
    [getBackend],
  )

  useEffect(() => {
    if (connection.mode === 'demo') {
      void testConnectionAndDiscover()
    }
  }, [connection.mode, testConnectionAndDiscover])

  // Hydrate central config and discover HA entities when embedded as an HA sidebar panel
  useEffect(() => {
    if (!panelBridge || !haPanelBackendRef.current) return
    let cancelled = false
    void (async () => {
      try {
        await panelBridge.waitForHass()
        const remote = await haPanelBackendRef.current!.loadRemoteConfig('')
        if (cancelled) return
        if (remote) {
          const normalized = normalizeAppConfig(remote)
          lastSavedPanelJsonRef.current = JSON.stringify(normalized)
          setConfig(normalized)
        } else {
          lastSavedPanelJsonRef.current = JSON.stringify(config)
        }
        await testConnectionAndDiscover({
          mode: 'ha_panel',
          baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
          accessToken: '',
        })
      } catch (err) {
        if (!cancelled) {
          addToast(
            'error',
            err instanceof Error ? err.message : 'HA Panel-Initialisierung fehlgeschlagen.',
          )
        }
      } finally {
        if (!cancelled) {
          panelHydratedRef.current = true
          setPanelReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelBridge])

  // Auto-save configuration changes to Home Assistant .storage in Panel mode
  useEffect(() => {
    if (!isHAPanel || !panelReady || !panelHydratedRef.current || !haPanelBackendRef.current) {
      return
    }
    const serialized = JSON.stringify(config)
    if (serialized === lastSavedPanelJsonRef.current) return

    const timer = window.setTimeout(() => {
      void haPanelBackendRef.current
        ?.saveRemoteConfig('', config)
        .then(() => {
          lastSavedPanelJsonRef.current = serialized
        })
        .catch((err) => {
          addToast(
            'error',
            err instanceof Error
              ? `Konfiguration konnte nicht in HA gespeichert werden: ${err.message}`
              : 'Speichern in HA fehlgeschlagen.',
          )
        })
    }, 600)

    return () => window.clearTimeout(timer)
  }, [addToast, config, isHAPanel, panelReady])

  const toggleHASidebar = useCallback(() => {
    panelBridge?.toggleSidebar()
  }, [panelBridge])

  const forceRefreshHASensors = useCallback(async () => {
    if (panelBridge) {
      try {
        await panelBridge.callWS({ type: 'schichtplan/refresh' })
      } catch {
        // Ignore if WS refresh command is unavailable
      }
    }
    await refreshCalendars()
    addToast('success', 'Home-Assistant-Sensoren aktualisiert.')
  }, [addToast, panelBridge, refreshCalendars])

  useEffect(() => {
    if (config.persons.length > 0 && !config.persons.some((p) => p.id === selectedPersonId)) {
      setSelectedPersonId(config.persons[0].id)
    }
  }, [config.persons, selectedPersonId])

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

  const updateConnection = useCallback((next: HAConnectionConfig) => {
    setConnection(next)
  }, [])

  const resetDemoData = useCallback(async () => {
    demoBackendRef.current.resetDemoData()
    const def = createDefaultAppConfig()
    setConfig(def)
    await refreshCalendars()
    addToast('info', 'Demo-Kalender und Standardprofile wurden zurückgesetzt.')
  }, [addToast, refreshCalendars])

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
      const existingList = (eventsByCalendar[entityId] ?? []).filter((ev) =>
        doesEventOwnDate(ev, dateStr),
      )

      setSyncStatus('syncing')
      setSyncError(null)
      setLastStampedKey(`${personId}::${dateStr}`)
      setTimeout(() => setLastStampedKey(null), 250)

      const backend = getBackend()

      try {
        if (activeStampProfileId === 'eraser') {
          if (existingList.length === 0) {
            setSyncStatus('synced')
            return
          }
          for (const ev of existingList) {
            await removeDayFromExistingEvent(backend, entityId, ev, dateStr)
          }
          await refreshCalendars()
          return
        }

        const profile = config.profiles.find((p) => p.id === activeStampProfileId)
        if (!profile) return

        const writeInput = buildWriteInputFromProfile(profile, person.id, dateStr, dateStr)

        if (existingList.length === 1 && (!existingList[0].isAllDay || existingList[0].startDate === existingList[0].endDate)) {
          await backend.updateEvent(
            entityId,
            toExistingRef(existingList[0]),
            writeInput,
            getSupportedFeatures(entityId),
          )
        } else {
          for (const ev of existingList) {
            await removeDayFromExistingEvent(backend, entityId, ev, dateStr)
          }
          await backend.createEvent(entityId, writeInput)
        }

        await refreshCalendars()
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler beim Speichern'
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        await refreshCalendars()
      }
    },
    [
      activeStampProfileId,
      addToast,
      buildWriteInputFromProfile,
      config.persons,
      config.profiles,
      eventsByCalendar,
      getBackend,
      getSupportedFeatures,
      refreshCalendars,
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
        const makePayloadInput = (dateStr: string, endDateInclusive: string, seriesId?: string): WriteEventInput => {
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
            notes: input.notes,
            seriesId,
          })
          return {
            summary: input.summary.trim() || buildShiftSummary(input.shortCode, 'Schicht'),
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
        } else if (
          input.scope === 'series' &&
          existing.seriesId
        ) {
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

        await refreshCalendars()
        addToast('success', 'Eintrag in Home Assistant gespeichert.')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler beim Speichern'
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
      removeDayFromExistingEvent,
    ],
  )

  const deleteEventWithScope = useCallback(
    async (
      event: CalendarShiftEvent,
      scope: 'single' | 'series',
      targetDateStr: string,
    ) => {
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

        await refreshCalendars()
        addToast('success', 'Eintrag gelöscht.')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler beim Löschen'
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        throw err
      }
    },
    [addToast, eventsByCalendar, getBackend, refreshCalendars, removeDayFromExistingEvent],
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
        addToast('info', 'Keine Schichten zum Tauschen an diesem Tag vorhanden.')
        return
      }

      const backend = getBackend()
      setSyncStatus('syncing')

      try {
        const cloneForPerson = (ev: CalendarShiftEvent, targetPersonId: string): WriteEventInput => {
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

        await refreshCalendars()
        addToast('success', `Schicht zwischen ${personA.name} und ${personB.name} getauscht.`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler beim Schicht-Tausch'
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
      const existing = (eventsByCalendar[entityId] ?? []).filter((ev) =>
        doesEventOwnDate(ev, today),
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
          'Kurzfristige Änderung (Heute)',
        )
        await backend.createEvent(entityId, writeInput)
        await refreshCalendars()
        addToast('success', `${person.name}: Heute als "${profile.name}" eingetragen.`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler bei Schnelländerung'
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
        await refreshCalendars()
        const skippedNote =
          plan.skippedDays.length > 0
            ? ` (${plan.skippedDays.length} bestehende Tage geschützt)`
            : ''
        addToast(
          'success',
          `${plan.creates.length} Einträge für ${person.name} gespeichert${skippedNote}.`,
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fehler beim Serien-Import'
        setSyncStatus('error')
        setSyncError(msg)
        addToast('error', msg)
        await refreshCalendars()
        throw err
      }
    },
    [addToast, getBackend, refreshCalendars],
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
    (patch: Partial<Pick<AppConfig, 'timeZone' | 'configSyncEntityId'>>) => {
      setConfig((prev) => ({ ...prev, ...patch }))
    },
    [],
  )

  const updateHeatingConfig = useCallback((patch: Partial<HeatingAutomationConfig>) => {
    setConfig((prev) => ({
      ...prev,
      heating: {
        ...(prev.heating ?? DEFAULT_HEATING_CONFIG),
        ...patch,
      },
    }))
  }, [])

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

  const stage2Snapshot = useMemo(
    () =>
      computeStage2Snapshot({
        nowMs: nowTickMs,
        persons: config.persons,
        eventsByCalendar,
        realPersonStates,
        heating: config.heating ?? DEFAULT_HEATING_CONFIG,
        timeZone: config.timeZone,
        haLiveSensors,
      }),
    [
      config.heating,
      config.persons,
      config.timeZone,
      eventsByCalendar,
      haLiveSensors,
      nowTickMs,
      realPersonStates,
    ],
  )

  const exportBackupJson = useCallback(() => {
    downloadConfigBackup(config)
    addToast('success', 'JSON-Backup heruntergeladen (ohne Access Token).')
  }, [addToast, config])

  const importBackupConfig = useCallback(
    (imported: AppConfig) => {
      setConfig(imported)
      addToast('success', 'Konfiguration aus JSON-Backup übernommen.')
    },
    [addToast],
  )

  const pushConfigToHA = useCallback(async () => {
    const targetEntity = config.configSyncEntityId || config.persons[0]?.calendarEntityId
    if (!targetEntity) {
      addToast('error', 'Kein Zielkalender für Config-Sync ausgewählt.')
      return
    }
    const backend = getBackend()
    setSyncStatus('syncing')
    try {
      const syncedAt = new Date().toISOString()
      const nextCfg: AppConfig = {
        ...config,
        configSyncEntityId: targetEntity,
        lastConfigSyncedAt: syncedAt,
      }
      await backend.saveRemoteConfig(targetEntity, nextCfg)
      setConfig(nextCfg)
      setSyncStatus('synced')
      addToast('success', `Konfiguration in ${targetEntity} gespeichert.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Config-Sync fehlgeschlagen'
      setSyncStatus('error')
      addToast('error', msg)
    }
  }, [addToast, config, getBackend])

  const pullConfigFromHA = useCallback(async () => {
    const targetEntity = config.configSyncEntityId || config.persons[0]?.calendarEntityId
    if (!targetEntity) {
      addToast('error', 'Kein Zielkalender für Config-Sync ausgewählt.')
      return
    }
    const backend = getBackend()
    setSyncStatus('syncing')
    try {
      const remote = await backend.loadRemoteConfig(targetEntity)
      if (!remote) {
        setSyncStatus('synced')
        addToast('info', `Keine gespeicherte Konfiguration in ${targetEntity} gefunden.`)
        return
      }
      setConfig(remote)
      setSyncStatus('synced')
      addToast('success', `Konfiguration aus ${targetEntity} geladen.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Laden aus HA fehlgeschlagen'
      setSyncStatus('error')
      addToast('error', msg)
    }
  }, [addToast, config.configSyncEntityId, config.persons, getBackend])

  const value: AppContextValue = {
    config,
    connection,
    isHAPanel,
    haPanelNarrow,
    theme,
    resolvedDark,
    activeTab,
    viewMode,
    scopeMode,
    selectedPersonId,
    currentDate,
    paintMode,
    activeStampProfileId,
    eventsByCalendar,
    overlayEvents,
    syncStatus,
    syncError,
    lastSyncedAt,
    discoveredCalendars,
    discoveredPersons,
    discoveredClimates,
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
    navigatePeriod,
    goToday,
    setPaintMode,
    setActiveStampProfileId,
    setTheme,
    toggleHASidebar,
    forceRefreshHASensors,
    dismissToast,
    addToast,
    refreshCalendars,
    testConnectionAndDiscover,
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
    updateHeatingConfig,
    toggleDemoPersonState,
    exportBackupJson,
    importBackupConfig,
    pushConfigToHA,
    pullConfigFromHA,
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
