import React, { useEffect, useState } from 'react'
import {
  Calendar,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Euro,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  createDefaultPersonWorkConfig,
  inferIsHolidayOverlay,
  PERSON_COLOR_SWATCHES,
} from '../data/defaults'
import { normalizePersonWorkConfig } from '../services/storage'
import type {
  HouseholdPerson,
  OverlayCalendarConfig,
  OvertimeHandlingMode,
  PersonWorkConfig,
} from '../types'
import { getWeekdayShorts } from '../utils/timezone'
import {
  formatCurrency,
  formatDays,
  formatHours,
  getOvertimeHandlingLabel,
  resolveAnnualVacationEntitlement,
  resolveDailyTargetHours,
  resolvePersonWorkConfig,
} from '../utils/workStats'
import { NumberInput } from './NumberInput'

function createBlankPerson(): HouseholdPerson {
  return {
    id: `person_${Date.now().toString(36)}`,
    name: '',
    initials: '',
    color: '#2563EB',
    calendarEntityId: 'calendar.',
    personEntityId: '',
    defaultCommuteBeforeMin: 20,
    defaultCommuteAfterMin: 20,
    workConfig: createDefaultPersonWorkConfig(),
  }
}

export function HouseholdView() {
  const {
    config,
    connection,
    language,
    t,
    statsYear,
    discoveredCalendars,
    discoveredPersons,
    managedCalendars,
    canCreateCalendars,
    createCalendar,
    deleteManagedCalendar,
    upsertPerson,
    deletePerson,
    upsertOverlay,
    deleteOverlay,
    addToast,
  } = useApp()

  const [editingPerson, setEditingPerson] = useState<HouseholdPerson | null>(null)
  const [isNewPerson, setIsNewPerson] = useState(false)
  const [showAdvancedWorkRules, setShowAdvancedWorkRules] = useState(false)

  const [showCreateCalendar, setShowCreateCalendar] = useState(false)
  const [newCalName, setNewCalName] = useState('')
  const [newCalColor, setNewCalColor] = useState<string>(PERSON_COLOR_SWATCHES[0])
  const [creatingCal, setCreatingCal] = useState(false)

  const [inlineCreatingCal, setInlineCreatingCal] = useState(false)
  const [showInlineCalInput, setShowInlineCalInput] = useState(false)
  const [inlineCalName, setInlineCalName] = useState('')
  const [confirmDeleteCalId, setConfirmDeleteCalId] = useState<string | null>(null)

  const [newOverlayEntity, setNewOverlayEntity] = useState('calendar.')
  const [newOverlayName, setNewOverlayName] = useState('')
  const [newOverlayColor, setNewOverlayColor] = useState('#D97706')

  useEffect(() => {
    setShowInlineCalInput(false)
    setInlineCalName('')
    setShowAdvancedWorkRules(false)
  }, [editingPerson?.id])

  const handleCreateStandaloneCalendar = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newCalName.trim()
    if (!trimmed || creatingCal) return
    setCreatingCal(true)
    try {
      const created = await createCalendar(trimmed, newCalColor)
      if (created) {
        setNewCalName('')
        setShowCreateCalendar(false)
      }
    } finally {
      setCreatingCal(false)
    }
  }

  const updateEditingWorkConfig = (patch: Partial<PersonWorkConfig>) => {
    setEditingPerson((prev) => {
      if (!prev) return prev
      const current = resolvePersonWorkConfig(prev)
      return {
        ...prev,
        workConfig: {
          ...current,
          ...patch,
        },
      }
    })
  }

  const handleSavePerson = () => {
    if (!editingPerson) return
    const name = editingPerson.name.trim()
    const cal = editingPerson.calendarEntityId.trim().toLowerCase()
    if (!name || !cal.startsWith('calendar.') || cal.length <= 9) {
      addToast('error', t('household.personValidationError'))
      return
    }
    const initials =
      editingPerson.initials.trim().toUpperCase().slice(0, 3) ||
      name.slice(0, 2).toUpperCase()

    upsertPerson({
      ...editingPerson,
      id: isNewPerson
        ? name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '') || editingPerson.id
        : editingPerson.id,
      name,
      initials,
      calendarEntityId: cal,
      personEntityId: editingPerson.personEntityId?.trim() || undefined,
      workConfig: normalizePersonWorkConfig(editingPerson.workConfig),
    })
    addToast('success', t('household.personSavedToast', { name }))
    setEditingPerson(null)
  }

  const handleAddOverlay = () => {
    const entityId = newOverlayEntity.trim()
    const name = newOverlayName.trim() || entityId
    if (!entityId.startsWith('calendar.') || entityId.length <= 9) {
      addToast('error', t('household.overlayValidationError'))
      return
    }
    const item: OverlayCalendarConfig = {
      entityId,
      name,
      color: newOverlayColor,
      enabled: true,
      isHolidayCalendar: inferIsHolidayOverlay({ entityId, name }),
    }
    upsertOverlay(item)
    setNewOverlayEntity('calendar.')
    setNewOverlayName('')
    addToast('success', t('household.overlayAddedToast', { name }))
  }

  const weekdayLabels = getWeekdayShorts(language)

  return (
    <div className="space-y-6">
      {/* Section 1: Household Members */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
          <div>
            <h1 className="text-lg font-bold">{t('household.title')}</h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {t('household.subtitlePrefix')}
              <code className="font-mono">calendar.*</code>
              {t('household.subtitleMid')}
              <code className="font-mono">person.*</code>
              {t('household.subtitleSuffix')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreateCalendars && (
              <button
                type="button"
                onClick={() => setShowCreateCalendar((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:border-[#2563EB]/40 hover:bg-[#FFFFFF] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5] dark:hover:bg-[#22252B]"
              >
                <CalendarPlus className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>{t('household.createCalendar')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowInlineCalInput(false)
                setInlineCalName('')
                setIsNewPerson(true)
                setEditingPerson(createBlankPerson())
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <UserPlus className="h-4 w-4" />
              <span>{t('household.addPerson')}</span>
            </button>
          </div>
        </div>

        {showCreateCalendar && canCreateCalendars && (
          <form
            onSubmit={(e) => void handleCreateStandaloneCalendar(e)}
            className="rounded-2xl border border-[#2563EB]/30 bg-[#FFFFFF] p-4 shadow-sm sm:p-5 dark:border-[#3B82F6]/30 dark:bg-[#191B1F]"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarPlus className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <h2 className="text-sm font-bold">{t('household.newCalendarTitle')}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateCalendar(false)}
                aria-label={t('household.closeCalendarFormAria')}
                className="rounded-lg p-1 text-[#71717A] hover:bg-[#F7F7F5] dark:hover:bg-[#22252B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('household.calendarNameLabel')}
                </label>
                <input
                  type="text"
                  value={newCalName}
                  onChange={(e) => setNewCalName(e.target.value)}
                  placeholder={t('household.calendarNamePlaceholder')}
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('household.colorBadgeLabel')}
                </label>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {PERSON_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setNewCalColor(swatch)}
                      aria-label={t('common.colorAria', { hex: swatch })}
                      className={`h-7 w-7 rounded-full border-2 transition-transform ${
                        newCalColor === swatch
                          ? 'scale-110 border-[#18181B] dark:border-white'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateCalendar(false)}
                className="rounded-xl border border-[#E5E4DF] px-3.5 py-2 text-xs font-semibold text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={creatingCal || !newCalName.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                <span>{creatingCal ? t('common.creating') : t('household.createCalendar')}</span>
              </button>
            </div>
          </form>
        )}

        {editingPerson && (
          <div className="rounded-2xl border border-[#2563EB]/40 bg-[#FFFFFF] p-4 shadow-sm sm:p-5 dark:border-[#3B82F6]/40 dark:bg-[#191B1F]">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {isNewPerson
                  ? t('household.newPersonTitle')
                  : t('household.editPersonTitle', { name: editingPerson.name })}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                className="rounded-lg p-1 text-[#71717A] hover:bg-[#F7F7F5] dark:hover:bg-[#22252B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('common.name')}
                  </label>
                  <input
                    type="text"
                    value={editingPerson.name}
                    onChange={(e) =>
                      setEditingPerson({ ...editingPerson, name: e.target.value })
                    }
                    placeholder={t('household.personNamePlaceholder')}
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('household.initialsLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={editingPerson.initials}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        initials: e.target.value.toUpperCase(),
                      })
                    }
                    placeholder="VK"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm uppercase dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                </div>
              </div>

              {/* Color Swatches */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('common.color')}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {PERSON_COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setEditingPerson({ ...editingPerson, color: hex })}
                      className="flex h-8 w-8 items-center justify-center rounded-full border-2"
                      style={{
                        backgroundColor: hex,
                        borderColor:
                          editingPerson.color.toUpperCase() === hex.toUpperCase()
                            ? '#18181B'
                            : 'transparent',
                      }}
                    >
                      {editingPerson.color.toUpperCase() === hex.toUpperCase() && (
                        <Check className="h-4 w-4 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* HA Calendar & Person Mapping */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                    <label className="block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                      {t('household.calendarEntityLabel')}
                    </label>
                    {canCreateCalendars &&
                      (editingPerson.name.trim() ? (
                        <button
                          type="button"
                          disabled={inlineCreatingCal}
                          onClick={() => {
                            const calTitle = t('household.calendarTitlePrefix', {
                              name: editingPerson.name.trim(),
                            })
                            void (async () => {
                              setInlineCreatingCal(true)
                              try {
                                const created = await createCalendar(
                                  calTitle,
                                  editingPerson.color,
                                )
                                if (created) {
                                  setEditingPerson((prev) =>
                                    prev
                                      ? { ...prev, calendarEntityId: created.entityId }
                                      : prev,
                                  )
                                }
                              } finally {
                                setInlineCreatingCal(false)
                              }
                            })()
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB]/10 px-2 py-0.5 text-[11px] font-semibold text-[#2563EB] hover:bg-[#2563EB]/20 disabled:opacity-50 dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span>
                            {inlineCreatingCal
                              ? t('household.creatingShort')
                              : t('household.inlineCreateCalendar', {
                                  name: editingPerson.name.trim(),
                                })}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowInlineCalInput((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB]/10 px-2 py-0.5 text-[11px] font-semibold text-[#2563EB] hover:bg-[#2563EB]/20 dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span>{t('household.inlineCreateCalendarGeneric')}</span>
                        </button>
                      ))}
                  </div>
                  {canCreateCalendars && !editingPerson.name.trim() && showInlineCalInput && (
                    <div className="mb-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={inlineCalName}
                        onChange={(e) => setInlineCalName(e.target.value)}
                        placeholder={t('household.inlineCalendarPlaceholder')}
                        className="min-w-0 flex-1 rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                      />
                      <button
                        type="button"
                        disabled={inlineCreatingCal || !inlineCalName.trim()}
                        onClick={() => {
                          const calTitle = inlineCalName.trim()
                          if (!calTitle) return
                          void (async () => {
                            setInlineCreatingCal(true)
                            try {
                              const created = await createCalendar(
                                calTitle,
                                editingPerson.color,
                              )
                              if (created) {
                                setEditingPerson((prev) =>
                                  prev
                                    ? { ...prev, calendarEntityId: created.entityId }
                                    : prev,
                                )
                                setInlineCalName('')
                                setShowInlineCalInput(false)
                              }
                            } finally {
                              setInlineCreatingCal(false)
                            }
                          })()
                        }}
                        className="rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                      >
                        {inlineCreatingCal ? '…' : t('common.create')}
                      </button>
                    </div>
                  )}
                  {discoveredCalendars.length > 0 && (
                    <select
                      value={
                        discoveredCalendars.some(
                          (c) => c.entityId === editingPerson.calendarEntityId,
                        )
                          ? editingPerson.calendarEntityId
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          setEditingPerson({
                            ...editingPerson,
                            calendarEntityId: e.target.value,
                          })
                        }
                      }}
                      className="mb-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                    >
                      <option value="__custom__">{t('household.manualEntry')}</option>
                      {discoveredCalendars.map((c) => (
                        <option key={c.entityId} value={c.entityId}>
                          {c.friendlyName} ({c.entityId})
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    value={editingPerson.calendarEntityId}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        calendarEntityId: e.target.value,
                      })
                    }
                    placeholder="calendar.schicht_viktor"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('household.personEntityLabel')}
                  </label>
                  {discoveredPersons.length > 0 && (
                    <select
                      value={
                        discoveredPersons.some(
                          (p) => p.entityId === editingPerson.personEntityId,
                        )
                          ? editingPerson.personEntityId
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          setEditingPerson({
                            ...editingPerson,
                            personEntityId: e.target.value,
                          })
                        }
                      }}
                      className="mb-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                    >
                      <option value="__custom__">{t('household.noneOrManual')}</option>
                      {discoveredPersons.map((p) => (
                        <option key={p.entityId} value={p.entityId}>
                          {p.friendlyName} ({p.entityId})
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    value={editingPerson.personEntityId ?? ''}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        personEntityId: e.target.value,
                      })
                    }
                    placeholder="person.viktor"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                </div>
              </div>

              {/* Work Target & Vacation Configuration */}
              {(() => {
                const wc = resolvePersonWorkConfig(editingPerson)
                const dailyHours = resolveDailyTargetHours(wc)
                const ent = resolveAnnualVacationEntitlement(wc, statsYear)
                const yrKey = String(statsYear)
                const carryOver = wc.vacationCarryOverByYear?.[yrKey] ?? 0
                const adj = wc.yearAdjustments?.[yrKey] ?? {}

                return (
                  <div className="space-y-3 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/60 p-3.5 dark:border-[#2C3038] dark:bg-[#111214]/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                        <Clock className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                        <span>{t('household.workAndVacationTitle')}</span>
                      </div>
                      <span className="rounded-md bg-[#2563EB]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#2563EB] tabular-nums dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
                        {t('household.dailyTargetBadge', { hours: formatHours(dailyHours, language) })}
                      </span>
                    </div>

                    {/* Soll-Modus & Targets */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                          {t('household.targetModeLabel')}
                        </label>
                        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#FFFFFF] p-1 border border-[#E5E4DF] dark:border-[#2C3038] dark:bg-[#191B1F]">
                          {[
                            { mode: 'weekly' as const, label: t('household.weeklyTarget') },
                            { mode: 'monthly_fixed' as const, label: t('household.monthlyTarget') },
                          ].map((opt) => (
                            <button
                              key={opt.mode}
                              type="button"
                              onClick={() => updateEditingWorkConfig({ targetMode: opt.mode })}
                              className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                                wc.targetMode === opt.mode
                                  ? 'bg-[#2563EB] text-white'
                                  : 'text-[#52525B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {wc.targetMode === 'weekly' ? (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.targetHoursWeek')}
                            </label>
                            <NumberInput
                              min={0}
                              max={84}
                              fallback={0}
                              value={wc.targetHoursPerWeek}
                              onChange={(val) =>
                                updateEditingWorkConfig({
                                  targetHoursPerWeek: val,
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.targetDaysWeek')}
                            </label>
                            <NumberInput
                              min={0.5}
                              max={7}
                              fallback={1}
                              value={wc.targetDaysPerWeek}
                              onChange={(val) =>
                                updateEditingWorkConfig({
                                  targetDaysPerWeek: val,
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                            />
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.targetHoursMonth')}
                            </label>
                            <NumberInput
                              min={0}
                              max={350}
                              fallback={0}
                              value={wc.targetHoursPerMonth ?? 160}
                              onChange={(val) =>
                                updateEditingWorkConfig({
                                  targetHoursPerMonth: val,
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.targetDaysMonth')}
                            </label>
                            <NumberInput
                              min={1}
                              max={31}
                              fallback={1}
                              integer
                              value={wc.targetDaysPerMonth ?? 20}
                              onChange={(val) =>
                                updateEditingWorkConfig({
                                  targetDaysPerMonth: val,
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    {/* Regular workdays + holiday exclusion flag */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                          {t('household.regularWorkdaysLabel')}
                        </label>
                        <div className="flex flex-wrap gap-1">
                          {[
                            { key: 'monfri', label: t('household.presetMonFri'), days: [1, 2, 3, 4, 5], count: 5 },
                            { key: 'monsat', label: t('household.presetMonSat'), days: [1, 2, 3, 4, 5, 6], count: 6 },
                            { key: 'all', label: t('household.presetShiftAll'), days: [1, 2, 3, 4, 5, 6, 7], count: 5 },
                          ].map((preset) => (
                            <button
                              key={preset.key}
                              type="button"
                              onClick={() =>
                                updateEditingWorkConfig({
                                  workdaysOfWeek: preset.days,
                                  ...(preset.key !== 'all'
                                    ? { targetDaysPerWeek: preset.count }
                                    : {}),
                                })
                              }
                              className="rounded-md border border-[#E5E4DF] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#52525B] hover:border-[#2563EB]/40 dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[1, 2, 3, 4, 5, 6, 7].map((iso) => {
                          const active = wc.workdaysOfWeek.includes(iso)
                          return (
                            <button
                              key={iso}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? wc.workdaysOfWeek.filter((d) => d !== iso)
                                  : [...wc.workdaysOfWeek, iso].sort((a, b) => a - b)
                                if (next.length > 0) {
                                  updateEditingWorkConfig({ workdaysOfWeek: next })
                                }
                              }}
                              className={`h-8 w-10 rounded-lg border text-xs font-semibold transition ${
                                active
                                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                  : 'border-[#E5E4DF] bg-[#FFFFFF] text-[#52525B] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'
                              }`}
                            >
                              {weekdayLabels[iso - 1]}
                            </button>
                          )
                        })}
                      </div>

                      <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        <input
                          type="checkbox"
                          checked={wc.excludeOverlayHolidaysFromTarget}
                          onChange={(e) =>
                            updateEditingWorkConfig({
                              excludeOverlayHolidaysFromTarget: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded accent-[#2563EB]"
                        />
                        <span>{t('household.excludeHolidays')}</span>
                      </label>
                    </div>

                    {/* Vacation config */}
                    <div className="space-y-2 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                          {t('household.vacationAccountTitle', { year: statsYear })}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {t('household.entitlementBadge', {
                            days: formatDays(ent.totalDays, false, language),
                            hours: formatHours(ent.totalHours, language),
                          })}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            {t('household.vacationUnitLabel')}
                          </label>
                          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-1 dark:border-[#2C3038] dark:bg-[#191B1F]">
                            {[
                              { unit: 'days' as const, label: t('common.days') },
                              { unit: 'hours' as const, label: t('common.hours') },
                            ].map((opt) => (
                              <button
                                key={opt.unit}
                                type="button"
                                onClick={() => updateEditingWorkConfig({ vacationUnit: opt.unit })}
                                className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                                  wc.vacationUnit === opt.unit
                                    ? 'bg-[#2563EB] text-white'
                                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            {t('household.annualVacationDays')}
                          </label>
                          <NumberInput
                            min={0}
                            max={60}
                            fallback={0}
                            value={wc.annualVacationBaseDays}
                            onChange={(val) =>
                              updateEditingWorkConfig({
                                annualVacationBaseDays: val,
                              })
                            }
                            className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            {t('household.carryOverDays')}
                          </label>
                          <NumberInput
                            min={0}
                            max={60}
                            fallback={0}
                            value={carryOver}
                            onChange={(val) =>
                              updateEditingWorkConfig({
                                vacationCarryOverByYear: {
                                  ...(wc.vacationCarryOverByYear ?? {}),
                                  [yrKey]: val,
                                },
                              })
                            }
                            className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                          <input
                            type="checkbox"
                            checked={wc.autoScaleVacationByWorkdays}
                            onChange={(e) =>
                              updateEditingWorkConfig({
                                autoScaleVacationByWorkdays: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded accent-[#2563EB]"
                          />
                          <span>
                            {t('household.autoScaleVacation', { days: wc.targetDaysPerWeek })}
                          </span>
                        </label>

                        {wc.vacationUnit === 'hours' && (
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.manualHoursOverride')}
                            </label>
                            <NumberInput
                              allowEmpty
                              min={0}
                              max={600}
                              value={wc.annualVacationHoursOverride}
                              placeholder={String(ent.baseHours)}
                              onChange={(val) =>
                                updateEditingWorkConfig({
                                  annualVacationHoursOverride: val,
                                })
                              }
                              className="w-24 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2 py-1 font-mono text-xs tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Wage & Overtime (optional) */}
                    <div className="space-y-2.5 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                          <Euro className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{t('household.wageTitle')}</span>
                        </div>
                        {typeof wc.hourlyWage === 'number' && wc.hourlyWage > 0 && (
                          <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                            {formatCurrency(wc.hourlyWage, language)}/h ·{' '}
                            {getOvertimeHandlingLabel(
                              wc.overtimeHandling ?? 'time_account',
                              true,
                              language,
                            )}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            {t('household.hourlyWageLabel')}
                          </label>
                          <NumberInput
                            allowEmpty
                            min={0}
                            max={500}
                            value={wc.hourlyWage}
                            placeholder={t('household.hourlyWagePlaceholder')}
                            aria-label={t('household.hourlyWageAria')}
                            onChange={(val) =>
                              updateEditingWorkConfig({
                                hourlyWage: val,
                              })
                            }
                            className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                          />
                          <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                            {t('household.hourlyWageHint')}
                          </p>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            {t('household.overtimeMonthEndLabel')}
                          </label>
                          <div className="grid grid-cols-1 gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-1 sm:grid-cols-3 dark:border-[#2C3038] dark:bg-[#191B1F]">
                            {(['time_account', 'payout', 'unpaid'] as OvertimeHandlingMode[]).map(
                              (mode) => {
                                const active =
                                  (wc.overtimeHandling ?? 'time_account') === mode
                                return (
                                  <button
                                    key={mode}
                                    type="button"
                                    onClick={() =>
                                      updateEditingWorkConfig({ overtimeHandling: mode })
                                    }
                                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                                      active
                                        ? 'bg-[#2563EB] text-white'
                                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                                    }`}
                                  >
                                    {getOvertimeHandlingLabel(mode, true, language)}
                                  </button>
                                )
                              },
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                            {(wc.overtimeHandling ?? 'time_account') === 'payout'
                              ? t('household.overtimeHintPayout')
                              : (wc.overtimeHandling ?? 'time_account') === 'unpaid'
                                ? t('household.overtimeHintUnpaid')
                                : t('household.overtimeHintAccount')}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Advanced rules & mid-year starting balances */}
                    <div className="border-t border-[#E5E4DF] pt-2 dark:border-[#2C3038]">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedWorkRules((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                      >
                        {showAdvancedWorkRules ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>{t('household.advancedRulesToggle', { year: statsYear })}</span>
                      </button>

                      {showAdvancedWorkRules && (
                        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.absenceCreditLabel')}
                            </label>
                            <select
                              value={wc.absenceCreditMode}
                              onChange={(e) =>
                                updateEditingWorkConfig({
                                  absenceCreditMode:
                                    e.target.value === 'none' ? 'none' : 'daily_target',
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#191B1F]"
                            >
                              <option value="daily_target">
                                {t('household.absenceCreditDaily')}
                              </option>
                              <option value="none">{t('household.absenceCreditNone')}</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              {t('household.nightShiftBoundaryLabel')}
                            </label>
                            <select
                              value={wc.nightShiftBoundaryMode}
                              onChange={(e) =>
                                updateEditingWorkConfig({
                                  nightShiftBoundaryMode:
                                    e.target.value === 'split_midnight'
                                      ? 'split_midnight'
                                      : 'start_day',
                                })
                              }
                              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#191B1F]"
                            >
                              <option value="start_day">{t('household.nightShiftStartDay')}</option>
                              <option value="split_midnight">
                                {t('household.nightShiftSplitMidnight')}
                              </option>
                            </select>
                          </div>

                          <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                                {t('household.overtimeCarryOverLabel')}
                              </label>
                              <NumberInput
                                allowNegative
                                fallback={0}
                                value={adj.overtimeCarryOverHours ?? 0}
                                onChange={(val) =>
                                  updateEditingWorkConfig({
                                    yearAdjustments: {
                                      ...(wc.yearAdjustments ?? {}),
                                      [yrKey]: {
                                        ...adj,
                                        overtimeCarryOverHours: val,
                                      },
                                    },
                                  })
                                }
                                className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                                {t('household.vacationUsedOffsetLabel')}
                              </label>
                              <NumberInput
                                min={0}
                                fallback={0}
                                value={adj.vacationUsedOffset ?? 0}
                                onChange={(val) =>
                                  updateEditingWorkConfig({
                                    yearAdjustments: {
                                      ...(wc.yearAdjustments ?? {}),
                                      [yrKey]: {
                                        ...adj,
                                        vacationUsedOffset: val,
                                      },
                                    },
                                  })
                                }
                                className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                                {t('household.sickDaysOffsetLabel')}
                              </label>
                              <NumberInput
                                min={0}
                                fallback={0}
                                integer
                                value={adj.sickDaysOffset ?? 0}
                                onChange={(val) =>
                                  updateEditingWorkConfig({
                                    yearAdjustments: {
                                      ...(wc.yearAdjustments ?? {}),
                                      [yrKey]: {
                                        ...adj,
                                        sickDaysOffset: val,
                                      },
                                    },
                                  })
                                }
                                className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingPerson(null)}
                  className="rounded-xl border border-[#E5E4DF] px-4 py-2 text-xs font-semibold text-[#52525B] dark:border-[#2C3038] dark:text-[#A1A1AA]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleSavePerson}
                  className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  {t('household.savePerson')}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {config.persons.map((person) => {
            const wc = resolvePersonWorkConfig(person)
            const ent = resolveAnnualVacationEntitlement(wc, statsYear)
            const sollText =
              wc.targetMode === 'monthly_fixed'
                ? t('household.targetPerMonth', {
                    hours: formatHours(wc.targetHoursPerMonth ?? 160, language),
                  })
                : t('household.targetPerWeek', {
                    hours: formatHours(wc.targetHoursPerWeek, language),
                    days: wc.targetDaysPerWeek,
                  })
            const vacText =
              wc.vacationUnit === 'hours'
                ? t('household.vacSuffix', { value: formatHours(ent.totalHours, language) })
                : t('household.vacSuffix', { value: formatDays(ent.totalDays, true, language) })

            const calendarMissing =
              connection.mode !== 'demo' &&
              discoveredCalendars.length > 0 &&
              (!person.calendarEntityId ||
                !discoveredCalendars.some(
                  (c) =>
                    c.entityId.toLowerCase() ===
                    person.calendarEntityId.trim().toLowerCase(),
                ))

            return (
              <div
                key={person.id}
                className={`flex flex-col gap-2.5 rounded-2xl border p-4 ${
                  calendarMissing
                    ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/70 dark:bg-rose-950/20'
                    : 'border-[#E5E4DF] bg-[#FFFFFF] dark:border-[#2C3038] dark:bg-[#191B1F]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                      style={{ backgroundColor: person.color }}
                    >
                      {person.initials}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold">{person.name}</div>
                      <div
                        className={`truncate font-mono text-xs ${
                          calendarMissing
                            ? 'font-semibold text-rose-700 dark:text-rose-300'
                            : 'text-[#52525B] dark:text-[#A1A1AA]'
                        }`}
                      >
                        {person.calendarEntityId || t('household.noCalendarAssigned')}
                      </div>
                      {person.personEntityId && (
                        <div className="truncate font-mono text-[11px] text-[#71717A] dark:text-[#71717A]">
                          {t('household.presencePrefix', { entityId: person.personEntityId })}
                        </div>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex items-center gap-1 rounded-md bg-[#F7F7F5] px-2 py-0.5 font-mono text-[11px] text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]">
                          <Clock className="h-3 w-3 text-[#2563EB] dark:text-[#60A5FA]" />
                          <span>
                            {sollText} · {vacText}
                          </span>
                        </div>
                        {typeof wc.hourlyWage === 'number' && wc.hourlyWage > 0 ? (
                          <div className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                            <Euro className="h-3 w-3" />
                            <span>
                              {formatCurrency(wc.hourlyWage, language)}/h ·{' '}
                              {t('household.overtimeShortPrefix', {
                                mode: getOvertimeHandlingLabel(
                                  wc.overtimeHandling ?? 'time_account',
                                  true,
                                  language,
                                ),
                              })}
                            </span>
                          </div>
                        ) : (
                          (wc.overtimeHandling ?? 'time_account') !== 'time_account' && (
                            <div className="inline-flex items-center gap-1 rounded-md bg-[#F7F7F5] px-2 py-0.5 font-mono text-[11px] text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]">
                              <span>
                                {t('household.overtimeShortPrefix', {
                                  mode: getOvertimeHandlingLabel(
                                    wc.overtimeHandling ?? 'time_account',
                                    true,
                                    language,
                                  ),
                                })}
                              </span>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewPerson(false)
                        setEditingPerson({
                          ...person,
                          workConfig: resolvePersonWorkConfig(person),
                        })
                      }}
                      aria-label={t('household.editPersonAria', { name: person.name })}
                      className="rounded-lg border border-[#E5E4DF] p-2 text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deletePerson(person.id)
                        addToast('info', t('household.personDeletedToast', { name: person.name }))
                      }}
                      aria-label={t('household.deletePersonAria', { name: person.name })}
                      className="rounded-lg border border-[#E5E4DF] p-2 text-[#71717A] hover:border-rose-300 hover:text-rose-600 dark:border-[#2C3038]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {calendarMissing && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300/80 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                    <span>
                      {t('household.calendarMissingText')}
                      <code className="font-mono">{person.calendarEntityId || '—'}</code>
                      {t('household.calendarMissingAfter')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewPerson(false)
                        setEditingPerson({
                          ...person,
                          workConfig: resolvePersonWorkConfig(person),
                        })
                      }}
                      className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                    >
                      {t('household.fixCalendar')}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* Section 1b: SchichtPlan-managed Home Assistant Calendars */}
      {managedCalendars.length > 0 && (
        <section className="space-y-3">
          <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <h2 className="text-base font-bold">{t('household.managedCalendarsTitle')}</h2>
              </div>
              {canCreateCalendars && !showCreateCalendar && (
                <button
                  type="button"
                  onClick={() => setShowCreateCalendar(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold text-[#18181B] hover:border-[#2563EB]/40 dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('common.new')}</span>
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {t('household.managedCalendarsDesc')}
              <code className="font-mono">calendar.*</code>).
            </p>

            <div className="mt-3 space-y-2">
              {managedCalendars.map((cal) => {
                const assignedPersons = config.persons.filter(
                  (p) => p.calendarEntityId === cal.entityId,
                )
                const isConfirming = confirmDeleteCalId === cal.entityId
                return (
                  <div
                    key={cal.entityId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/60 px-3 py-2.5 dark:border-[#2C3038] dark:bg-[#111214]"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: cal.color ?? '#2563EB' }}
                      />
                      <div>
                        <div className="text-xs font-bold">{cal.name}</div>
                        <div className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          {cal.entityId}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          assignedPersons.length > 0
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#E5E4DF]/70 text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                        }`}
                      >
                        {assignedPersons.length > 0
                          ? t('household.assignedTo', {
                              names: assignedPersons.map((p) => p.name).join(', '),
                            })
                          : t('household.unassigned')}
                      </span>

                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void deleteManagedCalendar(cal.entityId).then(() =>
                                setConfirmDeleteCalId(null),
                              )
                            }}
                            className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                          >
                            {t('household.confirmDelete')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCalId(null)}
                            aria-label={t('household.cancelDeleteAria')}
                            className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#71717A] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:hover:bg-[#22252B]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCalId(cal.entityId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] px-2.5 py-1.5 text-xs font-medium text-[#71717A] hover:border-rose-300 hover:text-rose-600 dark:border-[#2C3038] dark:text-[#A1A1AA]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t('common.delete')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Read-Only Overlay Calendars */}
      <section className="space-y-3">
        <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-bold">
              {t('household.overlaysTitle')}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            {t('household.overlaysDesc')}
          </p>

          {/* Existing Overlays */}
          <div className="mt-3 space-y-2">
            {config.overlays.map((ov) => (
              <div
                key={ov.entityId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/60 px-3 py-2.5 dark:border-[#2C3038] dark:bg-[#111214]"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: ov.color }}
                  />
                  <div>
                    <div className="text-xs font-bold">{ov.name}</div>
                    <div className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      {ov.entityId}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      upsertOverlay({
                        ...ov,
                        isHolidayCalendar: !inferIsHolidayOverlay(ov),
                      })
                    }
                    title={t('household.holidayTooltip')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      inferIsHolidayOverlay(ov)
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'border-[#E5E4DF] bg-white text-[#71717A] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <span>
                      {t('household.holidayBadge', {
                        value: inferIsHolidayOverlay(ov) ? t('common.yes') : t('common.no'),
                      })}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => upsertOverlay({ ...ov, enabled: !ov.enabled })}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      ov.enabled
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-[#E5E4DF] bg-white text-[#71717A] dark:border-[#2C3038] dark:bg-[#191B1F]'
                    }`}
                  >
                    {ov.enabled ? (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span>{t('common.active')}</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>{t('common.off')}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteOverlay(ov.entityId)}
                    aria-label={t('household.removeOverlayAria', { name: ov.name })}
                    className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#71717A] hover:text-rose-600 dark:border-[#2C3038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add Overlay */}
          <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[#E5E4DF] pt-3 sm:grid-cols-12 dark:border-[#2C3038]">
            <div className="sm:col-span-5">
              {discoveredCalendars.length > 0 ? (
                <select
                  value={newOverlayEntity}
                  onChange={(e) => {
                    const val = e.target.value
                    setNewOverlayEntity(val)
                    const found = discoveredCalendars.find((c) => c.entityId === val)
                    if (found && !newOverlayName) setNewOverlayName(found.friendlyName)
                  }}
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                >
                  <option value="calendar.">{t('household.selectOverlayPlaceholder')}</option>
                  {discoveredCalendars.map((c) => (
                    <option key={c.entityId} value={c.entityId}>
                      {c.friendlyName} ({c.entityId})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={newOverlayEntity}
                  onChange={(e) => setNewOverlayEntity(e.target.value)}
                  placeholder="calendar.schulferien_bayern"
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-xs dark:border-[#2C3038] dark:bg-[#111214]"
                />
              )}
            </div>
            <div className="sm:col-span-4">
              <input
                type="text"
                value={newOverlayName}
                onChange={(e) => setNewOverlayName(e.target.value)}
                placeholder={t('household.overlayNamePlaceholder')}
                className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-3">
              <input
                type="color"
                value={newOverlayColor}
                onChange={(e) => setNewOverlayColor(e.target.value)}
                className="h-9 w-10 cursor-pointer rounded-lg border border-[#E5E4DF] bg-transparent p-0.5 dark:border-[#2C3038]"
                aria-label={t('household.overlayColorAria')}
              />
              <button
                type="button"
                onClick={handleAddOverlay}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#18181B] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#F4F4F5] dark:text-[#111214]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('common.add')}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
