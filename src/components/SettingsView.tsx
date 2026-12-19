import { CalendarSettings } from './CalendarOverlay'
import { RuleSettings } from './RuleEditor'
import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  LogOut,
  Monitor,
  Moon,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { usePwaInstall } from '../hooks/usePwaInstall'
import { getLocaleTag } from '../i18n'
import { isMixedContentBlocked } from '../services/haClient'
import { buildHostedPwaLaunchUrl, resolvePwaInstallUrl } from '../services/haOAuth'
import { isHACompanionApp } from '../services/haPanelBridge'
import type { HAConnectionTestResult, LanguagePreference, ThemePreference } from '../types'

export function SettingsView() {
  const {
    config,
    connection,
    isHAPanel,
    haExternalUrl,
    isSameOriginPwa,
    isOAuthPwa,
    logoutOAuth,
    haLiveSensors,
    syncStatus,
    syncError,
    lastSyncedAt,
    theme,
    setTheme,
    language,
    languagePreference,
    setLanguagePreference,
    t,
    updateConnection,
    connectToHomeAssistant,
    syncNow,
    discoveredCalendars,
    discoveredPersons,
    forceRefreshHASensors,
    resetDemoData,
    updateAppSettings,
    addToast,
  } = useApp()

  const [draftUrl, setDraftUrl] = useState(connection.baseUrl)
  const [draftToken, setDraftToken] = useState(connection.accessToken)
  const [showToken, setShowToken] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<HAConnectionTestResult | null>(null)
  const [syncingNow, setSyncingNow] = useState(false)
  const { isStandalone, isIos, canPromptInstall, promptInstall } = usePwaInstall()
  const pwaInstallInfo = resolvePwaInstallUrl({
    currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    externalUrl: haExternalUrl,
  })
  const haOriginForHosted = pwaInstallInfo.url.replace(/\/schichtplan-app\/?$/, '')
  const hostedPwaUrl = buildHostedPwaLaunchUrl(haOriginForHosted)
  const inCompanionApp = isHACompanionApp()
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useEffect(() => {
    setDraftUrl(connection.baseUrl)
    setDraftToken(connection.accessToken)
  }, [connection.accessToken, connection.baseUrl])

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://vitals5.github.io'

  const corsYamlSnippet = `http:\n  cors_allowed_origins:\n    - ${currentOrigin}`
  const mixedContentWarning = isMixedContentBlocked(draftUrl)
  const hasConnectionIssue =
    syncStatus === 'error' || Boolean(syncError) || testResult?.ok === false
  const showCorsHelper =
    !isHAPanel && !isOAuthPwa && (connection.mode !== 'ha' || hasConnectionIssue)

  const handleSaveAndConnect = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setTesting(true)
    try {
      const res = await connectToHomeAssistant(draftUrl, draftToken)
      setTestResult(res)
      if (res.ok) {
        addToast(
          'success',
          t('settings.connectedToast', {
            version: res.version ?? '',
            calendars: res.calendars.length,
          }),
        )
      } else {
        addToast('error', res.error ?? t('settings.connectionTestFailed'))
      }
    } finally {
      setTesting(false)
    }
  }

  const handleSwitchToHAMode = () => {
    if (draftUrl.trim() && draftToken.trim()) {
      void handleSaveAndConnect()
    } else {
      updateConnection({
        mode: 'ha',
        baseUrl: draftUrl.trim().replace(/\/+$/, ''),
        accessToken: draftToken.trim(),
      })
    }
  }

  const handleUnifiedSync = async () => {
    setSyncingNow(true)
    try {
      if (isHAPanel || haLiveSensors?.installedInHA) {
        await forceRefreshHASensors()
      } else {
        await syncNow({ showToast: true, refreshDiscovery: true })
      }
    } finally {
      setSyncingNow(false)
    }
  }

  const handleCopyCors = async () => {
    try {
      await navigator.clipboard.writeText(corsYamlSnippet)
      addToast('success', t('settings.corsCopiedToast'))
    } catch {
      addToast('error', t('settings.copyFailedToast'))
    }
  }

  const handleCopyPwaUrl = async () => {
    const url = hostedPwaUrl
    try {
      await navigator.clipboard.writeText(url)
      addToast('success', t('pwa.linkCopiedToast'))
      return
    } catch {
      // Fallback for embedded iframes where Permissions-Policy restricts Clipboard API
    }
    try {
      const ta = document.createElement('textarea')
      ta.value = url
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (ok) {
        addToast('success', t('pwa.linkCopiedToast'))
      } else {
        addToast('error', t('settings.copyFailedToast'))
      }
    } catch {
      addToast('error', t('settings.copyFailedToast'))
    }
  }

  const effectiveSyncTime = lastSyncedAt ?? config.lastConfigSyncedAt
  const locale = getLocaleTag(language)
  const detectedLangLabel = language === 'de' ? t('lang.de') : t('lang.en')

  return (
    <div className="space-y-5">
      <RuleSettings />
      <CalendarSettings />
      {/* 1. Home Assistant Connection */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold">{t('settings.haConnectionTitle')}</h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {isHAPanel
                ? t('settings.panelSubtitle')
                : connection.mode === 'ha_oauth'
                  ? t('pwa.connectedDesc')
                  : t('settings.standaloneSubtitle')}
            </p>
          </div>

          {!isHAPanel && !isOAuthPwa && (
            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              <button
                type="button"
                onClick={handleSwitchToHAMode}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  connection.mode === 'ha'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {t('settings.modeHaLive')}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateConnection({
                    ...connection,
                    mode: 'demo',
                    explicitDemo: true,
                  })
                }
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  connection.mode === 'demo'
                    ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {t('settings.modeDemoLocal')}
              </button>
            </div>
          )}
        </div>

        {isHAPanel ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1">
                  <p className="font-bold">{t('settings.panelConnectedTitle')}</p>
                  <p className="opacity-90">{t('settings.panelConnectedDesc')}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-0.5 font-mono text-[11px] opacity-85">
                    {discoveredCalendars.length > 0 && (
                      <span>
                        {t('settings.detectedSummary', {
                          calendars: discoveredCalendars.length,
                          persons: discoveredPersons.length,
                        })}
                      </span>
                    )}
                    {effectiveSyncTime && (
                      <span>
                        {t('settings.lastSync', {
                          time: new Date(effectiveSyncTime).toLocaleString(locale),
                        })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={syncingNow || syncStatus === 'syncing'}
                onClick={() => void handleUnifiedSync()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-[#191B1F] dark:text-emerald-200"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    syncingNow || syncStatus === 'syncing' ? 'animate-spin' : ''
                  }`}
                />
                <span>{t('layout.syncNow')}</span>
              </button>
            </div>

            <div className="space-y-3 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/70 p-3.5 text-xs text-[#18181B] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]">
              <div className="flex items-start gap-2.5">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold">{t('pwa.panelCardTitle')}</p>
                  <p className="text-[#52525B] dark:text-[#A1A1AA]">{t('pwa.panelCardDesc')}</p>
                </div>
              </div>

              <a
                href={hostedPwaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-2 font-mono text-[11px] font-medium break-all text-[#2563EB] transition hover:border-[#2563EB]/40 hover:underline dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#60A5FA]"
              >
                {hostedPwaUrl}
              </a>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={hostedPwaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1D4ED8]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('pwa.openStandaloneBtn')}</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyPwaUrl()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#F4F4F5] dark:hover:bg-[#22252B]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('pwa.copyLinkBtn')}</span>
                </button>
                {canShare && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator
                        .share({ title: t('app.name'), url: hostedPwaUrl })
                        .catch(() => undefined)
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#191B1F] dark:text-[#F4F4F5] dark:hover:bg-[#22252B]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t('pwa.shareLinkBtn')}</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                {t('pwa.panelInstallSteps')}
              </p>

              <a
                href={pwaInstallInfo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[#71717A] underline-offset-2 hover:text-[#18181B] hover:underline dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
              >
                <ExternalLink className="h-3 w-3 shrink-0" />
                <span>{t('pwa.localFallbackLink')}</span>
              </a>

              {pwaInstallInfo.usedExternalUrl && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  {t('pwa.usingExternalUrlHint')}
                </p>
              )}

              {inCompanionApp && (
                <p className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] leading-relaxed text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                  {t('pwa.companionAppHint')}
                </p>
              )}

              {!pwaInstallInfo.isHttps && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{t('pwa.httpsRequiredNotice')}</span>
                </div>
              )}
            </div>
          </div>
        ) : isOAuthPwa && connection.mode === 'ha_oauth' ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1">
                  <p className="font-bold">{t('pwa.connectedTitle')}</p>
                  <p className="opacity-90">{t('pwa.connectedDesc')}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-0.5 font-mono text-[11px] opacity-85">
                    {connection.baseUrl && (
                      <span>{t('pwa.connectedHost', { url: connection.baseUrl })}</span>
                    )}
                    {discoveredCalendars.length > 0 && (
                      <span>
                        {t('settings.detectedSummary', {
                          calendars: discoveredCalendars.length,
                          persons: discoveredPersons.length,
                        })}
                      </span>
                    )}
                    {effectiveSyncTime && (
                      <span>
                        {t('settings.lastSync', {
                          time: new Date(effectiveSyncTime).toLocaleString(locale),
                        })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingNow || syncStatus === 'syncing'}
                  onClick={() => void handleUnifiedSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-[#191B1F] dark:text-emerald-200"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      syncingNow || syncStatus === 'syncing' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>{t('layout.syncNow')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void logoutOAuth()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-[#191B1F] dark:text-rose-300 dark:hover:bg-rose-950/40"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('pwa.signOut')}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/70 p-3.5 text-xs text-[#18181B] dark:border-[#2C3038] dark:bg-[#111214] dark:text-[#F4F4F5]">
              <div className="flex items-start gap-2.5">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
                <div className="space-y-1">
                  <p className="font-bold">{t('pwa.installTitle')}</p>
                  {isStandalone ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('pwa.runningStandalone')}</span>
                    </span>
                  ) : canPromptInstall ? (
                    <p className="text-[#52525B] dark:text-[#A1A1AA]">
                      {t('pwa.installDescWindows')}
                    </p>
                  ) : (
                    <p className="text-[#52525B] dark:text-[#A1A1AA]">
                      {isIos ? t('pwa.installIosHint') : t('pwa.installGenericHint')}
                    </p>
                  )}
                  {isSameOriginPwa && !isStandalone && !isIos && (
                    <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                      {t('pwa.coexistHint')}
                    </p>
                  )}
                </div>
              </div>
              {!isStandalone && canPromptInstall && (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1D4ED8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('pwa.installBtn')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {connection.mode === 'demo' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <div>
                  <p className="font-bold">{t('settings.demoActiveTitle')}</p>
                  <p className="mt-0.5 opacity-90">{t('settings.demoActiveDesc')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void resetDemoData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-[#191B1F] dark:text-amber-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('settings.resetDemoCta')}</span>
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleSaveAndConnect(e)} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ha-base-url"
                    className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]"
                  >
                    {t('settings.baseUrlLabel')}
                  </label>
                  <input
                    id="ha-base-url"
                    type="url"
                    value={draftUrl}
                    onChange={(e) => setDraftUrl(e.target.value)}
                    placeholder={t('settings.baseUrlPlaceholder')}
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                  <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {t('settings.baseUrlHintPrefix')}
                    <code className="font-mono">https://</code>
                    {t('settings.baseUrlHintSuffix')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ha-access-token"
                    className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]"
                  >
                    {t('settings.tokenLabel')}
                  </label>
                  <div className="relative">
                    <input
                      id="ha-access-token"
                      type={showToken ? 'text' : 'password'}
                      value={draftToken}
                      onChange={(e) => setDraftToken(e.target.value)}
                      placeholder="eyJhbGciOiJIUzI1NiIs..."
                      className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] py-2 pr-10 pl-3 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? t('settings.hideTokenAria') : t('settings.showTokenAria')}
                      className="absolute inset-y-0 right-2 flex items-center text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                    >
                      {showToken ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {t('settings.tokenHint')}
                  </p>
                </div>
              </div>

              {mixedContentWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {t('settings.mixedContentWarningPrefix')}
                    <code className="font-mono">http://</code>
                    {t('settings.mixedContentWarningMid')}
                    <code className="font-mono">https://</code>
                    {t('settings.mixedContentWarningSuffix')}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={testing}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  <PlugZap className="h-4 w-4" />
                  <span>
                    {testing ? t('settings.connecting') : t('settings.connectAndSync')}
                  </span>
                </button>

                {connection.mode === 'ha' && (
                  <button
                    type="button"
                    disabled={syncingNow || syncStatus === 'syncing'}
                    onClick={() => void handleUnifiedSync()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold hover:bg-[#F7F7F5] disabled:opacity-50 dark:border-[#2C3038] dark:bg-[#22252B] dark:hover:bg-[#2C3038]"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        syncingNow || syncStatus === 'syncing' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{t('layout.syncNow')}</span>
                  </button>
                )}

                {connection.mode === 'ha' && (effectiveSyncTime || discoveredCalendars.length > 0) && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {discoveredCalendars.length > 0 && (
                      <span>
                        {t('settings.countsSummary', {
                          calendars: discoveredCalendars.length,
                          persons: discoveredPersons.length,
                        })}
                      </span>
                    )}
                    {effectiveSyncTime && (
                      <span>
                        {t('settings.lastSync', {
                          time: new Date(effectiveSyncTime).toLocaleString(locale),
                        })}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </form>

            {testResult && (
              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  testResult.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200'
                }`}
              >
                {testResult.ok ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className="h-4 w-4" />
                      {t('settings.connectedBanner', {
                        location: testResult.locationName || 'Home Assistant',
                        version: testResult.version ?? '',
                        calendars: testResult.calendars.length,
                        persons: testResult.persons.length,
                      })}
                    </span>
                    {testResult.timeZone && testResult.timeZone !== config.timeZone && (
                      <button
                        type="button"
                        onClick={() => {
                          updateAppSettings({ timeZone: testResult.timeZone })
                          addToast(
                            'success',
                            t('settings.timeZoneUpdatedToast', { tz: testResult.timeZone ?? '' }),
                          )
                        }}
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-[#191B1F] dark:text-emerald-200"
                      >
                        {t('settings.applyHaTimeZone', { tz: testResult.timeZone })}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="font-bold">{testResult.error}</p>
                    {testResult.hint && <p className="opacity-90">{testResult.hint}</p>}
                  </div>
                )}
              </div>
            )}

            {showCorsHelper && (
              <details
                open={hasConnectionIssue}
                className="group rounded-xl border border-[#E5E4DF] bg-[#F7F7F5]/65 p-3 text-xs dark:border-[#2C3038] dark:bg-[#111214]"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  <span>{t('settings.corsSummary')}</span>
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-2.5 space-y-2 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.corsDesc')}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyCors()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#191B1F] dark:hover:bg-[#22252B]"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{t('settings.copy')}</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[#18181B] p-3 font-mono text-xs text-zinc-100">
                    {corsYamlSnippet}
                  </pre>
                </div>
              </details>
            )}
          </div>
        )}
      </section>

      {/* 2. Theme, Language & Timezone */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <h2 className="text-base font-bold">{t('settings.appearanceTitle')}</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('settings.themeLabel')}
            </label>
            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              {(
                [
                  { id: 'system', label: t('settings.themeSystem'), icon: Monitor },
                  { id: 'light', label: t('settings.themeLight'), icon: Sun },
                  { id: 'dark', label: t('settings.themeDark'), icon: Moon },
                ] as Array<{
                  id: ThemePreference
                  label: string
                  icon: React.ComponentType<{ className?: string }>
                }>
              ).map((opt) => {
                const Icon = opt.icon
                const active = theme === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('lang.title')}
            </label>
            <div
              role="group"
              aria-label={t('lang.title')}
              className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]"
            >
              {(
                [
                  { id: 'auto', label: t('lang.auto') },
                  { id: 'de', label: t('lang.de') },
                  { id: 'en', label: t('lang.en') },
                ] as Array<{ id: LanguagePreference; label: string }>
              ).map((opt) => {
                const active = languagePreference === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguagePreference(opt.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#18181B] shadow-xs dark:bg-[#22252B] dark:text-[#F4F4F5]'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              {languagePreference === 'auto'
                ? t('lang.autoHint', { lang: detectedLangLabel })
                : t('lang.description')}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              {t('settings.timeZoneLabel')}
            </label>
            <input
              type="text"
              value={config.timeZone}
              onChange={(e) =>
                updateAppSettings({ timeZone: e.target.value.trim() || 'Europe/Berlin' })
              }
              className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
            />
          </div>
        </div>
      </section>

      <div
        data-testid="app-version-info"
        className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#71717A] dark:text-[#A1A1AA]"
      >
        <span>
          {t('app.name')}{' '}
          <code className="font-mono font-semibold text-[#18181B] dark:text-[#F4F4F5]">
            v{__APP_VERSION__}
          </code>
        </span>
        <span className="font-mono text-[11px]">
          {isHAPanel
            ? t('settings.runtimePanel')
            : isOAuthPwa
              ? t('layout.haAppBadge')
              : t('settings.runtimeStandalone')}
        </span>
      </div>
    </div>
  )
}
