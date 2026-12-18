import { AlertTriangle, Download, LogIn, RefreshCw } from 'lucide-react'
import { HouseholdView } from './components/HouseholdView'
import { Layout } from './components/Layout'
import { PlannerView } from './components/PlannerView'
import { PresenceView } from './components/PresenceView'
import { ProfilesView } from './components/ProfilesView'
import { SettingsView } from './components/SettingsView'
import { StatsView } from './components/StatsView'
import { AppProvider, useApp } from './context/AppContext'
import { usePwaInstall } from './hooks/usePwaInstall'

function ActiveTabView() {
  const { activeTab } = useApp()

  switch (activeTab) {
    case 'planner':
      return <PlannerView />
    case 'stats':
      return <StatsView />
    case 'profiles':
      return <ProfilesView />
    case 'household':
      return <HouseholdView />
    case 'presence':
      return <PresenceView />
    case 'settings':
      return <SettingsView />
    default:
      return <PlannerView />
  }
}

function OAuthSignInScreen() {
  const {
    t,
    language,
    setLanguagePreference,
    isSameOriginPwa,
    isHostedPwa,
    oauthStatus,
    oauthError,
    oauthTargetUrl,
    setOauthTargetUrl,
    startOAuthLogin,
  } = useApp()
  const { isStandalone, isIos, canPromptInstall, promptInstall } = usePwaInstall()
  const isAuthenticating = oauthStatus === 'authenticating'

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    startOAuthLogin(oauthTargetUrl)
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F7F7F5] px-4 py-8 text-[#18181B] dark:bg-[#111214] dark:text-[#F4F4F5]">
      <div className="w-full max-w-md rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-6 shadow-sm sm:p-8 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="./favicon.svg"
              alt={t('app.name')}
              className="h-11 w-11 rounded-xl shadow-xs"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight">{t('pwa.signInTitle')}</h1>
              <p className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t('pwa.signInSubtitle')}
              </p>
            </div>
          </div>
          <div
            role="group"
            aria-label={t('lang.title')}
            className="inline-flex shrink-0 rounded-lg bg-[#F7F7F5] p-0.5 dark:bg-[#111214]"
          >
            {(['de', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLanguagePreference(code)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold uppercase transition ${
                  language === code
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
          {t('pwa.signInDesc')}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {isHostedPwa && (
            <div>
              <label
                htmlFor="oauth-ha-url"
                className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]"
              >
                {t('pwa.haUrlLabel')}
              </label>
              <input
                id="oauth-ha-url"
                type="url"
                required
                value={oauthTargetUrl}
                onChange={(e) => setOauthTargetUrl(e.target.value)}
                placeholder={t('pwa.haUrlPlaceholder')}
                className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2.5 font-mono text-sm text-[#18181B] outline-none focus:border-[#2563EB] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]"
              />
              <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {t('pwa.haUrlHint')}
              </p>
            </div>
          )}

          {oauthError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{oauthError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isAuthenticating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            {isAuthenticating ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <LogIn className="h-4 w-4" />
            )}
            <span>{isAuthenticating ? t('pwa.signingIn') : t('pwa.signInButton')}</span>
          </button>
        </form>

        {!isStandalone && (
          <div className="mt-5 space-y-2.5 border-t border-[#E5E4DF] pt-4 text-xs text-[#71717A] dark:border-[#2C3038] dark:text-[#A1A1AA]">
            {canPromptInstall ? (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs font-semibold text-[#18181B] transition hover:bg-[#E5E4DF]/60 dark:border-[#2C3038] dark:bg-[#22252B] dark:text-[#F4F4F5] dark:hover:bg-[#2C3038]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('pwa.installBtn')}</span>
              </button>
            ) : (
              <p className="text-center leading-relaxed">
                {isIos ? t('pwa.installIosHint') : t('pwa.installGenericHint')}
              </p>
            )}
            {isSameOriginPwa && !isIos && (
              <p className="text-center text-[11px] leading-relaxed opacity-90">
                {t('pwa.coexistHint')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function AppContent() {
  const { isOAuthPwa, oauthStatus } = useApp()

  if (isOAuthPwa && oauthStatus !== 'authenticated') {
    return <OAuthSignInScreen />
  }

  return (
    <Layout>
      <ActiveTabView />
    </Layout>
  )
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  )
}
