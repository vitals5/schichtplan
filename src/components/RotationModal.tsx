import { useMemo, useState } from 'react'
import { BookmarkPlus, Repeat, ShieldCheck, Trash2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import type { RotationPattern } from '../types'
import { hexToRgba } from '../utils/colors'
import { planRotationOperations } from '../utils/rotation'
import { addDays, diffDays, todayYmd } from '../utils/timezone'

interface RotationModalProps {
  onClose: () => void
}

export function RotationModal({ onClose }: RotationModalProps) {
  const {
    config,
    t,
    selectedPersonId,
    eventsByCalendar,
    executeBatchPlan,
    upsertRotationPattern,
    deleteRotationPattern,
    addToast,
  } = useApp()

  const today = todayYmd(config.timeZone)
  const [personId, setPersonId] = useState(selectedPersonId || config.persons[0]?.id || '')
  const [selectedPresetId, setSelectedPresetId] = useState(
    config.rotationPatterns[0]?.id ?? '',
  )
  const [sequence, setSequence] = useState<(string | null)[]>(
    config.rotationPatterns[0]?.sequence ?? ['early', 'early', 'late', 'late', 'night', 'night', null, null],
  )
  const [presetName, setPresetName] = useState('')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(addDays(today, 27)) // 4 Wochen default
  const [overwriteExisting, setOverwriteExisting] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const person = config.persons.find((p) => p.id === personId) ?? config.persons[0]

  const selectPreset = (preset: RotationPattern) => {
    setSelectedPresetId(preset.id)
    setSequence([...preset.sequence])
  }

  const applyDurationDays = (days: number) => {
    setEndDate(addDays(startDate, days - 1))
  }

  const [seriesId] = useState(() => `rot-${Date.now().toString(36)}`)

  const plan = useMemo(() => {
    if (!person || sequence.length === 0 || endDate < startDate) return null
    return planRotationOperations({
      pattern: { id: 'draft', name: t('rotationModal.draftName'), sequence },
      startDate,
      endDate,
      existingEventsForPerson: eventsByCalendar[person.calendarEntityId] ?? [],
      overwriteExisting,
      person,
      profiles: config.profiles,
      timeZone: config.timeZone,
      seriesId,
    })
  }, [
    t,
    config.profiles,
    config.timeZone,
    endDate,
    eventsByCalendar,
    overwriteExisting,
    person,
    sequence,
    seriesId,
    startDate,
  ])

  const handleSavePreset = () => {
    const cleanName = presetName.trim()
    if (!cleanName || sequence.length === 0) return
    const id = `rot_${Date.now()}`
    upsertRotationPattern({
      id,
      name: cleanName,
      sequence: [...sequence],
    })
    setSelectedPresetId(id)
    setPresetName('')
    addToast('success', t('rotationModal.presetSavedToast', { name: cleanName }))
  }

  const handleApply = async () => {
    if (!person || !plan) return
    const total = plan.deletes.length + plan.splitCreates.length + plan.creates.length
    if (total === 0) return
    setProgress({ done: 0, total })
    try {
      await executeBatchPlan(person, plan, (done, tot) => setProgress({ done, total: tot }))
      onClose()
    } catch {
      setProgress(null)
    }
  }

  const totalDays = endDate >= startDate ? diffDays(startDate, endDate) + 1 : 0

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('rotationModal.aria')}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#E5E4DF] bg-[#FFFFFF] shadow-2xl sm:rounded-2xl dark:border-[#2C3038] dark:bg-[#191B1F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E4DF] px-4 py-3.5 sm:px-5 dark:border-[#2C3038]">
          <div className="flex items-center gap-2">
            <Repeat className="h-5 w-5 text-[#2563EB]" />
            <h2 className="text-base font-bold sm:text-lg">
              {t('rotationModal.title')}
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
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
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

          {/* Saved Presets */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('rotationModal.savedPresets')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {config.rotationPatterns.map((preset) => {
                const active = preset.id === selectedPresetId
                return (
                  <div key={preset.id} className="inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => selectPreset(preset)}
                      className={`rounded-l-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRotationPattern(preset.id)}
                      title={t('rotationModal.deletePresetAria')}
                      className="rounded-r-lg border border-l-0 border-[#E5E4DF] bg-[#F7F7F5] px-1.5 py-1.5 text-[#71717A] hover:text-rose-600 dark:border-[#2C3038] dark:bg-[#22252B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Sequence Builder */}
          <div className="rounded-xl border border-[#E5E4DF] p-3.5 dark:border-[#2C3038]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold">
                {t('rotationModal.sequenceTitle', { count: sequence.length })}
              </span>
              <button
                type="button"
                onClick={() => setSequence([])}
                className="text-xs text-[#71717A] hover:text-rose-600"
              >
                {t('rotationModal.clearBtn')}
              </button>
            </div>

            {/* Active sequence chips */}
            <div className="mb-3 flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg bg-[#F7F7F5] p-2 dark:bg-[#111214]">
              {sequence.length === 0 ? (
                <span className="text-xs text-[#71717A]">
                  {t('rotationModal.emptySequenceHint')}
                </span>
              ) : (
                sequence.map((pid, idx) => {
                  const prof = pid ? config.profiles.find((p) => p.id === pid) : null
                  return (
                    <button
                      key={`${pid ?? 'empty'}-${idx}`}
                      type="button"
                      onClick={() =>
                        setSequence((prev) => prev.filter((_, i) => i !== idx))
                      }
                      title={t('rotationModal.removeStepTitle')}
                      style={
                        prof
                          ? {
                              backgroundColor: prof.color,
                              color: '#FFFFFF',
                            }
                          : undefined
                      }
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs font-bold transition hover:opacity-80 ${
                        !prof
                          ? 'border border-dashed border-[#D4D2CB] bg-white text-[#71717A] dark:border-[#3B404B] dark:bg-[#191B1F]'
                          : ''
                      }`}
                    >
                      <span>{prof ? prof.shortCode : '–'}</span>
                      <span className="text-[10px] opacity-75">×</span>
                    </button>
                  )
                })
              )}
            </div>

            {/* Append buttons */}
            <div className="flex flex-wrap gap-1.5">
              {config.profiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSequence((prev) => [...prev, p.id])}
                  style={{
                    backgroundColor: hexToRgba(p.color, 0.12),
                    borderColor: hexToRgba(p.color, 0.3),
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:opacity-90"
                >
                  <span className="font-mono" style={{ color: p.color }}>
                    +{p.shortCode}
                  </span>
                  <span>{p.name}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSequence((prev) => [...prev, null])}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#D4D2CB] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#52525B] hover:bg-[#F7F7F5] dark:border-[#3B404B] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
              >
                {t('rotationModal.addEmptyBtn')}
              </button>
            </div>

            {/* Save preset inline */}
            <div className="mt-3 flex gap-2 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder={t('rotationModal.savePresetPlaceholder')}
                className="flex-1 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
              />
              <button
                type="button"
                disabled={!presetName.trim() || sequence.length === 0}
                onClick={handleSavePreset}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] disabled:opacity-40 dark:border-[#2C3038] dark:hover:bg-[#22252B]"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>{t('rotationModal.savePresetBtn')}</span>
              </button>
            </div>
          </div>

          {/* Dates & Duration Presets */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('rotationModal.quickDurationLabel')}
              </span>
              {[
                { label: t('rotationModal.weeks2'), days: 14 },
                { label: t('rotationModal.weeks4'), days: 28 },
                { label: t('rotationModal.weeks8'), days: 56 },
                { label: t('rotationModal.months3'), days: 90 },
              ].map((d) => (
                <button
                  key={d.days}
                  type="button"
                  onClick={() => applyDurationDays(d.days)}
                  className="rounded-lg border border-[#E5E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-medium hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B]"
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t('rotationModal.startDateLabel')}
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const v = e.target.value
                    setStartDate(v)
                    if (endDate < v) setEndDate(v)
                  }}
                  className="w-full rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
          </div>

          {/* Overwrite Protection */}
          <div className="rounded-xl border border-[#E5E4DF] p-3.5 dark:border-[#2C3038]">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>{t('rotationModal.overwriteTitle')}</span>
            </div>
            <div className="space-y-2 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="rot-overwrite"
                  checked={!overwriteExisting}
                  onChange={() => setOverwriteExisting(false)}
                  className="accent-[#2563EB]"
                />
                <span>{t('rotationModal.protectExisting')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="rot-overwrite"
                  checked={overwriteExisting}
                  onChange={() => setOverwriteExisting(true)}
                  className="accent-[#2563EB]"
                />
                <span>{t('rotationModal.overwriteExisting')}</span>
              </label>
            </div>
          </div>

          {/* Preview Summary */}
          {plan && (
            <div className="rounded-xl bg-[#F7F7F5] px-3.5 py-2.5 text-xs dark:bg-[#111214]">
              <p className="font-medium">
                {t('rotationModal.previewPrefix', { days: totalDays })}
                <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                  {t('rotationModal.previewCreates', { count: plan.creates.length })}
                </strong>
                {plan.clearedCount > 0 && t('rotationModal.previewCleared', { count: plan.clearedCount })}
              </p>
              {plan.skippedDays.length > 0 && (
                <p className="mt-1 text-emerald-700 dark:text-emerald-300">
                  {t('rotationModal.previewSkipped', {
                    count: plan.skippedDays.length,
                    examples:
                      plan.skippedDays
                        .slice(0, 3)
                        .map((s) => `${s.dateStr}: ${s.existingSummary}`)
                        .join(', ') + (plan.skippedDays.length > 3 ? ' …' : ''),
                  })}
                </p>
              )}
            </div>
          )}

          {progress && (
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <span>{t('rotationModal.writingToHa')}</span>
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
            disabled={
              !plan ||
              plan.creates.length + plan.deletes.length === 0 ||
              Boolean(progress)
            }
            onClick={() => void handleApply()}
            className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
          >
            {progress ? t('common.saving') : t('rotationModal.submitBtn')}
          </button>
        </div>
      </div>
    </div>
  )
}
