export interface HAPanelStateSnapshot {
  ready: boolean
  darkMode: boolean
  narrow: boolean
  language?: string | null
  externalUrl?: string | null
}

export interface HAPanelRawState {
  entity_id: string
  state: string
  attributes?: {
    friendly_name?: string
    supported_features?: number
    grund?: string
  }
}

export interface HAPanelBridge {
  isReady(): boolean
  waitForHass(): Promise<void>
  getConfig(): {
    version?: string
    location_name?: string
    time_zone?: string
    external_url?: string | null
    internal_url?: string | null
  } | null
  getStates(): HAPanelRawState[]
  callApi<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    parameters?: Record<string, unknown>,
  ): Promise<T>
  callWS<T = unknown>(msg: Record<string, unknown>): Promise<T>
  callService(
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: Record<string, unknown>,
  ): Promise<unknown>
  getDarkMode(): boolean
  getLanguage?(): string | null
  isNarrow(): boolean
  toggleSidebar(): void
  subscribe(cb: (snapshot: HAPanelStateSnapshot) => void): () => void
  subscribeEvents?: (eventType: string, cb: (event: unknown) => void) => Promise<() => void>
}

export const ANDROID_APP_UA_TOKEN = 'SchichtPlanAndroidApp'

declare global {
  interface Window {
    __SCHICHTPLAN_PANEL_BRIDGE__?: HAPanelBridge
    SchichtPlanNativeScroll?: unknown
    externalApp?: unknown
    externalAppV2?: unknown
    webkit?: {
      messageHandlers?: {
        externalBus?: unknown
      }
    }
  }
}

function hasCompanionBridgeOnWindow(win: Window): boolean {
  return Boolean(
    win.externalApp ||
      win.externalAppV2 ||
      win.webkit?.messageHandlers?.externalBus,
  )
}

export function isHACompanionApp(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.userAgent === 'string' &&
      /Home Assistant/i.test(navigator.userAgent)
    ) {
      return true
    }
    if (hasCompanionBridgeOnWindow(window)) {
      return true
    }
    if (window.parent && window.parent !== window && hasCompanionBridgeOnWindow(window.parent)) {
      return true
    }
  } catch {
    // Cross-origin parent frames cleanly fall back to false
  }
  return false
}

export function isStandaloneAndroidApp(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.userAgent === 'string' &&
      navigator.userAgent.includes(ANDROID_APP_UA_TOKEN)
    ) {
      return true
    }
    if (window.SchichtPlanNativeScroll) {
      return true
    }
    if (window.parent && window.parent !== window && window.parent.SchichtPlanNativeScroll) {
      return true
    }
  } catch {
    // Cross-origin parent frames cleanly fall back to false
  }
  return false
}

export function getHAPanelBridge(): HAPanelBridge | null {
  if (typeof window === 'undefined') return null
  try {
    if (window.__SCHICHTPLAN_PANEL_BRIDGE__) {
      return window.__SCHICHTPLAN_PANEL_BRIDGE__
    }
    if (window.parent && window.parent !== window && window.parent.__SCHICHTPLAN_PANEL_BRIDGE__) {
      return window.parent.__SCHICHTPLAN_PANEL_BRIDGE__
    }
  } catch {
    // Cross-origin parent frames cleanly fall back to standalone mode
  }
  return null
}
