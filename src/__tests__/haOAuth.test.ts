// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HAClient } from '../services/haClient'
import {
  OAUTH_STATE_KEY,
  OAUTH_TOKEN_KEY,
  HAOAuthExpiredError,
  buildOAuthAuthorizeUrl,
  createAndStoreOAuthState,
  exchangeOAuthCode,
  extractOAuthCallbackParams,
  getOAuthClientId,
  getOAuthRedirectUri,
  getValidOAuthAccessToken,
  isSameOriginHAPwa,
  loadStoredOAuthTokens,
  refreshOAuthTokens,
  resolvePwaInstallUrl,
  revokeOAuthTokens,
  saveStoredOAuthTokens,
  verifyAndConsumeOAuthState,
  type HAOAuthTokens,
} from '../services/haOAuth'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('haOAuth', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    delete window.__SCHICHTPLAN_PANEL_BRIDGE__
    vi.restoreAllMocks()
  })

  it('detects same-origin HA PWA paths only outside the sidebar panel bridge', () => {
    expect(isSameOriginHAPwa('/schichtplan-app')).toBe(true)
    expect(isSameOriginHAPwa('/schichtplan-app/')).toBe(true)
    expect(isSameOriginHAPwa('/schichtplan-app/index.html')).toBe(true)
    expect(isSameOriginHAPwa('/schichtplan')).toBe(false)
    expect(isSameOriginHAPwa('/schichtplan-app-other')).toBe(false)

    window.__SCHICHTPLAN_PANEL_BRIDGE__ = {
      isReady: () => true,
      waitForHass: async () => undefined,
      getConfig: () => null,
      getStates: () => [],
      callApi: async () => ({}) as never,
      callWS: async () => ({}) as never,
      callService: async () => undefined,
      getDarkMode: () => false,
      isNarrow: () => false,
      toggleSidebar: () => undefined,
      subscribe: () => () => undefined,
    }
    expect(isSameOriginHAPwa('/schichtplan-app/')).toBe(false)
  })

  it('builds consistent client_id, redirect_uri, and authorize URL', () => {
    expect(getOAuthClientId('https://ha.example.com/')).toBe('https://ha.example.com/')
    expect(getOAuthRedirectUri('https://ha.example.com/')).toBe(
      'https://ha.example.com/schichtplan-app/',
    )

    const authUrl = new URL(buildOAuthAuthorizeUrl('https://ha.example.com', 'state-123'))
    expect(`${authUrl.origin}${authUrl.pathname}`).toBe('https://ha.example.com/auth/authorize')
    expect(authUrl.searchParams.get('response_type')).toBe('code')
    expect(authUrl.searchParams.get('client_id')).toBe('https://ha.example.com/')
    expect(authUrl.searchParams.get('redirect_uri')).toBe(
      'https://ha.example.com/schichtplan-app/',
    )
    expect(authUrl.searchParams.get('state')).toBe('state-123')
  })

  it('extracts OAuth callback parameters', () => {
    expect(extractOAuthCallbackParams('?code=abc&state=xyz')).toEqual({
      code: 'abc',
      state: 'xyz',
      error: null,
    })
    expect(extractOAuthCallbackParams('?error=access_denied&state=s1')).toEqual({
      code: null,
      state: 's1',
      error: 'access_denied',
    })
  })

  it('creates, validates, and consumes OAuth state tokens once', () => {
    const state = createAndStoreOAuthState()
    expect(state.length).toBeGreaterThanOrEqual(16)
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeTruthy()
    expect(localStorage.getItem(OAUTH_STATE_KEY)).toBeTruthy()

    // Mismatch still consumes state so replay is impossible
    expect(verifyAndConsumeOAuthState('wrong-state')).toBe(false)
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull()
    expect(localStorage.getItem(OAUTH_STATE_KEY)).toBeNull()

    const state2 = createAndStoreOAuthState()
    expect(verifyAndConsumeOAuthState(state2)).toBe(true)
    expect(verifyAndConsumeOAuthState(state2)).toBe(false)

    // Expired state is rejected
    const expired = createAndStoreOAuthState()
    expect(verifyAndConsumeOAuthState(expired, Date.now() + 11 * 60 * 1000)).toBe(false)
  })

  it('exchanges an authorization code and persists tokens', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(_input)).toBe('https://ha.example.com/auth/token')
      expect(init?.method).toBe('POST')
      const body = new URLSearchParams(String(init?.body ?? ''))
      expect(body.get('grant_type')).toBe('authorization_code')
      expect(body.get('code')).toBe('auth-code-1')
      expect(body.get('client_id')).toBe('https://ha.example.com/')
      return jsonResponse({
        access_token: 'acc-1',
        refresh_token: 'ref-1',
        expires_in: 1800,
      })
    })

    const tokens = await exchangeOAuthCode({
      origin: 'https://ha.example.com',
      code: 'auth-code-1',
      fetchFn,
    })

    expect(tokens.accessToken).toBe('acc-1')
    expect(tokens.refreshToken).toBe('ref-1')
    expect(tokens.baseUrl).toBe('https://ha.example.com')
    expect(loadStoredOAuthTokens('https://ha.example.com')).toEqual(tokens)
    expect(loadStoredOAuthTokens('https://other.example.com')).toBeNull()
  })

  it('deduplicates concurrent token refreshes and clears tokens on HTTP 400', async () => {
    const initial: HAOAuthTokens = {
      baseUrl: 'https://ha.example.com',
      clientId: 'https://ha.example.com/',
      accessToken: 'old-acc',
      refreshToken: 'ref-shared',
      expiresAtMs: Date.now() - 1000,
    }
    saveStoredOAuthTokens(initial)

    let calls = 0
    const fetchFn = vi.fn(async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 15))
      return jsonResponse({
        access_token: 'new-acc',
        refresh_token: 'new-ref',
        expires_in: 1800,
      })
    })

    const [t1, t2] = await Promise.all([
      refreshOAuthTokens({ tokens: initial, fetchFn }),
      refreshOAuthTokens({ tokens: initial, fetchFn }),
    ])

    expect(calls).toBe(1)
    expect(t1.accessToken).toBe('new-acc')
    expect(t2.accessToken).toBe('new-acc')
    expect(loadStoredOAuthTokens('https://ha.example.com')?.accessToken).toBe('new-acc')

    // Invalid refresh token clears stored session and raises HAOAuthExpiredError
    const expiredFetch = vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400))
    await expect(
      refreshOAuthTokens({ tokens: t1, fetchFn: expiredFetch }),
    ).rejects.toBeInstanceOf(HAOAuthExpiredError)
    expect(localStorage.getItem(OAUTH_TOKEN_KEY)).toBeNull()
  })

  it('returns cached token when fresh and refreshes when forced or expiring', async () => {
    const valid: HAOAuthTokens = {
      baseUrl: 'https://ha.example.com',
      clientId: 'https://ha.example.com/',
      accessToken: 'fresh-acc',
      refreshToken: 'ref-1',
      expiresAtMs: Date.now() + 10 * 60 * 1000,
    }
    saveStoredOAuthTokens(valid)

    const fetchFn = vi.fn(async () =>
      jsonResponse({ access_token: 'forced-acc', expires_in: 1800 }),
    )

    expect(
      await getValidOAuthAccessToken({ origin: 'https://ha.example.com', fetchFn }),
    ).toBe('fresh-acc')
    expect(fetchFn).not.toHaveBeenCalled()

    expect(
      await getValidOAuthAccessToken({
        origin: 'https://ha.example.com',
        forceRefresh: true,
        fetchFn,
      }),
    ).toBe('forced-acc')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('revokes refresh tokens and clears local storage', async () => {
    const tokens: HAOAuthTokens = {
      baseUrl: 'https://ha.example.com',
      clientId: 'https://ha.example.com/',
      accessToken: 'acc-1',
      refreshToken: 'ref-to-revoke',
      expiresAtMs: Date.now() + 60_000,
    }
    saveStoredOAuthTokens(tokens)

    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body ?? ''))
      expect(body.get('action')).toBe('revoke')
      expect(body.get('token')).toBe('ref-to-revoke')
      return new Response(null, { status: 200 })
    })

    await revokeOAuthTokens({ tokens, fetchFn })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(OAUTH_TOKEN_KEY)).toBeNull()
  })

  it('retries an HTTP 401 once in HAClient after refreshing the OAuth token', async () => {
    let activeToken = 'stale-token'
    const getAccessToken = vi.fn(async (forceRefresh?: boolean) => {
      if (forceRefresh) {
        activeToken = 'refreshed-token'
      }
      return activeToken
    })
    const onAuthExpired = vi.fn()

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization')
      const url = String(input)
      if (auth === 'Bearer stale-token') {
        return new Response('Unauthorized', { status: 401 })
      }
      if (url.endsWith('/api/config')) {
        return jsonResponse({
          location_name: 'Home',
          time_zone: 'Europe/Berlin',
          version: '2026.1.0',
        })
      }
      return jsonResponse([])
    })

    const client = new HAClient({
      baseUrl: 'https://ha.example.com',
      accessToken: '',
      getAccessToken,
      onAuthExpired,
      fetchFn,
    })

    const res = await client.testConnection()
    expect(res.ok).toBe(true)
    expect(getAccessToken).toHaveBeenNthCalledWith(1, false)
    expect(getAccessToken).toHaveBeenNthCalledWith(2, true)
    expect(onAuthExpired).not.toHaveBeenCalled()
    client.close()

    // When refresh throws HAOAuthExpiredError, onAuthExpired fires and client fails cleanly
    const expiredClient = new HAClient({
      baseUrl: 'https://ha.example.com',
      accessToken: '',
      getAccessToken: async (force) => {
        if (force) throw new HAOAuthExpiredError()
        return 'stale-token'
      },
      onAuthExpired,
      fetchFn: vi.fn(async () => new Response('Unauthorized', { status: 401 })),
    })

    const expiredRes = await expiredClient.testConnection()
    expect(expiredRes.ok).toBe(false)
    expect(onAuthExpired).toHaveBeenCalledTimes(1)
    expiredClient.close()
  })

  it('resolves the standalone PWA install URL across HTTPS, HTTP LAN, localhost, and plain HTTP', () => {
    expect(
      resolvePwaInstallUrl({
        currentOrigin: 'https://ha.example.com/',
        externalUrl: 'https://external.example.com/',
      }),
    ).toEqual({
      url: 'https://ha.example.com/schichtplan-app/',
      isHttps: true,
      usedExternalUrl: false,
    })

    expect(
      resolvePwaInstallUrl({
        currentOrigin: 'http://192.168.178.10:8123',
        externalUrl: 'https://ha.example.com/',
      }),
    ).toEqual({
      url: 'https://ha.example.com/schichtplan-app/',
      isHttps: true,
      usedExternalUrl: true,
    })

    expect(
      resolvePwaInstallUrl({
        currentOrigin: 'http://localhost:8123',
        externalUrl: null,
      }),
    ).toEqual({
      url: 'http://localhost:8123/schichtplan-app/',
      isHttps: true,
      usedExternalUrl: false,
    })

    expect(
      resolvePwaInstallUrl({
        currentOrigin: 'http://192.168.178.10:8123',
        externalUrl: 'http://homeassistant.local:8123',
      }),
    ).toEqual({
      url: 'http://192.168.178.10:8123/schichtplan-app/',
      isHttps: false,
      usedExternalUrl: false,
    })
  })
})
