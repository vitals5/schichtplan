import { useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  Clock,
  Code2,
  Home,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useApp, type SingleDayEditInput } from '../context/AppContext'
import type { CalendarShiftEvent, HouseholdPerson, ShiftProfile } from '../types'
import { hexToRgba } from '../utils/colors'
import {
  buildShiftDescriptionPayload,
  buildShiftSummary,
  serializeShiftPayload,
} from '../utils/eventCodec'
import { computeHouseholdEmptyWindows } from '../utils/presenceForecast'
import { doesEventOwnDate } from '../utils/rotation'
import {
  addDays,
  buildEventTimestamps,
  formatDateShort,
  isNightShiftTimes,
} from '../utils/timezone'
import { formatHours, round2 } from '../utils/workStats'
import { NumberInput } from './NumberInput'

interface DayDetailModalProps {
  dateStr: string
  onClose: () => void
}

interface EditorState {
  personId: string
  existingEvent?: CalendarShiftEvent
  profileId: string
  summary: string
  shortCode: string
  isAllDay: boolean
  startTime: string
  endTime: string
  commuteBeforeMin: number
  commuteAfterMin: number
  breakMin: number
  isHomePresence: boolean
  notes: string
  scope: 'single' | 'series'
}

export function DayDetailModal({ dateStr, onClose }: DayDetailModalProps) {
  const {
    config,
    language,
    t,
    storedEvents, eventsByCalendar,
    overlayEvents,
    saveSingleDayEvent,
    deleteEventWithScope,
    swapPersonShiftsOnDay,
  } = useApp()

  const [editor, setEditor] = useState<EditorState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CalendarShiftEvent | null>(null)
  const [deleteScope, setDeleteScope] = useState<'single' | 'series'>('single')
  const [showJsonPreview, setShowJsonPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [swapA, setSwapA] = useState(config.persons[0]?.id ?? '')
  const [swapB, setSwapB] = useState(config.persons[1]?.id ?? '')

  const profileMap = useMemo(() => {
    const m = new Map<string, ShiftProfile>()
    for (const p of config.profiles) m.set(p.id, p)
    return m
  }, [config.profiles])

  const dayOverlays = useMemo(
    () => overlayEvents.filter((ov) => ov.startDate <= dateStr && dateStr <= ov.endDate),
    [dateStr, overlayEvents],
  )

  const forecast = useMemo(
    () =>
      computeHouseholdEmptyWindows(
        dateStr,
        config.persons,
        eventsByCalendar,
        config.timeZone,
        language,
      ),
    [config.persons, config.timeZone, eventsByCalendar, dateStr, language],
  )

  const prevDate = addDays(dateStr, -1)

  const openNewEditor = (person: HouseholdPerson) => {
    const defaultProfile = config.profiles[0]
    setEditor({
      personId: person.id,
      profileId: defaultProfile?.id ?? 'early',
      summary: defaultProfile
        ? buildShiftSummary(defaultProfile.shortCode, defaultProfile.name)
        : t('dayModal.defaultEarlySummary'),
      shortCode: defaultProfile?.shortCode ?? t('dayModal.defaultEarlyCode'),
      isAllDay: defaultProfile?.isAllDay ?? false,
      startTime: defaultProfile?.startTime ?? '06:00',
      endTime: defaultProfile?.endTime ?? '14:00',
      commuteBeforeMin:
        defaultProfile?.commuteBeforeMin ?? person.defaultCommuteBeforeMin ?? 25,
      commuteAfterMin:
        defaultProfile?.commuteAfterMin ?? person.defaultCommuteAfterMin ?? 25,
      breakMin: defaultProfile?.isAllDay ? 0 : (defaultProfile?.breakMin ?? 0),
      isHomePresence: defaultProfile?.isHomePresence ?? false,
      notes: '',
      scope: 'single',
    })
  }

  const openEditEditor = (ev: CalendarShiftEvent) => {
    const profile = profileMap.get(ev.profileId)
    setEditor({
      personId: ev.personId,
      existingEvent: ev,
      profileId: ev.profileId,
      summary: ev.summary,
      shortCode: ev.shortCode,
      isAllDay: ev.isAllDay,
      startTime: ev.startTime ?? '06:00',
      endTime: ev.endTime ?? '14:00',
      commuteBeforeMin: ev.commuteBeforeMin,
      commuteAfterMin: ev.commuteAfterMin,
      breakMin: ev.isAllDay ? 0 : (ev.breakMin ?? profile?.breakMin ?? 0),
      isHomePresence: ev.isHomePresence,
      notes: ev.notes,
      scope: 'single',
    })
  }

  const applyProfileToEditor = (profile: ShiftProfile) => {
    if (!editor) return
    setEditor({
      ...editor,
      profileId: profile.id,
      summary: buildShiftSummary(profile.shortCode, profile.name),
      shortCode: profile.shortCode,
      isAllDay: profile.isAllDay,
      startTime: profile.startTime ?? '06:00',
      endTime: profile.endTime ?? '14:00',
      commuteBeforeMin: profile.isAllDay || profile.isHomePresence ? 0 : profile.commuteBeforeMin,
      commuteAfterMin: profile.isAllDay || profile.isHomePresence ? 0 : profile.commuteAfterMin,
      breakMin: profile.isAllDay ? 0 : (profile.breakMin ?? 0),
      isHomePresence: profile.isHomePresence,
    })
  }

  const isMultiDayOrSeries = (ev?: CalendarShiftEvent): boolean => {
    if (!ev) return false
    return Boolean(ev.seriesId || (ev.isAllDay && ev.startDate !== ev.endDate))
  }

  const previewJsonData = useMemo(() => {
    if (!editor) return null
    const startD =
      editor.scope === 'series' && editor.existingEvent
        ? editor.existingEvent.startDate
        : dateStr
    const endD =
      editor.scope === 'series' && editor.existingEvent
        ? editor.existingEvent.endDate
        : dateStr
    const ts = buildEventTimestamps({
      dateStr: startD,
      endDateInclusive: endD,
      isAllDay: editor.isAllDay,
      startTime: editor.startTime,
      endTime: editor.endTime,
      timeZone: config.timeZone,
    })
    const payload = buildShiftDescriptionPayload({
      profileId: editor.profileId,
      personId: editor.personId,
      shortCode: editor.shortCode,
      commuteBeforeMin: editor.commuteBeforeMin,
      commuteAfterMin: editor.commuteAfterMin,
      isHomePresence: editor.isHomePresence,
      isAllDay: editor.isAllDay,
      breakMin: editor.breakMin,
      notes: editor.notes,
      seriesId:
        editor.scope === 'series' ? editor.existingEvent?.seriesId : undefined,
    })
    return {
      summary: editor.summary,
      dtstart: ts.dtstart,
      dtend: ts.dtend,
      description: serializeShiftPayload(payload),
    }
  }, [config.timeZone, dateStr, editor])

  const editorNetHours = useMemo(() => {
    if (!editor || editor.isAllDay) return 0
    const sm = /^(\d{2}):(\d{2})$/.exec(editor.startTime)
    const em = /^(\d{2}):(\d{2})$/.exec(editor.endTime)
    if (!sm || !em) return 0
    let diff =
      Number(em[1]) * 60 + Number(em[2]) - (Number(sm[1]) * 60 + Number(sm[2]))
    if (diff <= 0) diff += 1440
    return round2(Math.max(0, (diff - Math.max(0, editor.breakMin)) / 60))
  }, [editor])

  const handleSaveEditor = async () => {
    if (!editor) return
    setBusy(true)
    try {
      const payload: SingleDayEditInput = {
        personId: editor.personId,
        dateStr,
        profileId: editor.profileId,
        summary: editor.summary,
        shortCode: editor.shortCode,
        isAllDay: editor.isAllDay,
        startTime: editor.startTime,
        endTime: editor.endTime,
        commuteBeforeMin: editor.commuteBeforeMin,
        commuteAfterMin: editor.commuteAfterMin,
        breakMin: editor.isAllDay ? 0 : editor.breakMin,
        isHomePresence: editor.isHomePresence,
        notes: editor.notes,
        existingEvent: editor.existingEvent,
        scope: editor.scope,
      }
      await saveSingleDayEvent(payload)
      setEditor(null)
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setBusy(true)
    try {
      await deleteEventWithScope(deleteTarget, deleteScope, dateStr)
      setDeleteTarget(null)
    } finally {
      setBusy(false)
    }
  }

  const handleSwap = async () => {
    if (!swapA || !swapB || swapA === swapB) return
    setBusy(true)
    try {
      await swapPersonShiftsOnDay(dateStr, swapA, swapB)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('dayModal.aria', { date: formatDateShort(dateStr, language) })}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#E5E4DF] bg-[#FFFFFF] shadow-2xl sm:rounded-2xl dark:border-[#2C3038] dark:bg-[#191B1F]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E4DF] px-4 py-3.5 sm:px-5 dark:border-[#2C3038]">
          <div>
            <h2 className="text-base font-bold sm:text-lg">
              {formatDateShort(dateStr, language)}
            </h2>
            <p className="font-mono text-xs text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
              {forecast.formattedLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('dayModal.closeAria')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DF] text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Read-only Overlays */}
          {dayOverlays.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {dayOverlays.map((ov) => (
                <div
                  key={ov.id}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: hexToRgba(ov.color, 0.14),
                    color: ov.color,
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {ov.summary} ({ov.calendarName} · Read-Only)
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Editor View OR Day Overview */}
          {editor ? (
            <div className="space-y-4 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/70 p-4 dark:border-[#2C3038] dark:bg-[#111214]/70">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">
                  {editor.existingEvent ? t('dayModal.editTitle') : t('dayModal.newTitle')} ·{' '}
                  {config.persons.find((p) => p.id === editor.personId)?.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                >
                  {t('dayModal.backToOverview')}
                </button>
              </div>

              {/* Series vs Single Day prompt */}
              {isMultiDayOrSeries(editor.existingEvent) && (
                <div className="rounded-xl border border-amber-300/80 bg-amber-50/80 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
                  <p className="mb-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    {t('dayModal.seriesPrompt')}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditor({ ...editor, scope: 'single' })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        editor.scope === 'single'
                          ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                          : 'border-[#E5E4DF] bg-white text-[#52525B] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {t('dayModal.scopeSingle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditor({ ...editor, scope: 'series' })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        editor.scope === 'series'
                          ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                          : 'border-[#E5E4DF] bg-white text-[#52525B] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {t('dayModal.scopeSeries')}
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Profile Selector */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('dayModal.chooseTemplate')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {config.profiles.map((p) => {
                    const active = editor.profileId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyProfileToEditor(p)}
                        style={
                          active
                            ? {
                                backgroundColor: p.color,
                                borderColor: p.color,
                                color: '#FFFFFF',
                              }
                            : {
                                backgroundColor: hexToRgba(p.color, 0.1),
                                borderColor: hexToRgba(p.color, 0.3),
                              }
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition"
                      >
                        <span className="font-mono">{p.shortCode}</span>
                        <span>{p.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Title & Code */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    {t('dayModal.summaryLabel')}
                  </label>
                  <input
                    type="text"
                    value={editor.summary}
                    onChange={(e) => setEditor({ ...editor, summary: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#191B1F]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    {t('dayModal.shortCodeLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={editor.shortCode}
                    onChange={(e) =>
                      setEditor({ ...editor, shortCode: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#191B1F]"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editor.isAllDay}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        isAllDay: e.target.checked,
                        commuteBeforeMin: e.target.checked ? 0 : editor.commuteBeforeMin,
                        commuteAfterMin: e.target.checked ? 0 : editor.commuteAfterMin,
                      })
                    }
                    className="h-4 w-4 rounded accent-[#2563EB]"
                  />
                  <span>{t('dayModal.allDayLabel')}</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editor.isHomePresence}
                    onChange={(e) =>
                      setEditor({ ...editor, isHomePresence: e.target.checked })
                    }
                    className="h-4 w-4 rounded accent-[#059669]"
                  />
                  <span>{t('dayModal.homePresenceLabel')}</span>
                </label>
              </div>

              {/* Times, Break & Commute */}
              {!editor.isAllDay && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t('dayModal.startTime')}
                      </label>
                      <input
                        type="time"
                        value={editor.startTime}
                        onChange={(e) => setEditor({ ...editor, startTime: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t('dayModal.endTime')}
                      </label>
                      <input
                        type="time"
                        value={editor.endTime}
                        onChange={(e) => setEditor({ ...editor, endTime: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t('profiles.breakMin')}
                      </label>
                      <NumberInput
                        min={0}
                        max={180}
                        fallback={0}
                        integer
                        value={editor.breakMin}
                        onChange={(val) =>
                          setEditor({
                            ...editor,
                            breakMin: val,
                          })
                        }
                        className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t('profiles.commuteBefore')}
                      </label>
                      <NumberInput
                        min={0}
                        max={240}
                        fallback={0}
                        integer
                        value={editor.commuteBeforeMin}
                        onChange={(val) =>
                          setEditor({
                            ...editor,
                            commuteBeforeMin: val,
                          })
                        }
                        className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t('profiles.commuteAfter')}
                      </label>
                      <NumberInput
                        min={0}
                        max={240}
                        fallback={0}
                        integer
                        value={editor.commuteAfterMin}
                        onChange={(val) =>
                          setEditor({
                            ...editor,
                            commuteAfterMin: val,
                          })
                        }
                        className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB]/10 px-2.5 py-1 text-xs font-semibold text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
                      <Clock className="h-3.5 w-3.5" />
                      <span>
                        {t('profiles.netWorkTime', {
                          hours: formatHours(editorNetHours, language),
                        })}
                      </span>
                    </span>
                    {isNightShiftTimes(editor.startTime, editor.endTime) && (
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E]/12 px-2.5 py-1 text-xs font-medium text-[#0F766E] dark:text-teal-300">
                        <Moon className="h-3.5 w-3.5" />
                        <span>
                          {t('dayModal.nightShiftDetected', {
                            date: addDays(dateStr, 1),
                            time: editor.endTime,
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t('dayModal.notesLabel')}
                </label>
                <input
                  type="text"
                  value={editor.notes}
                  onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                  placeholder={t('dayModal.notesPlaceholder')}
                  className="w-full rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#191B1F]"
                />
              </div>

              {/* HA JSON Preview */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowJsonPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>
                    {showJsonPreview ? t('dayModal.hideJson') : t('dayModal.showJson')}
                  </span>
                </button>
                {showJsonPreview && previewJsonData && (
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-[#E5E4DF] bg-[#18181B] p-3 font-mono text-[11px] text-zinc-100 dark:border-[#2C3038]">
                    {`summary: "${previewJsonData.summary}"\ndtstart: "${previewJsonData.dtstart}"\ndtend:   "${previewJsonData.dtend}"\ndescription:\n${previewJsonData.description}`}
                  </pre>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="rounded-lg border border-[#E5E4DF] px-3.5 py-2 text-xs font-semibold text-[#52525B] hover:bg-[#FFFFFF] dark:border-[#2C3038] dark:text-[#A1A1AA]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveEditor()}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {busy ? t('common.saving') : t('dayModal.saveToHa')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Delete Confirmation Banner */}
              {deleteTarget && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 dark:border-rose-900/60 dark:bg-rose-950/40">
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    {t('dayModal.deletePrompt', { summary: deleteTarget.summary })}
                  </p>
                  {isMultiDayOrSeries(deleteTarget) && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteScope('single')}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          deleteScope === 'single'
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-rose-200 bg-white text-rose-900 dark:border-rose-800 dark:bg-[#191B1F] dark:text-rose-200'
                        }`}
                      >
                        {t('dayModal.deleteSingle', { date: dateStr })}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteScope('series')}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          deleteScope === 'series'
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-rose-200 bg-white text-rose-900 dark:border-rose-800 dark:bg-[#191B1F] dark:text-rose-200'
                        }`}
                      >
                        {t('dayModal.deleteSeries')}
                      </button>
                    </div>
                  )}
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(null)}
                      className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-[#191B1F] dark:text-rose-200"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfirmDelete()}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {busy ? t('dayModal.deleting') : t('dayModal.deleteConfirm')}
                    </button>
                  </div>
                </div>
              )}

              {/* Person Cards */}
              <div className="space-y-2.5">
                {config.persons.map((person) => {
                  const list = storedEvents[person.calendarEntityId] ?? []
                  const owned = list.filter((ev) => doesEventOwnDate(ev, dateStr))
                  const tails = list.filter(
                    (ev) =>
                      !ev.isAllDay &&
                      ev.isNightShift &&
                      ev.startDate === prevDate &&
                      ev.endDate === dateStr,
                  )

                  return (
                    <div
                      key={person.id}
                      className="rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/50 p-3.5 dark:border-[#2C3038] dark:bg-[#14161A]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                            style={{ backgroundColor: person.color }}
                          >
                            {person.initials}
                          </span>
                          <div>
                            <div className="text-sm font-bold">{person.name}</div>
                            <div className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                              {person.calendarEntityId}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openNewEditor(person)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{t('dayModal.addEntry')}</span>
                        </button>
                      </div>

                      {tails.map((tail) => (
                        <div
                          key={`tail-${tail.id}`}
                          className="mt-2.5 flex items-center justify-between rounded-lg border border-dashed border-[#D4D2CB] px-3 py-2 text-xs text-[#52525B] dark:border-[#3B404B] dark:text-[#A1A1AA]"
                        >
                          <span>
                            {t('dayModal.nightTailPrefix', { summary: tail.summary })}
                            <strong className="font-mono tabular-nums">{tail.endTime}</strong>{' '}
                            {tail.commuteAfterMin > 0 &&
                              t('dayModal.nightTailCommute', { min: tail.commuteAfterMin })}
                          </span>
                        </div>
                      ))}

                      {owned.length === 0 ? (
                        <p className="mt-2.5 text-xs text-[#71717A] dark:text-[#71717A]">
                          {t('dayModal.noShift')}
                        </p>
                      ) : (
                        <div className="mt-2.5 space-y-2">
                          {owned.map((ev) => {
                            const chipColor =
                              profileMap.get(ev.profileId)?.color ?? person.color
                            return (
                              <div
                                key={ev.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-3 dark:border-[#2C3038] dark:bg-[#191B1F]"
                              >
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold"
                                      style={{
                                        backgroundColor: hexToRgba(chipColor, 0.14),
                                        color: chipColor,
                                      }}
                                    >
                                      {ev.isNightShift && <Moon className="h-3 w-3" />}
                                      {ev.summary}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                        ev.isHomePresence
                                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                          : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                                      }`}
                                    >
                                      <Home className="h-3 w-3" />
                                      {ev.isHomePresence ? t('common.home') : t('common.away')}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                                    <span>
                                      {ev.isAllDay
                                        ? ev.startDate === ev.endDate
                                          ? t('common.allDay')
                                          : t('dayModal.allDayRange', {
                                              start: ev.startDate,
                                              end: ev.endDate,
                                            })
                                        : `${ev.startTime} – ${ev.endTime}${ev.isNightShift ? ` (${t('common.plusOneDay')})` : ''}`}
                                    </span>
                                    {(ev.commuteBeforeMin > 0 || ev.commuteAfterMin > 0) && (
                                      <span>
                                        {t('dayModal.commuteLabel', {
                                          before: ev.commuteBeforeMin,
                                          after: ev.commuteAfterMin,
                                        })}
                                      </span>
                                    )}
                                  </div>
                                  {ev.notes && (
                                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                                      {t('dayModal.notePrefix', { note: ev.notes })}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditEditor(ev)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] px-2.5 py-1.5 text-xs font-medium hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:hover:bg-[#22252B]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>{t('dayModal.editBtn')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteScope('single')
                                      setDeleteTarget(ev)
                                    }}
                                    aria-label={t('dayModal.deleteEntryAria')}
                                    className="inline-flex items-center justify-center rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Shift Swap */}
              {config.persons.length >= 2 && (
                <div className="rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-3.5 dark:border-[#2C3038] dark:bg-[#191B1F]">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[#2563EB]" />
                    <span>{t('dayModal.swapTitle')}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={swapA}
                      onChange={(e) => setSwapA(e.target.value)}
                      className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#22252B]"
                    >
                      {config.persons.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[#71717A]">⇄</span>
                    <select
                      value={swapB}
                      onChange={(e) => setSwapB(e.target.value)}
                      className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#22252B]"
                    >
                      {config.persons.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || swapA === swapB}
                      onClick={() => void handleSwap()}
                      className="rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] disabled:opacity-50 dark:border-[#2C3038] dark:bg-[#22252B]"
                    >
                      {t('dayModal.swapBtn')}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
