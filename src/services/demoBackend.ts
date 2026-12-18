import { getActiveRuntimeLanguage, translate } from '../i18n'
import { DEFAULT_PERSONS, DEFAULT_PROFILES, DEFAULT_TIME_ZONE } from '../data/defaults'
import type {
  AppConfig,
  HAConnectionTestResult,
  ManagedCalendarInfo,
  RawHACalendarEvent,
} from '../types'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  CONFIG_SENTINEL_DATE,
  CONFIG_SENTINEL_SUMMARY,
  parseConfigFromHASentinel,
  serializeConfigForHASentinel,
  serializeShiftPayload,
} from '../utils/eventCodec'
import { addDays, buildEventTimestamps, todayYmd } from '../utils/timezone'
import type {
  CalendarBackend,
  ExistingEventRef,
  LiveStage2StatesResult,
  WriteEventInput,
} from './backendTypes'

const DEMO_EVENTS_STORAGE_KEY = 'schichtplan_demo_events_v1'
const DEMO_SEEDED_KEY = 'schichtplan_demo_seeded_v1'
const DEMO_PERSON_STATES_KEY = 'schichtplan_demo_person_states_v1'
const DEMO_CALENDARS_STORAGE_KEY = 'schichtplan_demo_calendars_v1'

const DEMO_CALENDAR_PALETTE = [
  '#2563EB',
  '#0F766E',
  '#D97706',
  '#E11D48',
  '#059669',
  '#0284C7',
]

function slugifyDemoCalendarName(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return slug || 'kalender'
}

type DemoStore = Record<string, RawHACalendarEvent[]>
type DemoPersonStateMap = Record<string, string>

function makeUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `demo-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function buildSeedEvents(): DemoStore {
  const tz = DEFAULT_TIME_ZONE
  const today = todayYmd(tz)
  const viktorCal = DEFAULT_PERSONS[0].calendarEntityId
  const annaCal = DEFAULT_PERSONS[1].calendarEntityId

  const makeShift = (
    personId: string,
    profileId: string,
    dateStr: string,
    endDateInclusive?: string,
    notes = '',
  ): RawHACalendarEvent => {
    const profile = DEFAULT_PROFILES.find((p) => p.id === profileId)!
    const ts = buildEventTimestamps({
      dateStr,
      endDateInclusive: endDateInclusive ?? dateStr,
      isAllDay: profile.isAllDay,
      startTime: profile.startTime,
      endTime: profile.endTime,
      timeZone: tz,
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
    })
    return {
      uid: makeUid(),
      summary: buildShiftSummary(profile.shortCode, profile.name),
      description: serializeShiftPayload(payload),
      start: profile.isAllDay ? { date: ts.dtstart } : { dateTime: ts.dtstart },
      end: profile.isAllDay ? { date: ts.dtend } : { dateTime: ts.dtend },
    }
  }

  const seedYear = today.slice(0, 4)
  const isEarlierInSameYear = (ymd: string) =>
    ymd.slice(0, 4) === seedYear && ymd < addDays(today, -6)

  // Seed realistic shifts around `today` (-5 to +12 days) plus earlier-in-year vacation & sick entries
  const viktorEvents: RawHACalendarEvent[] = [
    ...(isEarlierInSameYear(`${seedYear}-07-17`)
      ? [makeShift('viktor', 'vacation_away', `${seedYear}-07-13`, `${seedYear}-07-17`, 'Sommerurlaub')]
      : []),
    ...(isEarlierInSameYear(`${seedYear}-10-13`)
      ? [makeShift('viktor', 'sick', `${seedYear}-10-12`, `${seedYear}-10-13`, 'Erkältung')]
      : []),
    makeShift('viktor', 'early', addDays(today, -4)),
    makeShift('viktor', 'early', addDays(today, -3)),
    makeShift('viktor', 'late', addDays(today, -2)),
    makeShift('viktor', 'late', addDays(today, -1)),
    makeShift('viktor', 'early', today, today, 'Reguläre Schicht'),
    makeShift('viktor', 'early', addDays(today, 1)),
    makeShift('viktor', 'night', addDays(today, 2)),
    makeShift('viktor', 'night', addDays(today, 3)),
    makeShift('viktor', 'off', addDays(today, 4), addDays(today, 5)),
    makeShift('viktor', 'vacation_away', addDays(today, 8), addDays(today, 10), 'Kurzurlaub Berge'),
  ]

  const annaEvents: RawHACalendarEvent[] = [
    ...(isEarlierInSameYear(`${seedYear}-05-22`)
      ? [makeShift('anna', 'vacation_away', `${seedYear}-05-18`, `${seedYear}-05-21`, 'Frühlingsurlaub')]
      : []),
    ...(isEarlierInSameYear(`${seedYear}-11-05`)
      ? [makeShift('anna', 'sick', `${seedYear}-11-05`, `${seedYear}-11-05`, 'Krank')]
      : []),
    makeShift('anna', 'late', addDays(today, -4)),
    makeShift('anna', 'late', addDays(today, -3)),
    makeShift('anna', 'homeoffice', addDays(today, -2)),
    makeShift('anna', 'early', addDays(today, -1)),
    makeShift('anna', 'early', today),
    makeShift('anna', 'homeoffice', addDays(today, 1)),
    makeShift('anna', 'off', addDays(today, 2)),
    makeShift('anna', 'early', addDays(today, 3)),
    makeShift('anna', 'vacation_home', addDays(today, 6), addDays(today, 7), 'Zu Hause'),
    makeShift('anna', 'vacation_away', addDays(today, 8), addDays(today, 10), 'Kurzurlaub Berge'),
  ]

  const makeHoliday = (dateStr: string, endInclusive: string, summary: string): RawHACalendarEvent => ({
    uid: makeUid(),
    summary,
    description: 'Gesetzlicher Feiertag (Read-Only Overlay)',
    start: { date: dateStr },
    end: { date: addDays(endInclusive, 1) },
  })

  const holidayEvents: RawHACalendarEvent[] = [
    makeHoliday('2026-01-01', '2026-01-01', 'Neujahr'),
    makeHoliday('2026-01-06', '2026-01-06', 'Heilige Drei Könige'),
    makeHoliday('2026-04-03', '2026-04-03', 'Karfreitag'),
    makeHoliday('2026-04-06', '2026-04-06', 'Ostermontag'),
    makeHoliday('2026-05-01', '2026-05-01', 'Tag der Arbeit'),
    makeHoliday('2026-05-14', '2026-05-14', 'Christi Himmelfahrt'),
    makeHoliday('2026-05-25', '2026-05-25', 'Pfingstmontag'),
    makeHoliday('2026-06-04', '2026-06-04', 'Fronleichnam'),
    makeHoliday('2026-10-03', '2026-10-03', 'Tag der Deutschen Einheit'),
    makeHoliday('2026-11-01', '2026-11-01', 'Allerheiligen'),
    makeHoliday('2026-12-25', '2026-12-25', '1. Weihnachtstag'),
    makeHoliday('2026-12-26', '2026-12-26', '2. Weihnachtstag'),
    makeHoliday('2027-01-01', '2027-01-01', 'Neujahr'),
    makeHoliday('2027-01-06', '2027-01-06', 'Heilige Drei Könige'),
  ]

  const schulferienEvents: RawHACalendarEvent[] = [
    makeHoliday('2026-12-24', '2027-01-08', 'Weihnachtsferien'),
    makeHoliday('2026-08-03', '2026-09-14', 'Sommerferien'),
  ]

  return {
    [viktorCal]: viktorEvents,
    [annaCal]: annaEvents,
    'calendar.feiertage_bayern': holidayEvents,
    'calendar.schulferien_bayern': schulferienEvents,
  }
}

export class DemoBackend implements CalendarBackend {
  private loadStore(): DemoStore {
    const storage = getStorage()
    if (!storage) return buildSeedEvents()

    const seeded = storage.getItem(DEMO_SEEDED_KEY)
    const raw = storage.getItem(DEMO_EVENTS_STORAGE_KEY)
    if (!seeded || !raw) {
      const seed = buildSeedEvents()
      storage.setItem(DEMO_EVENTS_STORAGE_KEY, JSON.stringify(seed))
      storage.setItem(DEMO_SEEDED_KEY, '1')
      return seed
    }

    try {
      return JSON.parse(raw) as DemoStore
    } catch {
      const seed = buildSeedEvents()
      storage.setItem(DEMO_EVENTS_STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
  }

  private saveStore(store: DemoStore): void {
    const storage = getStorage()
    if (storage) {
      storage.setItem(DEMO_EVENTS_STORAGE_KEY, JSON.stringify(store))
      storage.setItem(DEMO_SEEDED_KEY, '1')
    }
  }

  private loadPersonStates(): DemoPersonStateMap {
    const storage = getStorage()
    const defaults: DemoPersonStateMap = {
      'person.viktor': 'not_home',
      'person.anna': 'not_home',
    }
    if (!storage) return defaults
    const raw = storage.getItem(DEMO_PERSON_STATES_KEY)
    if (!raw) {
      storage.setItem(DEMO_PERSON_STATES_KEY, JSON.stringify(defaults))
      return defaults
    }
    try {
      return { ...defaults, ...(JSON.parse(raw) as DemoPersonStateMap) }
    } catch {
      return defaults
    }
  }

  private savePersonStates(map: DemoPersonStateMap): void {
    const storage = getStorage()
    if (storage) {
      storage.setItem(DEMO_PERSON_STATES_KEY, JSON.stringify(map))
    }
  }

  setDemoPersonState(entityId: string, state: 'home' | 'not_home'): void {
    const curr = this.loadPersonStates()
    curr[entityId] = state
    this.savePersonStates(curr)
  }

  private loadManagedCalendars(): ManagedCalendarInfo[] {
    const storage = getStorage()
    if (!storage) return []
    try {
      const raw = storage.getItem(DEMO_CALENDARS_STORAGE_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? (parsed as ManagedCalendarInfo[]) : []
    } catch {
      return []
    }
  }

  private saveManagedCalendars(list: ManagedCalendarInfo[]): void {
    const storage = getStorage()
    if (storage) {
      storage.setItem(DEMO_CALENDARS_STORAGE_KEY, JSON.stringify(list))
    }
  }

  resetDemoData(): void {
    const seed = buildSeedEvents()
    this.saveStore(seed)
    this.saveManagedCalendars([])
    this.savePersonStates({
      'person.viktor': 'not_home',
      'person.anna': 'not_home',
    })
  }

  async testConnection(): Promise<HAConnectionTestResult> {
    const pStates = this.loadPersonStates()
    const managed = this.loadManagedCalendars()
    const baseCalendars = [
      {
        entityId: 'calendar.schicht_viktor',
        domain: 'calendar' as const,
        friendlyName: 'Schichtplan Viktor',
        state: 'off',
        supportedFeatures: 7,
      },
      {
        entityId: 'calendar.schicht_anna',
        domain: 'calendar' as const,
        friendlyName: 'Schichtplan Anna',
        state: 'off',
        supportedFeatures: 7,
      },
      {
        entityId: 'calendar.feiertage_bayern',
        domain: 'calendar' as const,
        friendlyName: 'Feiertage (Bayern)',
        state: 'off',
        supportedFeatures: 0,
      },
      {
        entityId: 'calendar.schulferien_bayern',
        domain: 'calendar' as const,
        friendlyName: 'Schulferien (Bayern)',
        state: 'off',
        supportedFeatures: 0,
      },
    ]
    const seen = new Set(baseCalendars.map((c) => c.entityId))
    for (const cal of managed) {
      if (!seen.has(cal.entityId)) {
        seen.add(cal.entityId)
        baseCalendars.push({
          entityId: cal.entityId,
          domain: 'calendar' as const,
          friendlyName: cal.name,
          state: 'off',
          supportedFeatures: cal.supportedFeatures ?? 7,
        })
      }
    }

    return {
      ok: true,
      version: 'Demo 2026.12',
      locationName:
        getActiveRuntimeLanguage() === 'en' ? 'Home (Demo Mode)' : 'Zuhause (Demo-Modus)',
      timeZone: DEFAULT_TIME_ZONE,
      calendars: baseCalendars,
      persons: [
        {
          entityId: 'person.viktor',
          domain: 'person',
          friendlyName: 'Viktor',
          state: pStates['person.viktor'] ?? 'not_home',
        },
        {
          entityId: 'person.anna',
          domain: 'person',
          friendlyName: 'Anna',
          state: pStates['person.anna'] ?? 'not_home',
        },
      ],
      climates: [],
    }
  }

  async fetchLiveStage2States(personEntityIds: string[]): Promise<LiveStage2StatesResult> {
    const pStates = this.loadPersonStates()
    const personStates: Record<string, string> = {}
    for (const pid of personEntityIds) {
      if (pid) {
        personStates[pid] = pStates[pid] ?? 'not_home'
      }
    }
    return {
      personStates,
      climates: [],
      haSensors: {
        installedInHA: false,
      },
    }
  }

  async fetchEvents(
    entityId: string,
    startIso: string,
    endIso: string,
  ): Promise<RawHACalendarEvent[]> {
    const store = this.loadStore()
    const events = store[entityId] ?? []
    const qStart = startIso.slice(0, 10)
    const qEnd = endIso.slice(0, 10)

    return events.filter((ev) => {
      const s = (ev.start.dateTime ?? ev.start.date ?? '').slice(0, 10)
      const e = (ev.end.dateTime ?? ev.end.date ?? '').slice(0, 10)
      if (!s || !e) return true
      return e >= qStart && s <= qEnd
    })
  }

  async createEvent(entityId: string, input: WriteEventInput): Promise<void> {
    const store = this.loadStore()
    const list = store[entityId] ?? []
    list.push({
      uid: makeUid(),
      summary: input.summary,
      description: input.description,
      start: input.isAllDay ? { date: input.dtstart } : { dateTime: input.dtstart },
      end: input.isAllDay ? { date: input.dtend } : { dateTime: input.dtend },
    })
    store[entityId] = list
    this.saveStore(store)
  }

  async updateEvent(
    entityId: string,
    existing: ExistingEventRef,
    input: WriteEventInput,
  ): Promise<'updated' | 'replaced'> {
    const store = this.loadStore()
    const list = store[entityId] ?? []
    const idx = list.findIndex((ev) =>
      existing.uid
        ? ev.uid === existing.uid
        : ev.summary === existing.summary &&
          (ev.start.dateTime ?? ev.start.date) === existing.rawStart,
    )
    if (idx === -1) {
      await this.createEvent(entityId, input)
      return 'replaced'
    }
    list[idx] = {
      uid: list[idx].uid ?? makeUid(),
      summary: input.summary,
      description: input.description,
      start: input.isAllDay ? { date: input.dtstart } : { dateTime: input.dtstart },
      end: input.isAllDay ? { date: input.dtend } : { dateTime: input.dtend },
    }
    store[entityId] = list
    this.saveStore(store)
    return 'updated'
  }

  async deleteEvent(entityId: string, existing: ExistingEventRef): Promise<void> {
    const store = this.loadStore()
    const list = store[entityId] ?? []
    store[entityId] = list.filter((ev) =>
      existing.uid
        ? ev.uid !== existing.uid
        : !(
            ev.summary === existing.summary &&
            (ev.start.dateTime ?? ev.start.date) === existing.rawStart
          ),
    )
    this.saveStore(store)
  }

  async loadRemoteConfig(configEntityId: string): Promise<AppConfig | null> {
    const events = await this.fetchEvents(
      configEntityId,
      '2000-01-01T00:00:00Z',
      '2000-01-03T00:00:00Z',
    )
    const sentinel = events.find((e) => e.summary === CONFIG_SENTINEL_SUMMARY)
    if (!sentinel) return null
    return parseConfigFromHASentinel(sentinel.description)
  }

  async saveRemoteConfig(configEntityId: string, config: AppConfig): Promise<void> {
    const events = await this.fetchEvents(
      configEntityId,
      '2000-01-01T00:00:00Z',
      '2000-01-03T00:00:00Z',
    )
    const existing = events.find((e) => e.summary === CONFIG_SENTINEL_SUMMARY)
    const writeInput: WriteEventInput = {
      summary: CONFIG_SENTINEL_SUMMARY,
      description: serializeConfigForHASentinel(config),
      isAllDay: true,
      dtstart: CONFIG_SENTINEL_DATE,
      dtend: addDays(CONFIG_SENTINEL_DATE, 1),
      startDate: CONFIG_SENTINEL_DATE,
      endDateInclusive: CONFIG_SENTINEL_DATE,
      endDateExclusive: addDays(CONFIG_SENTINEL_DATE, 1),
    }

    if (existing) {
      await this.updateEvent(
        configEntityId,
        {
          uid: existing.uid,
          summary: existing.summary,
          rawStart: existing.start.date ?? CONFIG_SENTINEL_DATE,
          rawEnd: existing.end.date ?? addDays(CONFIG_SENTINEL_DATE, 1),
          isAllDay: true,
        },
        writeInput,
      )
    } else {
      await this.createEvent(configEntityId, writeInput)
    }
  }

  async listManagedCalendars(): Promise<ManagedCalendarInfo[]> {
    return this.loadManagedCalendars()
  }

  async createCalendar(name: string, color?: string): Promise<ManagedCalendarInfo> {
    const cleanName = name.trim()
    if (!cleanName) {
      throw new Error(translate(getActiveRuntimeLanguage(), 'err.calendarNameEmpty'))
    }
    const managed = this.loadManagedCalendars()
    const baseSlug = slugifyDemoCalendarName(cleanName)
    const takenEntityIds = new Set<string>([
      'calendar.schicht_viktor',
      'calendar.schicht_anna',
      'calendar.feiertage_bayern',
      'calendar.schulferien_bayern',
      ...managed.map((c) => c.entityId),
    ])
    let candidateId = baseSlug
    let suffix = 2
    while (takenEntityIds.has(`calendar.${candidateId}`)) {
      candidateId = `${baseSlug}_${suffix}`
      suffix += 1
    }
    const resolvedColor =
      color && /^#[0-9a-fA-F]{6}$/.test(color.trim())
        ? color.trim().toUpperCase()
        : DEMO_CALENDAR_PALETTE[managed.length % DEMO_CALENDAR_PALETTE.length]
    const created: ManagedCalendarInfo = {
      id: candidateId,
      entityId: `calendar.${candidateId}`,
      name: cleanName,
      color: resolvedColor,
      managed: true,
      supportedFeatures: 7,
    }
    this.saveManagedCalendars([...managed, created])
    const store = this.loadStore()
    if (!store[created.entityId]) {
      store[created.entityId] = []
      this.saveStore(store)
    }
    return created
  }

  async deleteCalendar(entityId: string): Promise<void> {
    const clean = entityId.trim()
    const managed = this.loadManagedCalendars()
    const next = managed.filter((c) => c.entityId !== clean && c.id !== clean)
    if (next.length === managed.length) {
      throw new Error(
        translate(getActiveRuntimeLanguage(), 'err.demoCalendarNotFound', { id: clean }),
      )
    }
    this.saveManagedCalendars(next)
    const store = this.loadStore()
    delete store[clean]
    this.saveStore(store)
  }
}
