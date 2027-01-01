import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppDB, useCache } from '../src/db/db'
import { makeProduct, makeProject } from '../src/db/factories'
import { changeOffers } from '../src/db/repo'
import type { Offer } from '../src/db/types'
import { allSettled, applyLocal, commit, httpTransport, onSaving, pull, startSync, unsent, useTransport, type SyncResult } from '../src/sync'

/** A pull scheduled by an earlier test may land here: it must not say that the comparison is gone. */
const noPull = async (): Promise<SyncResult> => {
  throw new Error('offline')
}

/** A server that answers when the test says so – like a phone whose connection is waking up. */
function slowServer() {
  let settle: (ok: boolean) => void = () => {}
  useTransport({
    push: () => new Promise<void>((resolve, reject) => (settle = (ok) => (ok ? resolve() : reject(new Error('offline'))))),
    pull: noPull,
  })
  return { answer: (ok: boolean) => settle(ok) }
}

async function cacheWithProduct() {
  const cache = new AppDB(`test-sync-${Math.random()}`)
  useCache(cache)
  const project = makeProject({ name: 'Regal' })
  const product = makeProduct(project.id, { model: 'Arvika', price: 499 })
  await applyLocal([
    { op: 'create', kind: 'projects', record: project },
    { op: 'create', kind: 'products', record: product },
  ])
  return { cache, project, product }
}

describe('saving changes', () => {
  it('shows a change at once, while the server has not answered yet, and says it is on its way', async () => {
    const server = slowServer()
    const { cache, product } = await cacheWithProduct()
    const counts: number[] = []
    const stop = onSaving((n) => counts.push(n))
    const saved = commit([{ op: 'patch', kind: 'products', id: product.id, projectId: product.projectId, patch: { price: 459 } }])
    await expect.poll(async () => (await cache.products.get(product.id))?.price).toBe(459)
    expect(counts.at(-1)).toBe(1)
    server.answer(true)
    await saved
    expect((await cache.products.get(product.id))?.price).toBe(459)
    expect(counts.at(-1)).toBe(0)
    stop()
  })

  it('takes a change back when it could not be saved – nothing stays that is not saved', async () => {
    const server = slowServer()
    const { cache, project, product } = await cacheWithProduct()
    const added = makeProduct(project.id, { model: 'Bo' })
    const changedAt = (await cache.projects.get(project.id))?.updatedAt
    const saved = commit([
      { op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 1 } },
      { op: 'create', kind: 'products', record: added },
    ])
    await expect.poll(async () => cache.products.count()).toBe(2)
    server.answer(false)
    await expect(saved).rejects.toThrow('offline')
    expect((await cache.products.get(product.id))?.price).toBe(499)
    expect(await cache.products.get(added.id)).toBeUndefined()
    expect((await cache.projects.get(project.id))?.updatedAt).toBe(changedAt)
  })

  it.each([
    [[0, 1], 'in order'],
    [[1, 0], 'the later one first'],
  ])('takes two overlapping changes back when both fail, %s (%s)', async (order) => {
    const answers: ((e: Error) => void)[] = []
    useTransport({ push: () => new Promise<void>((_, reject) => answers.push(reject)), pull: noPull })
    const { cache, project, product } = await cacheWithProduct()
    const patch = (fields: Record<string, unknown>) =>
      commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: fields }]).catch(() => 'failed')
    const first = patch({ pros: 'light' })
    await expect.poll(() => answers.length).toBe(1)
    const second = patch({ cons: 'loud' })
    await expect.poll(() => answers.length).toBe(2)
    const both = [first, second]
    answers[order[0]](new Error('offline'))
    await both[order[0]]
    // The one still on its way stays shown.
    expect(await cache.products.get(product.id)).toMatchObject(order[0] ? { pros: 'light', cons: '' } : { pros: '', cons: 'loud' })
    answers[order[1]](new Error('offline'))
    await both[order[1]]
    expect(await cache.products.get(product.id)).toMatchObject({ pros: '', cons: '' })
  })

  it('keeps a later change that was saved when an earlier one fails', async () => {
    const answers: { ok: () => void; fail: (e: Error) => void }[] = []
    useTransport({ push: () => new Promise<void>((ok, fail) => answers.push({ ok, fail })), pull: noPull })
    const { cache, project, product } = await cacheWithProduct()
    const patch = (fields: Record<string, unknown>) =>
      commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: fields }]).catch(() => 'failed')
    const first = patch({ pros: 'light' })
    await expect.poll(() => answers.length).toBe(1)
    const second = patch({ cons: 'loud' })
    await expect.poll(() => answers.length).toBe(2)
    answers[1].ok()
    await second
    answers[0].fail(new Error('offline'))
    await first
    expect(await cache.products.get(product.id)).toMatchObject({ pros: '', cons: 'loud' })
  })
})

describe('two saves of the same field', () => {
  const setup = async () => {
    const sent: { patch: unknown; ok: () => void; fail: (e: Error) => void }[] = []
    useTransport({
      push: ([c]) => new Promise<void>((ok, fail) => sent.push({ patch: c.op === 'patch' && c.patch, ok, fail })),
      pull: noPull,
    })
    const { cache, project, product } = await cacheWithProduct()
    const price = (n: number) => commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: n } }])
    const shown = async () => (await cache.products.get(product.id))?.price
    return { sent, price, shown }
  }

  it('reach the server in the order they were made, so the last one stays', async () => {
    const { sent, price, shown } = await setup()
    const first = price(90)
    const second = price(70)
    // Both show at once; only the first is on its way.
    await expect.poll(shown).toBe(70)
    await expect.poll(() => sent.length).toBe(1)
    await new Promise((r) => setTimeout(r, 20))
    expect(sent.map((x) => x.patch)).toEqual([{ price: 90 }])
    sent[0].ok()
    await first
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1].patch).toEqual({ price: 70 })
    sent[1].ok()
    await second
    expect(await shown()).toBe(70)
  })

  it('go on after the first one failed', async () => {
    const { sent, price, shown } = await setup()
    const first = price(90).catch(() => 'failed')
    const second = price(70)
    await expect.poll(() => sent.length).toBe(1)
    sent[0].fail(new Error('offline'))
    expect(await first).toBe('failed')
    await expect.poll(() => sent.length).toBe(2)
    sent[1].ok()
    await second
    expect(await shown()).toBe(70)
  })

  it('are not sent for whoever signed in while they waited', async () => {
    const { sent, price } = await setup()
    const first = price(90)
    const second = price(70).catch((e: Error) => e.message)
    await expect.poll(() => sent.length).toBe(1)
    useCache(new AppDB(`test-sync-${Math.random()}`))
    sent[0].ok()
    await first
    expect(await second).toBe('offline')
    expect(sent.length).toBe(1)
  })
})

describe('the order of saves', () => {
  /** Sends nothing on until told; says what was sent, in order. */
  const setup = async () => {
    const sent: { what: string; ok: () => void }[] = []
    useTransport({
      push: ([c]) => new Promise<void>((ok) => sent.push({ what: `${c.op} ${c.kind}`, ok })),
      pull: noPull,
    })
    const { cache, project, product } = await cacheWithProduct()
    const patch = (fields: Record<string, unknown>) =>
      commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { ...fields, updatedAt: 'now' } }])
    return { sent, cache, project, patch }
  }
  const quiet = () => new Promise((r) => setTimeout(r, 30))

  it('matters for one value of a product, not for two different ones', async () => {
    const { sent, patch } = await setup()
    const saves = [patch({ values: { width: 1 } }), patch({ values: { height: 2 } }), patch({ values: { width: 3 } })]
    await expect.poll(() => sent.length).toBe(2)
    await quiet()
    expect(sent.length).toBe(2)
    expect(unsent()).toBe(true)
    sent[0].ok()
    await expect.poll(() => sent.length).toBe(3)
    expect(unsent()).toBe(false)
    for (const s of sent) s.ok()
    await Promise.all(saves)
  })

  it('deletes a comparison only after what was changed in it', async () => {
    const { sent, cache, project, patch } = await setup()
    const saves = [patch({ price: 90 }), patch({ price: 70 }), commit([{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])]
    for (let i = 0; i < 3; i++) {
      await expect.poll(() => sent.length).toBe(i + 1)
      sent[i].ok()
    }
    await Promise.all(saves)
    expect(sent.map((s) => s.what)).toEqual(['patch products', 'patch products', 'delete projects'])
    expect(await cache.products.count()).toBe(0)
  })

  it('sends a product only once its new comparison is saved', async () => {
    const { sent } = await setup()
    const project = makeProject({ name: 'Lamp' })
    const saves = [
      commit([{ op: 'create', kind: 'projects', record: project }]),
      commit([{ op: 'create', kind: 'products', record: makeProduct(project.id, { model: 'Lux' }) }]),
    ]
    await expect.poll(() => sent.length).toBe(1)
    await quiet()
    expect(sent.map((s) => s.what)).toEqual(['create projects'])
    sent[0].ok()
    await expect.poll(() => sent.length).toBe(2)
    sent[1].ok()
    await Promise.all(saves)
  })

  it('asks before the page closes while one waits, and only then', async () => {
    const { sent, patch } = await setup()
    const stop = startSync(1_000_000)
    const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(asks()).toBe(false)
    const saves = [patch({ price: 90 }), patch({ price: 70 })]
    await expect.poll(() => sent.length).toBe(1)
    expect(asks()).toBe(true)
    sent[0].ok()
    await expect.poll(() => sent.length).toBe(2)
    expect(asks()).toBe(false)
    let done = false
    const all = allSettled().then(() => (done = true))
    await quiet()
    expect(done).toBe(false)
    sent[1].ok()
    await Promise.all([...saves, all])
    stop()
  })
})

describe('waiting for saves before signing out', () => {
  it('includes one made while it waits', async () => {
    const answers: (() => void)[] = []
    useTransport({ push: () => new Promise<void>((ok) => answers.push(ok)), pull: noPull })
    const { project } = await cacheWithProduct()
    const name = (text: string) => commit([{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { name: text } }])
    const first = name('Shelf')
    await expect.poll(() => answers.length).toBe(1)
    let done = false
    const waiting = allSettled().then(() => (done = true))
    const second = name('Shelf, white')
    answers[0]()
    await first
    await expect.poll(() => answers.length).toBe(2)
    expect(done).toBe(false)
    answers[1]()
    await Promise.all([second, waiting])
  })

  /** A save the server does not answer until `release`, so it weighs on no other test. */
  const hanging = async () => {
    let release: (() => void) | undefined
    useTransport({ push: () => new Promise<void>((ok) => (release = ok)), pull: noPull })
    const { project } = await cacheWithProduct()
    const saved = commit([{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { name: 'Shelf' } }])
    await expect.poll(() => !!release).toBe(true)
    return async () => {
      release!()
      await saved
    }
  }

  it('ends after a while when a save never does', async () => {
    const release = await hanging()
    expect(await allSettled(20)).toBe(true)
    await release()
  })

  it('says when somebody else may be signed in by then', async () => {
    const release = await hanging()
    const waiting = allSettled(20)
    useCache(new AppDB(`test-sync-${Math.random()}`))
    expect(await waiting).toBe(false)
    await release()
  })
})

describe('quick edits of a product’s offers', () => {
  const offer = (shop: string): Offer => ({ id: shop, shop, url: '', price: 10, note: '' }) as unknown as Offer
  const twoEdits = async () => {
    const answers: (() => void)[] = []
    useTransport({ push: () => new Promise<void>((ok) => answers.push(ok)), pull: noPull })
    const { cache, product } = await cacheWithProduct()
    const edits = ['one', 'two'].map((shop) => changeOffers(product, (offers) => [...offers, offer(shop)]))
    await expect.poll(() => answers.length).toBe(1)
    return { answers, edits, shops: async () => (await cache.products.get(product.id))?.offers?.map((o) => o.shop) }
  }

  it('are all saved before signing out', async () => {
    const { answers, edits, shops } = await twoEdits()
    let done = false
    const waiting = allSettled().then(() => (done = true))
    answers[0]()
    await expect.poll(() => answers.length).toBe(2)
    expect(done).toBe(false)
    answers[1]()
    await Promise.all([...edits, waiting])
    expect(await shops()).toEqual(['one', 'two'])
  })

  it('make the browser ask before closing while one waits', async () => {
    const { answers, edits } = await twoEdits()
    expect(unsent()).toBe(true)
    answers[0]()
    await expect.poll(() => answers.length).toBe(2)
    answers[1]()
    await Promise.all(edits)
    await expect.poll(unsent).toBe(false)
  })
})

describe('a save that fails while a pull brings something newer', () => {
  // Started at once the pull's answer lands among the first steps of the save, later after them.
  it.each([0, 1, 2, 3, 4, 5, 6])('leaves what the server sent last (started %i steps into the pull)', async (steps) => {
    const { cache, project, product } = await cacheWithProduct()
    const newer = { ...product, votes: { ada: 'like', grace: 'like' } } as typeof product
    let seq = 0
    let fail = (_: Error) => {}
    useTransport({
      push: () => new Promise<void>((_, reject) => (fail = reject)),
      pull: async (since) => {
        seq = 5
        return { seq, full: false, projects: [{ id: project.id, role: 'owner' }], records: since < 5 ? [{ kind: 'products', data: newer }] : [], deleted: [] }
      },
    })
    const pulling = pull()
    for (let i = 0; i < steps; i++) await new Promise((r) => setTimeout(r, 0))
    const saved = commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 1 } }]).catch(() => 'failed')
    await pulling
    await expect.poll(async () => (await cache.products.get(product.id))?.price).toBe(1)
    fail(new Error('offline'))
    expect(await saved).toBe('failed')
    await pull()
    expect(await cache.products.get(product.id)).toMatchObject({ price: 499, votes: { ada: 'like', grace: 'like' } })
  })
})

describe('a save that starts while an earlier one fails', () => {
  // Both offline, so nothing may stay: not the later change, and not the earlier one with it.
  it.each([0, 1, 2, 3, 4, 5, 6])('stays shown until it fails too, and then both are gone (started %i steps before)', async (steps) => {
    const answers: ((e: Error) => void)[] = []
    useTransport({ push: () => new Promise<void>((_, reject) => answers.push(reject)), pull: noPull })
    const { cache, project, product } = await cacheWithProduct()
    const patch = (fields: Record<string, unknown>) =>
      commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: fields }]).catch(() => 'failed')
    const first = patch({ pros: 'light' })
    await expect.poll(() => answers.length).toBe(1)
    const second = patch({ cons: 'loud' })
    for (let i = 0; i < steps; i++) await new Promise((r) => setTimeout(r, 0))
    answers[0](new Error('offline'))
    await first
    await expect.poll(() => answers.length).toBe(2)
    expect(await cache.products.get(product.id)).toMatchObject({ pros: '', cons: 'loud' })
    answers[1](new Error('offline'))
    await second
    expect(await cache.products.get(product.id)).toMatchObject({ pros: '', cons: '' })
  })
})

describe('a pull that crosses a change', () => {
  it('keeps a new comparison the server did not know yet when the pull started', async () => {
    const cache = new AppDB(`test-sync-${Math.random()}`)
    useCache(cache)
    let answerPull: ((r: SyncResult) => void) | undefined
    let answerPush: (() => void) | undefined
    useTransport({
      push: () => new Promise<void>((resolve) => (answerPush = resolve)),
      pull: () => new Promise<SyncResult>((resolve) => (answerPull = resolve)),
    })
    // The pull is on its way with the server's state from before …
    const pulling = pull()
    await expect.poll(() => !!answerPull).toBe(true)
    // … when a new comparison is made here and sent.
    const project = makeProject({ name: 'New comparison' })
    const saved = commit([{ op: 'create', kind: 'projects', record: project }])
    await expect.poll(async () => !!(await cache.projects.get(project.id))).toBe(true)
    answerPull!({ seq: 1, full: false, projects: [], records: [], deleted: [] } as unknown as SyncResult)
    await pulling
    expect(await cache.projects.get(project.id)).toBeDefined()
    answerPush!()
    await saved
  })
})

describe('a pull while a change is still on its way', () => {
  it('keeps a change shown a moment ago, before it was sent', async () => {
    const { cache, project, product } = await cacheWithProduct()
    useTransport({
      push: async () => {},
      // The server's product from before the change.
      pull: async () =>
        ({ seq: 1, full: false, projects: [{ id: project.id, role: 'owner' }], records: [{ kind: 'products', data: product }], deleted: [] }) as SyncResult,
    })
    // The whole pull happens between showing the change and sending it.
    const transaction = cache.transaction.bind(cache) as (...args: unknown[]) => Promise<unknown>
    vi.spyOn(cache, 'transaction').mockImplementationOnce((async (...args: unknown[]) => {
      await transaction(...args)
      await pull()
    }) as never)
    await commit([{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 459 } }])
    expect((await cache.products.get(product.id))?.price).toBe(459)
  })

  it('keeps a new comparison whose save has not been answered when the pull starts', async () => {
    const cache = new AppDB(`test-sync-${Math.random()}`)
    useCache(cache)
    let answerPush: (() => void) | undefined
    useTransport({
      push: () => new Promise<void>((resolve) => (answerPush = resolve)),
      // The server answers at once, but without the comparison: its save is not through yet.
      pull: async () => ({ seq: 1, full: false, projects: [], records: [], deleted: [] }) as unknown as SyncResult,
    })
    const project = makeProject({ name: 'New comparison' })
    const saved = commit([{ op: 'create', kind: 'projects', record: project }])
    await expect.poll(() => !!answerPush).toBe(true)
    await pull()
    expect(await cache.projects.get(project.id)).toBeDefined()
    answerPush!()
    await saved
  })
})

describe('what counts as saved', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is only what the server confirms, not any answer that looks like success', async () => {
    const change = { op: 'create' as const, kind: 'projects' as const, record: makeProject() }
    vi.stubGlobal('fetch', async () => new Response('<title>Sign in</title>', { headers: { 'content-type': 'text/html' } }))
    await expect(httpTransport.push([change])).rejects.toMatchObject({ status: 502 })
    vi.stubGlobal('fetch', async () => Response.json({ seq: 7 }))
    await httpTransport.push([change])
  })
})

describe('pictures from a backup', () => {
  it('are decoded without fetch(), which the app’s own CSP refuses for data: URLs', async () => {
    const { dataUrlToBlob } = await import('../src/images')
    const blob = await dataUrlToBlob('data:image/webp;base64,UklGRg==')
    expect(blob.type).toBe('image/webp')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x52, 0x49, 0x46, 0x46])
  })
})

it('goes on asking for the changes of others after something was saved here', async () => {
  const { product } = await cacheWithProduct()
  let pulls = 0
  useTransport({
    push: async () => {},
    pull: async () => {
      pulls++
      throw new Error('offline')
    },
  })
  const stop = startSync(20)
  await commit([{ op: 'patch', kind: 'products', id: product.id, projectId: product.projectId, patch: { price: 1 } }])
  // The one pull that follows a save comes after 300 ms; the regular ones do not end with it.
  await new Promise((r) => setTimeout(r, 400))
  const then = pulls
  await expect.poll(() => pulls).toBeGreaterThan(then + 3)
  stop()
})
