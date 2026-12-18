import { getHAPanelBridge } from './haPanelBridge'

export const OAUTH_TOKEN_KEY = 'schichtplan_ha_oauth_v1'
export const OAUTH_STATE_KEY = 'schichtplan_ha_oauth_state_v1'
export const OAUTH_TARGET_URL_KEY = 'schichtplan_ha_oauth_target_v1'
export const PWA_APP_PATH = '/schichtplan-app'
export const PWA_OAUTH_TOKEN_PATH = '/schichtplan-app/oauth/token'
export const OFFICIAL_PWA_BASE_URL = 'https://schichtplan.vs-net.uk/'
export const HOSTED_PWA_ORIGINS = [
  'https://schichtplan.vs-net.uk',
  'https://vitals5.github.io',
] as const

const STATE_TTL_MS = 10 * 60 * 1000
const DEFAULT_TOKEN_BUFFER_MS = 60_000

export interface HAOAuthTokens {
  baseUrl: string
  clientId: string
  accessToken: string
  refreshToken: string
  expiresAtMs: number
}

interface StoredOAuthState {
  state: string
  createdAtMs: number
  haBaseUrl?: string
}

export class HAOAuthExpiredError extends Error {
  constructor(message = 'Home Assistant session expired. Please sign in again.') {
    super(message)
    this.name = 'HAOAuthExpiredError'
  }
}

const inFlightRefreshes = new Map<string, Promise<HAOAuthTokens>>()

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

export function normalizeOrigin(origin?: string): string {
  const raw =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  return raw.trim().replace(/\/+$/, '')
}

export function isSameOriginHAPwa(pathname?: string): boolean {
  if (getHAPanelBridge()) return false
  const path =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '')
  return path === PWA_APP_PATH || path.startsWith(`${PWA_APP_PATH}/`)
}

export function isHostedPwaOrigin(origin?: string): boolean {
  if (getHAPanelBridge()) return false
  const norm = normalizeOrigin(origin).toLowerCase()
  return (HOSTED_PWA_ORIGINS as readonly string[]).includes(norm)
}

export function isOAuthPwaApp(origin?: string, pathname?: string): boolean {
  return isSameOriginHAPwa(pathname) || isHostedPwaOrigin(origin)
}

export function isValidHaOAuthUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:') return Boolean(parsed.hostname)
    if (parsed.protocol === 'http:') {
      return (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]'
      )
    }
    return false
  } catch {
    return false
  }
}

export function extractHaUrlParam(search: string): string | null {
  const raw = new URLSearchParams(search).get('ha')
  if (!raw) return null
  const trimmed = raw.trim()
  if (!isValidHaOAuthUrl(trimmed)) return null
  try {
    return normalizeOrigin(new URL(trimmed).origin)
  } catch {
    return null
  }
}

export function loadStoredOAuthTargetUrl(): string {
  const raw = safeLocalStorage()?.getItem(OAUTH_TARGET_URL_KEY)
  if (!raw) return ''
  return isValidHaOAuthUrl(raw) ? normalizeOrigin(raw) : ''
}

export function saveStoredOAuthTargetUrl(baseUrl: string): void {
  const norm = normalizeOrigin(baseUrl)
  if (!norm || !isValidHaOAuthUrl(norm)) return
  safeLocalStorage()?.setItem(OAUTH_TARGET_URL_KEY, norm)
}

export function clearStoredOAuthTargetUrl(): void {
  safeLocalStorage()?.removeItem(OAUTH_TARGET_URL_KEY)
}

export function buildHostedPwaLaunchUrl(
  haBaseUrl: string,
  hostedBaseUrl = OFFICIAL_PWA_BASE_URL,
): string {
  const cleanHost = hostedBaseUrl.endsWith('/') ? hostedBaseUrl : `${hostedBaseUrl}/`
  const cleanHa = normalizeOrigin(haBaseUrl)
  return cleanHa ? `${cleanHost}?ha=${encodeURIComponent(cleanHa)}` : cleanHost
}

export function getOAuthClientId(origin?: string): string {
  return `${normalizeOrigin(origin)}/`
}

export function getOAuthRedirectUri(origin?: string, pathname?: string): string {
  const base = normalizeOrigin(origin)
  if (pathname !== undefined) {
    if (pathname === PWA_APP_PATH || pathname.startsWith(`${PWA_APP_PATH}/`)) {
      return `${base}${PWA_APP_PATH}/`
    }
    if (pathname === '/schichtplan' || pathname.startsWith('/schichtplan/')) {
      return `${base}/schichtplan/`
    }
    return `${base}/`
  }
  if (origin !== undefined) {
    return `${base}${PWA_APP_PATH}/`
  }
  if (typeof window !== 'undefined') {
    const winPath = window.location.pathname
    if (winPath === PWA_APP_PATH || winPath.startsWith(`${PWA_APP_PATH}/`)) {
      return `${base}${PWA_APP_PATH}/`
    }
    if (winPath === '/schichtplan' || winPath.startsWith('/schichtplan/')) {
      return `${base}/schichtplan/`
    }
    return `${base}/`
  }
  return `${base}${PWA_APP_PATH}/`
}

function isSecurePwaOrigin(origin: string): boolean {
  if (/^https:\/\//i.test(origin)) return true
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin)
}

export function resolvePwaInstallUrl(options: {
  currentOrigin?: string
  externalUrl?: string | null
}): { url: string; isHttps: boolean; usedExternalUrl: boolean } {
  const current = normalizeOrigin(options.currentOrigin)
  const external = options.externalUrl ? normalizeOrigin(options.externalUrl) : ''

  if (current && isSecurePwaOrigin(current)) {
    return {
      url: `${current}${PWA_APP_PATH}/`,
      isHttps: true,
      usedExternalUrl: false,
    }
  }
  if (external && isSecurePwaOrigin(external)) {
    return {
      url: `${external}${PWA_APP_PATH}/`,
      isHttps: true,
      usedExternalUrl: true,
    }
  }
  return {
    url: current ? `${current}${PWA_APP_PATH}/` : `${PWA_APP_PATH}/`,
    isHttps: false,
    usedExternalUrl: false,
  }
}

export function loadStoredOAuthTokens(expectedOrigin?: string): HAOAuthTokens | null {
  const raw = safeLocalStorage()?.getItem(OAUTH_TOKEN_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<HAOAuthTokens>
    if (
      typeof parsed.baseUrl !== 'string' ||
      typeof parsed.clientId !== 'string' ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      typeof parsed.expiresAtMs !== 'number' ||
      !parsed.accessToken ||
      !parsed.refreshToken
    ) {
      return null
    }
    const baseUrl = normalizeOrigin(parsed.baseUrl)
    if (expectedOrigin && baseUrl !== normalizeOrigin(expectedOrigin)) {
      return null
    }
    return {
      baseUrl,
      clientId: parsed.clientId,
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAtMs: parsed.expiresAtMs,
    }
  } catch {
    return null
  }
}

export function saveStoredOAuthTokens(tokens: HAOAuthTokens): void {
  safeLocalStorage()?.setItem(OAUTH_TOKEN_KEY, JSON.stringify(tokens))
}

export function clearStoredOAuthTokens(): void {
  safeLocalStorage()?.removeItem(OAUTH_TOKEN_KEY)
}

export function isTokenExpiringSoon(
  tokens: HAOAuthTokens,
  nowMs = Date.now(),
  bufferMs = DEFAULT_TOKEN_BUFFER_MS,
): boolean {
  return nowMs + bufferMs >= tokens.expiresAtMs
}

function generateRandomState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export function createAndStoreOAuthState(haBaseUrl?: string): string {
  const state = generateRandomState()
  const cleanHa = haBaseUrl ? normalizeOrigin(haBaseUrl) : undefined
  const payload = JSON.stringify({
    state,
    createdAtMs: Date.now(),
    ...(cleanHa ? { haBaseUrl: cleanHa } : {}),
  } satisfies StoredOAuthState)
  safeSessionStorage()?.setItem(OAUTH_STATE_KEY, payload)
  safeLocalStorage()?.setItem(OAUTH_STATE_KEY, payload)
  return state
}

function readStoredState(storage: Storage | null): StoredOAuthState | null {
  const raw = storage?.getItem(OAUTH_STATE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOAuthState>
    if (typeof parsed.state === 'string' && typeof parsed.createdAtMs === 'number') {
      return {
        state: parsed.state,
        createdAtMs: parsed.createdAtMs,
        ...(typeof parsed.haBaseUrl === 'string' ? { haBaseUrl: parsed.haBaseUrl } : {}),
      }
    }
    return null
  } catch {
    return null
  }
}

export function verifyAndConsumeOAuthStateWithContext(
  receivedState: string | null,
  nowMs = Date.now(),
): { valid: boolean; haBaseUrl: string | null } {
  const sess = readStoredState(safeSessionStorage())
  const local = readStoredState(safeLocalStorage())
  safeSessionStorage()?.removeItem(OAUTH_STATE_KEY)
  safeLocalStorage()?.removeItem(OAUTH_STATE_KEY)

  const stored = sess ?? local
  if (!stored) return { valid: false, haBaseUrl: null }
  if (nowMs - stored.createdAtMs > STATE_TTL_MS) {
    return { valid: false, haBaseUrl: null }
  }
  const valid = Boolean(receivedState && receivedState === stored.state)
  return {
    valid,
    haBaseUrl: valid && stored.haBaseUrl ? normalizeOrigin(stored.haBaseUrl) : null,
  }
}

export function verifyAndConsumeOAuthState(
  receivedState: string | null,
  nowMs = Date.now(),
): boolean {
  return verifyAndConsumeOAuthStateWithContext(receivedState, nowMs).valid
}

export function buildOAuthAuthorizeUrl(
  haBaseUrl: string,
  state: string,
  clientOrigin?: string,
  clientPathname?: string,
): string {
  const haBase = normalizeOrigin(haBaseUrl)
  const effOrigin = clientOrigin ? normalizeOrigin(clientOrigin) : haBase
  const clientId = getOAuthClientId(effOrigin)
  const redirectUri = getOAuthRedirectUri(
    effOrigin,
    clientOrigin ? (clientPathname ?? '/') : PWA_APP_PATH,
  )
  return (
    `${haBase}/auth/authorize` +
    `?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`
  )
}

export function resolveTokenEndpoints(haBaseUrl: string, clientOrigin?: string): string[] {
  const haBase = normalizeOrigin(haBaseUrl)
  const appOrigin = clientOrigin ? normalizeOrigin(clientOrigin) : ''
  if (!appOrigin || haBase === appOrigin) {
    return [`${haBase}/auth/token`]
  }
  return [`${haBase}${PWA_OAUTH_TOKEN_PATH}`, `${haBase}/auth/token`]
}

async function postTokenWithFallback(
  endpoints: string[],
  body: URLSearchParams,
  fetchImpl: typeof fetch,
): Promise<Response> {
  let lastResp: Response | null = null
  for (let i = 0; i < endpoints.length; i += 1) {
    const resp = await fetchImpl(endpoints[i], {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    lastResp = resp
    if (resp.status !== 404 || i === endpoints.length - 1) {
      return resp
    }
  }
  return lastResp!
}

export function extractOAuthCallbackParams(search: string): {
  code: string | null
  state: string | null
  error: string | null
} {
  const params = new URLSearchParams(search)
  return {
    code: params.get('code'),
    state: params.get('state'),
    error: params.get('error'),
  }
}

interface TokenResponseBody {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  error_description?: string
  error?: string
}

export async function exchangeOAuthCode(options: {
  origin: string
  code: string
  clientOrigin?: string
  fetchFn?: typeof fetch
}): Promise<HAOAuthTokens> {
  const baseUrl = normalizeOrigin(options.origin)
  const clientOrigin = options.clientOrigin ? normalizeOrigin(options.clientOrigin) : baseUrl
  const clientId = getOAuthClientId(clientOrigin)
  const fetchImpl = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: options.code,
    client_id: clientId,
  })

  const endpoints = resolveTokenEndpoints(baseUrl, options.clientOrigin)
  const response = await postTokenWithFallback(endpoints, body, fetchImpl)

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(
      text ? `OAuth token exchange failed (HTTP ${response.status}): ${text.slice(0, 160)}` : `OAuth token exchange failed (HTTP ${response.status})`,
    )
  }

  const data = (await response.json()) as TokenResponseBody
  if (!data.access_token || !data.refresh_token) {
    throw new Error('Home Assistant did not return valid OAuth tokens.')
  }
  const expiresInSec = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 1800
  const tokens: HAOAuthTokens = {
    baseUrl,
    clientId,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAtMs: Date.now() + expiresInSec * 1000,
  }
  saveStoredOAuthTokens(tokens)
  return tokens
}

export async function refreshOAuthTokens(options: {
  tokens: HAOAuthTokens
  clientOrigin?: string
  fetchFn?: typeof fetch
}): Promise<HAOAuthTokens> {
  const key = options.tokens.refreshToken
  const existing = inFlightRefreshes.get(key)
  if (existing) return existing

  const fetchImpl = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  const run = (async (): Promise<HAOAuthTokens> => {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: options.tokens.refreshToken,
      client_id: options.tokens.clientId,
    })

    const endpoints = resolveTokenEndpoints(
      options.tokens.baseUrl,
      options.clientOrigin ?? options.tokens.clientId,
    )
    const response = await postTokenWithFallback(endpoints, body, fetchImpl)

    if (response.status === 400 || response.status === 401) {
      clearStoredOAuthTokens()
      throw new HAOAuthExpiredError()
    }
    if (!response.ok) {
      throw new Error(`OAuth token refresh failed (HTTP ${response.status})`)
    }

    const data = (await response.json()) as TokenResponseBody
    if (!data.access_token) {
      clearStoredOAuthTokens()
      throw new HAOAuthExpiredError()
    }
    const expiresInSec =
      typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 1800
    const next: HAOAuthTokens = {
      ...options.tokens,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || options.tokens.refreshToken,
      expiresAtMs: Date.now() + expiresInSec * 1000,
    }
    saveStoredOAuthTokens(next)
    return next
  })().finally(() => {
    inFlightRefreshes.delete(key)
  })

  inFlightRefreshes.set(key, run)
  return run
}

export async function getValidOAuthAccessToken(options: {
  origin: string
  forceRefresh?: boolean
  clientOrigin?: string
  fetchFn?: typeof fetch
}): Promise<string> {
  const stored = loadStoredOAuthTokens(options.origin)
  if (!stored) {
    throw new HAOAuthExpiredError()
  }
  if (!options.forceRefresh && !isTokenExpiringSoon(stored)) {
    return stored.accessToken
  }
  const refreshed = await refreshOAuthTokens({
    tokens: stored,
    clientOrigin: options.clientOrigin,
    fetchFn: options.fetchFn,
  })
  return refreshed.accessToken
}

export async function revokeOAuthTokens(options: {
  tokens: HAOAuthTokens | null
  clientOrigin?: string
  fetchFn?: typeof fetch
}): Promise<void> {
  const fetchImpl = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  try {
    if (options.tokens?.refreshToken) {
      const body = new URLSearchParams({
        action: 'revoke',
        token: options.tokens.refreshToken,
      })
      const endpoints = resolveTokenEndpoints(
        options.tokens.baseUrl,
        options.clientOrigin ?? options.tokens.clientId,
      )
      await postTokenWithFallback(endpoints, body, fetchImpl).catch(() => undefined)
    }
  } finally {
    clearStoredOAuthTokens()
  }
}
