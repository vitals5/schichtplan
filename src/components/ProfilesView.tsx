import { useState } from 'react'
import { Car, Check, Home, Moon, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { PROFILE_COLOR_SWATCHES } from '../data/defaults'
import type { ShiftProfile } from '../types'
import { hexToRgba } from '../utils/colors'
import { isNightShiftTimes } from '../utils/timezone'

function createBlankProfile(): ShiftProfile {
  return {
    id: `prof_${Date.now().toString(36)}`,
    name: '',
    shortCode: '',
    color: '#2563EB',
    isAllDay: false,
    startTime: '08:00',
    endTime: '16:30',
    isNightShift: false,
    commuteBeforeMin: 20,
    commuteAfterMin: 20,
    isHomePresence: false,
  }
}

export function ProfilesView() {
  const { config, upsertProfile, deleteProfile, addToast } = useApp()
  const [editing, setEditing] = useState<ShiftProfile | null>(null)
  const [isNew, setIsNew] = useState(false)

  const openNew = () => {
    setIsNew(true)
    setEditing(createBlankProfile())
  }

  const openEdit = (profile: ShiftProfile) => {
    setIsNew(false)
    setEditing({ ...profile })
  }

  const handleSave = () => {
    if (!editing) return
    const name = editing.name.trim()
    const shortCode = editing.shortCode.trim().toUpperCase().slice(0, 3)
    if (!name || !shortCode) {
      addToast('error', 'Bitte Name und Kürzel (1–3 Zeichen) angeben.')
      return
    }
    const night = editing.isAllDay
      ? false
      : isNightShiftTimes(editing.startTime, editing.endTime)

    upsertProfile({
      ...editing,
      name,
      shortCode,
      isNightShift: night,
      commuteBeforeMin: editing.isAllDay ? 0 : Math.max(0, editing.commuteBeforeMin),
      commuteAfterMin: editing.isAllDay ? 0 : Math.max(0, editing.commuteAfterMin),
      startTime: editing.isAllDay ? undefined : (editing.startTime ?? '06:00'),
      endTime: editing.isAllDay ? undefined : (editing.endTime ?? '14:00'),
    })
    addToast('success', `Profil "${name}" gespeichert.`)
    setEditing(null)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div>
          <h1 className="text-lg font-bold">Schichtprofile &amp; Vorlagen</h1>
          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
            Definiere Arbeitszeiten, Fahrzeit-Puffer und Anwesenheits-Flag (isHomePresence) für Etappe 2.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          <span>Neues Profil</span>
        </button>
      </div>

      {/* Edit / Create Form */}
      {editing && (
        <div className="rounded-2xl border border-[#2563EB]/40 bg-[#FFFFFF] p-4 shadow-sm sm:p-5 dark:border-[#3B82F6]/40 dark:bg-[#191B1F]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold">
              {isNew ? 'Neues Schichtprofil anlegen' : `Profil bearbeiten: ${editing.name}`}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F7F7F5] dark:hover:bg-[#22252B]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Profilname
                </label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="z. B. Frühschicht, Urlaub (zu Hause)"
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Kürzel (1–3 Zeichen)
                </label>
                <input
                  type="text"
                  maxLength={3}
                  value={editing.shortCode}
                  onChange={(e) =>
                    setEditing({ ...editing, shortCode: e.target.value.toUpperCase() })
                  }
                  placeholder="z. B. F"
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
                {PROFILE_COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setEditing({ ...editing, color: hex })}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-2 transition"
                    style={{
                      backgroundColor: hex,
                      borderColor:
                        editing.color.toUpperCase() === hex.toUpperCase()
                          ? '#18181B'
                          : 'transparent',
                    }}
                    aria-label={`Farbe ${hex}`}
                  >
                    {editing.color.toUpperCase() === hex.toUpperCase() && (
                      <Check className="h-4 w-4 text-white" />
                    )}
                  </button>
                ))}
                <input
                  type="color"
                  value={editing.color}
                  onChange={(e) => setEditing({ ...editing, color: e.target.value })}
                  className="h-8 w-10 cursor-pointer rounded border border-[#E5E4DF] bg-transparent p-0.5 dark:border-[#2C3038]"
                  aria-label="Benutzerdefinierte Hex-Farbe"
                />
              </div>
            </div>

            {/* Toggles */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5E4DF] p-3 text-xs dark:border-[#2C3038]">
                <input
                  type="checkbox"
                  checked={editing.isAllDay}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      isAllDay: e.target.checked,
                      startTime: e.target.checked ? undefined : (editing.startTime ?? '06:00'),
                      endTime: e.target.checked ? undefined : (editing.endTime ?? '14:00'),
                    })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />
                <div>
                  <div className="font-bold">Ganztägiges Ereignis</div>
                  <div className="text-[#71717A] dark:text-[#A1A1AA]">
                    Für Urlaub, Frei oder Krankheit (ohne Uhrzeiten).
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5E4DF] p-3 text-xs dark:border-[#2C3038]">
                <input
                  type="checkbox"
                  checked={editing.isHomePresence}
                  onChange={(e) =>
                    setEditing({ ...editing, isHomePresence: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#059669]"
                />
                <div>
                  <div className="font-bold">Person zu Hause (isHomePresence)</div>
                  <div className="text-[#71717A] dark:text-[#A1A1AA]">
                    Aktiv bei Homeoffice, Urlaub zu Hause oder Krank (Heizung Komfort).
                  </div>
                </div>
              </label>
            </div>

            {/* Times & Commute */}
            {!editing.isAllDay && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      Arbeitsbeginn
                    </label>
                    <input
                      type="time"
                      value={editing.startTime ?? '06:00'}
                      onChange={(e) =>
                        setEditing({ ...editing, startTime: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      Arbeitsende
                    </label>
                    <input
                      type="time"
                      value={editing.endTime ?? '14:00'}
                      onChange={(e) => setEditing({ ...editing, endTime: e.target.value })}
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      Anfahrt (Min.)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={editing.commuteBeforeMin}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          commuteBeforeMin: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      Rückfahrt (Min.)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={editing.commuteAfterMin}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          commuteAfterMin: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                  </div>
                </div>

                {isNightShiftTimes(editing.startTime, editing.endTime) && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E]/12 px-3 py-1.5 text-xs font-medium text-[#0F766E] dark:text-teal-300">
                    <Moon className="h-3.5 w-3.5" />
                    <span>
                      Nachtschicht automatisch erkannt (Endzeit ≤ Startzeit → Event läuft über Mitternacht bis zum Folgetag)
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-[#E5E4DF] px-4 py-2 text-xs font-semibold text-[#52525B] dark:border-[#2C3038] dark:text-[#A1A1AA]"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Profil speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profiles Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {config.profiles.map((profile) => {
          const isNight =
            !profile.isAllDay &&
            (profile.isNightShift ||
              isNightShiftTimes(profile.startTime, profile.endTime))

          return (
            <div
              key={profile.id}
              className="flex flex-col justify-between rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold text-white"
                      style={{ backgroundColor: profile.color }}
                    >
                      {profile.shortCode}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">{profile.name}</h3>
                      <p className="font-mono text-xs text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
                        {profile.isAllDay
                          ? 'Ganztägig'
                          : `${profile.startTime} – ${profile.endTime}${isNight ? ' (+1 Tag)' : ''}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(profile)}
                      aria-label={`Profil ${profile.name} bearbeiten`}
                      className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteProfile(profile.id)
                        addToast('info', `Profil "${profile.name}" entfernt.`)
                      }}
                      aria-label={`Profil ${profile.name} löschen`}
                      className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#71717A] hover:border-rose-300 hover:text-rose-600 dark:border-[#2C3038] dark:hover:bg-[#22252B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {isNight && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium"
                      style={{
                        backgroundColor: hexToRgba('#0F766E', 0.14),
                        color: '#0F766E',
                      }}
                    >
                      <Moon className="h-3 w-3" />
                      Nachtschicht
                    </span>
                  )}

                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                      profile.isHomePresence
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    <Home className="h-3 w-3" />
                    {profile.isHomePresence
                      ? 'Zu Hause (Komfort)'
                      : 'Abwesend (Absenkung)'}
                  </span>

                  {!profile.isAllDay &&
                    (profile.commuteBeforeMin > 0 || profile.commuteAfterMin > 0) && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#F7F7F5] px-2 py-0.5 font-mono text-[#52525B] tabular-nums dark:bg-[#22252B] dark:text-[#A1A1AA]">
                        <Car className="h-3 w-3" />
                        -{profile.commuteBeforeMin}m / +{profile.commuteAfterMin}m
                      </span>
                    )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
