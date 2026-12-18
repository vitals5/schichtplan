export interface HAPanelStateSnapshot {
  ready: boolean
  darkMode: boolean
  narrow: boolean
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
  isNarrow(): boolean
  toggleSidebar(): void
  subscribe(cb: (snapshot: HAPanelStateSnapshot) => void): () => void
  subscribeEvents?: (eventType: string, cb: (event: unknown) => void) => Promise<() => void>
}

declare global {
  interface Window {
    __SCHICHTPLAN_PANEL_BRIDGE__?: HAPanelBridge
  }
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
