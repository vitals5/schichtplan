import { holidayLabel } from '../utils/holidays'
import { useEffect, useRef, useState } from 'react'
import { X, Repeat, Plus } from 'lucide-react'
import { useApp } from '../context/AppContext'
import type { HolidayRegion, ShiftRule, ShiftProfile, RecurrenceRule } from '../types'
import { changeRule, fromProfile, regions, ruleId, weekday, type Scope } from '../utils/rules'
import { formatDateShort, getWeekdayShorts, todayYmd } from '../utils/timezone'
import { doesEventOwnDate } from '../utils/rotation'
import { DayDetailModal } from './DayDetailModal'
import { RotationModal } from './RotationModal'

interface Props {
  date: string
  initial?: ShiftRule
  onClose: () => void
  settings?: boolean
}

export function RuleEditor({ date, initial, onClose, settings }: Props) {
  const { config, language, selectedPersonId, displayEvents, overlayEvents, updateAppSettings, t } =
    useApp()
  const de = language === 'de'
  const rules = config.rules ?? []
  const dialog = useRef<HTMLDialogElement>(null)
  const [legacy, setLegacy] = useState(false)
  const [original, setOriginal] = useState(initial)
  const [scope, setScope] = useState<Scope>('all')
  const [confirm, setConfirm] = useState(false)
  const [draft, setDraft] = useState<ShiftRule>(
    () =>
      initial ?? {
        id: ruleId(),
        personId:
          config.persons.find((p) => p.id === selectedPersonId)?.id ?? config.persons[0]?.id ?? '',
        type: 'special_shift',
        title: de ? 'Sonderschicht' : 'Extra shift',
        shortCode: 'S',
        color: '#9333ea',
        startDate: date,
        startTime: '08:00',
        endTime: '16:00',
      },
  )
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  if (legacy) return <DayDetailModal dateStr={date} onClose={onClose} />
  const patch = (changes: Partial<ShiftRule>) => setDraft({ ...draft, ...changes })
  const recurrence = draft.recurrence
  const repeat = (changes: Partial<RecurrenceRule>) =>
    patch({ recurrence: { frequency: 'daily', interval: 1, ...recurrence, ...changes } })
  const selectProfile = (profile: ShiftProfile) => {
    const { type, title, shortCode, color, startTime, endTime, profileId } = fromProfile(
      profile,
      draft.personId,
      draft.startDate,
    )
    patch({ type, title, shortCode, color, startTime, endTime, profileId })
  }
  const save = (remove = false) => {
    updateAppSettings({
      rules: original
        ? changeRule(rules, original, date, scope, remove ? undefined : draft)
        : [...rules, draft],
    })
    onClose()
  }
  const person = config.persons.find((p) => p.id === draft.personId)
  const events = (displayEvents[person?.calendarEntityId ?? ''] ?? []).filter((e) =>
    doesEventOwnDate(e, date),
  )
  const holiday = holidayLabel(date, config, overlayEvents, language)
  const scoped = original?.recurrence && !settings
  const invalid =
    !person ||
    !draft.title.trim() ||
    !draft.shortCode.trim() ||
    (!!draft.startTime && draft.startTime === draft.endTime) ||
    (recurrence?.frequency === 'weekly' && !recurrence.byWeekday?.length)
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      className="rule-panel m-auto max-h-[92dvh] w-[min(96vw,32rem)] rounded-2xl shadow-2xl backdrop:bg-black/50"
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) save()
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">
            {formatDateShort(date, language)}{' '}
            {holiday && <span className="text-amber-800 dark:text-amber-300">· {holiday}</span>}
          </h2>
          <button type="button" aria-label={t('common.close')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <select
          aria-label={t('common.person')}
          required
          value={draft.personId}
          onChange={(e) => patch({ personId: e.target.value })}
        >
          {config.persons.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {!original && !settings && (
          <>
            {events.map((ev) => {
              const rule = rules.find((r) => r.id === ev.ruleId)
              return (
                <button
                  type="button"
                  key={ev.id}
                  className="flex w-full justify-between"
                  style={{ borderLeft: '4px solid ' + (ev.color ?? person?.color) }}
                  onClick={() => {
                    if (!rule) return setLegacy(true)
                    setOriginal(rule)
                    setScope(rule.recurrence ? 'one' : 'all')
                    setDraft(
                      rule.recurrence ? { ...rule, startDate: date, recurrence: undefined } : rule,
                    )
                  }}
                >
                  <span className={ev.suppressedBy ? 'line-through' : ''}>
                    {ev.summary} {ev.startTime && ev.startTime + '–' + ev.endTime}
                  </span>
                  {de ? 'Bearbeiten' : 'Edit'}
                </button>
              )
            })}
          </>
        )}
        {scoped && original && (
          <label>
            {de ? 'Ändern oder löschen' : 'Edit or delete'}
            <select
              value={scope}
              onChange={(e) => {
                const value = e.target.value as Scope
                setScope(value)
                setConfirm(false)
                setDraft({
                  ...draft,
                  startDate: value === 'all' ? original.startDate : date,
                  recurrence: value === 'one' ? undefined : original.recurrence,
                })
              }}
            >
              <option value="one">{de ? 'Nur diesen Tag' : 'Only this day'}</option>
              <option value="future">
                {de ? 'Diesen und alle folgenden Tage' : 'This and following days'}
              </option>
              <option value="all">{de ? 'Gesamte Serie' : 'Entire series'}</option>
            </select>
          </label>
        )}
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            aria-pressed={draft.type === 'shift' && !draft.profileId}
            onClick={() =>
              patch({
                type: 'shift',
                title: de ? 'Schicht' : 'Shift',
                shortCode: 'A',
                profileId: undefined,
                color: '#2563eb',
                startTime: '08:00',
                endTime: '16:00',
              })
            }
          >
            {de ? 'Schicht' : 'Shift'}
          </button>
          <button
            type="button"
            aria-pressed={draft.type === 'special_shift'}
            onClick={() =>
              patch({
                type: 'special_shift',
                title: de ? 'Sonderschicht' : 'Extra shift',
                shortCode: 'S',
                profileId: undefined,
                color: '#9333ea',
                startTime: '08:00',
                endTime: '16:00',
              })
            }
          >
            {de ? 'Sonderschicht' : 'Extra shift'}
          </button>
          {config.profiles.map((p) => (
            <button
              type="button"
              key={p.id}
              title={p.name}
              aria-pressed={draft.profileId === p.id}
              onClick={() => selectProfile(p)}
            >
              {p.isAllDay ? p.name : p.shortCode}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              patch({
                type: 'absence',
                profileId: 'comp_time',
                title: de ? 'Gleitzeit' : 'Time off',
                shortCode: 'ZA',
                color: '#0d9488',
                startTime: undefined,
                endTime: undefined,
              })
            }
          >
            {de ? 'Gleitzeit' : 'Time off'}
          </button>
        </div>
        <div className="grid grid-cols-[1fr_4rem_3rem] gap-2">
          <label>
            {de ? 'Bezeichnung' : 'Title'}
            <input
              required
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            {de ? 'Kürzel' : 'Code'}
            <input
              required
              maxLength={3}
              value={draft.shortCode}
              onChange={(e) => patch({ shortCode: e.target.value })}
            />
          </label>
          <label>
            {de ? 'Farbe' : 'Color'}
            <input
              type="color"
              value={draft.color}
              onChange={(e) => patch({ color: e.target.value })}
            />
          </label>
        </div>
        <div className="flex gap-2">
          <label>
            {de ? 'Startdatum' : 'Start date'}
            <input
              type="date"
              disabled={!!scoped && scope !== 'all'}
              required
              value={draft.startDate}
              onChange={(e) =>
                patch({
                  startDate: e.target.value,
                  recurrence: recurrence && { ...recurrence, anchor: undefined },
                })
              }
            />
          </label>
          {draft.startTime !== undefined && (
            <>
              <label>
                {de ? 'Von' : 'From'}
                <input
                  type="time"
                  required
                  value={draft.startTime}
                  onChange={(e) => patch({ startTime: e.target.value })}
                />
              </label>
              <label>
                {de ? 'Bis' : 'To'} {draft.endTime && draft.endTime < draft.startTime ? '+1' : ''}
                <input
                  type="time"
                  required
                  value={draft.endTime}
                  onChange={(e) => patch({ endTime: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
        {(!scoped || scope !== 'one') && (
          <>
            <label>
              {de ? 'Wiederholen' : 'Repeat'}
              <select
                value={recurrence?.frequency ?? ''}
                onChange={(e) => {
                  if (!e.target.value) return patch({ recurrence: undefined })
                  repeat({
                    frequency: e.target.value as RecurrenceRule['frequency'],
                    anchor: undefined,
                    byWeekday: [weekday(draft.startDate || date)],
                  })
                }}
              >
                <option value="">{de ? 'Aus' : 'Off'}</option>
                <option value="daily">{de ? 'Täglich' : 'Daily'}</option>
                <option value="weekly">{de ? 'Wöchentlich' : 'Weekly'}</option>
              </select>
            </label>
            {recurrence && (
              <div className="space-y-2 rounded-xl bg-[var(--sp-surface-muted)] p-3">
                <div className="flex gap-2">
                  <label>
                    {de ? 'Intervall' : 'Interval'}
                    <input
                      type="number"
                      min={1}
                      required
                      value={recurrence.interval || ''}
                      onChange={(e) =>
                        repeat({ interval: Number(e.target.value), anchor: undefined })
                      }
                    />
                  </label>
                  <label>
                    {de ? 'Bis einschließlich (optional)' : 'Through (optional)'}
                    <input
                      type="date"
                      min={draft.startDate}
                      value={recurrence.until ?? ''}
                      onChange={(e) => repeat({ until: e.target.value || undefined })}
                    />
                  </label>
                </div>
                {recurrence.frequency === 'weekly' && (
                  <div className="grid grid-cols-7 gap-1">
                    {getWeekdayShorts(language).map((name, i) => {
                      const day = (i + 1) % 7,
                        days = recurrence.byWeekday ?? [],
                        selected = days.includes(day)
                      return (
                        <button
                          type="button"
                          key={day}
                          aria-pressed={selected}
                          onClick={() =>
                            repeat({
                              byWeekday: selected ? days.filter((d) => d !== day) : [...days, day],
                            })
                          }
                        >
                          {name}
                        </button>
                      )
                    })}
                  </div>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={!!recurrence.skipHolidays}
                    onChange={(e) => repeat({ skipHolidays: e.target.checked })}
                  />{' '}
                  {de ? 'An gesetzlichen Feiertagen aussetzen' : 'Skip public holidays'}
                </label>
                {recurrence.skipHolidays &&
                  draft.type !== 'absence' &&
                  draft.startTime &&
                  draft.endTime &&
                  draft.endTime <= draft.startTime && (
                    <p className="text-xs">
                      {person?.workConfig?.nightShiftBoundaryMode === 'end_day'
                        ? t('household.holidayCheckEnd')
                        : t('household.holidayCheckStart')}
                    </p>
                  )}
              </div>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {original ? (
            <button
              type="button"
              className="text-rose-500"
              onClick={() => (confirm ? save(true) : setConfirm(true))}
            >
              {confirm
                ? de
                  ? 'Löschen bestätigen'
                  : 'Confirm deletion'
                : de
                  ? 'Löschen'
                  : 'Delete'}
            </button>
          ) : (
            !settings && (
              <button type="button" onClick={() => setLegacy(true)}>
                {de ? 'Weitere Tagesdetails' : 'More details'}
              </button>
            )
          )}
          {confirm && (
            <button type="button" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </button>
          )}
          <button type="submit" className="primary" disabled={invalid || confirm}>
            {de ? 'Speichern' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function RuleSettings() {
  const { config, language, updateAppSettings } = useApp()
  const de = language === 'de'
  const [editor, setEditor] = useState<ShiftRule | 'new' | 'template'>()
  const close = () => setEditor(undefined)
  return (
    <>
      <section className="rule-panel space-y-3 rounded-2xl">
        <h2 className="text-base font-bold">
          {de ? 'Schicht-Serien & Vorlagen' : 'Shift series & templates'}
        </h2>
        <div className="flex gap-2">
          <button
            disabled={!config.persons.length}
            className="primary"
            onClick={() => setEditor('new')}
          >
            <Plus size={16} />
            {de ? 'Schicht' : 'Shift'}
          </button>
          <button onClick={() => setEditor('template')}>
            <Repeat size={16} />
            {de ? 'Vorlagen' : 'Templates'}
          </button>
        </div>
        {(config.rules ?? []).map((r) => (
          <button
            className="flex w-full flex-wrap justify-between"
            key={r.id}
            style={{ borderLeft: '4px solid ' + r.color }}
            onClick={() => setEditor(r)}
          >
            <strong>
              {config.persons.find((p) => p.id === r.personId)?.name} · {r.title}
            </strong>
            <span>
              {r.startDate}{' '}
              {r.recurrence &&
                '↻ ' +
                  r.recurrence.interval +
                  (r.recurrence.frequency === 'daily' ? (de ? ' T' : ' d') : de ? ' W' : ' w') +
                  ' – ' +
                  (r.recurrence.until ?? '∞')}
            </span>
          </button>
        ))}
      </section>
      <section className="rule-panel rounded-2xl">
        <h2 className="mb-2 text-base font-bold">{de ? 'Feiertage' : 'Public holidays'}</h2>
        <label>
          {de ? 'Bundesland' : 'Federal state'}
          <select
            value={config.holidayRegion ?? 'BUND'}
            onChange={(e) => updateAppSettings({ holidayRegion: e.target.value as HolidayRegion })}
          >
            {Object.entries(regions).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {editor &&
        (editor === 'template' ? (
          <RotationModal onClose={close} />
        ) : (
          <RuleEditor
            settings
            date={editor === 'new' ? todayYmd(config.timeZone) : editor.startDate}
            initial={editor === 'new' ? undefined : editor}
            onClose={close}
          />
        ))}
    </>
  )
}
