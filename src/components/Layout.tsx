import React from 'react'
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Layers,
  Menu,
  Radio,
  RefreshCw,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react'
import { useApp, type AppTab } from '../context/AppContext'
import type { TranslationKey } from '../i18n'

const NAV_ITEMS: Array<{
  id: AppTab
  labelKey: TranslationKey
  mobileLabelKey?: TranslationKey
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'planner', labelKey: 'nav.planner', icon: CalendarDays },
  { id: 'stats', labelKey: 'nav.statsShort', icon: BarChart3 },
  { id: 'profiles', labelKey: 'nav.profiles', icon: Layers },
  { id: 'household', labelKey: 'nav.household', icon: Users },
  { id: 'presence', labelKey: 'nav.presence', icon: Radio },
  { id: 'settings', labelKey: 'nav.settingsLong', mobileLabelKey: 'nav.settingsShort', icon: Settings },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    t,
    activeTab,
    setActiveTab,
    connection,
    isHAPanel,
    isAndroidApp,
    haPanelNarrow,
    toggleHASidebar,
    syncStatus,
    syncError,
    syncNow,
    toasts,
    dismissToast,
    paintMode,
  } = useApp()

  const renderSyncBadge = () => {
    if (syncStatus === 'syncing') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#52525B] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#A1A1AA]">
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
          <span className="hidden sm:inline">{t('common.saving')}</span>
        </span>
      )
    }

    if (syncStatus === 'offline' || syncStatus === 'error') {
      return (
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          title={syncError ?? t('layout.checkConnection')}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {syncStatus === 'offline' ? (
            <WifiOff className="h-3.5 w-3.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">
            {syncStatus === 'offline' ? t('layout.offline') : t('layout.syncError')}
          </span>
        </button>
      )
    }

    if (connection.mode === 'demo') {
      return (
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
          title={t('layout.demoTooltip')}
        >
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <span>{t('layout.demoModeLabel')}</span>
        </button>
      )
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">
          {isHAPanel
            ? t('layout.haIntegrationBadge')
            : connection.mode === 'ha_oauth'
              ? t('layout.haAppBadge')
              : t('layout.haSyncedBadge')}
        </span>
      </span>
    )
  }

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#18181B] dark:bg-[#111214] dark:text-[#F4F4F5]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5E4DF] bg-[#FFFFFF]/95 backdrop-blur-md dark:border-[#2C3038] dark:bg-[#191B1F]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-3 sm:px-6">
          {/* Brand + optional HA mobile sidebar toggle */}
          <div className="flex items-center gap-2.5">
            {isHAPanel && !isAndroidApp && (
              <button
                type="button"
                data-testid="ha-sidebar-toggle"
                onClick={toggleHASidebar}
                aria-label={t('layout.openSidebar')}
                title={t('layout.openSidebarTitle')}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] text-[#52525B] transition hover:bg-[#F7F7F5] hover:text-[#18181B] dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] ${
                  haPanelNarrow ? '' : 'md:hidden'
                }`}
              >
                <Menu className="h-4 w-4" />
              </button>
            )}
            <img
              src="./favicon.svg"
              alt={t('app.name')}
              className="h-8 w-8 rounded-lg shadow-xs"
            />
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight sm:text-base">
                  {t('app.name')}
                </span>
              </div>
              <p className="hidden text-[11px] text-[#71717A] sm:block dark:text-[#A1A1AA]">
                {t('layout.brandSubtitle')}
              </p>
            </div>
          </div>

          {/* Desktop Tab Bar */}
          <nav
            aria-label={t('layout.mainNavAria')}
            className="hidden items-center gap-1 rounded-xl bg-[#F7F7F5] p-1 md:flex dark:bg-[#111214]"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                      : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t(item.labelKey)}</span>
                </button>
              )
            })}
          </nav>

          {/* Right Status + Refresh */}
          <div className="flex items-center gap-2">
            {renderSyncBadge()}
            <button
              type="button"
              onClick={() => void syncNow({ showToast: false, refreshDiscovery: true })}
              disabled={syncStatus === 'syncing'}
              aria-label={t('layout.syncAria')}
              title={t('layout.syncNow')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] text-[#52525B] transition hover:bg-[#F7F7F5] hover:text-[#18181B] disabled:opacity-50 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`mx-auto max-w-7xl px-2.5 pt-3 sm:px-6 sm:pt-5 md:pb-10 ${
          paintMode && activeTab === 'planner' ? 'pb-40' : 'pb-28'
        }`}
      >
        {syncError && syncStatus === 'error' && (() => {
          const isCalendarError = /calendar\.|Haushalt|Household|Kalender|Calendar/i.test(syncError)
          return (
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold">{t('layout.syncFailedTitle')}</p>
                  <p className="break-words text-xs opacity-90">{syncError}</p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {isCalendarError ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveTab('household')}
                      className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
                    >
                      {t('layout.openHousehold')}
                    </button>
                    {!isHAPanel && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('settings')}
                        className="shrink-0 rounded-lg border border-rose-300 bg-white/80 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-white dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                      >
                        {t('layout.checkConnection')}
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
                  >
                    {t('layout.checkConnection')}
                  </button>
                )}
              </div>
            </div>
          )
        })()}

        {children}
      </main>

      {/* Toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className={`fixed right-3 z-50 flex max-w-sm flex-col gap-2 sm:right-5 md:bottom-5 ${
            paintMode && activeTab === 'planner'
              ? 'bottom-[calc(8.25rem+max(0.5rem,env(safe-area-inset-bottom)))]'
              : 'bottom-[calc(4.75rem+max(0.5rem,env(safe-area-inset-bottom)))]'
          }`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md ${
                toast.kind === 'error'
                  ? 'border-rose-300 bg-rose-50/95 text-rose-900 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-100'
                  : toast.kind === 'success'
                    ? 'border-emerald-300 bg-emerald-50/95 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/95 dark:text-emerald-100'
                    : 'border-[#E5E4DF] bg-[#FFFFFF]/95 text-[#18181B] dark:border-[#2C3038] dark:bg-[#22252B]/95 dark:text-[#F4F4F5]'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="rounded p-0.5 opacity-60 hover:opacity-100"
                aria-label={t('layout.dismissToastAria')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label={t('layout.mobileNavAria')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E4DF] bg-[#FFFFFF]/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden dark:border-[#2C3038] dark:bg-[#191B1F]/95"
      >
        <div className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[10px] font-medium transition ${
                  active
                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#71717A] dark:text-[#A1A1AA]'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="max-w-full truncate">
                  {t(item.mobileLabelKey ?? item.labelKey)}
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
