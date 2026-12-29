/** Names beside verdicts: somebody who joins while a page is open must not stay a question mark. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppDB, useCache } from '../src/db/db'
import { makeProduct, makeProject } from '../src/db/factories'
import { I18nProvider } from '../src/i18n'
import { newGuestId, newId } from '../src/shared/ids'
import { useUsers } from '../src/users'
import { pull, useTransport, type SyncResult } from '../src/sync'

const [ada, hedy, stranger] = [newId(), newId(), newId()]
const guest = newGuestId()
let people: { id: string; name: string }[]
let asked: number
let online: boolean
let page: Root
let names: Map<string, string>

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  people = [{ id: ada, name: 'Ada' }]
  asked = 0
  online = true
  vi.stubGlobal('fetch', async () => {
    asked++
    if (!online) throw new TypeError('offline')
    return Response.json(people)
  })
  useCache(new AppDB(`test-users-${newId()}`))
})
afterEach(() => {
  act(() => page.unmount())
  vi.unstubAllGlobals()
})

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
let seq = 0
/** What a sync brings: a product these people judged, and the guests there are. */
async function sync(judges: string[], guests: SyncResult['guests'] = []) {
  const project = makeProject({ name: 'Sideboard' })
  const product = makeProduct(project.id, { votes: Object.fromEntries(judges.map((id) => [id, 'like' as const])) })
  useTransport({
    push: async () => {},
    pull: async () => ({
      seq: ++seq,
      full: false,
      projects: [{ id: project.id, role: 'owner' }],
      records: [{ kind: 'products', data: product }],
      deleted: [],
      guests,
    }),
  })
  await act(() => pull())
  await settle()
}

it('asks for the names anew when a sync brings somebody unknown, once each', async () => {
  const Names = () => {
    names = useUsers()
    return null
  }
  page = createRoot(document.createElement('div'))
  act(() => page.render(createElement(I18nProvider, null, createElement(Names))))
  await settle()
  expect([names.get(ada), asked]).toEqual(['Ada', 1])

  // Known people and guests: nothing to ask.
  await sync([ada, guest], [{ id: guest, name: 'Hedy' }])
  expect(names.get(guest)).toBe('Hedy (guest)')
  expect(asked).toBe(1)

  // The guest has an account now. Without an answer the names stay, and the next sync asks again.
  people = [...people, { id: hedy, name: 'Hedy' }]
  online = false
  await sync([ada, hedy])
  expect([names.get(ada), names.get(hedy), asked]).toEqual(['Ada', undefined, 2])
  online = true
  await sync([ada, hedy])
  expect([names.get(ada), names.get(hedy), names.get(guest), asked]).toEqual(['Ada', 'Hedy', undefined, 3])

  // Somebody no account belongs to, such as from an old backup, is asked for once.
  await sync([ada, stranger])
  await sync([ada, stranger])
  expect(asked).toBe(4)
})
