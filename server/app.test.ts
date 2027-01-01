// @vitest-environment node
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addressHeader, CHANGES_PER_10_MIN, createApp, GUEST_READS_PER_10_MIN, GUEST_SAVES_PER_10_MIN, GUEST_TRIES_PER_10_MIN } from './app.ts'
import { useTransport } from './ai.ts'
import { openDatabase, type DB } from './db.ts'
import { loadConfig } from './env.ts'
import { useKey } from './crypto.ts'
import { allow, resetRateLimits } from './ratelimit.ts'
import { MAX_IMAGE_SIDE } from './image-size.ts'
import { applyChanges, saveImage, sync } from './store.ts'
import {
  cleanName,
  consumeInvite,
  getSettings,
  createInvite,
  createSession,
  createUser,
  endAllSessions,
  getPasskey,
  saveChallenge,
  saveSettings,
  insertPasskey,
  inviteValid,
  listPasskeys,
  sessionUser,
  SESSION_IDLE_MS,
  useRecoveryKey,
} from './users.ts'
import { beginAddPasskey, finishAddPasskey, finishConfirm, isRecovered, markRecovered, registrationGrant, relyingParty } from './webauthn.ts'
import { makeProduct, makeProject } from '../src/db/factories.ts'
import { newId } from '../src/shared/ids.ts'

describe('the address of a shop in a header', () => {
  it('is left out when a proxy could refuse the answer for it', () => {
    expect(addressHeader('X-Page-Address', 'https://shop.example/a%20b')).toEqual({ 'X-Page-Address': 'https://shop.example/a%2520b' })
    expect(addressHeader('X-Page-Address', `https://shop.example/${'a'.repeat(1000)}`)).toEqual({})
  })
})

let db: DB
let server: http.Server
let base = ''
/** Extra settings for the next requests (the app is made per request). */
let env: Record<string, string> = {}

async function start() {
  server = http.createServer((req, res) => {
    const app = createApp(db, loadConfig({ NODE_ENV: 'production', DATA_KEY: 'unused-in-tests', ORIGIN: base || 'http://localhost:1', ...env }))
    app.handle(req, res, () => {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end('static')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://localhost:${(server.address() as AddressInfo).port}`
}

beforeEach(async () => {
  env = {}
  useKey(null)
  resetRateLimits()
  db = openDatabase(':memory:')
  await start()
})
afterEach(() => new Promise<void>((r) => server.close(() => r())))

const api = (path: string, init: RequestInit = {}) => fetch(base + path, init)
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  api(path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) })

describe('a picture sent to the server', () => {
  it('is refused as invalid input when it is too large, and stored when not', async () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const project = makeProject({ name: 'Sideboard' })
    applyChanges(db, ada, [{ op: 'create', kind: 'projects', record: project }])
    const cookie = `propario=${createSession(db, ada)}`
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const send = (body: Buffer) =>
      api(`/api/images?project=${project.id}`, {
        method: 'POST',
        headers: { 'content-type': 'image/png', origin: base, cookie, 'propario-account': ada },
        body: new Uint8Array(body),
      })
    expect((await send(png)).status).toBe(200)
    png.writeUInt32BE(MAX_IMAGE_SIDE + 1, 20)
    const refused = await send(png)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ error: 'invalid' })
  })
})

describe('every response', () => {
  it('carries the security headers, including errors and static files', async () => {
    for (const res of [await api('/api/sync'), await api('/'), await api('/healthz')]) {
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      expect(res.headers.get('content-security-policy')).toContain("script-src 'self'")
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
      // The page never gets the camera; WebXR (the room view) only for this origin.
      expect(res.headers.get('permissions-policy')).toContain('camera=()')
      expect(res.headers.get('permissions-policy')).toContain('xr-spatial-tracking=(self)')
    }
  })
  it('never caches API answers', async () => {
    expect((await api('/api/session')).headers.get('cache-control')).toBe('private, no-store')
  })
})

describe('requests', () => {
  it('need a session for data', async () => {
    for (const path of ['/api/sync', '/api/users', '/api/invites', '/api/product-image?url=https://example.org']) {
      const res = await api(path)
      expect(res.status, path).toBe(401)
    }
  })

  it('that change something must come from this origin (CSRF)', async () => {
    expect((await post('/api/changes', { changes: [] }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await api('/api/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(403)
    expect((await post('/api/changes', { changes: [] }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post('/api/changes', { changes: [] })).status).toBe(401) // right origin, but signed out
  })

  it('from a tab opened for one account are refused once another is signed in, and change nothing', async () => {
    const [ada, grace] = [newId(), newId()]
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    createUser(db, { id: grace, name: 'Grace', isAdmin: false })
    const tab = (id: string) => ({ cookie: `propario=${createSession(db, grace)}`, 'propario-account': id })
    const record = makeProject({ name: 'Written by Ada' })
    const create = (headers: Record<string, string>) => post('/api/changes', { changes: [{ op: 'create', kind: 'projects', record }] }, headers)
    const settings = (headers: Record<string, string>) =>
      api('/api/me', { method: 'PATCH', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: '{"settings":{"people":["Ada"]}}' })
    for (const res of [
      await api('/api/sync', { headers: tab(ada) }),
      await create(tab(ada)),
      await settings(tab(ada)),
      await post('/api/auth/logout', {}, tab(ada)),
    ]) {
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'other-account' })
      expect(res.headers.get('set-cookie')).toBeNull() // whoever is signed in stays so
    }
    expect(sync(db, grace, 0).projects).toEqual([])
    expect(getSettings(db, grace)).toEqual({})
    // The start asks who is signed in, and the tab of that person works.
    expect(await (await api('/api/session', { headers: tab(ada) })).json()).toMatchObject({ user: { name: 'Grace' } })
    expect((await create(tab(grace))).status).toBe(200)
    // Signed out, it is the sign-in that is missing.
    expect((await api('/api/sync', { headers: { 'propario-account': ada } })).status).toBe(401)
  })

  it('with a session cookie reach the data; a bad cookie does not', async () => {
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: true })
    const token = createSession(db, id)
    const ok = await api('/api/sync', { headers: { cookie: `propario=${token}` } })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ projects: [], records: [] })
    expect((await api('/api/sync', { headers: { cookie: 'propario=forged' } })).status).toBe(401)
  })

  it("read only Propario's own cookie; another site's cookie on the same host changes nothing", async () => {
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: true })
    const token = createSession(db, id)
    // Cookie values need not be URI-encoded: a stray % in someone else's cookie must not break Propario.
    for (const cookie of [`other=50%_off; propario=${token}`, `propario=${token}; other=%`]) {
      expect((await api('/api/sync', { headers: { cookie } })).status, cookie).toBe(200)
    }
    // A malformed session cookie is no session, not an error.
    expect((await api('/api/sync', { headers: { cookie: 'propario=%E0%A4%A' } })).status).toBe(401)
    // Sent twice, the first one counts.
    expect((await api('/api/sync', { headers: { cookie: `propario=${token}; propario=forged` } })).status).toBe(200)
    expect((await api('/api/sync', { headers: { cookie: `propario=forged; propario=${token}` } })).status).toBe(401)
  })

  it('show no internals on errors', async () => {
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: true })
    const cookie = `propario=${createSession(db, id)}`
    const res = await post('/api/changes', { changes: [{ op: 'patch', kind: 'products', id: 'x', projectId: 'y', patch: {} }] }, { cookie })
    expect(res.status).toBe(400)
    const text = await res.text()
    expect(text).not.toMatch(/at \w+ \(|node_modules|sqlite/i)
  })

  it('limit the writes of one account, not of the others', async () => {
    const [ada, grace] = [newId(), newId()]
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    createUser(db, { id: grace, name: 'Grace', isAdmin: false })
    const cookie = `propario=${createSession(db, ada)}`
    const change = { changes: [{ op: 'patch', kind: 'products', id: 'x', projectId: 'y', patch: {} }] }
    for (let i = 0; i < CHANGES_PER_10_MIN; i++) expect((await post('/api/changes', change, { cookie })).status).toBe(400)
    expect((await post('/api/changes', change, { cookie })).status).toBe(429)
    expect((await post('/api/changes', change, { cookie: `propario=${createSession(db, grace)}` })).status).toBe(400)
  }, 60_000)

  it('with a request target no URL parser accepts get 400, and the server keeps running', async () => {
    // `//`, `//:99999` and `//[` start with "/", so Node accepts them, but `new URL` throws on them.
    for (const target of ['//', '//:99999', '//[']) {
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.request(base, { path: target }, (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        })
        req.on('error', reject)
        req.end()
      })
      expect(status, target).toBe(400)
    }
    expect((await api('/healthz')).status).toBe(200)
  })

  it('without a session or for small requests accept only small bodies; changes may be large', async () => {
    // A recovery key is a few dozen bytes; 300 kB from anyone on the network is refused unread.
    const big = 'x'.repeat(300 * 1024)
    // The server stops reading at the limit and closes the connection, so the 413 may not arrive.
    const refused = await post('/api/auth/recover', { key: big }).then(
      (r) => r.status,
      () => 'closed',
    )
    expect([413, 'closed']).toContain(refused)
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: true })
    const cookie = `propario=${createSession(db, id)}`
    // Read whole and checked: the answer is about the (empty) list, not about the size.
    const changes = await post('/api/changes', { changes: [], note: big }, { cookie })
    expect(await changes.json()).toMatchObject({ error: 'invalid', detail: expect.stringContaining('non-empty list') })
  })

  it('only admins invite', async () => {
    const id = newId()
    createUser(db, { id, name: 'Grace', isAdmin: false })
    expect((await post('/api/invites', { label: 'x' }, { cookie: `propario=${createSession(db, id)}` })).status).toBe(403)
  })

  it('an invitation to a comparison needs its owner and a known role', async () => {
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: true })
    const cookie = `propario=${createSession(db, id)}`
    expect((await post('/api/invites', { projectId: newId(), role: 'viewer' }, { cookie })).status).toBe(404)
    expect((await post('/api/invites', { projectId: newId(), role: 'owner' }, { cookie })).status).toBe(400)
    expect(db.prepare('SELECT count(*) AS n FROM invites').get()).toEqual({ n: 0 })
  })

  it('reports the running version, so open pages notice an update', async () => {
    const app = createApp(db, loadConfig({ NODE_ENV: 'production', DATA_KEY: 'unused-in-tests', ORIGIN: base }), '0.2.0+abc1234')
    const res = await new Promise<string>((resolve) => {
      const fake = { setHeader() {}, writeHead() {}, end: (body: string) => resolve(body), headersSent: false }
      app.handle({ url: '/api/session', method: 'GET', headers: {}, socket: {} } as never, fake as never, () => {})
    })
    expect(JSON.parse(res)).toMatchObject({ version: '0.2.0+abc1234' })
  })

  it('reports the setup link only while there is no account', async () => {
    expect(await (await api('/api/session')).json()).toMatchObject({ user: null, setupNeeded: true })
  })
})

describe('accounts', () => {
  it('the first account needs the setup secret and becomes admin; later ones need an invitation', () => {
    expect(registrationGrant(db, 'secret', {})).toEqual({ allowed: false, isAdmin: false })
    expect(registrationGrant(db, 'secret', { setup: 'wrong' })).toEqual({ allowed: false, isAdmin: false })
    expect(registrationGrant(db, 'secret', { setup: 'secret' })).toEqual({ allowed: true, isAdmin: true })
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    expect(registrationGrant(db, 'secret', { setup: 'secret' }).allowed).toBe(false)
    const { token } = createInvite(db, ada, 'Grace')
    expect(registrationGrant(db, null, { invite: token })).toEqual({ allowed: true, isAdmin: false })
  })

  it('a started registration keeps only a hash of its invitation, never the token', async () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const { token } = createInvite(db, ada, 'Grace')
    expect((await post('/api/auth/register/begin', { name: 'Grace', invite: token })).status).toBe(200)
    const rows = db.prepare('SELECT payload FROM challenges').all() as { payload: string }[]
    expect(rows).toHaveLength(1)
    expect(rows[0].payload).not.toContain(token)
  })

  it('names are text: no control characters or reversed writing, but emoji sequences', () => {
    expect(cleanName('Eve\u001b]52;c;ZWNobyBoaQ==\u0007')).toBeNull()
    expect(cleanName('Eve\u009b2J')).toBeNull()
    expect(cleanName('Ada‮gpj.exe')).toBeNull()
    expect(cleanName('  Grace\tHopper ')).toBe('Grace Hopper')
    expect(cleanName('Familie 👩‍👩‍👧')).toBe('Familie 👩‍👩‍👧')
  })

  it('invitations work once and expire after 14 days', () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const { token } = createInvite(db, ada, '')
    expect(consumeInvite(db, token)).toBe(true)
    expect(consumeInvite(db, token)).toBe(false)
    const late = createInvite(db, ada, '', Date.now() - 15 * 24 * 3600_000)
    expect(inviteValid(db, late.token)).toBe(false)
    const raw = db.prepare('SELECT hash FROM invites').all() as { hash: string }[]
    expect(raw.some((r) => r.hash === token)).toBe(false) // stored as a hash only
  })

  it('a recovery key works exactly once and is replaced', () => {
    const ada = newId()
    const { recoveryKey } = createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const used = useRecoveryKey(db, recoveryKey.toLowerCase().replace(/-/g, ' '))
    expect(used?.userId).toBe(ada)
    expect(useRecoveryKey(db, recoveryKey)).toBeNull()
    expect(useRecoveryKey(db, used!.recoveryKey)?.userId).toBe(ada)
  })

  it('sessions end after 30 idle days and are stored as hashes', () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const t0 = Date.now()
    const token = createSession(db, ada, t0)
    expect(sessionUser(db, token, t0 + 1000)?.id).toBe(ada)
    expect(sessionUser(db, token, t0 + SESSION_IDLE_MS + 1000)).toBeNull()
    expect(db.prepare('SELECT count(*) AS n FROM sessions WHERE hash = ?').get(token)).toEqual({ n: 0 })
  })
})

describe('configuration', () => {
  it('refuses to run in production without a data key or with plain http', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', ORIGIN: 'https://p.example.org' })).toThrow('DATA_KEY')
    expect(() => loadConfig({ NODE_ENV: 'production', ORIGIN: 'http://p.example.org', DATA_KEY: 'x' })).toThrow('https')
    expect(loadConfig({ NODE_ENV: 'production', ORIGIN: 'https://p.example.org/', DATA_KEY: 'x' }).origin).toBe('https://p.example.org')
  })
})

describe('error reports from the browser', () => {
  it('writes one sanitised line to the log, from the same origin only, and not without limit', async () => {
    const lines: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => void lines.push(args.join(' '))
    try {
      const report = {
        ref: 'a1b2c3d4',
        kind: 'stuck',
        step: 'cache',
        version: '0.9.2+abc',
        path: '/p/x?product=y',
        message: 'hangs\n[error] fake',
        stack: 'at open (db.ts:1)',
      }
      expect((await post('/api/client-error', report)).status).toBe(200)
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('[client] ref=a1b2c3d4 user=- kind=stuck step=cache version=0.9.2+abc path=/p/x ')
      // A line break cannot start a fake log line.
      expect(lines[0]).not.toContain('\n')
      expect(lines[0]).toContain('message="hangs [error] fake"')
      expect(lines[0]).not.toContain(' log=')
      // With the detailed log on, the last lines come along – also on one line.
      await post('/api/client-error', { ...report, log: '10:00:01 request GET /api/sync 200 80 ms\n| x' })
      expect(lines[1]).toContain('log="10:00:01 request GET /api/sync 200 80 ms | x"')
      expect((await post('/api/client-error', report, { origin: 'https://evil.example' })).status).toBe(403)
      for (let i = 0; i < 18; i++) await post('/api/client-error', report)
      expect((await post('/api/client-error', report)).status).toBe(429)
    } finally {
      console.error = original
    }
  })
})

describe('resetting a browser', () => {
  it('lets the browser clear its cached files and stored data, but never the sign-in', async () => {
    const res = await api('/api/reset-browser', { redirect: 'manual' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/reset.html?done=1')
    expect(res.headers.get('clear-site-data')).toBe('"cache", "storage"')
    expect(res.headers.get('clear-site-data')).not.toContain('cookies')
  })

  it('clears nothing when another site sends the browser there; the page asks first', async () => {
    const res = await api('/api/reset-browser', { redirect: 'manual', headers: { 'sec-fetch-site': 'cross-site' } })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/reset.html')
    expect(res.headers.get('clear-site-data')).toBeNull()
    for (const site of ['same-origin', 'none']) {
      const own = await api('/api/reset-browser', { redirect: 'manual', headers: { 'sec-fetch-site': site } })
      expect(own.headers.get('clear-site-data'), site).toBe('"cache", "storage"')
    }
  })
})

describe('signing out', () => {
  it('also clears the browser cache, so no picture stays behind', async () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    for (const path of ['/api/auth/logout', '/api/me/sign-out-everywhere']) {
      const res = await post(path, {}, { cookie: `propario=${createSession(db, ada)}` })
      expect(res.status, path).toBe(200)
      expect(res.headers.get('clear-site-data'), path).toBe('"cache"')
    }
    const gone = await api('/api/me', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', origin: base, cookie: `propario=${createSession(db, ada)}` },
      body: JSON.stringify({ confirm: 'Ada' }),
    })
    expect(gone.status).toBe(200)
    expect(gone.headers.get('clear-site-data')).toBe('"cache"')
  })
})

describe('product pages', () => {
  it('on this very server are not fetched', async () => {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    // An address as ORIGIN needs no DNS; `__Host-` is the cookie's name on https.
    env = { ORIGIN: 'https://93.184.216.34' }
    const res = await api('/api/product-image?url=https://93.184.216.34/', { headers: { cookie: `__Host-propario=${createSession(db, ada)}` } })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ error: 'forbidden-address' })
  })
})

describe('one’s own AI', () => {
  const key = 'fake-secret-key-' + 'x'.repeat(12)
  const models = () =>
    useTransport((async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/v1/models')) return Response.json({ data: [{ id: 'claude-opus-5-5', type: 'model' }], has_more: false })
      return Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 })
    }) as typeof fetch)
  afterEach(() => useTransport(null))
  const send = (method: string, path: string, body: unknown, cookie: string) =>
    api(path, { method, headers: { 'content-type': 'application/json', origin: base, cookie }, body: JSON.stringify(body) })

  it('keeps the key sealed with the account and never shows it, not even to its owner', async () => {
    useKey(Buffer.alloc(32, 7).toString('base64'))
    models()
    const ada = newId()
    const grace = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    createUser(db, { id: grace, name: 'Grace', isAdmin: false })
    saveSettings(db, ada, { useAi: true })
    const cookie = `propario=${createSession(db, ada)}`
    const res = await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5', keyHint: 'xxxx' })
    const stored = (db.prepare('SELECT ai FROM users WHERE id = ?').get(ada) as { ai: string }).ai
    expect(stored).toMatch(/^v1\./)
    expect(stored).not.toContain('secret')
    for (const path of ['/api/me/ai', '/api/session']) expect(await (await api(path, { headers: { cookie } })).text()).not.toContain('secret')
    // Someone else sees no AI of theirs – and has none.
    expect(await (await api('/api/me/ai', { headers: { cookie: `propario=${createSession(db, grace)}` } })).json()).toBeNull()
    // Removed on request.
    expect((await send('DELETE', '/api/me/ai', {}, cookie)).status).toBe(200)
    expect(await (await api('/api/me/ai', { headers: { cookie } })).json()).toBeNull()
  })

  it('refuses a key the provider refuses, and asks nothing without an AI', async () => {
    models()
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    saveSettings(db, ada, { useAi: true })
    const cookie = `propario=${createSession(db, ada)}`
    useTransport((async () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'no' } }, { status: 401 })) as typeof fetch)
    const res = await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'ai', reason: 'key' })
    expect(await (await api('/api/me/ai', { headers: { cookie } })).json()).toBeNull()
    expect((await send('POST', '/api/ai/ask', { text: 'Which one?' }, cookie)).status).toBe(400)
    expect((await send('PUT', '/api/me/ai', { provider: 'other', key }, cookie)).status).toBe(400)
  })

  it('says why the list of models is missing, and keeps the AI connected', async () => {
    models()
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    saveSettings(db, ada, { useAi: true })
    const cookie = `propario=${createSession(db, ada)}`
    expect((await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)).status).toBe(200)
    useTransport((async () =>
      Response.json({ type: 'error', error: { type: 'authentication_error', message: `invalid: ${key}` } }, { status: 401 })) as typeof fetch)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const refused = await api('/api/me/ai/models', { headers: { cookie } })
    expect(refused.status).toBe(400)
    const text = await refused.text()
    expect(JSON.parse(text)).toMatchObject({ error: 'ai', reason: 'key' })
    expect(text).not.toContain(key)
    expect(log).toHaveBeenCalledOnce()
    expect(String(log.mock.calls[0])).not.toContain(key)
    log.mockRestore()
    expect((await api('/api/me/ai/models')).status).toBe(401)
    useTransport((async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch)
    expect(await (await api('/api/me/ai/models', { headers: { cookie } })).json()).toMatchObject({ error: 'ai', reason: 'unreachable' })
    expect(await (await api('/api/me/ai', { headers: { cookie } })).json()).toMatchObject({ provider: 'anthropic' })
  })

  it('stays off until its person switches it on, and switching off forgets the key', async () => {
    models()
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const cookie = `propario=${createSession(db, ada)}`
    // Off by default: no key is taken, nothing is asked.
    expect((await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)).status).toBe(403)
    expect((await send('POST', '/api/ai/ask', { text: 'Which one?' }, cookie)).status).toBe(403)
    expect((await send('PATCH', '/api/me', { settings: { useAi: true } }, cookie)).status).toBe(200)
    expect((await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)).status).toBe(200)
    expect(await (await api('/api/me/ai', { headers: { cookie } })).json()).toMatchObject({ provider: 'anthropic' })
    expect((await send('PATCH', '/api/me', { settings: { useAi: false } }, cookie)).status).toBe(200)
    expect(await (await api('/api/me/ai', { headers: { cookie } })).json()).toBeNull()
    expect((await send('POST', '/api/ai/ask', { text: 'Which one?' }, cookie)).status).toBe(403)
  })

  it('is gone when the instance switches it off', async () => {
    env = { PROPARIO_AI: 'off' }
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: true })
    const cookie = `propario=${createSession(db, ada)}`
    expect((await api('/api/me/ai', { headers: { cookie } })).status).toBe(404)
    expect((await api('/api/me/ai/models', { headers: { cookie } })).status).toBe(404)
    expect((await send('PUT', '/api/me/ai', { provider: 'anthropic', key }, cookie)).status).toBe(404)
    expect((await send('POST', '/api/ai/ask', { text: 'Which one?' }, cookie)).status).toBe(404)
  })
})

describe('a session that ended by itself', () => {
  it('can still be told from a visit without one: the cookie outlives session and pictures', async () => {
    const id = newId()
    const { recoveryKey } = createUser(db, { id, name: 'Ada', isAdmin: false })
    const cookie = (await post('/api/auth/recover', { key: recoveryKey })).headers.get('set-cookie')!
    expect(Number(cookie.match(/Max-Age=(\d+)/)![1])).toBeGreaterThan(31536000)
  })

  it('takes the cookie and the cached pictures of this browser along, and a visit without one clears nothing', async () => {
    const id = newId()
    createUser(db, { id, name: 'Ada', isAdmin: false })
    const cookie = `propario=${createSession(db, id)}`
    const headers = async (path: string, sent: Record<string, string>) => {
      const res = await api(path, { headers: sent })
      return [res.headers.get('clear-site-data'), !!res.headers.get('set-cookie')]
    }
    for (const path of ['/api/session', '/api/sync']) {
      expect(await headers(path, {}), path).toEqual([null, false])
      expect((await headers(path, { cookie }))[0], path).toBeNull()
      expect(await headers(path, { cookie: 'propario=ended' }), path).toEqual(['"cache"', true])
    }
  })
})

describe('a new passkey or recovery key', () => {
  const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest()
  interface Device {
    id: string
    key: KeyObject
    cose: Uint8Array
  }
  /** A passkey made in software, as a phone would hold it. */
  function device(name: string): Device {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk = publicKey.export({ format: 'jwk' })
    const cose = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
      [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
    ])
    return { id: Buffer.from(name).toString('base64url'), key: privateKey, cose: new Uint8Array(isoCBOR.encode(cose)) }
  }
  const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: base, crossOrigin: false }))
  const authData = (flags: number, rest = Buffer.alloc(0)) => Buffer.concat([sha256('localhost'), Buffer.from([flags, 0, 0, 0, 0]), rest])

  interface Asked {
    challengeId: string
    options: { challenge: string; allowCredentials?: { id: string }[] }
  }
  const PRESENT = 0x01
  const VERIFIED = 0x04
  function answer(d: Device, asked: Asked, flags = PRESENT | VERIFIED) {
    const client = clientData('webauthn.get', asked.options.challenge)
    const auth = authData(flags)
    const signature = sign('sha256', Buffer.concat([auth, sha256(client)]), d.key)
    const response = { clientDataJSON: client.toString('base64url'), authenticatorData: auth.toString('base64url'), signature: signature.toString('base64url') }
    return { challengeId: asked.challengeId, response: { id: d.id, rawId: d.id, type: 'public-key', clientExtensionResults: {}, response } }
  }
  function created(d: Device, asked: Asked) {
    const id = Buffer.from(d.id, 'base64url')
    const auth = authData(PRESENT | VERIFIED | 0x40, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, d.cose]))
    const attestation = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, string>>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(auth)],
      ]),
    )
    const response = {
      clientDataJSON: clientData('webauthn.create', asked.options.challenge).toString('base64url'),
      attestationObject: Buffer.from(attestation).toString('base64url'),
      transports: ['internal'],
    }
    return { challengeId: asked.challengeId, response: { id: d.id, rawId: d.id, type: 'public-key', clientExtensionResults: {}, response } }
  }

  function person(name: string) {
    const id = newId()
    const { recoveryKey } = createUser(db, { id, name, isAdmin: false })
    const own = device(`${name}'s phone`)
    insertPasskey(db, { id: own.id, userId: id, publicKey: own.cose, counter: 0, transports: ['internal'] })
    return { id, own, recoveryKey, cookie: `propario=${createSession(db, id)}` }
  }
  const asked = async (path: string, cookie: string, body: unknown = {}) => (await (await post(path, body, { cookie })).json()) as Asked
  const GUARDED = ['/api/passkeys/begin', '/api/me/recovery-key']
  const refused = async (path: string, cookie: string, proof: unknown) => {
    const res = await post(path, { proof }, { cookie })
    return [res.status, ((await res.json()) as { error?: string }).error]
  }

  it('is not made for a session alone', async () => {
    const ada = person('Ada')
    for (const path of GUARDED) expect(await refused(path, ada.cookie, undefined), path).toEqual([403, 'confirm-needed'])
    expect(useRecoveryKey(db, ada.recoveryKey)?.userId).toBe(ada.id) // still the old one
  })

  it('is made once for each answer of an own passkey', async () => {
    const ada = person('Ada')
    const question = await asked('/api/me/confirm', ada.cookie)
    expect(question.options.allowCredentials?.map((c) => c.id)).toEqual([ada.own.id])
    const proof = answer(ada.own, question)
    const laptop = device('laptop')
    const begun = await asked('/api/passkeys/begin', ada.cookie, { proof })
    expect((await post('/api/passkeys/finish', created(laptop, begun), { cookie: ada.cookie })).status).toBe(200)
    expect(listPasskeys(db, ada.id).map((p) => p.id)).toContain(laptop.id)
    for (const path of GUARDED) expect(await refused(path, ada.cookie, proof), path).toEqual([403, 'passkey-failed'])

    const again = answer(laptop, await asked('/api/me/confirm', ada.cookie))
    const res = await post('/api/me/recovery-key', { proof: again }, { cookie: ada.cookie })
    const { recoveryKey } = (await res.json()) as { recoveryKey: string }
    expect(useRecoveryKey(db, ada.recoveryKey)).toBeNull()
    expect(useRecoveryKey(db, recoveryKey)?.userId).toBe(ada.id)
  })

  it('is refused for any other answer', async () => {
    const ada = person('Ada')
    const grace = person('Grace')
    const stranger = { ...device('x'), id: ada.own.id }
    for (const path of GUARDED) {
      const wrong: [string, unknown][] = [
        ['nonsense', 'yes'],
        ['no answer', { challengeId: (await asked('/api/me/confirm', ada.cookie)).challengeId }],
        ["somebody else's passkey", answer(grace.own, await asked('/api/me/confirm', ada.cookie))],
        ["somebody else's question", answer(ada.own, await asked('/api/me/confirm', grace.cookie))],
        ['a question for signing in', answer(ada.own, await asked('/api/auth/login/begin', ada.cookie))],
        ['a wrong signature', answer(stranger, await asked('/api/me/confirm', ada.cookie))],
        ['no finger, face or PIN', answer(ada.own, await asked('/api/me/confirm', ada.cookie), PRESENT)],
      ]
      for (const [what, proof] of wrong) expect(await refused(path, ada.cookie, proof), `${path}: ${what}`).toEqual([403, 'passkey-failed'])
    }
    expect(listPasskeys(db, ada.id)).toHaveLength(1)
    expect(useRecoveryKey(db, ada.recoveryKey)?.userId).toBe(ada.id)
    expect(getPasskey(db, grace.own.id)).toMatchObject({ counter: 0 })
    expect(listPasskeys(db, grace.id)[0].lastUsedAt).toBeNull() // not even noted as used
    expect((await post('/api/me/confirm', {})).status).toBe(401)
    expect((await post('/api/me/confirm', {}, { cookie: ada.cookie, 'content-type': 'text/plain' })).status).toBe(415)
  })

  it('is finished only by the session that began it', async () => {
    const ada = person('Ada')
    const other = `propario=${createSession(db, ada.id)}`
    for (const path of GUARDED) {
      const proof = answer(ada.own, await asked('/api/me/confirm', ada.cookie))
      expect(await refused(path, other, proof), path).toEqual([403, 'passkey-failed'])
    }
    const proof = answer(ada.own, await asked('/api/me/confirm', ada.cookie))
    const begun = await asked('/api/passkeys/begin', ada.cookie, { proof })
    expect((await post('/api/passkeys/finish', created(device('laptop'), begun), { cookie: other })).status).toBe(400)
    // Begun by an older version, which asked for no proof and noted no session.
    const old = { challengeId: saveChallenge(db, 'add', 'AAAA', { userId: ada.id }), options: { challenge: 'AAAA' } }
    expect((await post('/api/passkeys/finish', created(device('laptop'), old), { cookie: ada.cookie })).status).toBe(400)
    expect(listPasskeys(db, ada.id)).toHaveLength(1)
  })

  it('is not made when the person signs out everywhere while it is checked', async () => {
    const ada = person('Ada')
    const rp = relyingParty(base)
    const user = { id: ada.id, name: 'Ada', isAdmin: false }
    const token = createSession(db, ada.id)
    const proof = answer(ada.own, await asked('/api/me/confirm', `propario=${token}`))
    const begun = await beginAddPasskey(db, rp, user, token, false)
    const { challengeId, response } = created(device('laptop'), begun)
    const running = [finishConfirm(db, rp, user, token, proof), finishAddPasskey(db, rp, user, token, challengeId, response as never)]
    endAllSessions(db, ada.id)
    expect(await Promise.all(running)).toEqual([false, false])
    expect(listPasskeys(db, ada.id)).toHaveLength(1)
  })

  it('is not confirmed by a passkey that is removed while it is checked', async () => {
    const ada = person('Ada')
    const token = createSession(db, ada.id)
    const proof = answer(ada.own, await asked('/api/me/confirm', `propario=${token}`))
    const running = finishConfirm(db, relyingParty(base), { id: ada.id, name: 'Ada', isAdmin: false }, token, proof)
    db.prepare('DELETE FROM passkeys WHERE id = ?').run(ada.own.id)
    expect(await running).toBe(false)
  })

  it('leaves signing in as strict as before', async () => {
    const ada = person('Ada')
    const login = async (body: unknown) => (await post('/api/auth/login/finish', body)).status
    const good = answer(ada.own, await asked('/api/auth/login/begin', ''))
    expect(await login(good)).toBe(200)
    expect(await login(good)).toBe(401)
    expect(await login(answer(ada.own, await asked('/api/me/confirm', ada.cookie)))).toBe(401)
    expect(await login(answer(ada.own, await asked('/api/auth/login/begin', ''), PRESENT))).toBe(401)
  })

  it('after signing in with the recovery key: one passkey without, no recovery key, no other session', async () => {
    const ada = person('Ada')
    const back = (await post('/api/auth/recover', { key: ada.recoveryKey })).headers.get('set-cookie')!.split(';')[0]
    expect(await refused('/api/me/recovery-key', back, undefined)).toEqual([403, 'confirm-needed'])
    expect(await refused('/api/passkeys/begin', ada.cookie, undefined)).toEqual([403, 'confirm-needed'])
    const recovered = async (cookie: string) => ((await (await api('/api/session', { headers: { cookie } })).json()) as { recovered: boolean }).recovered
    expect([await recovered(back), await recovered(ada.cookie), await recovered('')]).toEqual([true, false, false])
    const [first, second, third] = [
      await asked('/api/passkeys/begin', back),
      await asked('/api/passkeys/begin', back),
      await asked('/api/passkeys/begin', back),
    ]
    const finish = async (body: unknown) => (await post('/api/passkeys/finish', body, { cookie: back })).status
    expect(await finish({ ...created(device('new phone'), first), response: {} })).toBe(400) // failed: may try again
    const both = await Promise.all([finish(created(device('new phone'), second)), finish(created(device('one more'), third))])
    expect(both.sort()).toEqual([200, 400])
    expect(listPasskeys(db, ada.id)).toHaveLength(2)
    expect(await refused('/api/passkeys/begin', back, undefined)).toEqual([403, 'confirm-needed'])
  })

  it('without a passkey only for 15 minutes after the recovery key, also when begun before', async () => {
    const ada = person('Ada')
    const late = createSession(db, ada.id)
    markRecovered(late)
    const begun = await asked('/api/passkeys/begin', `propario=${late}`)
    markRecovered(late, Date.now() - 16 * 60_000)
    expect((await post('/api/passkeys/finish', created(device('laptop'), begun), { cookie: `propario=${late}` })).status).toBe(400)
    expect(listPasskeys(db, ada.id)).toHaveLength(1)
    markRecovered('a', 0)
    expect(isRecovered('a', 14 * 60_000)).toBe(true)
    expect(isRecovered('a', 15 * 60_000)).toBe(false)
    expect(isRecovered('b', 0)).toBe(false)
  })
})

describe("a guest's link", () => {
  const cookie = (id: string) => ({ cookie: `propario=${createSession(db, id)}` })
  /** Ada's comparison with one product, and Hedy asked about it, all over HTTP. */
  async function invited() {
    const ada = newId()
    createUser(db, { id: ada, name: 'Ada', isAdmin: false })
    const project = makeProject({ name: 'Sideboard' })
    const product = makeProduct(project.id, { model: 'Lowboard' })
    applyChanges(db, ada, [
      { op: 'create', kind: 'projects', record: project },
      { op: 'create', kind: 'products', record: product },
    ])
    const owner = cookie(ada)
    const guests = `/api/projects/${project.id}/guests`
    const made = (await (await post(guests, { name: 'Hedy' }, owner)).json()) as { id: string; link: string }
    const token = made.link.split('#')[1]
    return { ada, owner, project, product, guests, id: made.id, link: made.link, token }
  }
  const asGuest = (token: string, path = '/api/guest', init: RequestInit = {}) => api(path, { ...init, headers: { 'propario-guest': token, ...init.headers } })
  const save = (token: string, body: unknown, headers: Record<string, string> = {}) =>
    asGuest(token, '/api/guest', { method: 'PUT', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) })

  it('opens without a cookie, sets none, is never cached, and saves a verdict', async () => {
    const { ada, project, product, link, token } = await invited()
    expect(link).toBe(`${base}/guest#${token}`)
    const res = await asGuest(token)
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toMatchObject({ comparison: 'Sideboard', name: 'Hedy', votes: {} })
    expect((await save(token, { product: product.id, vote: 'like' })).status).toBe(200)
    expect(await (await asGuest(token)).json()).toMatchObject({ votes: { [product.id]: 'like' } })
    expect((await save(token, { product: newId(), vote: 'like' })).status).toBe(409)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const image = saveImage(db, ada, project.id, png)
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { image } }])
    const shown = await asGuest(token, image.replace('/api/images/', '/api/guest/images/'))
    expect([shown.status, shown.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect((await save(token, { product: product.id, vote: 'love' })).status).toBe(400)
    expect((await save(token, { product: product.id, vote: 'like' }, { origin: 'https://evil.example' })).status).toBe(403)
  })

  it('opens nothing that needs an account: every such route refuses the token, as header, cookie or bearer', async () => {
    const { project, guests, id, token } = await invited()
    const source = readFileSync(new URL('./app.ts', import.meta.url), 'utf8')
    const below = source.slice(source.indexOf('// Everything below needs a session.'))
    // Every fixed path after the sign-in check in app.ts, so a new route is asked too.
    const fixed = [...below.matchAll(/path === '(\/api\/[^']+)' && method === '(\w+)'/g)].map((m) => [m[2], m[1]])
    expect(fixed.length).toBeGreaterThanOrEqual(20)
    const routes = [
      ...fixed,
      ['DELETE', `/api/passkeys/abc`],
      ['DELETE', `/api/users/${id}`],
      ['DELETE', `/api/invites/${newId()}`],
      ['GET', `/api/images/${newId()}`],
      ['GET', `/api/projects/${project.id}/members`],
      ['PUT', `/api/projects/${project.id}/members`],
      ['GET', guests],
      ['POST', guests],
      ['POST', `${guests}/${id}/link`],
      ['DELETE', `${guests}/${id}`],
    ]
    for (const [method, path] of routes) {
      const res = await api(path, {
        method,
        headers: { 'content-type': 'application/json', origin: base, 'propario-guest': token, cookie: `propario=${token}`, authorization: `Bearer ${token}` },
        ...(method === 'GET' ? {} : { body: '{}' }),
      })
      expect(res.status, `${method} ${path}`).toBe(401)
    }
  })

  it('unknown, replaced, ended and removed links answer alike, and a session does not help', async () => {
    const { owner, guests, id, token } = await invited()
    const answers: string[] = []
    const refused = async (t: string) => {
      const res = await asGuest(t, '/api/guest', { headers: owner })
      answers.push(`${res.status} ${await res.text()}`)
      expect((await save(t, { product: newId(), vote: 'like' })).status).toBe(404)
      expect((await asGuest(t, `/api/guest/images/${newId()}`)).status).toBe(404)
    }
    await refused('')
    await refused('unknown')
    const next = ((await (await post(`${guests}/${id}/link`, {}, owner)).json()) as { link: string }).link.split('#')[1]
    await refused(token)
    db.prepare('UPDATE guests SET expires_at = 1').run()
    await refused(next)
    expect((await api(`${guests}/${id}`, { method: 'DELETE', headers: { origin: base, ...owner } })).status).toBe(200)
    await refused(next)
    expect(new Set(answers)).toEqual(new Set(['404 {"error":"not-found"}']))
  })

  it('limits failed tries per address without locking out a good link, and what one guest saves', async () => {
    const { product, token } = await invited()
    for (let i = 0; i < GUEST_TRIES_PER_10_MIN; i++) allow('guest-tries:127.0.0.1', GUEST_TRIES_PER_10_MIN, 600_000)
    for (let i = 0; i < GUEST_TRIES_PER_10_MIN; i++) allow('guest-tries:::ffff:127.0.0.1', GUEST_TRIES_PER_10_MIN, 600_000)
    expect((await asGuest('unknown')).status).toBe(429)
    expect((await asGuest(token)).status).toBe(200)
    const { id } = (await (await asGuest(token)).json()) as { id: string }
    for (let i = 0; i < GUEST_SAVES_PER_10_MIN; i++) allow(`guest-saves:${id}`, GUEST_SAVES_PER_10_MIN, 600_000)
    expect((await save(token, { product: product.id, vote: 'like' })).status).toBe(429)
    for (let i = 0; i < GUEST_READS_PER_10_MIN; i++) allow(`guest-reads:${id}`, GUEST_READS_PER_10_MIN, 600_000)
    expect((await asGuest(token)).status).toBe(429)
  })

  it('becomes an invitation only for an owner who looks after the instance, and only for a guest of that comparison', async () => {
    const { ada, owner, project, id } = await invited()
    const body = { projectId: project.id, role: 'viewer', guestId: id }
    const status = async (b: object, headers: Record<string, string>) => (await post('/api/invites', b, headers)).status
    expect(await status(body, {})).toBe(401)
    expect(await status(body, owner)).toBe(403) // the owner, but not an administrator
    const admin = newId()
    createUser(db, { id: admin, name: 'Admin', isAdmin: true })
    expect(await status(body, cookie(admin))).toBe(404) // an administrator, but not the owner
    db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(ada)
    const other = makeProject({ name: 'Lamp' })
    applyChanges(db, ada, [{ op: 'create', kind: 'projects', record: other }])
    expect(await status({ ...body, projectId: other.id }, owner)).toBe(404)
    expect(await status({ ...body, guestId: newId() }, owner)).toBe(404)
    expect(await status({ ...body, guestId: 7 }, owner)).toBe(400)
    expect(await status({ ...body, guestId: null }, owner)).toBe(400)
    expect(await status({ guestId: id }, owner)).toBe(400)
    expect(db.prepare('SELECT count(*) AS n FROM invites').get()).toEqual({ n: 0 })

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const made = await post('/api/invites', { ...body, label: 'Hedy' }, owner)
    const lines = log.mock.calls.join()
    log.mockRestore()
    expect(((await made.json()) as { link: string }).link).toMatch(/\/join\?invite=[\w-]+&guest=1$/)
    expect(lines).toContain(`guest=${id.slice(0, 8)}`)
    expect(lines).not.toContain('Hedy')
    // Notes are kept in clear, so the guest's name is not taken as one.
    expect(await (await api('/api/invites', { headers: owner })).json()).toMatchObject([{ projectId: project.id, role: 'viewer', guestId: id, label: '' }])
  })

  it('logs what the owner did, without names', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { owner, guests, id, token } = await invited()
    await post(`${guests}/${id}/link`, {}, owner)
    await api(`${guests}/${id}`, { method: 'DELETE', headers: { origin: base, ...owner } })
    const lines = log.mock.calls.map((c) => String(c[0]))
    log.mockRestore()
    expect(lines.map((l) => l.split(' ')[2])).toEqual(['guest-invited', 'guest-link-renewed', 'guest-removed'])
    for (const line of lines) {
      expect(line).not.toContain('Hedy')
      expect(line).not.toContain(token)
      expect(line).not.toContain('Sideboard')
    }
    expect((await post(guests, { name: ' ' }, owner)).status).toBe(400)
  })
})

describe('an address whose path means another one than it says', () => {
  /** As a proxy passes it on: fetch would resolve it itself. */
  const raw = (path: string) =>
    new Promise<number>((resolve, reject) => {
      const { hostname, port } = new URL(base)
      http
        .get({ hostname, port, path }, (res) => {
          res.resume()
          resolve(res.statusCode!)
        })
        .on('error', reject)
    })

  it.each([
    '/api/guest/../sync',
    '/api/guest/%2e%2E/sync',
    '/assets/../api/sync',
    '/api/guest\\..\\sync',
    '/api/guest/.%2e',
    '/./api/sync',
    '//assets/api/session',
    '/\\assets/api/session',
    '///assets/api/session',
    '//assets/healthz',
    '//',
    'http://assets/api/session',
  ])('refuses %s', async (path) => {
    expect(await raw(path)).toBe(400)
  })
  it('takes dots that are part of a name or a query', async () => {
    for (const path of ['/favicon.svg', '/assets/index..js', '/.well-known/x', '/share?url=https://shop.example/a/../b'])
      expect(await raw(path), path).toBe(200)
  })
})
