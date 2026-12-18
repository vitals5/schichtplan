import { Eraser, Paintbrush, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { getContrastTextColor, hexToRgba } from '../utils/colors'

export function StampDock() {
  const {
    config,
    paintMode,
    setPaintMode,
    activeStampProfileId,
    setActiveStampProfileId,
    scopeMode,
    selectedPersonId,
    setSelectedPersonId,
  } = useApp()

  if (!paintMode) return null

  const activePerson =
    config.persons.find((p) => p.id === selectedPersonId) ?? config.persons[0]

  return (
    <div
      role="region"
      aria-label="Stempel-Modus Werkzeugleiste"
      className="fixed inset-x-2 bottom-[calc(4.25rem+max(0.5rem,env(safe-area-inset-bottom)))] z-40 rounded-2xl border border-[#D4D2CB] bg-[#FFFFFF]/96 p-3 shadow-xl backdrop-blur-md md:sticky md:inset-x-auto md:top-16 md:bottom-auto md:z-20 dark:border-[#3B404B] dark:bg-[#191B1F]/96"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB]/10 px-2.5 py-1 text-xs font-semibold text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]">
            <Paintbrush className="h-3.5 w-3.5" />
            Stempel-Modus aktiv
          </span>

          {config.persons.length > 0 && (
            <div className="flex items-center gap-1">
              <span className="hidden text-xs text-[#71717A] sm:inline dark:text-[#A1A1AA]">
                für:
              </span>
              {config.persons.map((person) => {
                const isSelected = person.id === activePerson?.id
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setSelectedPersonId(person.id)}
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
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

          {scopeMode === 'household' && (
            <span className="hidden text-[11px] text-[#71717A] lg:inline dark:text-[#A1A1AA]">
              Tippe auf einen Tag, um direkt für {activePerson?.name} zuzuweisen.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setPaintMode(false)}
          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E5E4DF] px-2.5 text-xs font-medium text-[#52525B] hover:bg-[#F7F7F5] hover:text-[#18181B] dark:border-[#2C3038] dark:text-[#A1A1AA] dark:hover:bg-[#22252B]"
        >
          <X className="h-3.5 w-3.5" />
          <span>Beenden</span>
        </button>
      </div>

      {/* Stamp Palette */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {config.profiles.map((profile) => {
          const active = activeStampProfileId === profile.id
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => setActiveStampProfileId(profile.id)}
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
              className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition active:scale-95 ${
                active ? 'shadow-sm' : 'hover:opacity-90'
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
          onClick={() => setActiveStampProfileId('eraser')}
          className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
            activeStampProfileId === 'eraser'
              ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
              : 'border-[#E5E4DF] bg-[#F7F7F5] text-[#52525B] hover:border-rose-300 hover:text-rose-700 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA]'
          }`}
        >
          <Eraser className="h-4 w-4" />
          <span>Löschen</span>
        </button>
      </div>
    </div>
  )
}
