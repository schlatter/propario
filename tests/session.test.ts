/** One tab belongs to one account, also when somebody else signs in in the same browser meanwhile. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../src/api'
import { makeProduct } from '../src/db/factories'
import { inlineImages, unreadPictures } from '../src/images'
import { SessionProvider, useSession } from '../src/session'
import { newId } from '../src/shared/ids'
import { commit } from '../src/sync'

const [ada, grace] = [newId(), newId()]
/** Whose session the browser holds. */
let session: string | null
let sent: { path: string; account: string | null }[]
let reload: ReturnType<typeof vi.fn<() => void>>
let page: Root
let now: ReturnType<typeof useSession>

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  session = ada
  sent = []
  reload = vi.fn<() => void>()
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '', href: 'http://localhost/', origin: 'http://localhost', reload })
  // As server/app.ts answers.
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.split('?')[0]
    const account = new Headers(init.headers).get('propario-account')
    sent.push({ path, account })
    if (path === '/api/session') return Response.json({ user: session && { id: session, name: 'x', isAdmin: false, settings: {} }, setupNeeded: false })
    if (session && account && account !== session) return Response.json({ error: 'other-account' }, { status: 409 })
    if (!session) return Response.json({ error: 'signed-out' }, { status: 401 })
    return Response.json({ ok: true, seq: 1, full: true, projects: [], records: [], deleted: [], guests: [] })
  })
  const Shown = () => {
    now = useSession()
    return null
  }
  page = createRoot(document.createElement('div'))
  act(() => page.render(createElement(SessionProvider, null, createElement(Shown))))
  await until('signed-in')
})
afterEach(() => {
  act(() => page.unmount())
  vi.unstubAllGlobals()
})
async function until(status: string) {
  for (let i = 0; i < 200 && now.state.status !== status; i++) await act(() => new Promise((r) => setTimeout(r, 10)))
  expect(now.state.status).toBe(status)
}

it('signing out waits until everything changed is sent', async () => {
  const product = makeProduct(newId(), { model: 'Arvika' })
  const price = (n: number) => commit([{ op: 'patch', kind: 'products', id: product.id, projectId: product.projectId, patch: { price: n } }])
  sent = []
  const saves = [price(90), price(70)]
  await act(() => now.signOut())
  await Promise.all(saves)
  expect(now.state.status).toBe('signed-out')
  expect(sent.map((s) => s.path).filter((p) => p !== '/api/sync')).toEqual(['/api/changes', '/api/changes', '/api/auth/logout'])
})

it('what still runs after signing out is refused once somebody else is signed in', async () => {
  session = null
  await act(() => api('/api/sync').catch(() => {}))
  await until('signed-out')
  session = grace
  await expect(api('/api/changes', { body: { changes: [] } })).rejects.toMatchObject({ code: 'other-account' })
  expect(reload).toHaveBeenCalled()
  // A backup still being written counts the picture as not read, not as one that no longer exists.
  const image = `/api/images/${newId()}`
  expect(unreadPictures(await inlineImages([makeProduct(newId(), { image })]))).toBe(1)
  expect(sent.at(-1)).toEqual({ path: image, account: ada })
})

it('a running page does not turn into the page of somebody else: it is loaded anew', async () => {
  session = grace
  await act(() => now.refresh())
  expect(reload).toHaveBeenCalledOnce()
  expect(now.state).toMatchObject({ user: { id: ada } })
})

it('signing in after signing out in the same tab works, as the same person or another', async () => {
  session = null
  await act(() => now.refresh())
  await until('signed-out')
  session = grace
  await act(() => now.refresh())
  expect(now.state).toMatchObject({ status: 'signed-in', user: { id: grace } })
  await api('/api/sync')
  expect(sent.at(-1)?.account).toBe(grace)
  expect(reload).not.toHaveBeenCalled()
})
