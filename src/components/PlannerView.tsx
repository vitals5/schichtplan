import { useMemo, useState } from 'react'
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  Repeat,
  SlidersHorizontal,
  User,
  Users,
  Zap,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  formatMonthYear,
  formatWeekLabel,
  getIsoWeekNumber,
  parseYmd,
} from '../utils/timezone'
import { RuleEditor } from './RuleEditor'
import { MonthGrid } from './MonthGrid'
import { PresenceForecastBar } from './PresenceForecastBar'
import { QuickHomeModal } from './QuickHomeModal'
import { RangeModal } from './RangeModal'
import { RotationModal } from './RotationModal'
import { StampDock } from './StampDock'
import { WeekView } from './WeekView'
import { WorkSummaryBar } from './WorkSummaryBar'

export function PlannerView() {
  const {
    config,
    overlayFailures,
    language,
    t,
    viewMode,
    setViewMode,
    scopeMode,
    setScopeMode,
    selectedPersonId,
    setSelectedPersonId,
    currentDate,
    navigatePeriod,
    goToday,
    paintMode,
    setPaintMode,
  } = useApp()

  const [detailDate, setDetailDate] = useState<string | null>(null)
  const [showRangeModal, setShowRangeModal] = useState(false)
  const [showRotationModal, setShowRotationModal] = useState(false)
  const [showQuickHomeModal, setShowQuickHomeModal] = useState(false)

  const periodLabel = useMemo(() => {
    const { year, month } = parseYmd(currentDate)
    if (viewMode === 'week') {
      return `${formatWeekLabel(getIsoWeekNumber(currentDate), language)} · ${formatMonthYear(year, month, language)}`
    }
    return formatMonthYear(year, month, language)
  }, [currentDate, language, viewMode])

  return (
    <div className="space-y-3.5">
      {overlayFailures.length > 0 && (
        <p role="status" className="text-xs text-amber-600">
          {language === 'de' ? 'Kalender nicht erreichbar' : 'Calendar unavailable'} ·{' '}
          {overlayFailures.join(', ')}
        </p>
      )}
      {/* Main Planner Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-3 sm:p-4 dark:border-[#2C3038] dark:bg-[#191B1F]">
        {/* Row 1: Period navigation + View/Scope Switchers */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Date nav */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigatePeriod(-1)}
              aria-label={t('planner.prevPeriodAria')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] text-[#18181B] hover:bg-[#E5E4DF]/70 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h1 className="min-w-[148px] text-center text-base font-bold tracking-tight sm:min-w-[170px] sm:text-lg">
              {periodLabel}
            </h1>
            <button
              type="button"
              onClick={() => navigatePeriod(1)}
              aria-label={t('planner.nextPeriodAria')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] text-[#18181B] hover:bg-[#E5E4DF]/70 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="ml-1 rounded-xl border border-[#E5E4DF] px-3 py-1.5 text-xs font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:hover:bg-[#22252B]"
            >
              {t('common.today')}
            </button>
          </div>

          {/* Switchers: Month/Week & Household/Single */}
          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode */}
            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  viewMode === 'month'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {t('planner.viewMonth')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  viewMode === 'week'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {t('planner.viewWeek')}
              </button>
            </div>

            {/* Scope Mode */}
            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              <button
                type="button"
                onClick={() => setScopeMode('household')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  scopeMode === 'household'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>{t('planner.scopeHousehold')}</span>
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('single')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  scopeMode === 'single'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>{t('planner.scopeSingle')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Person chips (active stamp / view target) + Mode & Action Tools */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E4DF] pt-3 dark:border-[#2C3038]">
          {/* Person Legend / Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {config.persons.map((person) => {
              const selected = person.id === selectedPersonId
              const isHighlighted = (scopeMode === 'single' || paintMode) && selected
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => {
                    setSelectedPersonId(person.id)
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    isHighlighted
                      ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]'
                      : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] hover:text-[#18181B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: person.color }}
                  />
                  <span>{person.name}</span>
                </button>
              )
            })}
          </div>

          {/* Core Action Tools */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t('planner.inputModeAria')}
              className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]"
            >
              <button
                type="button"
                aria-pressed={paintMode}
                onClick={() => setPaintMode(true)}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  paintMode
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{t('planner.modeQuick')}</span>
              </button>
              <button
                type="button"
                aria-pressed={!paintMode}
                onClick={() => setPaintMode(false)}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  !paintMode
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{t('planner.modeDetails')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowRangeModal(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5]"
            >
              <CalendarRange className="h-3.5 w-3.5 text-[#E11D48]" />
              <span>{t('planner.rangeBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowRotationModal(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5]"
            >
              <Repeat className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>{t('planner.rotationBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQuickHomeModal(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <HeartPulse className="h-3.5 w-3.5" />
              <span>{t('planner.quickHomeBtn')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Household Empty-House Forecast Preview Bar */}
      <PresenceForecastBar />

      {/* Paint Mode Dock */}
      <StampDock />

      {/* Calendar View */}
      {config.persons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4D2CB] bg-[#FFFFFF] p-8 text-center dark:border-[#3B404B] dark:bg-[#191B1F]">
          <p className="text-sm font-semibold">{t('planner.emptyPersonsTitle')}</p>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {t('planner.emptyPersonsDesc')}
          </p>
        </div>
      ) : viewMode === 'month' ? (
        <MonthGrid onSelectDay={(d) => setDetailDate(d)} />
      ) : (
        <WeekView onSelectDay={(d) => setDetailDate(d)} />
      )}

      {/* Work Hours, Target & Vacation/Sick Summary Bar */}
      <WorkSummaryBar />

      {/* Modals */}
      {detailDate && <RuleEditor date={detailDate} onClose={() => setDetailDate(null)} />}
      {showRangeModal && <RangeModal onClose={() => setShowRangeModal(false)} />}
      {showRotationModal && <RotationModal onClose={() => setShowRotationModal(false)} />}
      {showQuickHomeModal && <QuickHomeModal onClose={() => setShowQuickHomeModal(false)} />}
    </div>
  )
}
