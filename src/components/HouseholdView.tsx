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
import {
  formatCurrencyDe,
  formatDaysDe,
  formatHoursDe,
  getOvertimeHandlingLabel,
  resolveAnnualVacationEntitlement,
  resolveDailyTargetHours,
  resolvePersonWorkConfig,
} from '../utils/workStats'
import { NumberInput } from './NumberInput'

const ISO_WEEKDAYS: Array<{ iso: number; label: string }> = [
  { iso: 1, label: 'Mo' },
  { iso: 2, label: 'Di' },
  { iso: 3, label: 'Mi' },
  { iso: 4, label: 'Do' },
  { iso: 5, label: 'Fr' },
  { iso: 6, label: 'Sa' },
  { iso: 7, label: 'So' },
]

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
      addToast('error', 'Bitte Namen und eine gültige calendar.* Entitäts-ID angeben.')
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
    addToast('success', `Bewohner "${name}" gespeichert.`)
    setEditingPerson(null)
  }

  const handleAddOverlay = () => {
    const entityId = newOverlayEntity.trim()
    const name = newOverlayName.trim() || entityId
    if (!entityId.startsWith('calendar.') || entityId.length <= 9) {
      addToast('error', 'Bitte eine gültige calendar.* Entitäts-ID eingeben.')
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
    addToast('success', `Overlay "${name}" hinzugefügt.`)
  }

  return (
    <div className="space-y-6">
      {/* Section 1: Household Members */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
          <div>
            <h1 className="text-lg font-bold">Haushaltsmitglieder</h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Ordne jeder Person einen eigenen Home-Assistant-Kalender (
              <code className="font-mono">calendar.*</code>) und optional eine{' '}
              <code className="font-mono">person.*</code>-Entität für die Präsenz-Erkennung zu.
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
                <span>Kalender anlegen</span>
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
              <span>Person anlegen</span>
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
                <h2 className="text-sm font-bold">Neuen Home-Assistant-Kalender anlegen</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateCalendar(false)}
                aria-label="Kalender-Formular schließen"
                className="rounded-lg p-1 text-[#71717A] hover:bg-[#F7F7F5] dark:hover:bg-[#22252B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Kalendername
                </label>
                <input
                  type="text"
                  value={newCalName}
                  onChange={(e) => setNewCalName(e.target.value)}
                  placeholder="z. B. Schicht Lisa"
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Farbkennzeichnung
                </label>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {PERSON_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setNewCalColor(swatch)}
                      aria-label={`Farbe ${swatch}`}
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
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={creatingCal || !newCalName.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                <span>{creatingCal ? 'Wird angelegt…' : 'Kalender anlegen'}</span>
              </button>
            </div>
          </form>
        )}

        {editingPerson && (
          <div className="rounded-2xl border border-[#2563EB]/40 bg-[#FFFFFF] p-4 shadow-sm sm:p-5 dark:border-[#3B82F6]/40 dark:bg-[#191B1F]">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {isNewPerson
                  ? 'Neuen Bewohner hinzufügen'
                  : `Bewohner bearbeiten: ${editingPerson.name}`}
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
                    Name
                  </label>
                  <input
                    type="text"
                    value={editingPerson.name}
                    onChange={(e) =>
                      setEditingPerson({ ...editingPerson, name: e.target.value })
                    }
                    placeholder="z. B. Viktor"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    Kürzel / Initialen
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
                  Farbe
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
                      HA Kalender-Entität (calendar.*)
                    </label>
                    {canCreateCalendars &&
                      (editingPerson.name.trim() ? (
                        <button
                          type="button"
                          disabled={inlineCreatingCal}
                          onClick={() => {
                            const calTitle = `Schicht ${editingPerson.name.trim()}`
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
                              ? 'Lege an…'
                              : `+ Kalender „Schicht ${editingPerson.name.trim()}“ anlegen`}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowInlineCalInput((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB]/10 px-2 py-0.5 text-[11px] font-semibold text-[#2563EB] hover:bg-[#2563EB]/20 dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span>+ Neuen Kalender anlegen</span>
                        </button>
                      ))}
                  </div>
                  {canCreateCalendars && !editingPerson.name.trim() && showInlineCalInput && (
                    <div className="mb-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={inlineCalName}
                        onChange={(e) => setInlineCalName(e.target.value)}
                        placeholder="z. B. Schicht Anna"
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
                        {inlineCreatingCal ? '…' : 'Anlegen'}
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
                      <option value="__custom__">Manuelle Eingabe…</option>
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
                    HA Person-Entität (optional, Präsenz)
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
                      <option value="__custom__">Keine / manuell…</option>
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
                        <span>Arbeitszeit &amp; Urlaub (Soll)</span>
                      </div>
                      <span className="rounded-md bg-[#2563EB]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#2563EB] tabular-nums dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
                        Tagessoll: {formatHoursDe(dailyHours)}
                      </span>
                    </div>

                    {/* Soll-Modus & Targets */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                          Soll-Berechnung
                        </label>
                        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#FFFFFF] p-1 border border-[#E5E4DF] dark:border-[#2C3038] dark:bg-[#191B1F]">
                          {[
                            { mode: 'weekly' as const, label: 'Wochensoll' },
                            { mode: 'monthly_fixed' as const, label: 'Monatssoll' },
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
                              Soll-Stunden / Woche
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
                              Soll-Tage / Woche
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
                              Soll-Stunden / Monat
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
                              Soll-Tage / Monat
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

                    {/* Regel-Arbeitstage + Feiertags-Flag */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                          Regel-Arbeitstage (für Soll &amp; Urlaubsverbrauch)
                        </label>
                        <div className="flex flex-wrap gap-1">
                          {[
                            { label: 'Mo–Fr', days: [1, 2, 3, 4, 5], count: 5 },
                            { label: 'Mo–Sa', days: [1, 2, 3, 4, 5, 6], count: 6 },
                            { label: 'Schicht Mo–So', days: [1, 2, 3, 4, 5, 6, 7], count: 5 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                updateEditingWorkConfig({
                                  workdaysOfWeek: preset.days,
                                  ...(preset.label !== 'Schicht Mo–So'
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
                        {ISO_WEEKDAYS.map((wd) => {
                          const active = wc.workdaysOfWeek.includes(wd.iso)
                          return (
                            <button
                              key={wd.iso}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? wc.workdaysOfWeek.filter((d) => d !== wd.iso)
                                  : [...wc.workdaysOfWeek, wd.iso].sort((a, b) => a - b)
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
                              {wd.label}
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
                        <span>Feiertage aus Overlay-Kalendern vom Soll &amp; Urlaub abziehen</span>
                      </label>
                    </div>

                    {/* Urlaubs-Konfiguration */}
                    <div className="space-y-2 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                          Urlaubskonto ({statsYear})
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Anspruch: {formatDaysDe(ent.totalDays)} ({formatHoursDe(ent.totalHours)})
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            Urlaubs-Einheit
                          </label>
                          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-1 dark:border-[#2C3038] dark:bg-[#191B1F]">
                            {[
                              { unit: 'days' as const, label: 'Tage' },
                              { unit: 'hours' as const, label: 'Stunden' },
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
                            Jahresurlaub (Basis-Tage)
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
                            Resturlaub Vorjahr (Tage)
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
                            Automatisch an Soll-Tage/Woche skalieren (Basis × {wc.targetDaysPerWeek}/5)
                          </span>
                        </label>

                        {wc.vacationUnit === 'hours' && (
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                              Manuelle Stunden-Vorgabe (optional):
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

                    {/* Vergütung & Überstunden (optional) */}
                    <div className="space-y-2.5 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                          <Euro className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Vergütung &amp; Überstunden (optional)</span>
                        </div>
                        {typeof wc.hourlyWage === 'number' && wc.hourlyWage > 0 && (
                          <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                            {formatCurrencyDe(wc.hourlyWage)}/h ·{' '}
                            {getOvertimeHandlingLabel(
                              wc.overtimeHandling ?? 'time_account',
                              true,
                            )}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            Stundenlohn (€ / h, optional)
                          </label>
                          <NumberInput
                            allowEmpty
                            min={0}
                            max={500}
                            value={wc.hourlyWage}
                            placeholder="z. B. 22,50"
                            aria-label="Stundenlohn in Euro pro Stunde"
                            onChange={(val) =>
                              updateEditingWorkConfig({
                                hourlyWage: val,
                              })
                            }
                            className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#191B1F]"
                          />
                          <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                            Leer lassen, wenn kein Monatslohn berechnet werden soll.
                          </p>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                            Überstunden am Monatsende
                          </label>
                          <div className="grid grid-cols-1 gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] p-1 sm:grid-cols-3 dark:border-[#2C3038] dark:bg-[#191B1F]">
                            {(
                              [
                                { mode: 'time_account', label: 'Stundenkonto' },
                                { mode: 'payout', label: 'Ausbezahlen' },
                                { mode: 'unpaid', label: 'Ohne Lohn' },
                              ] as Array<{ mode: OvertimeHandlingMode; label: string }>
                            ).map((opt) => {
                              const active =
                                (wc.overtimeHandling ?? 'time_account') === opt.mode
                              return (
                                <button
                                  key={opt.mode}
                                  type="button"
                                  onClick={() =>
                                    updateEditingWorkConfig({ overtimeHandling: opt.mode })
                                  }
                                  className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                                    active
                                      ? 'bg-[#2563EB] text-white'
                                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                          <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                            {(wc.overtimeHandling ?? 'time_account') === 'payout'
                              ? 'Überstunden werden am Monatsende zusätzlich ausbezahlt und nicht dem Stundenkonto gutgeschrieben.'
                              : (wc.overtimeHandling ?? 'time_account') === 'unpaid'
                                ? 'Überstunden bleiben ohne Lohn und werden am Monatsende nicht auf das Stundenkonto übertragen.'
                                : 'Überstunden kommen am Monatsende auf das Stundenkonto (Monatslohn bis Soll).'}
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
                        <span>Erweiterte Regeln &amp; Startsalden ({statsYear})</span>
                      </button>

                      {showAdvancedWorkRules && (
                        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              Urlaub/Krank im Soll-Saldo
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
                                Tagessoll anrechnen (keine Minusstunden)
                              </option>
                              <option value="none">Nicht anrechnen</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                              Nachtschicht an Wochen-/Monatsgrenzen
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
                              <option value="start_day">Komplett auf Starttag zählen</option>
                              <option value="split_midnight">
                                Um Mitternacht auf Start- &amp; Folgetag teilen
                              </option>
                            </select>
                          </div>

                          <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                                Überstunden-Vortrag (h)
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
                                Genommener Urlaub (Startsaldo T)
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
                                Bisherige Krankentage (Startsaldo)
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
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={handleSavePerson}
                  className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Bewohner speichern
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
                ? `${formatHoursDe(wc.targetHoursPerMonth ?? 160)}/Monat`
                : `${formatHoursDe(wc.targetHoursPerWeek)}/Wo · ${wc.targetDaysPerWeek} T`
            const vacText =
              wc.vacationUnit === 'hours'
                ? `${formatHoursDe(ent.totalHours)} Urlaub`
                : `${formatDaysDe(ent.totalDays, true)} Urlaub`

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
                        {person.calendarEntityId || 'Kein Kalender zugewiesen'}
                      </div>
                      {person.personEntityId && (
                        <div className="truncate font-mono text-[11px] text-[#71717A] dark:text-[#71717A]">
                          Präsenz: {person.personEntityId}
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
                              {formatCurrencyDe(wc.hourlyWage)}/h · ÜS:{' '}
                              {getOvertimeHandlingLabel(
                                wc.overtimeHandling ?? 'time_account',
                                true,
                              )}
                            </span>
                          </div>
                        ) : (
                          (wc.overtimeHandling ?? 'time_account') !== 'time_account' && (
                            <div className="inline-flex items-center gap-1 rounded-md bg-[#F7F7F5] px-2 py-0.5 font-mono text-[11px] text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]">
                              <span>
                                ÜS:{' '}
                                {getOvertimeHandlingLabel(
                                  wc.overtimeHandling ?? 'time_account',
                                  true,
                                )}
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
                      aria-label={`Bewohner ${person.name} bearbeiten`}
                      className="rounded-lg border border-[#E5E4DF] p-2 text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deletePerson(person.id)
                        addToast('info', `Bewohner "${person.name}" entfernt.`)
                      }}
                      aria-label={`Bewohner ${person.name} löschen`}
                      className="rounded-lg border border-[#E5E4DF] p-2 text-[#71717A] hover:border-rose-300 hover:text-rose-600 dark:border-[#2C3038]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {calendarMissing && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300/80 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                    <span>
                      Kalender „<code className="font-mono">{person.calendarEntityId || '—'}</code>“ wurde in Home Assistant nicht gefunden (evtl. gelöscht, umbenannt oder deaktiviert).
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
                      Kalender korrigieren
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
                <h2 className="text-base font-bold">SchichtPlan-Kalender</h2>
              </div>
              {canCreateCalendars && !showCreateCalendar && (
                <button
                  type="button"
                  onClick={() => setShowCreateCalendar(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold text-[#18181B] hover:border-[#2563EB]/40 dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Neu</span>
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Direkt über SchichtPlan angelegte Home-Assistant-Kalender (<code className="font-mono">calendar.*</code>).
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
                          ? `Zugeordnet: ${assignedPersons.map((p) => p.name).join(', ')}`
                          : 'Unzugeordnet'}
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
                            Wirklich löschen?
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCalId(null)}
                            aria-label="Löschen abbrechen"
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
                          <span>Löschen</span>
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

      {/* Section 2: Read-Only Overlay Calendars (Feiertage & Schulferien) */}
      <section className="space-y-3">
        <div className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-bold">
              Feiertage &amp; Schulferien (Read-Only Overlay)
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            Diese Kalender werden rein lesend im Planer markiert und nie verändert — ideal gegen versehentliche Schichtplanung an Feiertagen.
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
                    title="Bestimmt, ob Tage dieses Kalenders vom Arbeitszeit-Soll und Urlaubsverbrauch abgezogen werden"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      inferIsHolidayOverlay(ov)
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'border-[#E5E4DF] bg-white text-[#71717A] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <span>Feiertag: {inferIsHolidayOverlay(ov) ? 'Ja' : 'Nein'}</span>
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
                        <span>Aktiv</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Aus</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteOverlay(ov.entityId)}
                    aria-label={`Overlay ${ov.name} entfernen`}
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
                  <option value="calendar.">Kalender wählen oder unten tippen…</option>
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
                placeholder="Anzeigename (z. B. Schulferien)"
                className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-3">
              <input
                type="color"
                value={newOverlayColor}
                onChange={(e) => setNewOverlayColor(e.target.value)}
                className="h-9 w-10 cursor-pointer rounded-lg border border-[#E5E4DF] bg-transparent p-0.5 dark:border-[#2C3038]"
                aria-label="Overlay Farbe"
              />
              <button
                type="button"
                onClick={handleAddOverlay}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#18181B] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#F4F4F5] dark:text-[#111214]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Hinzufügen</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
