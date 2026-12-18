import { useEffect } from 'react'
import { Eraser, Zap } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { getContrastTextColor, hexToRgba } from '../utils/colors'

export function StampDock() {
  const {
    config,
    t,
    paintMode,
    activeStampProfileId,
    setActiveStampProfileId,
    selectedPersonId,
    setSelectedPersonId,
  } = useApp()

  useEffect(() => {
    if (!paintMode) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.key === '0') {
        setActiveStampProfileId('eraser')
        return
      }
      if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1
        const profile = config.profiles[idx]
        if (profile) {
          setActiveStampProfileId(profile.id)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [config.profiles, paintMode, setActiveStampProfileId])

  if (!paintMode) return null

  const activePerson =
    config.persons.find((p) => p.id === selectedPersonId) ?? config.persons[0]

  const cycleNextPerson = () => {
    if (config.persons.length <= 1) return
    const currentIdx = config.persons.findIndex((p) => p.id === activePerson?.id)
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % config.persons.length : 0
    setSelectedPersonId(config.persons[nextIdx].id)
  }

  return (
    <div
      data-testid="quick-stamp-dock"
      role="region"
      aria-label={t('stamp.regionAria')}
      className="fixed inset-x-2 bottom-[calc(4.15rem+max(0.5rem,env(safe-area-inset-bottom)))] z-40 rounded-2xl border border-[#D4D2CB] bg-[#FFFFFF]/96 p-1.5 shadow-lg backdrop-blur-md md:sticky md:inset-x-auto md:top-16 md:bottom-auto md:z-20 md:p-2.5 dark:border-[#3B404B] dark:bg-[#191B1F]/96"
    >
      {/* Desktop compact header row */}
      <div className="hidden items-center justify-between gap-2 pb-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB]/10 px-2 py-0.5 text-xs font-semibold text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
            <Zap className="h-3.5 w-3.5" />
            <span>{t('stamp.title')}</span>
          </span>

          {config.persons.length > 1 && (
            <div className="flex items-center gap-1">
              {config.persons.map((person) => {
                const isSelected = person.id === activePerson?.id
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setSelectedPersonId(person.id)}
                    className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition ${
                      isSelected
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
          )}
        </div>

        <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
          {t('stamp.hint')}
        </span>
      </div>

      {/* Single horizontal quick-stamp strip (mobile & desktop) */}
      <div className="flex items-center gap-1.5">
        {config.persons.length > 1 && activePerson && (
          <button
            type="button"
            onClick={cycleNextPerson}
            aria-label={t('stamp.switchPersonAria')}
            title={t('stamp.switchPersonTitle', { name: activePerson.name })}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border border-[#18181B] bg-[#18181B] px-2.5 text-xs font-bold text-white transition active:scale-95 md:hidden dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#111214]"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: activePerson.color }}
            />
            <span>{activePerson.initials}</span>
          </button>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0">
          {config.profiles.map((profile, idx) => {
            const active = activeStampProfileId === profile.id
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveStampProfileId(profile.id)}
                title={idx < 9 ? t('stamp.profileKeyTitle', { name: profile.name, key: idx + 1 }) : profile.name}
                style={
                  active
                    ? {
                        backgroundColor: profile.color,
                        borderColor: profile.color,
                        color: getContrastTextColor(profile.color),
                      }
                    : {
                        backgroundColor: hexToRgba(profile.color, 0.1),
                        borderColor: hexToRgba(profile.color, 0.28),
                      }
                }
                className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left transition active:scale-95 ${
                  active ? 'shadow-xs' : 'hover:opacity-90'
                }`}
              >
                <span
                  className="font-mono text-xs font-bold"
                  style={active ? undefined : { color: profile.color }}
                >
                  {profile.shortCode}
                </span>
                <span className="text-xs font-medium whitespace-nowrap">
                  {profile.name}
                </span>
              </button>
            )
          })}

          <button
            type="button"
            aria-pressed={activeStampProfileId === 'eraser'}
            onClick={() => setActiveStampProfileId('eraser')}
            title={t('stamp.eraserTitle')}
            className={`flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition active:scale-95 ${
              activeStampProfileId === 'eraser'
                ? 'border-rose-600 bg-rose-600 text-white shadow-xs'
                : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] hover:border-rose-300 hover:text-rose-700 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>{t('common.delete')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
