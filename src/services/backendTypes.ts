import type {
  AppConfig,
  HAConnectionTestResult,
  HADiscoveredEntity,
  ManagedCalendarInfo,
  RawHACalendarEvent,
  Stage2HASensorStates,
} from '../types'

export interface LiveStage2StatesResult {
  personStates: Record<string, string>
  climates: HADiscoveredEntity[]
  haSensors: Stage2HASensorStates
}

export interface WriteEventInput {
  summary: string
  description: string
  isAllDay: boolean
  dtstart: string
  dtend: string
  startDate: string
  endDateInclusive: string
  endDateExclusive?: string
}

export interface ExistingEventRef {
  uid?: string
  recurrenceId?: string
  summary: string
  rawStart: string
  rawEnd: string
  isAllDay: boolean
}

export interface CalendarBackend {
  testConnection(): Promise<HAConnectionTestResult>
  fetchLiveStage2States(personEntityIds: string[]): Promise<LiveStage2StatesResult>
  fetchOverlayBatch?(
    ids: string[],
    start: string,
    end: string,
  ): Promise<Record<string, RawHACalendarEvent[]>>
  fetchOverlayRest?(id: string, start: string, end: string): Promise<RawHACalendarEvent[]>
  fetchEvents(entityId: string, startIso: string, endIso: string): Promise<RawHACalendarEvent[]>
  createEvent(entityId: string, input: WriteEventInput): Promise<void>
  updateEvent(
    entityId: string,
    existing: ExistingEventRef,
    input: WriteEventInput,
    supportedFeatures?: number,
  ): Promise<'updated' | 'replaced'>
  deleteEvent(entityId: string, existing: ExistingEventRef): Promise<void>
  loadRemoteConfig(configEntityId: string): Promise<AppConfig | null>
  saveRemoteConfig(configEntityId: string, config: AppConfig): Promise<void>
  listManagedCalendars?(): Promise<ManagedCalendarInfo[]>
  createCalendar?(name: string, color?: string): Promise<ManagedCalendarInfo>
  deleteCalendar?(entityId: string): Promise<void>
  subscribeEvents?(eventType: string, cb: (event: unknown) => void): Promise<() => void>
  triggerRefresh?(): Promise<void>
}
