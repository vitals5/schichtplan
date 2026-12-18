import { useState } from 'react'
import { Check, Eye, EyeOff, Pencil, Plus, Sparkles, Trash2, UserPlus, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { PERSON_COLOR_SWATCHES } from '../data/defaults'
import type { HouseholdPerson, OverlayCalendarConfig } from '../types'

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
  }
}

export function HouseholdView() {
  const {
    config,
    discoveredCalendars,
    discoveredPersons,
    upsertPerson,
    deletePerson,
    upsertOverlay,
    deleteOverlay,
    addToast,
  } = useApp()

  const [editingPerson, setEditingPerson] = useState<HouseholdPerson | null>(null)
  const [isNewPerson, setIsNewPerson] = useState(false)

  const [newOverlayEntity, setNewOverlayEntity] = useState('calendar.')
  const [newOverlayName, setNewOverlayName] = useState('')
  const [newOverlayColor, setNewOverlayColor] = useState('#D97706')

  const handleSavePerson = () => {
    if (!editingPerson) return
    const name = editingPerson.name.trim()
    const cal = editingPerson.calendarEntityId.trim()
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
              Ordne jeder Person einen eigenen Home Assistant{' '}
              <code className="font-mono">local_calendar</code> und optional eine{' '}
              <code className="font-mono">person.*</code>-Entität für die Präsenz-Erkennung zu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsNewPerson(true)
              setEditingPerson(createBlankPerson())
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            <UserPlus className="h-4 w-4" />
            <span>Person anlegen</span>
          </button>
        </div>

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
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    HA Kalender-Entität (calendar.*)
                  </label>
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
          {config.persons.map((person) => (
            <div
              key={person.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: person.color }}
                >
                  {person.initials}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold">{person.name}</div>
                  <div className="truncate font-mono text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {person.calendarEntityId}
                  </div>
                  {person.personEntityId && (
                    <div className="truncate font-mono text-[11px] text-[#71717A] dark:text-[#71717A]">
                      Präsenz: {person.personEntityId}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsNewPerson(false)
                    setEditingPerson({ ...person })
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
          ))}
        </div>
      </section>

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

                <div className="flex items-center gap-2">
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
