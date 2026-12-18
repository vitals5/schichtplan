import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  PlugZap,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { isMixedContentBlocked } from '../services/haClient'
import type { HAConnectionTestResult, ThemePreference } from '../types'

export function SettingsView() {
  const {
    config,
    connection,
    isHAPanel,
    haLiveSensors,
    syncStatus,
    syncError,
    lastSyncedAt,
    theme,
    setTheme,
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
  const showCorsHelper = !isHAPanel && (connection.mode !== 'ha' || hasConnectionIssue)

  const handleSaveAndConnect = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setTesting(true)
    try {
      const res = await connectToHomeAssistant(draftUrl, draftToken)
      setTestResult(res)
      if (res.ok) {
        addToast(
          'success',
          `Mit Home Assistant ${res.version ?? ''} verbunden (${res.calendars.length} Kalender) — Live-Sync aktiv.`,
        )
      } else {
        addToast('error', res.error ?? 'Verbindungstest fehlgeschlagen.')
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
        await syncNow({ showToast: true })
      }
    } finally {
      setSyncingNow(false)
    }
  }

  const handleCopyCors = async () => {
    try {
      await navigator.clipboard.writeText(corsYamlSnippet)
      addToast('success', 'CORS-Snippet in Zwischenablage kopiert.')
    } catch {
      addToast('error', 'Kopieren nicht möglich.')
    }
  }

  const effectiveSyncTime = lastSyncedAt ?? config.lastConfigSyncedAt

  return (
    <div className="space-y-5">
      {/* 1. Home Assistant Connection */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold">Home Assistant Verbindung</h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {isHAPanel
                ? 'Eingebettetes Sidebar-Panel: nutzt deine aktive Home-Assistant-Sitzung und synchronisiert automatisch.'
                : 'Sobald Home Assistant URL und Access Token eingetragen sind, wird Home Assistant direkt als Live-Backend genutzt.'}
            </p>
          </div>

          {!isHAPanel && (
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
                Home Assistant Live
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
                Demo-Modus (lokal)
              </button>
            </div>
          )}
        </div>

        {isHAPanel ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1">
                <p className="font-bold">
                  Direkt mit Home Assistant verbunden (Sidebar-Panel)
                </p>
                <p className="opacity-90">
                  Profile, Personen, Overlays und Rotationsmuster werden automatisch zentral in Home Assistant gespeichert und live zwischen deinen Geräten synchronisiert.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-0.5 font-mono text-[11px] opacity-85">
                  {discoveredCalendars.length > 0 && (
                    <span>
                      Erkannt: {discoveredCalendars.length} Kalender · {discoveredPersons.length} Personen
                    </span>
                  )}
                  {effectiveSyncTime && (
                    <span>
                      Letzter Sync: {new Date(effectiveSyncTime).toLocaleString('de-DE')}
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
              <span>Jetzt synchronisieren</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {connection.mode === 'demo' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <div>
                  <p className="font-bold">Lokaler Demo-Modus aktiv</p>
                  <p className="mt-0.5 opacity-90">
                    Trage unten Home Assistant URL und Token ein und klicke auf „Verbinden &amp; direkt synchronisieren“, um sofort live umzustellen.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void resetDemoData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-[#191B1F] dark:text-amber-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Demo-Daten zurücksetzen</span>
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
                    Home Assistant Base URL
                  </label>
                  <input
                    id="ha-base-url"
                    type="url"
                    value={draftUrl}
                    onChange={(e) => setDraftUrl(e.target.value)}
                    placeholder="https://ha.deine-domain.de"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm dark:border-[#2C3038] dark:bg-[#111214]"
                  />
                  <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    Bei GitHub Pages zwingend <code className="font-mono">https://</code> (kein abschließender Slash).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ha-access-token"
                    className="mb-1 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]"
                  >
                    Long-Lived Access Token (Non-Admin empfohlen)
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
                      aria-label={showToken ? 'Token verbergen' : 'Token anzeigen'}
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
                    Bleibt nur lokal im Browser gespeichert und aktiviert direkt das HA-Backend.
                  </p>
                </div>
              </div>

              {mixedContentWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Diese Seite läuft über HTTPS, die HA-URL beginnt jedoch mit{' '}
                    <code className="font-mono">http://</code>. Browser blockieren solche Mixed-Content-Anfragen. Bitte <code className="font-mono">https://</code> nutzen.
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
                    {testing
                      ? 'Verbinde & synchronisiere…'
                      : 'Verbinden & direkt synchronisieren'}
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
                    <span>Jetzt synchronisieren</span>
                  </button>
                )}

                {connection.mode === 'ha' && (effectiveSyncTime || discoveredCalendars.length > 0) && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {discoveredCalendars.length > 0 && (
                      <span>
                        {discoveredCalendars.length} Kalender · {discoveredPersons.length} Personen
                      </span>
                    )}
                    {effectiveSyncTime && (
                      <span>
                        Letzter Sync: {new Date(effectiveSyncTime).toLocaleString('de-DE')}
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
                      Verbunden mit {testResult.locationName || 'Home Assistant'} (v
                      {testResult.version}) · {testResult.calendars.length} Kalender ·{' '}
                      {testResult.persons.length} Personen
                    </span>
                    {testResult.timeZone && testResult.timeZone !== config.timeZone && (
                      <button
                        type="button"
                        onClick={() => {
                          updateAppSettings({ timeZone: testResult.timeZone })
                          addToast('success', `Zeitzone auf ${testResult.timeZone} gesetzt.`)
                        }}
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-[#191B1F] dark:text-emerald-200"
                      >
                        HA-Zeitzone übernehmen ({testResult.timeZone})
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
                  <span>CORS-Einrichtung für configuration.yaml</span>
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-2.5 space-y-2 border-t border-[#E5E4DF] pt-2.5 dark:border-[#2C3038]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      Für externen PWA-Zugriff diese Origin in Home Assistant freischalten:
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyCors()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F7F7F5] dark:border-[#2C3038] dark:bg-[#191B1F] dark:hover:bg-[#22252B]"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Kopieren</span>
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

      {/* 2. Theme & Timezone */}
      <section className="rounded-2xl border border-[#E5E4DF] bg-[#FFFFFF] p-4 sm:p-5 dark:border-[#2C3038] dark:bg-[#191B1F]">
        <h2 className="text-base font-bold">Darstellung &amp; Zeitzone</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              Erscheinungsbild (Standard: Systempräferenz)
            </label>
            <div className="inline-flex rounded-xl bg-[#F7F7F5] p-1 dark:bg-[#111214]">
              {(
                [
                  { id: 'system', label: 'System', icon: Monitor },
                  { id: 'light', label: 'Hell', icon: Sun },
                  { id: 'dark', label: 'Dunkel', icon: Moon },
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
              IANA-Zeitzone (für DST-sichere ISO-Zeitstempel)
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
          SchichtPlan{' '}
          <code className="font-mono font-semibold text-[#18181B] dark:text-[#F4F4F5]">
            v{__APP_VERSION__}
          </code>
        </span>
        <span className="font-mono text-[11px]">
          {isHAPanel ? 'Home Assistant Sidebar-Panel' : 'Standalone PWA'}
        </span>
      </div>
    </div>
  )
}
