import { inferProfileCategory } from '../data/defaults'
import { useMemo, useState } from 'react'
import { CalendarRange, Home, ShieldCheck, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { hexToRgba } from '../utils/colors'
import { planRangeOperations } from '../utils/rotation'
import { addDays, diffDays, todayYmd } from '../utils/timezone'

interface RangeModalProps {
  onClose: () => void
}

export function RangeModal({ onClose }: RangeModalProps) {
  const {
    config,
    t,
    selectedPersonId,
    storedEvents: eventsByCalendar,
    executeBatchPlan,
  } = useApp()

  const today = todayYmd(config.timeZone)
  const [personId, setPersonId] = useState(selectedPersonId || config.persons[0]?.id || '')
  const [profileId, setProfileId] = useState(
    config.profiles.find((p) => p.id === 'vacation_away')?.id ??
      config.profiles[0]?.id ??
      '',
  )
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(addDays(today, 4))
  const [notes, setNotes] = useState('')
  const [overwriteExisting, setOverwriteExisting] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const person = config.persons.find((p) => p.id === personId) ?? config.persons[0]
  const profile = config.profiles.find((p) => p.id === profileId) ?? config.profiles[0]

  const plan = useMemo(() => {
    if (!person || !profile || endDate < startDate) return null
    return planRangeOperations({
      profile,
      startDate,
      endDate,
      existingEventsForPerson: (eventsByCalendar[person.calendarEntityId] ?? []).filter(
        (ev) =>
          inferProfileCategory(profile) === 'work' ||
          inferProfileCategory(
            config.profiles.find((p) => p.id === ev.profileId) ?? { id: ev.profileId },
          ) !== 'work',
      ),
      overwriteExisting,
      person,
      timeZone: config.timeZone,
      notes,
    })
  }, [config.profiles, config.timeZone, endDate, eventsByCalendar, notes, overwriteExisting, person, profile, startDate])

  const dayCount = endDate >= startDate ? diffDays(startDate, endDate) + 1 : 0

  const handleApply = async () => {
    if (!person || !plan) return
    setProgress({ done: 0, total: plan.creates.length + plan.deletes.length + plan.splitCreates.length })
    try {
      await executeBatchPlan(person, plan, (done, total) => setProgress({ done, total }))
      onClose()
    } catch {
      setProgress(null)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('rangeModal.aria')}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#E5E4DF] bg-[#FFFFFF] shadow-2xl sm:rounded-2xl dark:border-[#2C3038] dark:bg-[#191B1F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E4DF] px-4 py-3.5 sm:px-5 dark:border-[#2C3038]">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-5 w-5 text-[#2563EB]" />
            <h2 className="text-base font-bold sm:text-lg">
              {t('rangeModal.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DF] text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Person */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('common.person')}
            </label>
            <div className="flex flex-wrap gap-2">
              {config.persons.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersonId(p.id)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    p.id === person?.id
                      ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                      : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: p.color }}
                  />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Profile Selection (emphasizing Urlaub abwesend vs zu Hause) */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('rangeModal.profileTypeLabel')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {config.profiles.map((p) => {
                const active = p.id === profile?.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProfileId(p.id)}
                    style={
                      active
                        ? {
                            backgroundColor: p.color,
                            borderColor: p.color,
                            color: '#FFFFFF',
                          }
                        : {
                            backgroundColor: hexToRgba(p.color, 0.08),
                            borderColor: hexToRgba(p.color, 0.25),
                          }
                    }
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition"
                  >
                    <span className="truncate">
                      <span className="mr-1.5 font-mono">{p.shortCode}</span>
                      {p.name}
                    </span>
                    {p.isHomePresence && <Home className="h-3.5 w-3.5 shrink-0 opacity-85" />}
                  </button>
                )
              })}
            </div>

            {profile && (
              <p className="mt-2 rounded-lg bg-[#F7F7F5] px-3 py-2 text-xs text-[#52525B] dark:bg-[#111214] dark:text-[#A1A1AA]">
                {profile.isHomePresence ? (
                  <>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      isHomePresence = true:
                    </strong>{' '}
                    {t('rangeModal.homeTrueDesc')}
                  </>
                ) : (
                  <>
                    <strong className="text-rose-700 dark:text-rose-400">
                      isHomePresence = false:
                    </strong>{' '}
                    {t('rangeModal.homeFalseDesc')}
                  </>
                )}
              </p>
            )}
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('rangeModal.startDateLabel')}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value
                  setStartDate(val)
                  if (endDate < val) setEndDate(val)
                }}
                className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('rangeModal.endDateLabel')}
              </label>
              <input
                type="date"
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('common.note')} ({t('common.optional')})
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('rangeModal.notesPlaceholder')}
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 text-sm dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>

          {/* Overwrite Protection */}
          <div className="rounded-xl border border-[#E5E4DF] p-3.5 dark:border-[#2C3038]">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>{t('rangeModal.overwriteTitle')}</span>
            </div>
            <div className="space-y-2 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="range-overwrite"
                  checked={!overwriteExisting}
                  onChange={() => setOverwriteExisting(false)}
                  className="accent-[#2563EB]"
                />
                <span>{t('rangeModal.protectExisting')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="range-overwrite"
                  checked={overwriteExisting}
                  onChange={() => setOverwriteExisting(true)}
                  className="accent-[#2563EB]"
                />
                <span>{t('rangeModal.overwriteExisting')}</span>
              </label>
            </div>
          </div>

          {/* Live Impact Preview */}
          {plan && (
            <div className="rounded-xl bg-[#F7F7F5] px-3.5 py-2.5 text-xs dark:bg-[#111214]">
              <p className="font-medium">
                {t('rangeModal.summaryPrefix')}
                <strong className="font-mono">{t('rangeModal.summaryDays', { days: dayCount })}</strong> ·{' '}
                <strong>{plan.creates.length}</strong>
                {t('rangeModal.summaryWrites')}
                {plan.replacedCount > 0 && t('rangeModal.summaryReplaced', { count: plan.replacedCount })}
              </p>
              {plan.skippedDays.length > 0 && (
                <p className="mt-1 text-amber-700 dark:text-amber-300">
                  {t('rangeModal.skippedPrefix', { count: plan.skippedDays.length })}
                  {plan.skippedDays
                    .slice(0, 4)
                    .map((s) => `${s.dateStr} (${s.existingSummary})`)
                    .join(', ')}
                  {plan.skippedDays.length > 4 ? ' …' : ''}
                </p>
              )}
            </div>
          )}

          {progress && (
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <span>{t('rangeModal.writingToHa')}</span>
                <span>
                  {progress.done}/{progress.total}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#E5E4DF] dark:bg-[#2C3038]">
                <div
                  className="h-full bg-[#2563EB] transition-all"
                  style={{
                    width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E5E4DF] px-4 py-3 sm:px-5 dark:border-[#2C3038]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E5E4DF] px-4 py-2 text-xs font-semibold text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:text-[#A1A1AA]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={!plan || plan.creates.length === 0 || Boolean(progress)}
            onClick={() => void handleApply()}
            className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
          >
            {progress ? t('common.saving') : t('rangeModal.submitBtn')}
          </button>
        </div>
      </div>
    </div>
  )
}
