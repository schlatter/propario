import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, setAccount, setSignedOutHandler, startAnew } from './api'
import { AppDB, db, DEMO_DB, dropCache, openCache, useCache } from './db/db'
import type { Settings } from './db/types'
import { allSettled, applyLocal, pull, setLocalRole, startSync, useTransport } from './sync'
import { report, setStep } from './diagnostics'
import { clearDemo, DEMO_USER, demoAskedFor, demoChanges, demoTransport, endDemo, isDemo } from './demo'
import { DEMO_ONLY } from './site'
import { releaseOf } from './releases'

export interface SessionUser {
  id: string
  name: string
  isAdmin: boolean
  settings: Partial<Settings>
}

type State =
  | { status: 'loading' }
  /** Starting failed (server unreachable, the browser's storage broken …); `ref` is in the server log. */
  | { status: 'failed'; error: unknown; ref: string }
  | { status: 'signed-out'; setupNeeded: boolean }
  | { status: 'signed-in'; user: SessionUser; imageFetch: boolean }

interface SessionApi {
  state: State
  refresh: () => Promise<void>
  /** `ended`: the server has ended the session already, such as with the account. */
  signOut: (ended?: boolean) => Promise<void>
}

/** Only this server's own "ok" counts, not a page that a proxy sends in its place. */
export function confirmed(answer: { ok?: boolean }) {
  if (answer.ok !== true) throw new ApiError(502, 'no-answer')
}

const SessionContext = createContext<SessionApi | null>(null)

/** Who is signed in in this running page. */
let here: string | null = null

async function enter(user: SessionUser) {
  here = user.id
  setAccount(user.id)
  setStep('cache')
  const cache = await openCache(user.id)
  // Ratings and "found by" need names; the person's own name is the sensible start.
  const settings = { people: [user.name], lastBackupAt: null, ...user.settings }
  await cache.meta.put({ key: 'settings', value: settings })
  await cache.meta.put({ key: 'me', value: { id: user.id, name: user.name, isAdmin: user.isAdmin } })
  setStep('sync')
  if (!(await cache.meta.get('seq'))) await pull()
  setStep('ready')
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' })

  const refresh = useCallback(async () => {
    if (demoAskedFor() || isDemo()) {
      // The demo never asks the server: its own database, its own invented comparison.
      setStep('cache')
      useTransport(demoTransport)
      const demo = new AppDB(DEMO_DB)
      await demo.open()
      useCache(demo)
      await demo.meta.put({ key: 'settings', value: { people: DEMO_USER.settings.people, lastBackupAt: null, seenRelease: releaseOf(__APP_VERSION__) } })
      await demo.meta.put({ key: 'me', value: { id: DEMO_USER.id, name: DEMO_USER.name, isAdmin: false } })
      if (!(await demo.projects.count())) {
        const changes = demoChanges()
        await applyLocal(changes, demo)
        for (const c of changes) if (c.op === 'create' && c.kind === 'projects') await setLocalRole(c.record.id, 'owner', demo)
      }
      setStep('ready')
      setState({ status: 'signed-in', user: DEMO_USER, imageFetch: false })
      return
    }
    clearDemo()
    // The website has no server: signed out is all there is, besides the demo.
    if (DEMO_ONLY) return setState({ status: 'signed-out', setupNeeded: false })
    setStep('session')
    const s = await api<{ user: SessionUser | null; setupNeeded: boolean; imageFetch: boolean }>('/api/session')
    if (s.user === undefined) throw new ApiError(502, 'no-answer') // not from this server, such as a proxy's page
    if (!s.user) {
      here = null
      await dropCache() // the session ended while this browser was closed
      setState({ status: 'signed-out', setupNeeded: s.setupNeeded })
      return
    }
    // Somebody else by now, signed in from another tab: a new page, so nothing of the two gets mixed.
    if (here && here !== s.user.id) return startAnew()
    await enter(s.user)
    setState({ status: 'signed-in', user: s.user, imageFetch: s.imageFetch })
  }, [])

  const signOut = useCallback(async (ended = false) => {
    if (isDemo()) return void endDemo()
    if (!ended && !(await allSettled())) return // what was just typed is saved first
    // Not reached: still signed in, and the person is told (src/App.tsx) instead of believing otherwise.
    if (!ended) confirmed(await api('/api/auth/logout', { method: 'POST' }))
    here = null
    await dropCache()
    setState({ status: 'signed-out', setupNeeded: false })
  }, [])

  useEffect(() => {
    setSignedOutHandler(() => {
      here = null
      void dropCache().then(() => setState({ status: 'signed-out', setupNeeded: false }))
    })
    // Only the server's "nobody signed in" leads to the sign-in page; anything else is shown as
    // what it is, with a way out (src/ui/StartProblem.tsx).
    refresh().catch((error: unknown) => setState({ status: 'failed', error, ref: report('start-failed', error) }))
  }, [refresh])

  const signedIn = state.status === 'signed-in'
  useEffect(() => (signedIn ? startSync() : undefined), [signedIn])

  return <SessionContext.Provider value={{ state, refresh, signOut }}>{children}</SessionContext.Provider>
}

export function useSession(): SessionApi {
  const s = useContext(SessionContext)
  if (!s) throw new Error('useSession outside SessionProvider')
  return s
}

/** The signed-in person (only use below the sign-in gate). */
export function useMe(): SessionUser {
  const { state } = useSession()
  if (state.status !== 'signed-in') throw new Error('not signed in')
  return state.user
}

// ---------- passkey ceremonies ----------

export async function register(name: string, grant: { setup?: string; invite?: string }): Promise<{ recoveryKey: string; projectId: string | null }> {
  const { options, challengeId } = await api<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; challengeId: string }>(
    '/api/auth/register/begin',
    { body: { name, ...grant } },
  )
  const response = await startRegistration({ optionsJSON: options })
  return api<{ recoveryKey: string; projectId: string | null }>('/api/auth/register/finish', { body: { challengeId, response } })
}

export async function signInWithPasskey(): Promise<void> {
  const { options, challengeId } = await api<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; challengeId: string }>(
    '/api/auth/login/begin',
    { method: 'POST', body: {} },
  )
  const response = await startAuthentication({ optionsJSON: options })
  await api('/api/auth/login/finish', { body: { challengeId, response } })
}

/** The recovery key in an answer, or null when it holds none, such as a page a proxy sends in its place. */
function recoveryKeyIn(answer: { recoveryKey?: unknown } | null): string | null {
  const key = answer?.recoveryKey
  return typeof key === 'string' && /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/.test(key) ? key : null
}

/** The new recovery key; null when signed in, but the answer with the key got lost on its way. */
export async function signInWithRecoveryKey(key: string): Promise<string | null> {
  let failed: unknown = new ApiError(502, 'no-answer')
  try {
    const recoveryKey = recoveryKeyIn(await api('/api/auth/recover', { body: { key } }))
    if (recoveryKey) return recoveryKey
  } catch (e) {
    failed = e
  }
  // Each key works once: when this answer or the one before got lost, only the session tells.
  const session = await api<{ recovered?: boolean } | null>('/api/session').catch(() => null)
  if (session?.recovered === true) return null
  throw failed
}

/** Confirms with a passkey of this account that it is really the person (server/webauthn.ts). */
async function proveItsMe() {
  const { options, challengeId } = await api<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; challengeId: string }>('/api/me/confirm', {
    method: 'POST',
    body: {},
  })
  const response = await startAuthentication({ optionsJSON: options }).catch(() => {
    throw new ApiError(0, 'not-confirmed')
  })
  return { challengeId, response }
}

/**
 * Adds a passkey; false when the person stopped in between. `ready` asks before the new passkey is
 * made: browsers may want a tap for each of the two passkey windows, and people know which is which.
 */
export async function addPasskey(ready: () => Promise<boolean>): Promise<boolean> {
  const begin = (body: object) => api<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; challengeId: string }>('/api/passkeys/begin', { body })
  let begun
  try {
    begun = await begin({}) // enough right after signing in with the recovery key
  } catch (e) {
    if (!(e instanceof ApiError && e.code === 'confirm-needed')) throw e
    begun = await begin({ proof: await proveItsMe() })
    if (!(await ready())) return false
  }
  const response = await startRegistration({ optionsJSON: begun.options })
  confirmed(await api('/api/passkeys/finish', { body: { challengeId: begun.challengeId, response } }))
  return true
}

/** `renew-unknown`: no usable answer came back, so the old key may be gone without the new one being seen. */
export async function renewRecoveryKey(): Promise<string> {
  const proof = await proveItsMe()
  try {
    const recoveryKey = recoveryKeyIn(await api('/api/me/recovery-key', { body: { proof } }))
    if (recoveryKey) return recoveryKey
  } catch (e) {
    if (!(e instanceof ApiError && (e.code === 'offline' || e.status >= 500))) throw e
  }
  throw new ApiError(0, 'renew-unknown')
}

export { db }
