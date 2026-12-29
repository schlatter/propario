import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppDB, useCache } from '../src/db/db'
import { makeProduct, makeProject } from '../src/db/factories'
import { applyLocal, commit, httpTransport, onSaving, pull, startSync, useTransport, type SyncResult } from '../src/sync'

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
