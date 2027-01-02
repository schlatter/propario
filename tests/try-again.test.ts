/** "Try again" after a save that failed (src/ui/inputs.tsx): never an older value over a newer one. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useLiveQuery } from 'dexie-react-hooks'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api'
import { AppDB, useCache } from '../src/db/db'
import { makeProduct, makeProject } from '../src/db/factories'
import { I18nProvider, makeFormatters } from '../src/i18n'
import { en } from '../src/i18n/en'
import { ProductDrawer } from '../src/pages/project/ProductDrawer'
import { ProductTable } from '../src/pages/project/ProductTable'
import { shownOf } from '../src/pages/project/useProjectData'
import { CanEdit } from '../src/ui/canEdit'
import { ConfirmProvider } from '../src/ui/Dialog'
import { changeOffers, changePurchase, changeReviews, updateProduct } from '../src/db/repo'
import { applyPatch, type Change } from '../src/shared/records'
import { applyLocal, useTransport } from '../src/sync'
import type { Product, Project, Review } from '../src/db/types'
import { withReceivedOn } from '../src/domain/purchase'
import { useSave } from '../src/ui/inputs'

// The details ask who is signed in, for one's own opinion.
vi.mock('../src/session', () => ({
  useSession: () => ({ state: { status: 'signed-out' } }),
  useMe: () => ({ id: 'grace', name: 'Grace' }),
}))

const offer = (id: string, price: number) => ({ id, shop: id, price, shipping: null, url: '', date: '2027-01-01', note: '' })
const review: Review = { id: 'r', source: '', about: 'product', value: null, scale: 'stars5', count: null, date: '', url: '' }
let cache: AppDB
let id: string
let project: Project
/** What the server has; it answers, or fails, when the test says so. */
let stored: Product
let waiting: { changes: Change[]; answer: (ok: boolean) => void }[]
const roots: Root[] = []
const cleanups: (() => void)[] = []

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  cache = new AppDB(`test-try-again-${Math.random()}`)
  useCache(cache)
  project = makeProject({ name: 'Regal' })
  stored = makeProduct(project.id, { model: 'Arvika', price: 499, offers: [offer('a', 100), offer('b', 80)] as Product['offers'], reviews: [review] })
  id = stored.id
  await applyLocal([
    { op: 'create', kind: 'projects', record: project },
    { op: 'create', kind: 'products', record: stored },
  ])
  waiting = []
  useTransport({
    push: (changes) =>
      new Promise<void>((resolve, reject) => {
        const answer = (ok: boolean) => {
          if (!ok) return reject(new ApiError(0, 'offline'))
          for (const c of changes) if (c.op === 'patch') stored = applyPatch(stored, c.patch)
          resolve()
        }
        waiting.push({ changes, answer })
      }),
    pull: async () => {
      throw new Error('offline')
    },
  })
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  // Nothing still on its way reaches the next test: this one goes out after all the others.
  await answered(changeOffers(await shown(), (offers) => offers))
  for (const clean of cleanups.splice(0)) clean()
  vi.unstubAllGlobals()
})

const shown = async () => (await cache.products.get(id))!
/** A field on the page; `type` saves a text and gives the error when that fails. */
async function field(saves: string, onCommit: (p: Product, v: string) => unknown) {
  let save: (v: string) => Promise<void> = async () => {}
  const Field = () => {
    const product = useLiveQuery(() => cache.products.get(id))
    save = useSave(saves, (v) => onCommit(product!, v))
    return product ? 'ready' : null
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  roots.push(root)
  await act(() => root.render(createElement(Field)))
  await expect.poll(() => host.textContent).toBe('ready')
  return {
    type: (v: string) =>
      save(v).then(
        () => undefined,
        (e: ApiError) => e,
      ),
    close: () => act(() => roots.splice(roots.indexOf(root), 1)[0].unmount()),
  }
}
const answer = async (ok: boolean) => {
  await expect.poll(() => waiting.length).toBeGreaterThan(0)
  waiting.shift()!.answer(ok)
}
/** Presses "Try again" where it is offered; the server answers. */
async function tryAgain(e: ApiError | undefined) {
  await answered(e?.retry?.())
}
async function answered(saving: Promise<unknown> | undefined) {
  const done = Promise.resolve(saving).then(() => true)
  while (!(await Promise.race([done, new Promise((r) => setTimeout(r, 20))]))) waiting.shift()?.answer(true)
}

const price = (p: Product, v: string) => updateProduct(p, { price: Number(v) })
const offerPrice = (which: string) => (p: Product, v: string) =>
  changeOffers(p, (offers) => offers.map((o) => (o.id === which ? { ...o, price: Number(v) } : o)))
const note = (p: Product, v: string) => changePurchase(p, (c) => ({ ...c, note: v }))
const received = (p: Product, v: string) => changePurchase(p, (c) => withReceivedOn(c, v))

it('keeps the newer value of a field that was closed and opened again', async () => {
  const before = await field('price', price)
  const first = before.type('90')
  await expect.poll(async () => (await shown()).price).toBe(90)
  await before.close()
  const second = (await field('price', price)).type('70')
  await expect.poll(async () => (await shown()).price).toBe(70)
  await answer(false)
  const e = await first
  expect(e).toBeInstanceOf(ApiError)
  expect(e!.retry).toBeUndefined() // nothing to ask about: the newer one is on its way
  await answer(true)
  await second
  await tryAgain(e)
  expect([stored.price, (await shown()).price]).toEqual([70, 70])
})

it('keeps what was saved while it asked', async () => {
  const before = await field('price', price)
  const first = before.type('90')
  await before.close()
  const open = await field('price', price)
  await answer(false)
  const e = await first
  expect(e!.retry).toBeDefined()
  // The question takes the focus from the field, which saves what was in it.
  const second = open.type('70')
  await answer(true)
  await second
  await tryAgain(e)
  expect([stored.price, (await shown()).price]).toEqual([70, 70])
})

it('keeps the newer price of one offer, also when another one is the cheapest', async () => {
  const before = await field('offers.a.price', offerPrice('a'))
  const first = before.type('70')
  await expect.poll(async () => (await shown()).offers?.[0].price).toBe(70)
  await before.close()
  const second = (await field('offers.a.price', offerPrice('a'))).type('95')
  await answer(false)
  const e = await first
  await answer(true)
  await second
  await tryAgain(e)
  expect(stored.offers?.map((o) => o.price)).toEqual([95, 80])
})

it('keeps the newer link, although the shop came with the first one', async () => {
  const link = (p: Product, v: string) => updateProduct(p, { url: v, retailer: p.retailer || new URL(v).hostname })
  const before = await field('url', link)
  const first = before.type('https://one.example/a')
  await expect.poll(async () => (await shown()).url).toBe('https://one.example/a')
  await before.close()
  const second = (await field('url', link)).type('https://one.example/b')
  await answer(false)
  const e = await first
  await answer(true)
  await second
  await tryAgain(e)
  expect(stored.url).toBe('https://one.example/b')
})

it('sends the text again when only something else changed since, also after its field is gone', async () => {
  const one = await field('offers.a.price', offerPrice('a'))
  const first = one.type('70')
  await expect.poll(async () => (await shown()).offers?.[0].price).toBe(70)
  await one.close()
  const second = (await field('offers.b.price', offerPrice('b'))).type('75')
  const other = (await field('purchase.note', note)).type('call first')
  await answer(false)
  const e = await first
  await answer(true)
  await answer(true)
  await Promise.all([second, other])
  await tryAgain(e)
  expect(stored.offers?.map((o) => o.price)).toEqual([70, 75])
  expect(stored.purchase.note).toBe('call first')
})

it('sends the day of arrival again when only the return date that follows from it was changed since', async () => {
  const first = (await field('purchase.receivedOn', received)).type('2027-01-02')
  await expect.poll(async () => (await shown()).purchase.returnUntil).not.toBe('')
  const second = (await field('purchase.returnUntil', (p, v) => changePurchase(p, (c) => ({ ...c, returnUntil: v })))).type('2027-03-01')
  await answer(false)
  const e = await first
  await answer(true)
  await second
  await tryAgain(e)
  expect(stored.purchase).toMatchObject({ receivedOn: '2027-01-02', returnUntil: '2027-03-01' })
})

it('keeps a newer value that is the old one again', async () => {
  const first = (await field('price', price)).type('90')
  await expect.poll(async () => (await shown()).price).toBe(90)
  const second = (await field('price', price)).type('499')
  await answer(false)
  const e = await first
  await answer(true)
  await second
  await tryAgain(e)
  expect(stored.price).toBe(499)
})

it('keeps the newer price of an offer that still waits for another change', async () => {
  const first = (await field('offers.a.price', offerPrice('a'))).type('70')
  const between = (await field('purchase.note', note)).type('call first')
  await answer(false)
  const e = await first
  const second = (await field('offers.a.price', offerPrice('a'))).type('95')
  const again = tryAgain(e)
  await answer(true)
  await between
  await answer(true)
  await Promise.all([second, again])
  expect(stored.offers?.map((o) => o.price)).toEqual([95, 80])
})

it('keeps an offer typed back to its old price, and an emptied day of arrival', async () => {
  for (const [name, save, older, newer] of [
    ['offers.a.price', offerPrice('a'), '70', '100'],
    ['purchase.receivedOn', received, '2027-01-02', ''],
  ] as const) {
    const first = (await field(name, save)).type(older)
    await expect.poll(() => waiting.length).toBe(1)
    const second = (await field(name, save)).type(newer)
    await answer(false)
    const e = await first
    await answer(true)
    await second
    await tryAgain(e)
  }
  expect(stored.offers?.[0].price).toBe(100)
  expect(stored.purchase.receivedOn).toBe('')
})

it('keeps the newer source of a review, although the first one also set its scale', async () => {
  const source = (p: Product, v: string) =>
    changeReviews(p, (reviews) => reviews.map((r) => ({ ...r, source: v, ...(v === 'Stiftung Warentest' && { scale: 'grade' as const }) })))
  const first = (await field('reviews.r.source', source)).type('Stiftung Warentest')
  await expect.poll(() => waiting.length).toBe(1)
  const second = (await field('reviews.r.source', source)).type('Heise')
  await answer(false)
  const e = await first
  await answer(true)
  await second
  await tryAgain(e)
  expect(stored.reviews?.[0].source).toBe('Heise')
})

it('sends the price again when a new offer, which nobody typed, set it since and was not saved either', async () => {
  const first = (await field('price', price)).type('90')
  await expect.poll(() => waiting.length).toBe(1)
  const added = changeOffers(await shown(), (offers) => [...offers, offer('c', 60)] as NonNullable<Product['offers']>).catch(() => undefined)
  await answer(false)
  const e = await first
  await answer(false)
  await added
  await tryAgain(e)
  expect(stored.price).toBe(90)
})

it('sends a name again when its field was only emptied since, which saves nothing', async () => {
  const model = (p: Product, v: string) => v.trim() && updateProduct(p, { model: v.trim() })
  const first = (await field('model', model)).type('Arvika oak')
  await expect.poll(() => waiting.length).toBe(1)
  await (await field('model', model)).type('')
  await answer(false)
  await tryAgain(await first)
  expect(stored.model).toBe('Arvika oak')
})

/** As a browser does it, without `act`: the page catches up on its own. */
async function settled(step: () => unknown) {
  step()
  await new Promise((r) => setTimeout(r, 20))
}

/** The real table and details of the product, which name their values themselves. */
async function page() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  // jsdom has no dialogs.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true
    },
    close: vi.fn(),
  })
  const Page = ({ details }: { details: boolean }) => {
    const product = useLiveQuery(() => cache.products.get(id))
    if (!product) return null
    const data = shownOf({ project, products: [product], properties: [], requirements: [] }, en, makeFormatters('en'))
    return createElement(
      ConfirmProvider,
      null,
      createElement(ProductTable, { data, selection: new Set<string>(), setSelection: () => {}, onOpen: () => {}, canEdit: true }),
      details && createElement(ProductDrawer, { data, productId: id, onClose: () => {} }),
    )
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  // A save that fails is nobody's to catch: in the browser SaveErrors hears of it, here the test.
  const failures: ApiError[] = []
  const others = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection').on('unhandledRejection', (e) => failures.push(e as ApiError))
  cleanups.push(() => {
    process.removeAllListeners('unhandledRejection')
    for (const other of others) process.on('unhandledRejection', other)
    host.remove()
  })
  roots.push(root)
  const show = async (details: boolean) => {
    const around = createElement(CanEdit, { value: true }, createElement(Page, { details }))
    root.render(createElement(MemoryRouter, null, createElement(I18nProvider, null, around)))
    // The details take the focus once they are open: nothing is typed before that.
    await expect.poll(() => !!host.querySelector('dialog[open] #product-price'), { timeout: 5000 }).toBe(details)
    await settled(() => {})
  }
  await show(true)
  const find = async (selector: string) => {
    await expect.poll(() => host.querySelector(selector)).not.toBeNull()
    return host.querySelector<HTMLInputElement>(selector)!
  }
  return {
    show,
    failure: async () => {
      await expect.poll(() => failures.length).toBe(1)
      return failures.pop()!
    },
    escape: async (selector: string) => {
      const el = await find(selector)
      await settled(() => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    },
    /** Into a field and out again, without typing. */
    visit: async (selector: string) => {
      const el = await find(selector)
      await settled(() => el.focus())
      await settled(() => el.blur())
    },
    click: async (selector: string) => {
      const el = await find(selector)
      await settled(() => el.click())
    },
    type: async (selector: string, text: string, key?: string) => {
      const el = await find(selector)
      await settled(() => el.focus())
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
      // Emptied first, as typing the value that stands there is a change too.
      for (const typed of ['', text])
        await settled(() => {
          Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, typed)
          el.dispatchEvent(new Event('input', { bubbles: true }))
        })
      if (key) await settled(() => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
      await settled(() => el.blur())
    },
  }
}

const offer1 = '[aria-label="Price, offer 1"]'
const offer2 = '[aria-label="Price, offer 2"]'

it('knows the price in the table and in the details as the same value', async () => {
  const p = await page()
  await p.show(false)
  await p.click('[aria-label^="Price: "]')
  await p.type('.cell-editor', '90')
  await expect.poll(async () => (await shown()).price).toBe(90)
  await p.show(true)
  await p.type('#product-price', '70')
  await answer(false)
  const e = await p.failure()
  await answer(true)
  await expect.poll(() => stored.price).toBe(70)
  await tryAgain(e)
  expect([stored.price, (await shown()).price]).toEqual([70, 70])
})

it.each([false, true])('saves a price typed back while the older one still waits (details reopened: %s)', async (reopened) => {
  const p = await page()
  await p.type(offer2, '75')
  await p.type(offer1, '70')
  if (reopened) {
    await p.show(false)
    await p.show(true)
  }
  await p.type(offer1, '100')
  await answer(true)
  await answer(false)
  const e = await p.failure()
  await answer(true)
  await tryAgain(e)
  expect(stored.offers?.map((o) => o.price)).toEqual([100, 75])
})

it('offers the older text still after a field was only entered and left', async () => {
  const p = await page()
  await p.type(offer2, '75')
  await p.type(offer1, '70')
  await p.show(false)
  await p.show(true)
  await p.visit(offer1)
  await answer(true)
  await answer(false)
  await tryAgain(await p.failure())
  expect(stored.offers?.map((o) => o.price)).toEqual([70, 75])
})

it('gives up a text that was not saved with Escape', async () => {
  const p = await page()
  await p.type('#product-price', '90')
  await answer(false)
  const e = await p.failure()
  await expect.poll(() => document.querySelector('#product-price.unsaved')).not.toBeNull()
  await p.type('#product-price', '91', 'Escape')
  await tryAgain(e)
  expect(stored.price).toBe(499)
})

it('offers a text again that Escape met on its way', async () => {
  const p = await page()
  await p.type('#product-price', '90')
  await answer(false)
  void (await p.failure()).retry!()
  await expect.poll(() => waiting.length).toBe(1)
  await p.escape('#product-price')
  await answer(false)
  await tryAgain(await p.failure())
  expect(stored.price).toBe(90)
})
