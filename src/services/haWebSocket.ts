import { getActiveRuntimeLanguage, translate } from '../i18n'

export class HAWebSocketError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'HAWebSocketError'
    this.code = code
  }
}

export type WebSocketFactory = (url: string) => WebSocket

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface HAWSMessage {
  id?: number
  type: string
  success?: boolean
  result?: unknown
  event?: unknown
  error?: { code?: string; message?: string }
  message?: string
}

export function httpUrlToWsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (clean.startsWith('https://')) {
    return `wss://${clean.slice('https://'.length)}/api/websocket`
  }
  if (clean.startsWith('http://')) {
    return `ws://${clean.slice('http://'.length)}/api/websocket`
  }
  return `wss://${clean}/api/websocket`
}

export class HAWebSocketClient {
  private baseUrl: string
  private accessToken: string
  private getAccessToken?: (forceRefresh?: boolean) => Promise<string>
  private createWebSocket: WebSocketFactory
  private ws: WebSocket | null = null
  private connectPromise: Promise<void> | null = null
  private nextId = 1
  private pending = new Map<number, PendingRequest>()
  private eventListeners = new Map<number, (event: unknown) => void>()
  private timeoutMs: number

  constructor(options: {
    baseUrl: string
    accessToken: string
    getAccessToken?: (forceRefresh?: boolean) => Promise<string>
    createWebSocket?: WebSocketFactory
    timeoutMs?: number
  }) {
    this.baseUrl = options.baseUrl
    this.accessToken = options.accessToken
    this.getAccessToken = options.getAccessToken
    this.createWebSocket =
      options.createWebSocket ?? ((url: string) => new WebSocket(url))
    this.timeoutMs = options.timeoutMs ?? 12_000
  }

  private cleanupSocket(err?: Error): void {
    const failure =
      err ??
      new HAWebSocketError(
        'ws_closed',
        translate(getActiveRuntimeLanguage(), 'err.wsDisconnected'),
      )
    for (const [, req] of this.pending) {
      clearTimeout(req.timer)
      req.reject(failure)
    }
    this.pending.clear()
    this.eventListeners.clear()
    this.ws = null
    this.connectPromise = null
  }

  private async ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === 1) {
      return
    }
    try {
      await this.connectOnce(false)
    } catch (err) {
      if (
        err instanceof HAWebSocketError &&
        err.code === 'auth_invalid' &&
        this.getAccessToken
      ) {
        await this.connectOnce(true)
        return
      }
      throw err
    }
  }

  private async connectOnce(forceRefreshToken: boolean): Promise<void> {
    if (this.ws && this.ws.readyState === 1) {
      return
    }
    if (this.connectPromise) {
      return this.connectPromise
    }

    this.connectPromise = new Promise<void>((resolve, reject) => {
      const wsUrl = httpUrlToWsUrl(this.baseUrl)
      let settled = false
      let socket: WebSocket

      try {
        socket = this.createWebSocket(wsUrl)
      } catch (err) {
        this.connectPromise = null
        reject(
          new HAWebSocketError(
            'ws_init_failed',
            err instanceof Error
              ? err.message
              : translate(getActiveRuntimeLanguage(), 'err.wsInitFailed'),
          ),
        )
        return
      }

      const authTimer = setTimeout(() => {
        if (!settled) {
          settled = true
          try {
            socket.close()
          } catch {
            // ignore
          }
          this.cleanupSocket(
            new HAWebSocketError(
              'ws_timeout',
              translate(getActiveRuntimeLanguage(), 'err.wsHandshakeTimeout'),
            ),
          )
          reject(
            new HAWebSocketError(
              'ws_timeout',
              translate(getActiveRuntimeLanguage(), 'err.wsConnectTimeout'),
            ),
          )
        }
      }, this.timeoutMs)

      socket.onmessage = (event) => {
        let msg: HAWSMessage
        try {
          msg = JSON.parse(String(event.data)) as HAWSMessage
        } catch {
          return
        }

        if (msg.type === 'auth_required') {
          void (async () => {
            try {
              const token = this.getAccessToken
                ? await this.getAccessToken(forceRefreshToken)
                : this.accessToken
              if (token) {
                this.accessToken = token
              }
              socket.send(
                JSON.stringify({
                  type: 'auth',
                  access_token: token,
                }),
              )
            } catch (err) {
              clearTimeout(authTimer)
              settled = true
              const failure =
                err instanceof Error
                  ? new HAWebSocketError('auth_invalid', err.message)
                  : new HAWebSocketError('auth_invalid', 'Authentication failed')
              this.cleanupSocket(failure)
              try {
                socket.close()
              } catch {
                // ignore
              }
              reject(failure)
            }
          })()
          return
        }

        if (msg.type === 'auth_ok') {
          clearTimeout(authTimer)
          this.ws = socket
          settled = true
          resolve()
          return
        }

        if (msg.type === 'auth_invalid') {
          clearTimeout(authTimer)
          settled = true
          const err = new HAWebSocketError(
            'auth_invalid',
            msg.message ?? 'WebSocket-Authentifizierung fehlgeschlagen',
          )
          try {
            socket.close()
          } catch {
            // ignore
          }
          this.cleanupSocket(err)
          reject(err)
          return
        }

        if (msg.type === 'event' && typeof msg.id === 'number') {
          const listener = this.eventListeners.get(msg.id)
          if (listener) {
            try {
              listener(msg.event)
            } catch {
              // ignore listener errors
            }
          }
          return
        }

        if (typeof msg.id === 'number') {
          const req = this.pending.get(msg.id)
          if (!req) return
          this.pending.delete(msg.id)
          clearTimeout(req.timer)
          if (msg.success) {
            req.resolve(msg.result)
          } else {
            req.reject(
              new HAWebSocketError(
                msg.error?.code ?? 'ws_command_failed',
                msg.error?.message ??
                  translate(getActiveRuntimeLanguage(), 'err.wsCommandFailed'),
              ),
            )
          }
        }
      }

      socket.onerror = () => {
        if (!settled) {
          clearTimeout(authTimer)
          settled = true
          const err = new HAWebSocketError(
            'ws_error',
            translate(getActiveRuntimeLanguage(), 'err.wsFailed'),
          )
          this.cleanupSocket(err)
          reject(err)
        }
      }

      socket.onclose = () => {
        clearTimeout(authTimer)
        const err = new HAWebSocketError(
          'ws_closed',
          translate(getActiveRuntimeLanguage(), 'err.wsClosed'),
        )
        if (!settled) {
          settled = true
          this.cleanupSocket(err)
          reject(err)
        } else {
          this.cleanupSocket(err)
        }
      }
    })

    return this.connectPromise
  }

  async sendCommand<T = unknown>(payload: Record<string, unknown>): Promise<T> {
    await this.ensureConnected()
    const socket = this.ws
    if (!socket || socket.readyState !== 1) {
      throw new HAWebSocketError(
        'ws_not_ready',
        translate(getActiveRuntimeLanguage(), 'err.wsNotReady'),
      )
    }

    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(
          new HAWebSocketError(
            'ws_timeout',
            translate(getActiveRuntimeLanguage(), 'err.wsRequestTimeout'),
          ),
        )
      }, this.timeoutMs)

      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      })

      socket.send(JSON.stringify({ id, ...payload }))
    })
  }

  async subscribeEvents(
    eventType: string,
    cb: (event: unknown) => void,
  ): Promise<() => void> {
    await this.ensureConnected()
    const socket = this.ws
    if (!socket || socket.readyState !== 1) {
      throw new HAWebSocketError(
        'ws_not_ready',
        translate(getActiveRuntimeLanguage(), 'err.wsNotReady'),
      )
    }

    const id = this.nextId++
    this.eventListeners.set(id, cb)

    try {
      await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id)
          reject(
          new HAWebSocketError(
            'ws_timeout',
            translate(getActiveRuntimeLanguage(), 'err.wsRequestTimeout'),
          ),
        )
        }, this.timeoutMs)

        this.pending.set(id, {
          resolve,
          reject,
          timer,
        })

        socket.send(
          JSON.stringify({
            id,
            type: 'subscribe_events',
            event_type: eventType,
          }),
        )
      })
    } catch (err) {
      this.eventListeners.delete(id)
      throw err
    }

    return () => {
      this.eventListeners.delete(id)
      if (this.ws && this.ws.readyState === 1) {
        this.sendCommand({
          type: 'unsubscribe_events',
          subscription: id,
        }).catch(() => undefined)
      }
    }
  }

  close(): void {
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        // ignore
      }
    }
    this.cleanupSocket()
  }
}
