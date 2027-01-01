/** Talking to the Propario server: same origin, JSON, session cookie. */
import { debugLog } from './debug'
import { isDemo } from './demo'
import { ACCOUNT_HEADER } from './shared/ids.ts'
import { DEMO_ONLY } from './site'

export class ApiError extends Error {
  status: number
  code: string
  /** Why, when the server says more (e.g. what one's own AI answered: server/ai.ts). */
  reason: string
  /** The server's own words for it, e.g. what a provider answered. */
  detail: string
  /** Sends the same change again; set by the field it was typed in (src/ui/inputs.tsx). */
  retry?: () => Promise<void>
  constructor(status: number, code: string, reason = '', detail = '') {
    super(code)
    this.status = status
    this.code = code
    this.reason = reason
    this.detail = detail
  }
}

/** Failures that may be over in a moment: no connection, a server in trouble, too many changes. */
export const mayPass = (e: unknown): e is ApiError => e instanceof ApiError && (e.code === 'offline' || e.status === 429 || e.status >= 500)

/** Called when the server says the session is gone (set by the session provider). */
let onSignedOut: () => void = () => {}
export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn
}

/**
 * Whom this tab was last opened for. Kept after signing out: what is still running then must not go on
 * with the session of whoever signs in next.
 */
let account = ''
export function setAccount(id: string) {
  account = id
}
export const accountHeader = (): Record<string, string> => (account ? { [ACCOUNT_HEADER]: account } : {})

/** Set once the page reloads for somebody else: nobody is asked to stay then (src/sync.ts). */
export let leaving = false
/** Somebody else is signed in by now: a new page, so nothing of the two gets mixed. */
export function startAnew() {
  leaving = true
  location.reload()
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; raw?: Blob; timeoutMs?: number } = {}): Promise<T> {
  // The demo and the website talk to no server (src/demo.ts): what needs one says so instead.
  if (DEMO_ONLY || isDemo()) throw new ApiError(0, 'demo')
  const headers = accountHeader()
  let body: BodyInit | undefined
  if (init.raw) {
    body = init.raw
    headers['Content-Type'] = init.raw.type || 'application/octet-stream'
  } else if (init.body !== undefined) {
    body = JSON.stringify(init.body)
    headers['Content-Type'] = 'application/json'
  }
  let res: Response
  const method = init.method ?? (body ? 'POST' : 'GET')
  // Logged by method and path only (src/debug.ts): never contents.
  const what = `${method} ${path.split('?')[0]}`
  const started = performance.now()
  try {
    // A request that never ends must not freeze the app: after this long it counts as offline.
    const signal = AbortSignal.timeout(init.timeoutMs ?? (init.raw ? 120_000 : 30_000))
    res = await fetch(path, { method, headers, body, credentials: 'same-origin', signal })
  } catch (e) {
    debugLog('request', `${what} failed after ${Math.round(performance.now() - started)} ms: ${(e as Error).name}`)
    throw new ApiError(0, 'offline')
  }
  debugLog('request', `${what} ${res.status} ${Math.round(performance.now() - started)} ms`)
  const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json().catch(() => ({})) : {}
  if (!res.ok) {
    const code = (data as { error?: string }).error ?? `http-${res.status}`
    if (res.status === 401 && code === 'signed-out') onSignedOut()
    // Somebody else signed in from another tab: nothing was read or saved, and the page starts anew as theirs.
    if (code === 'other-account') startAnew()
    const { reason, detail } = data as { reason?: unknown; detail?: unknown }
    throw new ApiError(res.status, code, String(reason ?? ''), typeof detail === 'string' ? detail : '')
  }
  return data as T
}
