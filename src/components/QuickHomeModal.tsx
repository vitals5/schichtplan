import { useState } from 'react'
import { HeartPulse, Home, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { hexToRgba } from '../utils/colors'
import { todayYmd } from '../utils/timezone'

interface QuickHomeModalProps {
  onClose: () => void
}

export function QuickHomeModal({ onClose }: QuickHomeModalProps) {
  const { config, t, selectedPersonId, quickTodayHomeOrSick } = useApp()
  const [personId, setPersonId] = useState(selectedPersonId || config.persons[0]?.id || '')
  const [busy, setBusy] = useState(false)

  const today = todayYmd(config.timeZone)
  const homeProfiles = config.profiles.filter((p) => p.isHomePresence)
  const options = homeProfiles.length > 0 ? homeProfiles : config.profiles.slice(0, 3)

  const handleTrigger = async (profileId: string) => {
    if (!personId) return
    setBusy(true)
    try {
      await quickTodayHomeOrSick(personId, profileId)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('quickHome.aria')}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-t-2xl border border-[#E5E4DF] bg-[#FFFFFF] shadow-2xl sm:rounded-2xl dark:border-[#2C3038] dark:bg-[#191B1F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E4DF] px-4 py-3.5 dark:border-[#2C3038]">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-5 w-5 text-rose-600" />
            <div>
              <h2 className="text-base font-bold">{t('quickHome.title')}</h2>
              <p className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {t('quickHome.subtitle', { date: today })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DF] text-[#52525B] dark:border-[#2C3038] dark:text-[#A1A1AA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {config.persons.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('quickHome.choosePerson')}
              </label>
              <div className="flex flex-wrap gap-2">
                {config.persons.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPersonId(p.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      p.id === personId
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
          )}

          <div className="space-y-2">
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {t('quickHome.descriptionPrefix')}
              <code className="font-mono text-[11px]">isHomePresence: true</code>:
            </p>
            <div className="grid grid-cols-1 gap-2">
              {options.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTrigger(p.id)}
                  style={{
                    backgroundColor: hexToRgba(p.color, 0.1),
                    borderColor: hexToRgba(p.color, 0.3),
                  }}
                  className="flex min-h-[48px] items-center justify-between rounded-xl border px-4 py-2.5 text-left transition hover:opacity-90 disabled:opacity-50"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-bold text-white"
                      style={{ backgroundColor: p.color }}
                    >
                      {p.shortCode}
                    </span>
                    <div>
                      <div className="text-sm font-bold">{p.name}</div>
                      <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                        {p.isAllDay
                          ? t('quickHome.allDayHome')
                          : t('quickHome.timedHome', {
                              start: p.startTime ?? '',
                              end: p.endTime ?? '',
                            })}
                      </div>
                    </div>
                  </div>
                  <Home className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
