export type ShiftProfileCategory =
  | 'work'
  | 'vacation'
  | 'sick'
  | 'off'
  | 'comp_time'
  | 'special_leave'

export type WorkTargetMode = 'weekly' | 'monthly_fixed'
export type VacationUnit = 'days' | 'hours'
export type AbsenceCreditMode = 'daily_target' | 'none'
export type NightShiftBoundaryMode = 'start_day' | 'end_day' | 'split_midnight'
export type OvertimeHandlingMode = 'time_account' | 'payout' | 'unpaid'

export interface PersonYearAdjustment {
  overtimeCarryOverHours?: number
  vacationUsedOffset?: number
  sickDaysOffset?: number
}

export interface PersonWorkConfig {
  targetMode: WorkTargetMode
  targetHoursPerWeek: number
  targetDaysPerWeek: number
  targetHoursPerMonth?: number
  targetDaysPerMonth?: number
  workdaysOfWeek: number[] // ISO 1=Mo .. 7=So
  excludeOverlayHolidaysFromTarget: boolean
  vacationUnit: VacationUnit
  annualVacationBaseDays: number
  autoScaleVacationByWorkdays: boolean
  annualVacationHoursOverride?: number
  vacationCarryOverByYear?: Record<string, number>
  carryOverExpiryDate?: string // e.g. "03-31"
  absenceCreditMode: AbsenceCreditMode
  nightShiftBoundaryMode: NightShiftBoundaryMode
  hourlyWage?: number // Optional hourly wage in EUR/h (> 0 enables wage display)
  overtimeHandling?: OvertimeHandlingMode // Default: 'time_account'
  yearAdjustments?: Record<string, PersonYearAdjustment>
}

export interface ShiftProfile {
  id: string
  name: string
  shortCode: string // 1-3 characters
  color: string // Hex color code
  isAllDay: boolean
  startTime?: string // HH:mm (omitted when isAllDay)
  endTime?: string // HH:mm (omitted when isAllDay)
  isNightShift: boolean // Auto-detected if endTime <= startTime
  commuteBeforeMin: number
  commuteAfterMin: number
  isHomePresence: boolean
  category?: ShiftProfileCategory
  breakMin?: number
  vacationWeight?: number // 1 = full day, 0.5 = half day
  countedHoursOverride?: number
}

export interface HouseholdPerson {
  id: string
  name: string
  initials: string
  color: string
  calendarEntityId: string
  personEntityId?: string
  defaultCommuteBeforeMin?: number
  defaultCommuteAfterMin?: number
  workConfig?: PersonWorkConfig
}

export interface OverlayCalendarConfig {
  entityId: string
  name: string
  color: string
  enabled: boolean
  isHolidayCalendar?: boolean
}

export interface RotationPattern {
  id: string
  name: string
  /** Profile ID per step, or null for empty/unassigned day */
  sequence: (string | null)[]
}

/**
 * Exact Section 2.5 JSON schema written into Home Assistant local_calendar
 * event `description` for Stage 2 automation & presence inference.
 */
export interface ShiftEventDescriptionPayload {
  schema: 1
  profileId: string
  personId: string
  shortCode: string
  commuteBeforeMin: number
  commuteAfterMin: number
  isHomePresence: boolean
  plannedAwayStartOffsetMin: number
  plannedAwayEndOffsetMin: number
  notes: string
  seriesId?: string
  breakMin?: number
}

export interface CalendarShiftEvent {
  ruleId?: string
  color?: string
  suppressedBy?: string
  entryType?: ShiftEntryType
  /** Composite client ID (uid or entityId+start+summary) */
  id: string
  uid?: string
  recurrenceId?: string
  calendarEntityId: string
  personId: string
  summary: string
  /** Inclusive start date YYYY-MM-DD in app timezone */
  startDate: string
  /** Inclusive end date YYYY-MM-DD in app timezone */
  endDate: string
  isAllDay: boolean
  startTime?: string // HH:mm in app timezone
  endTime?: string // HH:mm in app timezone
  isNightShift: boolean
  /** Exact wire ISO strings or YYYY-MM-DD */
  rawStart: string
  rawEnd: string
  startTimestampMs?: number
  endTimestampMs?: number
  profileId: string
  shortCode: string
  commuteBeforeMin: number
  commuteAfterMin: number
  isHomePresence: boolean
  notes: string
  seriesId?: string
  breakMin?: number
  hasStructuredPayload: boolean
  rawDescription: string
}

export interface OverlayEvent {
  location?: string
  startTime?: string
  endTime?: string
  startTimestampMs?: number
  endTimestampMs?: number
  id: string
  calendarEntityId: string
  calendarName: string
  color: string
  summary: string
  startDate: string // inclusive YYYY-MM-DD
  endDate: string // inclusive YYYY-MM-DD
  isAllDay: boolean
  description?: string
}

export type ThemePreference = 'system' | 'light' | 'dark'
export type AppLanguage = 'de' | 'en'
export type LanguagePreference = 'auto' | AppLanguage

export interface HeatingAutomationConfig {
  minSetbackDurationMin: number
  preheatLeadMin: number
  vacationThresholdHours: number
  forecastHorizonHours: number
  refreshIntervalMin: number
  comfortTempC: number
  setbackTempC: number
  vacationTempC: number
  climateEntities: string[]
}

export type PresenceStatus =
  | 'Anwesend'
  | 'Abwesend'
  | 'Rueckkehr_bald'
  | 'Urlaub_abwesend'

export interface AppConfig {
  rules?: ShiftRule[]
  holidayRegion?: HolidayRegion
  version: 1
  timeZone: string
  profiles: ShiftProfile[]
  persons: HouseholdPerson[]
  overlays: OverlayCalendarConfig[]
  rotationPatterns: RotationPattern[]
  configSyncEntityId?: string
  lastConfigSyncedAt?: string
  heating?: HeatingAutomationConfig
}

export type BackendMode = 'demo' | 'ha' | 'ha_panel' | 'ha_oauth'

export interface HAConnectionConfig {
  mode: BackendMode
  baseUrl: string
  accessToken: string
  explicitDemo?: boolean
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error'

export interface HADiscoveredEntity {
  entityId: string
  domain: 'calendar' | 'person' | 'climate'
  friendlyName: string
  state: string
  supportedFeatures?: number // calendar bitmask: 1=CREATE, 2=DELETE, 4=UPDATE
}

export interface HAConnectionTestResult {
  ok: boolean
  version?: string
  locationName?: string
  timeZone?: string
  calendars: HADiscoveredEntity[]
  persons: HADiscoveredEntity[]
  climates: HADiscoveredEntity[]
  error?: string
  hint?: string
}

export interface RawHACalendarEvent {
  uid?: string
  recurrence_id?: string
  summary: string
  description?: string | null
  location?: string | null
  start: {
    date?: string
    dateTime?: string
  }
  end: {
    date?: string
    dateTime?: string
  }
}

export interface DayEmptyWindow {
  startTime: string // HH:mm
  endTime: string // HH:mm
  durationMin: number
  isFullDay: boolean
}

export interface DayEmptyForecast {
  dateStr: string
  status: 'empty_full' | 'empty_partial' | 'always_home' | 'no_persons'
  windows: DayEmptyWindow[]
  totalEmptyMin: number
  formattedLabel: string
}

export interface EmptyPhaseInterval {
  startMs: number
  endMs: number
  startIso: string
  endIso: string
  durationMin: number
  isActiveNow: boolean
  isVacation: boolean
}

export interface PersonLivePresence {
  personId: string
  name: string
  initials: string
  color: string
  calendarEntityId: string
  personEntityId?: string
  realState: string // 'home' | 'not_home' | 'unknown' | 'unmapped' | zone
  isRealHome: boolean
  plannedState: 'home' | 'away' | 'unscheduled'
  activeEventSummary?: string
}

export interface Stage2HASensorStates {
  installedInHA: boolean
  presenceStatus?: string
  plannedEmpty?: string
  realAnyoneHome?: string
  nextDeparture?: string
  nextReturn?: string
  emptyDurationMin?: string
  automationEnabled?: string
  reason?: string
}

export interface Stage2PresenceSnapshot {
  evaluatedAtIso: string
  isPlannedEmptyNow: boolean
  isAnyoneRealHome: boolean
  realPresenceOverrideActive: boolean
  presenceStatus: PresenceStatus
  presenceReason: string
  nextDepartureIso: string | null
  nextReturnIso: string | null
  minutesUntilDeparture: number | null
  minutesUntilReturn: number | null
  currentOrNextDurationMin: number
  upcomingWindows: EmptyPhaseInterval[]
  personPresences: PersonLivePresence[]
  haLiveSensors?: Stage2HASensorStates | null
}

export interface ManagedCalendarInfo {
  id: string
  entityId: string
  name: string
  color?: string
  managed: boolean
  supportedFeatures?: number
}


export type ShiftEntryType = 'shift' | 'special_shift' | 'absence'
export type HolidayRegion = Exclude<
  Parameters<typeof import('feiertagejs').getHolidays>[1],
  'ALL' | 'AUGSBURG'
>

export interface RecurrenceRule {
  frequency: 'daily' | 'weekly'
  interval: number
  byWeekday?: number[]
  until?: string
  skipHolidays?: boolean
  /** Preserve the original seven-day blocks after a mid-cycle split. */
  anchor?: string
}

export interface ShiftRule {
  id: string
  personId: string
  profileId?: string
  type: ShiftEntryType
  title: string
  shortCode: string
  color: string
  startDate: string
  startTime?: string
  endTime?: string
  recurrence?: RecurrenceRule
  exdates?: string[]
  /** A replacement is itself an editable one-off rule. */
  parentRuleId?: string
}
