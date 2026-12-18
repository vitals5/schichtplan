import { useState } from 'react'
import { Car, Check, Clock, Home, Moon, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { inferProfileCategory, PROFILE_COLOR_SWATCHES } from '../data/defaults'
import type { ShiftProfile, ShiftProfileCategory } from '../types'
import { hexToRgba } from '../utils/colors'
import { getProfileCategoryLabel } from '../i18n'
import { isNightShiftTimes } from '../utils/timezone'
import { formatHours, round2 } from '../utils/workStats'
import { NumberInput } from './NumberInput'

const CATEGORY_VALUES: ShiftProfileCategory[] = [
  'work',
  'vacation',
  'sick',
  'off',
  'comp_time',
  'special_leave',
]

function calcProfileNetHours(
  startTime?: string,
  endTime?: string,
  breakMin = 0,
): number {
  if (!startTime || !endTime) return 0
  const sm = /^(\d{2}):(\d{2})$/.exec(startTime)
  const em = /^(\d{2}):(\d{2})$/.exec(endTime)
  if (!sm || !em) return 0
  let diff =
    Number(em[1]) * 60 + Number(em[2]) - (Number(sm[1]) * 60 + Number(sm[2]))
  if (diff <= 0) diff += 1440
  return round2(Math.max(0, (diff - Math.max(0, breakMin)) / 60))
}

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
    category: 'work',
    breakMin: 30,
    vacationWeight: 1,
  }
}

export function ProfilesView() {
  const { config, language, t, upsertProfile, deleteProfile, addToast } = useApp()
  const [editing, setEditing] = useState<ShiftProfile | null>(null)
  const [isNew, setIsNew] = useState(false)

  const openNew = () => {
    setIsNew(true)
    setEditing(createBlankProfile())
  }

  const openEdit = (profile: ShiftProfile) => {
    setIsNew(false)
    setEditing({
      ...profile,
      category: inferProfileCategory(profile),
      breakMin: profile.breakMin ?? 0,
      vacationWeight: profile.vacationWeight ?? 1,
    })
  }

  const handleSave = () => {
    if (!editing) return
    const name = editing.name.trim()
    const shortCode = editing.shortCode.trim().toUpperCase().slice(0, 3)
    if (!name || !shortCode) {
      addToast('error', t('profiles.validationError'))
      return
    }
    const night = editing.isAllDay
      ? false
      : isNightShiftTimes(editing.startTime, editing.endTime)
    const category = inferProfileCategory(editing)

    upsertProfile({
      ...editing,
      name,
      shortCode,
      category,
      isNightShift: night,
      breakMin: editing.isAllDay ? 0 : Math.max(0, Math.round(editing.breakMin ?? 0)),
      vacationWeight:
        category === 'vacation' ? (editing.vacationWeight === 0.5 ? 0.5 : 1) : undefined,
      commuteBeforeMin: editing.isAllDay ? 0 : Math.max(0, editing.commuteBeforeMin),
      commuteAfterMin: editing.isAllDay ? 0 : Math.max(0, editing.commuteAfterMin),
      startTime: editing.isAllDay ? undefined : (editing.startTime ?? '06:00'),
      endTime: editing.isAllDay ? undefined : (editing.endTime ?? '14:00'),
    })
    addToast('success', t('profiles.savedToast', { name }))
    setEditing(null)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div>
          <h1 className="text-lg font-bold">{t('profiles.title')}</h1>
          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
            {t('profiles.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          <span>{t('profiles.new')}</span>
        </button>
      </div>

      {/* Edit / Create Form */}
      {editing && (
        <div className="rounded-2xl border border-[#2563EB]/40 bg-[#FFFFFF] p-4 shadow-sm sm:p-5 dark:border-[#3B82F6]/40 dark:bg-[#191B1F]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold">
              {isNew ? t('profiles.createTitle') : t('profiles.editTitle', { name: editing.name })}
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
                  {t('profiles.nameLabel')}
                </label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder={t('profiles.namePlaceholder')}
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('profiles.shortCodeLabel')}
                </label>
                <input
                  type="text"
                  maxLength={3}
                  value={editing.shortCode}
                  onChange={(e) =>
                    setEditing({ ...editing, shortCode: e.target.value.toUpperCase() })
                  }
                  placeholder={t('profiles.shortCodePlaceholder')}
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
                    aria-label={t('common.colorAria', { hex })}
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
                  aria-label={t('profiles.customColorAria')}
                />
              </div>
            </div>

            {/* Category & Vacation Weight */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('profiles.categoryLabel')}
                </label>
                <select
                  value={inferProfileCategory(editing)}
                  onChange={(e) => {
                    const nextCat = e.target.value as ShiftProfileCategory
                    const shouldAllDay =
                      nextCat === 'sick' || nextCat === 'off' || nextCat === 'special_leave'
                        ? true
                        : editing.isAllDay
                    setEditing({
                      ...editing,
                      category: nextCat,
                      isAllDay: shouldAllDay,
                      ...(nextCat === 'vacation'
                        ? { vacationWeight: editing.vacationWeight ?? 1 }
                        : {}),
                    })
                  }}
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                >
                  {CATEGORY_VALUES.map((val) => (
                    <option key={val} value={val}>
                      {getProfileCategoryLabel(val, language, true)}
                    </option>
                  ))}
                </select>
              </div>

              {inferProfileCategory(editing) === 'vacation' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('profiles.vacationWeightLabel')}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { weight: 1, label: t('profiles.vacationWeightFull') },
                      { weight: 0.5, label: t('profiles.vacationWeightHalf') },
                    ].map((opt) => {
                      const active = (editing.vacationWeight ?? 1) === opt.weight
                      return (
                        <button
                          key={opt.weight}
                          type="button"
                          onClick={() =>
                            setEditing({ ...editing, vacationWeight: opt.weight })
                          }
                          className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                            active
                              ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:border-[#60A5FA] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]'
                              : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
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
                  <div className="font-bold">{t('profiles.allDayTitle')}</div>
                  <div className="text-[#71717A] dark:text-[#A1A1AA]">
                    {t('profiles.allDayDesc')}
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
                  <div className="font-bold">{t('profiles.homePresenceTitle')}</div>
                  <div className="text-[#71717A] dark:text-[#A1A1AA]">
                    {t('profiles.homePresenceDesc')}
                  </div>
                </div>
              </label>
            </div>

            {/* Times, Break & Commute */}
            {!editing.isAllDay && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      {t('profiles.startTime')}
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
                      {t('profiles.endTime')}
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
                      {t('profiles.breakMin')}
                    </label>
                    <NumberInput
                      min={0}
                      max={180}
                      fallback={0}
                      integer
                      value={editing.breakMin ?? 0}
                      onChange={(val) =>
                        setEditing({
                          ...editing,
                          breakMin: val,
                        })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                    <div className="mt-1 flex gap-1">
                      {[0, 30, 45].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setEditing({ ...editing, breakMin: m })}
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            (editing.breakMin ?? 0) === m
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-[#E5E4DF]/70 text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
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
                      value={editing.commuteBeforeMin}
                      onChange={(val) =>
                        setEditing({
                          ...editing,
                          commuteBeforeMin: val,
                        })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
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
                      value={editing.commuteAfterMin}
                      onChange={(val) =>
                        setEditing({
                          ...editing,
                          commuteAfterMin: val,
                        })
                      }
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm tabular-nums dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB]/10 px-3 py-1 text-xs font-semibold text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
                    <Clock className="h-3.5 w-3.5" />
                    <span>
                      {t('profiles.netWorkTime', {
                        hours: formatHours(
                          calcProfileNetHours(
                            editing.startTime,
                            editing.endTime,
                            editing.breakMin ?? 0,
                          ),
                          language,
                        ),
                      })}
                    </span>
                  </span>

                  {isNightShiftTimes(editing.startTime, editing.endTime) && (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E]/12 px-3 py-1 text-xs font-medium text-[#0F766E] dark:text-teal-300">
                      <Moon className="h-3.5 w-3.5" />
                      <span>{t('profiles.nightShiftAuto')}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-[#E5E4DF] px-4 py-2 text-xs font-semibold text-[#52525B] dark:border-[#2C3038] dark:text-[#A1A1AA]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                {t('profiles.save')}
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
          const category = inferProfileCategory(profile)
          const breakMin = profile.breakMin ?? 0
          const netHours =
            !profile.isAllDay
              ? calcProfileNetHours(profile.startTime, profile.endTime, breakMin)
              : 0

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
                          ? t('common.allDay')
                          : `${profile.startTime} – ${profile.endTime}${isNight ? ` (${t('common.plusOneDay')})` : ''}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(profile)}
                      aria-label={t('profiles.editAria', { name: profile.name })}
                      className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteProfile(profile.id)
                        addToast('info', t('profiles.deletedToast', { name: profile.name }))
                      }}
                      aria-label={t('profiles.deleteAria', { name: profile.name })}
                      className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#71717A] hover:border-rose-300 hover:text-rose-600 dark:border-[#2C3038] dark:hover:bg-[#22252B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#F7F7F5] px-2 py-0.5 font-medium text-[#52525B] dark:bg-[#22252B] dark:text-[#A1A1AA]">
                    {getProfileCategoryLabel(category, language)}
                    {category === 'vacation' && profile.vacationWeight === 0.5
                      ? t('profiles.halfDaySuffix')
                      : ''}
                  </span>

                  {!profile.isAllDay && category === 'work' && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#2563EB]/10 px-2 py-0.5 font-mono font-semibold text-[#2563EB] tabular-nums dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
                      <Clock className="h-3 w-3" />
                      {formatHours(netHours, language)}
                      {breakMin > 0 ? t('profiles.breakSuffix', { min: breakMin }) : ''}
                    </span>
                  )}

                  {isNight && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium"
                      style={{
                        backgroundColor: hexToRgba('#0F766E', 0.14),
                        color: '#0F766E',
                      }}
                    >
                      <Moon className="h-3 w-3" />
                      {t('common.nightShift')}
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
                    {profile.isHomePresence ? t('common.home') : t('common.away')}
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
