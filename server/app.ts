import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import type { DB } from './db.ts'
import type { Config } from './env.ts'
import * as ai from './ai.ts'
import { newToken } from './crypto.ts'
import { CSP } from './csp.ts'
import { allow } from './ratelimit.ts'
import { createGuest, guestOf, listGuests, readGuest, readGuestImage, removeGuest, renewGuest, requireGuest, saveGuest } from './guests.ts'
import { encodeFacts, fetchProductImage, ImageFetchError } from './product-image.ts'
import { AccessError, applyChanges, listMembers, readImage, saveImage, requireOwner, setMember, sync, MAX_IMAGE_BYTES } from './store.ts'
import * as users from './users.ts'
import * as webauthn from './webauthn.ts'
import { GUEST_HEADER } from '../src/shared/guest-view.ts'
import { ACCOUNT_HEADER } from '../src/shared/ids.ts'

/**
 * The HTTP side of Propario: security headers on every response, sessions, the CSRF check and
 * the JSON API. Static files are served by main.ts (production) or Vite (development).
 */

/** Writes one account may send in ten minutes (`/api/changes`). */
export const CHANGES_PER_10_MIN = 3000
/** What one guest may save in ten minutes, and load: the page once in a while and each picture. */
export const GUEST_SAVES_PER_10_MIN = 600
export const GUEST_READS_PER_10_MIN = 3000
/** Links that open nothing, per address in ten minutes. */
export const GUEST_TRIES_PER_10_MIN = 60

export type Next = () => void

export function securityHeaders(res: ServerResponse, https: boolean, csp = CSP): void {
  if (csp) res.setHeader('Content-Security-Policy', csp)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  // AR in the room (Model3D.tsx): the browser shows the camera itself; the page gets no camera picture.
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), xr-spatial-tracking=(self)')
  if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
}

/**
 * The address asked for, or null when its path means another one than it says: with `.` or `..` in
 * it, with `//host/` or `\\` at its start. No browser sends one, and a proxy that opens only what
 * guests need (docs/self-hosting.md) might let `/api/guest/../sync` or `//assets/api/sync` pass,
 * which both mean `/api/sync` here.
 */
function plainAddress(target: string): URL | null {
  const url = URL.parse(target, 'http://local')
  return url?.pathname === target.split(/[?#]/)[0] ? url : null
}

/** An address from a shop as a header; left out when long, as a proxy may refuse the whole answer for it. */
export function addressHeader(name: string, address: string): Record<string, string> {
  const value = encodeURI(address)
  return value.length <= 1000 ? { [name]: value } : {}
}

class HttpError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', ...headers })
  res.end(text)
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > limit) {
        reject(new HttpError(413, 'too-large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/**
 * A request body as JSON. Small by default: sign-in, recovery and settings carry a few kB, and
 * anyone on the network can send them. Only routes that need more (synced changes) ask for it.
 */
async function readJson(req: IncomingMessage, limit = 256 * 1024): Promise<Record<string, unknown>> {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'json-only')
  try {
    const value = JSON.parse((await readBody(req, limit)).toString('utf8')) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value as Record<string, unknown>
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw new HttpError(400, 'invalid-json')
  }
}

/**
 * The value of the cookie `name`, the first if sent twice. Other cookies on the same host belong
 * to other sites and are not read: their values need not be URI-encoded. A malformed value is none.
 */
function cookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i <= 0 || part.slice(0, i).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(i + 1).trim())
    } catch {
      return undefined
    }
  }
  return undefined
}

export interface App {
  /** Handles /healthz and /api/*; calls next() for everything else. */
  handle: (req: IncomingMessage, res: ServerResponse, next: Next) => void
  /** One-time link for the first account while none exists (null afterwards). */
  setupLink: () => string | null
}

/** Why one's own AI did not answer: logged and told to its person – what went wrong, never what was asked. */
function aiFailure(provider: string, e: unknown): { error: 'ai'; reason: ai.AiProblem; detail: string } {
  const failure = e instanceof ai.AiError ? e : new ai.AiError('unreachable', e instanceof Error ? e.message : '')
  console.error(`[ai] ${provider} ${failure.reason}${failure.detail ? ` – ${failure.detail}` : ''}`)
  return { error: 'ai', reason: failure.reason, detail: failure.detail }
}

export function createApp(db: DB, config: Config, version: string | null = null): App {
  const https = config.origin.startsWith('https:')
  const rp = webauthn.relyingParty(config.origin)
  const cookieName = https ? '__Host-propario' : 'propario'
  // The setup secret lives in memory only and changes with every start.
  let setupToken: string | null = users.countUsers(db) === 0 ? newToken() : null

  // Kept longer than any session: only with it the server can tell that one ended, and clear the cached pictures.
  const sessionCookie = (token: string | null) =>
    `${cookieName}=${token ?? ''}; Path=/; HttpOnly; SameSite=Strict${https ? '; Secure' : ''}; Max-Age=${token ? 400 * 24 * 3600 : 0}`

  const clientAddress = (req: IncomingMessage) => {
    if (config.addressHeader) {
      const list = String(req.headers[config.addressHeader] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const picked = list[list.length - config.xffDepth]
      if (picked) return picked
    }
    return req.socket.remoteAddress || 'unknown'
  }

  const limit = (key: string, max: number, windowMs: number) => {
    if (!allow(key, max, windowMs)) throw new HttpError(429, 'rate-limited')
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
    const method = req.method || 'GET'
    const token = cookie(req, cookieName)
    const user = users.sessionUser(db, token)
    const ip = clientAddress(req)

    // CSRF: state-changing requests must come from this origin (and carry JSON or an image).
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.origin
      const site = req.headers['sec-fetch-site']
      if (origin !== config.origin || (site && site !== 'same-origin')) throw new HttpError(403, 'cross-site')
    }

    // ---------- a guest's link (server/guests.ts) ----------
    // Before everything else and apart from it: the token is the only key, a session changes nothing.
    if (path === '/api/guest' || path.startsWith('/api/guest/')) {
      const key = String(req.headers[GUEST_HEADER] ?? '')
      const guest = guestOf(db, key)
      if (!guest) {
        limit(`guest-tries:${ip}`, GUEST_TRIES_PER_10_MIN, 600_000)
        throw new AccessError('not found')
      }
      if (path === '/api/guest' && method === 'PUT') {
        limit(`guest-saves:${guest.id}`, GUEST_SAVES_PER_10_MIN, 600_000)
        if (saveGuest(db, key, await readJson(req)) === 'changed') throw new HttpError(409, 'changed')
        return send(res, 200, { ok: true })
      }
      limit(`guest-reads:${guest.id}`, GUEST_READS_PER_10_MIN, 600_000)
      if (path === '/api/guest' && method === 'GET') return send(res, 200, readGuest(db, guest))
      const picture = path.match(/^\/api\/guest\/images\/([0-9a-f-]{36})$/)
      const img = picture && method === 'GET' ? readGuestImage(db, guest, picture[1]) : null
      if (!img) throw new AccessError('not found')
      res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.bytes.length, 'Cache-Control': 'private, no-store' })
      return void res.end(img.bytes)
    }

    // A tab says for whom it was opened. When somebody else has signed in since, from another tab, it must
    // neither show nor change what is theirs. Without the header (a picture, an older page) the session decides.
    const openedFor = req.headers[ACCOUNT_HEADER]
    if (user && openedFor && openedFor !== user.id && path !== '/api/session') throw new HttpError(409, 'other-account')

    const signIn = (userId: string) => ({ 'Set-Cookie': sessionCookie(users.createSession(db, userId)) })
    // Signed out in this browser: the cookie goes, and so do cached pictures (they are kept for speed).
    const signedOut = { 'Set-Cookie': sessionCookie(null), 'Clear-Site-Data': '"cache"' }
    // The session of this browser ended by itself: the same goes for it.
    const ended: Record<string, string> = !user && token ? signedOut : {}
    const need = () => {
      if (!user) {
        for (const [name, value] of Object.entries(ended)) res.setHeader(name, value)
        throw new HttpError(401, 'signed-out')
      }
      return user
    }
    const needAdmin = () => {
      const u = need()
      if (!u.isAdmin) throw new HttpError(403, 'admin-only')
      return u
    }

    // ---------- session and sign-in ----------
    if (path === '/api/session' && method === 'GET') {
      return send(
        res,
        200,
        {
          user: user ? { ...user, settings: users.getSettings(db, user.id) } : null,
          // Tells a sign-in with the recovery key from any other when its answer got lost (src/session.tsx).
          recovered: !!user && webauthn.isRecovered(token!),
          setupNeeded: setupToken !== null,
          imageFetch: config.imageFetch,
          version,
        },
        ended,
      )
    }
    // "Reset this browser" (public/reset.html): the browser itself clears Propario's cached files,
    // stored data and service worker – also when its storage no longer answers to scripts. The
    // sign-in cookie stays, so the person is still signed in afterwards.
    if (path === '/api/reset-browser' && method === 'GET') {
      // Only from this site or a typed address: another site must not wipe what this browser keeps.
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin' && site !== 'none') {
        res.writeHead(303, { Location: '/reset.html', 'Cache-Control': 'no-store' })
        return void res.end()
      }
      res.writeHead(303, { 'Clear-Site-Data': '"cache", "storage"', Location: '/reset.html?done=1', 'Cache-Control': 'no-store' })
      return void res.end()
    }
    // A browser reports what broke (src/diagnostics.ts), so the log tells why a page stayed blank.
    // Also without a session: the app may hang before it knows who is signed in.
    if (path === '/api/client-error' && method === 'POST') {
      limit(`client-error:${ip}`, 20, 600_000)
      const b = await readJson(req, 16 * 1024)
      // One line per report; only printable text, nothing that could fake further log lines.
      const field = (v: unknown, max: number) =>
        typeof v === 'string'
          ? v
              .replace(/[^\x20-\x7e\u00a0-\uffff]+/g, ' ')
              .trim()
              .slice(0, max)
          : ''
      const ref = /^[0-9a-f]{8}$/.test(String(b.ref)) ? String(b.ref) : '-'
      console.error(
        `[client] ref=${ref} user=${user?.id ?? '-'} kind=${field(b.kind, 20) || '-'} step=${field(b.step, 20) || '-'} version=${field(b.version, 40) || '-'}` +
          ` path=${field(b.path, 200).split('?')[0] || '-'} message=${JSON.stringify(field(b.message, 500))} stack=${JSON.stringify(field(b.stack, 1500))}` +
          (b.log ? ` log=${JSON.stringify(field(b.log, 2000))}` : ''),
      )
      return send(res, 200, { ok: true })
    }
    if (path === '/api/auth/register/begin' && method === 'POST') {
      limit(`register:${ip}`, 20, 600_000)
      const body = await readJson(req)
      const name = users.cleanName(body.name)
      if (!name) throw new HttpError(400, 'name')
      const grant = { setup: typeof body.setup === 'string' ? body.setup : undefined, invite: typeof body.invite === 'string' ? body.invite : undefined }
      const started = await webauthn.beginRegistration(db, rp, setupToken, { name, grant })
      if (!started) throw new HttpError(403, 'invite-invalid')
      return send(res, 200, started)
    }
    if (path === '/api/auth/register/finish' && method === 'POST') {
      limit(`register:${ip}`, 20, 600_000)
      const body = await readJson(req)
      const done = await webauthn.finishRegistration(db, rp, setupToken, body.challengeId, body.response as RegistrationResponseJSON)
      if (!done) throw new HttpError(400, 'passkey-failed')
      if (done.isAdmin) setupToken = null
      users.audit('account-created', done.userId, done.isAdmin ? 'admin' : 'invited')
      if (done.joined) users.audit('shared', done.userId, 'invited')
      if (done.joined?.guestId) users.audit('guest-joined', done.userId, `guest=${users.shortId(done.joined.guestId)}`)
      return send(res, 200, { recoveryKey: done.recoveryKey, projectId: done.joined?.projectId ?? null }, signIn(done.userId))
    }
    if (path === '/api/auth/login/begin' && method === 'POST') {
      limit(`login:${ip}`, 30, 600_000)
      return send(res, 200, await webauthn.beginLogin(db, rp))
    }
    if (path === '/api/auth/login/finish' && method === 'POST') {
      limit(`login:${ip}`, 30, 600_000)
      const body = await readJson(req)
      const userId = await webauthn.finishLogin(db, rp, body.challengeId, body.response as AuthenticationResponseJSON)
      if (!userId) {
        users.audit('sign-in-failed', undefined, `ip=${ip}`)
        throw new HttpError(401, 'passkey-failed')
      }
      users.audit('sign-in', userId)
      return send(res, 200, { ok: true }, signIn(userId))
    }
    if (path === '/api/auth/recover' && method === 'POST') {
      limit(`recover:${ip}`, 10, 3600_000)
      const body = await readJson(req)
      const used = typeof body.key === 'string' ? users.useRecoveryKey(db, body.key) : null
      if (!used) {
        users.audit('recovery-failed', undefined, `ip=${ip}`)
        throw new HttpError(401, 'recovery-invalid')
      }
      users.audit('recovery-used', used.userId)
      const session = users.createSession(db, used.userId)
      webauthn.markRecovered(session)
      return send(res, 200, { recoveryKey: used.recoveryKey }, { 'Set-Cookie': sessionCookie(session) })
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      users.endSession(db, token)
      return send(res, 200, { ok: true }, signedOut)
    }

    // Everything below needs a session.
    const me = need()
    /** Only with a fresh answer from one of the person's passkeys (server/webauthn.ts). */
    const needProof = async (proof: unknown) => {
      if (!proof) throw new HttpError(403, 'confirm-needed')
      if (await webauthn.finishConfirm(db, rp, me, token!, proof)) return
      users.audit('confirm-failed', me.id)
      throw new HttpError(403, 'passkey-failed')
    }

    // ---------- account ----------
    if (path === '/api/me' && method === 'PATCH') {
      const body = await readJson(req)
      if ('name' in body) {
        const name = users.cleanName(body.name)
        if (!name) throw new HttpError(400, 'name')
        users.renameUser(db, me.id, name)
      }
      if ('settings' in body) {
        const s = body.settings
        if (!s || typeof s !== 'object' || JSON.stringify(s).length > 20_000) throw new HttpError(400, 'settings')
        users.saveSettings(db, me.id, s as Record<string, unknown>)
        // Switching one's own AI off also forgets its key: nothing is kept that is not used.
        if (!ai.aiOn(s as Record<string, unknown>) && ai.getAi(db, me.id)) {
          ai.setAi(db, me.id, null)
          users.audit('ai-removed', me.id)
        }
      }
      return send(res, 200, { ok: true })
    }
    if (path === '/api/me' && method === 'DELETE') {
      const body = await readJson(req)
      if (body.confirm !== me.name) throw new HttpError(400, 'confirm')
      users.deleteUser(db, me.id)
      users.audit('account-deleted', me.id)
      return send(res, 200, { ok: true }, signedOut)
    }
    if (path === '/api/me/confirm' && method === 'POST') {
      limit(`confirm:${me.id}`, 30, 600_000)
      await readJson(req)
      return send(res, 200, await webauthn.beginConfirm(db, rp, me, token!))
    }
    if (path === '/api/me/recovery-key' && method === 'POST') {
      await needProof((await readJson(req)).proof)
      users.audit('recovery-key-renewed', me.id)
      return send(res, 200, { recoveryKey: users.renewRecoveryKey(db, me.id) })
    }
    if (path === '/api/me/sign-out-everywhere' && method === 'POST') {
      users.endAllSessions(db, me.id)
      users.audit('signed-out-everywhere', me.id)
      return send(res, 200, { ok: true }, signedOut)
    }
    if (path === '/api/passkeys' && method === 'GET') return send(res, 200, users.listPasskeys(db, me.id))
    if (path === '/api/passkeys/begin' && method === 'POST') {
      const { proof } = await readJson(req)
      const withoutProof = webauthn.isRecovered(token!)
      if (!withoutProof) await needProof(proof)
      return send(res, 200, await webauthn.beginAddPasskey(db, rp, me, token!, withoutProof))
    }
    if (path === '/api/passkeys/finish' && method === 'POST') {
      const body = await readJson(req)
      if (!(await webauthn.finishAddPasskey(db, rp, me, token!, body.challengeId, body.response as RegistrationResponseJSON)))
        throw new HttpError(400, 'passkey-failed')
      users.audit('passkey-added', me.id)
      return send(res, 200, { ok: true })
    }
    const passkeyMatch = path.match(/^\/api\/passkeys\/([A-Za-z0-9_-]{1,512})$/)
    if (passkeyMatch && method === 'DELETE') {
      if (!users.removePasskey(db, me.id, passkeyMatch[1])) throw new HttpError(409, 'last-passkey')
      users.audit('passkey-removed', me.id)
      return send(res, 200, { ok: true })
    }

    // ---------- one's own AI (server/ai.ts) ----------
    // Switched off for the instance: the routes are gone, and so is what was connected.
    if (!config.ai && (path.startsWith('/api/me/ai') || path === '/api/ai/ask')) throw new HttpError(404, 'disabled')
    if (path === '/api/me/ai' && method === 'GET') return send(res, 200, ai.aiSettings(ai.getAi(db, me.id)))
    if (path === '/api/me/ai/models' && method === 'GET') {
      const config = ai.getAi(db, me.id)
      if (!config) throw new HttpError(404, 'no-ai')
      limit(`ai-models:${me.id}`, 30, 600_000)
      try {
        return send(res, 200, await ai.listModels(config))
      } catch (e) {
        return send(res, 400, aiFailure(config.provider, e))
      }
    }
    // Switched off by the person: no key is taken and nothing is asked (copying works regardless).
    const aiAllowed = () => {
      if (!ai.aiOn(users.getSettings(db, me.id))) throw new HttpError(403, 'ai-off')
    }
    if (path === '/api/me/ai' && method === 'PUT') {
      aiAllowed()
      limit(`ai-models:${me.id}`, 30, 600_000)
      const body = await readJson(req, 4096)
      const current = ai.getAi(db, me.id)
      const provider = body.provider
      if (!ai.isProvider(provider)) throw new HttpError(400, 'provider')
      const model = body.model === undefined ? '' : ai.cleanModel(body.model)
      if (model === null) throw new HttpError(400, 'model')
      if (body.key === undefined) {
        // Another model with the key already stored.
        if (!current || current.provider !== provider || !model) throw new HttpError(400, 'key')
        ai.setAi(db, me.id, { ...current, model })
        return send(res, 200, ai.aiSettings({ ...current, model }))
      }
      const key = ai.cleanKey(body.key)
      if (!key) throw new HttpError(400, 'key')
      // Listing the models checks the key before it is kept.
      let models: string[]
      try {
        models = await ai.listModels({ provider, key, model: '' })
      } catch (e) {
        return send(res, 400, aiFailure(provider, e))
      }
      const config = { provider, key, model: model && models.includes(model) ? model : ai.suggestModel(provider, models) }
      ai.setAi(db, me.id, config)
      users.audit('ai-connected', me.id, `provider=${provider}`)
      return send(res, 200, ai.aiSettings(config))
    }
    if (path === '/api/me/ai' && method === 'DELETE') {
      ai.setAi(db, me.id, null)
      users.audit('ai-removed', me.id)
      return send(res, 200, { ok: true })
    }
    if (path === '/api/ai/ask' && method === 'POST') {
      aiAllowed()
      const config = ai.getAi(db, me.id)
      if (!config) throw new HttpError(400, 'no-ai')
      limit(`ai:${me.id}`, 30, 600_000)
      const body = await readJson(req, 1024 * 1024)
      if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 500_000) throw new HttpError(400, 'text')
      try {
        return send(res, 200, { answer: await ai.ask(config, body.text, body.search === true) })
      } catch (e) {
        return send(res, 502, aiFailure(config.provider, e))
      }
    }

    // ---------- people on this instance ----------
    if (path === '/api/users' && method === 'GET') return send(res, 200, users.listUsers(db))
    const userMatch = path.match(/^\/api\/users\/([0-9a-f-]{36})$/)
    if (userMatch && method === 'DELETE') {
      const admin = needAdmin()
      if (userMatch[1] === admin.id) throw new HttpError(400, 'self')
      users.deleteUser(db, userMatch[1])
      users.audit('account-removed', userMatch[1], `by=${users.shortId(admin.id)}`)
      return send(res, 200, { ok: true })
    }
    if (path === '/api/invites' && method === 'GET') {
      return send(res, 200, users.listInvites(db, needAdmin().id))
    }
    if (path === '/api/invites' && method === 'POST') {
      const admin = needAdmin()
      const body = await readJson(req)
      let label = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : ''
      let share: users.InviteShare | undefined
      if (body.projectId !== undefined) {
        const role = body.role
        if (typeof body.projectId !== 'string' || (role !== 'viewer' && role !== 'editor')) throw new HttpError(400, 'invalid')
        requireOwner(db, body.projectId, admin.id)
        share = { projectId: body.projectId, role }
      }
      if (body.guestId !== undefined) {
        if (!share || typeof body.guestId !== 'string') throw new HttpError(400, 'invalid')
        requireGuest(db, admin.id, share.projectId, body.guestId)
        share.guestId = body.guestId
        // Notes are kept in clear, guests' names are not: the guest list says whose invitation it is.
        label = ''
      }
      const { id, token: invite } = users.createInvite(db, admin.id, label, Date.now(), share)
      users.audit('invite-created', admin.id, share?.guestId ? `guest=${users.shortId(share.guestId)}` : '')
      // The link says that it is a guest's, so the join page can tell them what comes along; it decides nothing.
      return send(res, 200, { id, link: `${config.origin}/join?invite=${invite}${share?.guestId ? '&guest=1' : ''}` })
    }
    const inviteMatch = path.match(/^\/api\/invites\/([0-9a-f-]{36})$/)
    if (inviteMatch && method === 'DELETE') {
      needAdmin()
      users.revokeInvite(db, inviteMatch[1])
      return send(res, 200, { ok: true })
    }

    // ---------- comparisons ----------
    if (path === '/api/sync' && method === 'GET') {
      // The running version travels along, so open pages notice an update.
      return send(res, 200, { ...sync(db, me.id, Number(url.searchParams.get('since') || 0)), version })
    }
    if (path === '/api/changes' && method === 'POST') {
      // Generous for typing, swiping and duels (about five a second over ten minutes), but no
      // endless loop of writes that every member would download again.
      limit(`changes:${me.id}`, CHANGES_PER_10_MIN, 600_000)
      const body = await readJson(req, 16 * 1024 * 1024)
      return send(res, 200, { seq: applyChanges(db, me.id, body.changes) })
    }
    const membersMatch = path.match(/^\/api\/projects\/([0-9a-f-]{36})\/members$/)
    if (membersMatch && method === 'GET') return send(res, 200, listMembers(db, me.id, membersMatch[1]))
    if (membersMatch && method === 'PUT') {
      const body = await readJson(req)
      setMember(db, me.id, membersMatch[1], String(body.userId), (body.role ?? null) as 'viewer' | 'editor' | null)
      users.audit(body.role ? 'shared' : 'unshared', me.id)
      return send(res, 200, { ok: true })
    }
    // Guests are the owner's (server/guests.ts); the link is shown this one time.
    const guestLink = (token: string) => `${config.origin}/guest#${token}`
    const guestsMatch = path.match(/^\/api\/projects\/([0-9a-f-]{36})\/guests(?:\/([0-9a-f-]{36})(\/link)?)?$/)
    if (guestsMatch) {
      const [, project, guest, link] = guestsMatch
      const log = (event: string, id: string) => users.audit(event, me.id, `guest=${users.shortId(id)}`)
      if (!guest && method === 'GET') return send(res, 200, listGuests(db, me.id, project))
      if (!guest && method === 'POST') {
        const name = users.cleanName((await readJson(req)).name)
        if (!name) throw new HttpError(400, 'name')
        const { id, token } = createGuest(db, me.id, project, name)
        log('guest-invited', id)
        return send(res, 200, { id, link: guestLink(token) })
      }
      if (guest && link && method === 'POST') {
        const { token } = renewGuest(db, me.id, project, guest)
        log('guest-link-renewed', guest)
        return send(res, 200, { id: guest, link: guestLink(token) })
      }
      if (guest && !link && method === 'DELETE') {
        removeGuest(db, me.id, project, guest)
        log('guest-removed', guest)
        return send(res, 200, { ok: true })
      }
    }

    // ---------- images ----------
    if (path === '/api/images' && method === 'POST') {
      limit(`upload:${me.id}`, 600, 600_000)
      const project = url.searchParams.get('project') || ''
      const bytes = await readBody(req, MAX_IMAGE_BYTES + 1)
      return send(res, 200, { path: saveImage(db, me.id, project, bytes) })
    }
    const imageMatch = path.match(/^\/api\/images\/([0-9a-f-]{36})$/)
    if (imageMatch && method === 'GET') {
      const img = readImage(db, me.id, imageMatch[1])
      if (!img) throw new AccessError('not found')
      res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.bytes.length, 'Cache-Control': 'private, max-age=31536000, immutable' })
      return void res.end(img.bytes)
    }
    if (path === '/api/product-image' && method === 'GET') {
      if (!config.imageFetch) throw new HttpError(503, 'disabled')
      limit(`fetch:${me.id}`, 200, 600_000)
      try {
        const img = await fetchProductImage(url.searchParams.get('url') || '', { origin: config.origin })
        res.writeHead(200, {
          'Content-Type': img.contentType,
          'Cache-Control': 'private, no-store',
          ...addressHeader('X-Image-Source', img.source),
          ...addressHeader('X-Page-Address', img.page),
          // Checked, size-limited facts (src/shared/product-facts.ts) as base64url JSON.
          'X-Product-Facts': encodeFacts(img.facts),
        })
        return void res.end(img.body)
      } catch (e) {
        const err = e instanceof ImageFetchError ? e : new ImageFetchError('failed', 502)
        // The page may have been read although no picture came of it; its facts still help.
        return send(res, err.status, { error: err.code, facts: err.facts, page: err.page })
      }
    }

    throw new HttpError(404, 'not-found')
  }

  return {
    setupLink: () => (setupToken ? `${config.origin}/join?setup=${setupToken}` : null),
    handle(req, res, next) {
      const url = plainAddress(req.url || '/')
      if (!url) {
        // Also what passes Node's parser but no URL parser, such as `//`: thrown here, outside
        // route()'s catch, it would stop the whole server.
        securityHeaders(res, https, CSP)
        return send(res, 400, { error: 'bad-request' })
      }
      const path = url.pathname
      // Vite's development server injects an inline script for hot reloading; pages get the
      // strict policy in production only. The API always gets it.
      securityHeaders(res, https, config.production || path.startsWith('/api/') ? CSP : '')
      if (path === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        return void res.end('ok\n')
      }
      if (!path.startsWith('/api/')) return next()
      route(req, res, path, url).catch((e: unknown) => {
        if (res.headersSent) return void res.end()
        if (e instanceof HttpError) return send(res, e.status, { error: e.message })
        if (e instanceof AccessError) return send(res, e.status, { error: e.status === 404 ? 'not-found' : 'forbidden' })
        // Invalid input from the store's checks: say what, never how the server works.
        if (e instanceof Error && !(e as NodeJS.ErrnoException).code && e.constructor === Error && e.message.length < 200) {
          return send(res, 400, { error: 'invalid', detail: e.message })
        }
        const ref = randomBytes(4).toString('hex')
        console.error(`[error] ref=${ref}`, e)
        send(res, 500, { error: 'internal', ref })
      })
    },
  }
}
