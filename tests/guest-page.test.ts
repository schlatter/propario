/** The guest's page while its saves are slow: what is on screen must be what the server has. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { withChange, type GuestChange, type GuestView } from '../src/guest'
import { newGuestId, newId } from '../src/shared/ids'

const ids = [newId(), newId(), newId()]
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const wait = (ms: number) => act(() => sleep(ms))

let server: GuestView
let page: Root
let shown: HTMLElement
/** What the next requests do: how long until the server acts, and from then until the answer is here. */
let put: { before: number; after: number }
let get: { before: number; after: number }
let refuse: string | null

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  put = get = { before: 0, after: 0 }
  refuse = null
  server = {
    id: newGuestId(),
    name: 'Hedy',
    expiresAt: Date.now() + 1e9,
    comparison: 'Sideboard',
    fields: [],
    products: ids.map((id, i) => ({ id, brand: '', model: ['Alba', 'Brisa', 'Cosy'][i], price: null, pictures: [], values: {} })),
    lineUp: [],
    votes: { [ids[0]]: 'like' },
    duel: null,
  }
  vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
    const { before, after } = init.method === 'PUT' ? put : get
    await sleep(before)
    let status = 200
    let body: unknown = { ok: true }
    if (init.method === 'PUT') {
      const change = JSON.parse(String(init.body)) as GuestChange
      if ('product' in change && change.product === refuse) [status, body] = [409, { error: 'changed' }]
      else server = withChange(server, change)
    } else body = structuredClone(server)
    await sleep(after)
    return new Response(JSON.stringify(body), { status })
  })
  history.replaceState(null, '', '/guest#token')
  shown = document.body.appendChild(document.createElement('div'))
  page = createRoot(shown)
})
afterEach(async () => {
  await wait(50)
  act(() => page.unmount())
  shown.remove()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

/** Waits for what is meant to come, however busy the machine is. */
async function until(is: () => unknown, what: string) {
  for (let i = 0; i < 300 && !is(); i++) await wait(10)
  expect(is(), what).toBeTruthy()
}
const button = (name: RegExp) => [...shown.querySelectorAll('button')].find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))
const says = (text: string) => until(() => shown.textContent!.includes(text), text)
const open = async () => {
  act(() => page.render(createElement(App)))
  await until(() => shown.querySelector('h1'), 'the page')
}
const tap = async (name: RegExp) => {
  await until(() => button(name), String(name))
  act(() => button(name)!.click())
  await wait(5)
}
const verdicts = () => shown.querySelectorAll('.guest-verdict').length

describe("a guest's page on a slow connection", () => {
  it('asks once the last verdict is saved, and finds the duel that became ready meanwhile', async () => {
    await open()
    server.lineUp = [ids[0], ids[1]]
    put = { before: 40, after: 20 }
    await tap(/^I like it/)
    await tap(/^I like it/)
    await says('The duels are the same for everyone')
  })

  it('keeps a verdict on screen that was saved while the page was loading', async () => {
    await open()
    get = { before: 0, after: 80 }
    put = { before: 20, after: 0 }
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await tap(/^I like it/)
    await tap(/^I like it/)
    await until(() => Object.keys(server.votes).length === 3, 'all saved')
    await wait(200) // the answer from before that has come, too
    expect(verdicts()).toBe(3)
  })

  it('shows the comparison as it is now after a product was taken out, also with a save on its way', async () => {
    await open()
    put = { before: 30, after: 0 }
    refuse = ids[1]
    server.products = server.products.filter((p) => p.id !== ids[1])
    await tap(/^I like it/)
    await tap(/^I like it/)
    await until(() => shown.querySelector('.swipe-count')!.textContent!.includes('2/2'), '2/2')
    expect(verdicts()).toBe(2)
  })

  it('says "saved, you can close this page" only once the last duel is saved', async () => {
    server.votes = Object.fromEntries(ids.map((id) => [id, 'like']))
    server.lineUp = [ids[0], ids[1]]
    await open()
    await tap(/On to duels/)
    await until(() => shown.querySelector('.duel-choices .btn'), 'a duel')
    put = { before: 400, after: 0 }
    act(() => shown.querySelector<HTMLButtonElement>('.duel-choices .btn')!.click())
    expect(shown.textContent).toContain('Your tournament is over.')
    expect(shown.textContent).not.toContain('You can close this page')
    expect(server.duel).toBeNull()
    await says('You can close this page')
    expect(server.duel?.results).toHaveLength(1)
  })

  it('says that it is still saving, and asks before the tab is closed', async () => {
    await open()
    const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(leaving()).toBe(false)
    put = { before: 1200, after: 0 }
    await tap(/^I like it/)
    expect(leaving()).toBe(true)
    await until(() => shown.querySelector('.saving')!.textContent === 'Saving …', 'the notice')
    await until(() => shown.querySelector('.saving')!.textContent === '', 'the notice gone')
    expect(leaving()).toBe(false)
  })
})
