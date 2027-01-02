// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api'
import { db } from '../src/db/db'
import { exportAll, exportProject, parseBackup, restoreMerge, restoreReplace, RestoreError, whatIsReplaced } from '../src/db/backup'
import {
  addProduct,
  addProperty,
  addRequirement,
  createProject,
  deleteProject,
  deleteProperty,
  deleteRequirement,
  duplicateProject,
  loadBundle,
  remapBundle,
  setDecision,
  changeOffers,
  setProductValue,
  startLike,
  stepCheck,
  updateProduct,
  updateProject,
} from '../src/db/repo'
import { BUDGET_MIN_RULE, BUDGET_RULE, summarize, withBudget } from '../src/domain/requirements'
import { inlineImages, rehostImages, unreadPictures } from '../src/images'
import { newGuestId, newId } from '../src/shared/ids'
import { rolesOf, useTransport, type SyncResult } from '../src/sync'
import type { BackupFile } from '../src/db/types'
import { applyChanges, setMember, sync } from '../server/store.ts'
import { testServer } from './helpers/server'

async function seed() {
  const project = await createProject({ name: 'Küchenschrank', category: 'Möbel' })
  const depth = await addProperty(project.id, { name: 'Tiefe', type: 'number', unit: 'cm' })
  const req = await addRequirement(project.id, {
    label: 'Max. Tiefe',
    priority: 'must',
    condition: { target: { kind: 'property', propertyId: depth.id }, op: 'lte', value: 40 },
  })
  const product = await addProduct(project.id, {
    brand: 'Nordhaus',
    model: 'Arvika',
    price: 499.99,
    values: { [depth.id]: 40 },
    checks: { [req.id]: 'pass' },
    ratings: [{ person: 'Ada', stars: 4, note: 'schön' }],
  })
  await setDecision((await db.projects.get(project.id))!, product.id)
  return { project, depth, req, product }
}

let server: ReturnType<typeof testServer>
let ada: ReturnType<ReturnType<typeof testServer>['person']>

beforeEach(async () => {
  server = testServer()
  ada = server.person('Ada', true)
  await ada.use()
})

/** As the page does it: what is there now is replaced. */
const replace = async (file: BackupFile) => restoreReplace(file, await own())
const own = async () => Object.entries(await rolesOf()).flatMap(([id, role]) => (role === 'owner' ? [id] : []))

const withoutIds = (b: Awaited<ReturnType<typeof exportAll>>) => ({
  projects: b.projects.map(({ name, category, status }) => ({ name, category, status })),
  products: b.products.map(({ brand, model, price, ratings }) => ({ brand, model, price, ratings })),
  properties: b.properties.map(({ name, type, unit }) => ({ name, type, unit })),
  requirements: b.requirements.map(({ label, priority, condition }) => ({ label, priority, op: condition?.op, value: condition?.value })),
})

describe('backup', () => {
  it('exports and restores everything (replace)', async () => {
    await seed()
    const before = await exportAll()
    const parsed = parseBackup(JSON.stringify(before))
    expect(parsed.ok).toBe(true)
    await deleteProject(before.projects[0].id)
    expect(await db.projects.count()).toBe(0)

    await replace((parsed as { ok: true; file: typeof before }).file)
    const after = await exportAll()
    expect(withoutIds(after)).toEqual(withoutIds(before))
    const b = (await loadBundle(after.projects[0].id))!
    expect(b.project.decisionProductId).toBe(b.products[0].id)
    expect(b.products[0].values).toEqual({ [b.properties[0].id]: 40 })
  })

  it('merges a single project as a copy with rewired references', async () => {
    const { project } = await seed()
    const file = (await exportProject(project.id))!
    const parsed = parseBackup(JSON.stringify(file))
    if (!parsed.ok) throw new Error('parse failed')
    await restoreMerge(parsed.file)

    const all = await db.projects.toArray()
    expect(all.map((p) => p.name).sort()).toEqual(['Küchenschrank', 'Küchenschrank (2)'])
    const copy = all.find((p) => p.name === 'Küchenschrank (2)')!
    const b = (await loadBundle(copy.id))!
    expect(b.project.decisionProductId).toBe(b.products[0].id)
    expect(b.requirements[0].condition).toMatchObject({ target: { kind: 'property', propertyId: b.properties[0].id } })
    expect(b.products[0].values).toEqual({ [b.properties[0].id]: 40 })
    expect(b.products[0].checks).toEqual({ [b.requirements[0].id]: 'pass' })
  })

  it('brings back only the chosen comparison, and leaves the others alone', async () => {
    const { project } = await seed()
    await createProject({ name: 'Sofa' })
    const file = await exportAll()
    await deleteProject(project.id)
    expect((await restoreMerge(file, new Set([project.id]))).added).toMatchObject([{ name: 'Küchenschrank', products: 1, requirements: 1 }])
    await ada.refresh()
    expect((await db.projects.toArray()).map((p) => p.name).sort()).toEqual(['Küchenschrank', 'Sofa'])
  })

  it('exports a selection: only those products, no decision or reference pointing elsewhere, and it imports', async () => {
    const { project, product } = await seed()
    const other = await addProduct(project.id, { brand: 'Fjell', model: 'Kanto', price: 549 })
    const third = await addProduct(project.id, { brand: 'Studio Verde', model: 'Linea', price: 779 })
    await db.projects.update(project.id, { priceReference: other.id })

    const file = (await exportProject(project.id, undefined, new Set([other.id, third.id])))!
    expect(file.products.map((p) => p.model)).toEqual(['Kanto', 'Linea'])
    expect(file.projects[0].decisionProductId).toBeNull()
    expect(file.projects[0].priceReference).toBe(other.id)
    expect(file.properties).toHaveLength(1)
    expect(file.requirements).toHaveLength(1)

    const kept = (await exportProject(project.id, undefined, new Set([product.id])))!
    expect(kept.projects[0].decisionProductId).toBe(product.id)
    expect(kept.projects[0].priceReference).toBe('')

    const parsed = parseBackup(JSON.stringify(file))
    if (!parsed.ok) throw new Error('parse failed')
    const { added } = await restoreMerge(parsed.file)
    const copy = (await db.projects.toArray()).find((p) => p.name === 'Küchenschrank (2)')!
    // What the import page lists after taking a Propario file.
    expect(added).toEqual([{ id: copy.id, name: 'Küchenschrank (2)', products: 2, requirements: 1 }])
    const b = (await loadBundle(copy.id))!
    expect(b.products.map((p) => p.model)).toEqual(['Kanto', 'Linea'])
    expect(b.project.priceReference).toBe(b.products.find((p) => p.model === 'Kanto')!.id)
    expect(b.project.decisionProductId).toBeNull()
  })

  it('duplicates a project without sharing ids', async () => {
    const { project, product } = await seed()
    const [who, gone] = [newId(), newId()]
    await db.projects.update(project.id, {
      priceReference: product.id,
      rankings: {
        [who]: {
          seeds: [product.id, gone],
          results: [[product.id, gone]],
          past: [{ until: '2026-12-05', seeds: [product.id], results: [], out: [product.id] }],
        },
      },
    })
    const id = (await duplicateProject(project.id, 'Kopie'))!
    const [a, b] = await Promise.all([loadBundle(project.id), loadBundle(id)])
    expect(b!.products[0].id).not.toBe(a!.products[0].id)
    expect(b!.products).toHaveLength(1)
    // The price reference and the duel rankings point at the copy's own product.
    expect(b!.project.priceReference).toBe(b!.products[0].id)
    const copy = b!.products[0].id
    expect(b!.project.rankings).toEqual({
      [who]: { seeds: [copy, gone], results: [[copy, gone]], past: [{ until: '2026-12-05', seeds: [copy], results: [], out: [copy] }] },
    })
  })

  it('keeps what was said by hand about the budget, in a copy and after restoring', async () => {
    const project = await createProject({ name: 'Cabinets' })
    await updateProject(project.id, { budget: 100, budgetMin: 50, budgetMinPriority: 'must' })
    await addProduct(project.id, { model: 'Above', price: 105, checks: { [BUDGET_RULE]: 'pass' } })
    await addProduct(project.id, { model: 'Below', price: 45, checks: { [BUDGET_MIN_RULE]: 'pass', unknown: 'pass' } })
    await addProduct(project.id, { model: 'Never said', price: 105 })
    const blocked = async (id: string) => {
      const b = (await loadBundle(id))!
      const rules = withBudget(b.project, b.requirements, { max: 'Budget', min: 'Budget from' })
      return b.products.map((p) => [p.model, summarize(rules, p, new Map()).blocked])
    }
    const expected = [
      ['Above', false],
      ['Below', false],
      ['Never said', true],
    ]
    expect(await blocked(project.id)).toEqual(expected)
    const copy = (await duplicateProject(project.id, 'Copy'))!
    expect(await blocked(copy)).toEqual(expected)
    // A result of a requirement that is not there is still left out.
    expect((await loadBundle(copy))!.products[1].checks).toEqual({ [BUDGET_MIN_RULE]: 'pass' })
    const file = parseBackup(JSON.stringify(await exportProject(project.id)))
    if (!file.ok) throw new Error(file.error)
    expect(await blocked((await restoreMerge(file.file)).added[0].id)).toEqual(expected)
  })

  it('leaves the result of a file’s own requirement with it, whatever its id', async () => {
    const { project, req, product } = await seed()
    const b = (await loadBundle(project.id))!
    const copy = remapBundle({ ...b, requirements: [{ ...req, id: BUDGET_RULE }], products: [{ ...product, checks: { [BUDGET_RULE]: 'pass' } }] })
    expect(copy.products[0].checks).toEqual({ [copy.requirements[0].id]: 'pass' })
  })

  it('takes no guest along, into a copy or a file', async () => {
    const { project, product } = await seed()
    const [ada, guest] = [newId(), newGuestId()]
    const other = await addProduct(project.id, { model: 'Other' })
    const duel = { seeds: [product.id, other.id], results: [[product.id, other.id]] as [string, string][] }
    await db.projects.update(project.id, { rankings: { [ada]: duel, [guest]: duel } })
    await db.products.update(product.id, { votes: { [ada]: 'like', [guest]: 'dislike' } })
    const copy = (await loadBundle((await duplicateProject(project.id, 'Copy'))!))!
    expect(copy.products[0].votes).toEqual({ [ada]: 'like' })
    expect(Object.keys(copy.project.rankings!)).toEqual([ada])
    for (const file of [await exportAll(), await exportProject(project.id)]) {
      expect(JSON.stringify(file)).toContain(ada)
      expect(JSON.stringify(file)).not.toContain(guest)
    }
  })

  it('starts a new comparison like an old one: its fields, requirements and budget, none of its products or decisions', async () => {
    const { project, product } = await seed()
    await db.projects.update(project.id, {
      budget: 600,
      notes: 'Unser alter Schrank',
      status: 'purchased',
      tableView: { ...project.tableView, hideBought: true },
      priceReference: product.id,
      rankings: { [newId()]: { seeds: [product.id], results: [] } },
    })
    const id = (await startLike(project.id, 'Badschrank'))!
    const b = (await loadBundle(id))!
    expect(b.project).toMatchObject({
      name: 'Badschrank',
      category: 'Möbel',
      budget: 600,
      status: 'research',
      description: '',
      notes: '',
      decisionProductId: null,
      priceReference: '',
    })
    // The first purchase there does not vanish from the table by itself.
    expect(b.project.tableView.hideBought).toBe(false)
    expect(b.project.rankings).toEqual({})
    expect(b.products).toEqual([])
    expect(b.properties.map((p) => p.name)).toEqual(['Tiefe'])
    // The check points at the new comparison's own field.
    expect(b.requirements[0]).toMatchObject({ label: 'Max. Tiefe', condition: { target: { kind: 'property', propertyId: b.properties[0].id } } })
    // The old one stays as it was.
    expect((await loadBundle(project.id))!.products).toHaveLength(1)
  })

  it('keeps offers, outside ratings and purchase dates through the server and a backup', async () => {
    const { project, product } = await seed()
    const stored = (await db.products.get(product.id))!
    await changeOffers(stored, () => [
      { id: newId(), shop: 'Shop A', price: 489, shipping: 19, date: '2026-11-10', url: 'https://a.example/p' },
      { id: newId(), shop: 'Shop B', price: 499, shipping: 0, date: '2026-11-12', url: '' },
    ])
    let p = (await db.products.get(product.id))!
    // The cheapest total becomes the product's price, its date and shop.
    expect(p).toMatchObject({ price: 499, priceDate: '2026-11-12', retailer: 'Shop B' })
    await updateProduct(p, {
      reviews: [{ id: newId(), source: 'Amazon', about: 'product', value: 4.4, scale: 'stars5', count: 812, date: '2026-11-12', url: '' }],
      purchase: { ...p.purchase, status: 'purchased', date: '2026-11-13', returnUntil: '2026-11-27', warrantyUntil: '2028-11-13' },
    })

    const file = parseBackup(JSON.stringify(await exportProject(project.id)))
    if (!file.ok) throw new Error('parse failed')
    await deleteProject(project.id)
    await replace(file.file)
    p = (await db.products.toArray())[0]
    expect(p.offers.map((o) => o.shop)).toEqual(['Shop A', 'Shop B'])
    expect(p.reviews[0]).toMatchObject({ source: 'Amazon', value: 4.4, count: 812 })
    expect(p.purchase).toMatchObject({ returnUntil: '2026-11-27', warrantyUntil: '2028-11-13' })
  })

  it('keeps marked views per side through the server, and drops them with pictures that cannot come along', async () => {
    const { project, product } = await seed()
    const pic = '/api/images/00000000-0000-4000-8000-0000000000aa'
    const crop = { x: 0.1, y: 0.05, w: 0.8, h: 0.9 }
    await updateProduct((await db.products.get(product.id))!, { image: pic, views: { front: { src: pic, crop } } })
    // Moving the mark to another side: one side removed, one set – merged per side.
    await updateProduct((await db.products.get(product.id))!, { views: { front: null, side: { src: pic, crop: null } } } as never)
    expect((await db.products.get(product.id))!.views).toEqual({ side: { src: pic, crop: null } })

    // The picture of this made-up path cannot be copied: the product comes back, the mark does not.
    const file = parseBackup(JSON.stringify(await exportProject(project.id)))
    if (!file.ok) throw new Error('parse failed')
    await deleteProject(project.id)
    await replace(file.file)
    const p = (await db.products.toArray())[0]
    expect(p.model).toBe('Arvika')
    expect(p.views).toEqual({})
  })

  it('quick edits of several offers do not undo each other', async () => {
    const { product } = await seed()
    const stale = (await db.products.get(product.id))!
    const a = newId()
    const b = newId()
    // Three edits fired at once from the same (stale) render, as when tabbing through fields.
    await Promise.all([
      changeOffers(stale, (l) => [...l, { id: a, shop: 'A', price: null, shipping: null, date: '', url: '' }]),
      changeOffers(stale, (l) => [...l, { id: b, shop: 'B', price: null, shipping: null, date: '', url: '' }]),
      changeOffers(stale, (l) => l.map((o) => (o.id === a ? { ...o, price: 10 } : o))),
    ])
    const p = (await db.products.get(product.id))!
    expect(p.offers.map((o) => [o.shop, o.price])).toEqual([
      ['A', 10],
      ['B', null],
    ])
    expect(p.price).toBe(10)
  })

  it('restores backups from before offers and ratings existed', async () => {
    const { project } = await seed()
    const file = (await exportProject(project.id))!
    for (const p of file.products as unknown as Record<string, unknown>[]) {
      delete p.offers
      delete p.reviews
      delete p.gtin
    }
    const parsed = parseBackup(JSON.stringify(file))
    if (!parsed.ok) throw new Error('parse failed')
    await deleteProject(project.id)
    await replace(parsed.file)
    const p = (await db.products.toArray())[0]
    expect(p).toMatchObject({ offers: [], reviews: [], model: 'Arvika' })
  })

  it('rejects foreign or newer files', () => {
    expect(parseBackup('{"foo":1}')).toEqual({ ok: false, error: 'invalid' })
    expect(parseBackup('not json')).toEqual({ ok: false, error: 'invalid' })
    expect(parseBackup(JSON.stringify({ app: 'propario', schemaVersion: 99, projects: [], products: [] }))).toEqual({ ok: false, error: 'newer' })
  })

  it('refuses a file whose comparisons cannot be listed to choose from', () => {
    const file = (...projects: object[]) => parseBackup(JSON.stringify({ app: 'propario', schemaVersion: 1, projects, products: [] }))
    expect(file({ id: 'a' }, { id: 'b', name: 'Sofa' })).toMatchObject({ ok: true })
    expect(file({ id: 'a', name: { x: 1 } })).toEqual({ ok: false, error: 'invalid' })
    expect(file({ id: 'a' }, { id: 'a' })).toEqual({ ok: false, error: 'invalid' })
  })

  it('accepts backups made before the rename to Propario', () => {
    expect(parseBackup(JSON.stringify({ app: 'produktvergleich', schemaVersion: 1, projects: [], products: [] }))).toMatchObject({ ok: true })
  })
})

describe('working together', () => {
  it('a shared comparison reaches the other person, and edits of different fields merge', async () => {
    const grace = server.person('Grace')
    const { project, product, depth } = await seed()
    setMember(server.db, ada.id, project.id, grace.id, 'editor')

    await grace.refresh()
    expect((await grace.cache.products.get(product.id))?.model).toBe('Arvika')

    // Both edit the same product at the same time, from caches that do not know the other's change.
    await ada.use()
    await updateProduct(product, { price: 450 })
    await grace.use()
    await setProductValue(product, depth.id, 38)
    await updateProduct(product, { model: 'Arvika II' })

    await ada.refresh()
    expect(await ada.cache.products.get(product.id)).toMatchObject({ price: 450, model: 'Arvika II', values: { [depth.id]: 38 } })
  })

  it('a result set by hand goes back to automatic, also after a reload, and leaves the others alone', async () => {
    const { project, product, req } = await seed()
    const other = await addRequirement(project.id, { label: 'Schön' })
    const now = async () => (await db.products.get(product.id))!
    await stepCheck(await now(), other.id)
    expect((await now()).checks).toEqual({ [req.id]: 'pass', [other.id]: 'pass' })
    await stepCheck(await now(), req.id)
    expect((await now()).checks).toEqual({ [req.id]: 'fail', [other.id]: 'pass' })
    await stepCheck(await now(), req.id)
    expect((await now()).checks).toEqual({ [other.id]: 'pass' })

    // Another browser reads what the server kept.
    await db.products.clear()
    await ada.refresh()
    expect((await now()).checks).toEqual({ [other.id]: 'pass' })
  })

  it('a viewer cannot change anything and the cache stays as the server has it', async () => {
    const grace = server.person('Grace')
    const { project, product } = await seed()
    setMember(server.db, ada.id, project.id, grace.id, 'viewer')
    await grace.refresh()
    await expect(updateProduct(product, { price: 1 })).rejects.toThrow('read only')
    expect((await grace.cache.products.get(product.id))?.price).toBe(499.99)
  })

  it('removing access removes the comparison from the other browser', async () => {
    const grace = server.person('Grace')
    const { project } = await seed()
    setMember(server.db, ada.id, project.id, grace.id, 'viewer')
    await grace.refresh()
    expect(await grace.cache.projects.count()).toBe(1)
    setMember(server.db, ada.id, project.id, grace.id, null)
    await grace.refresh()
    expect(await grace.cache.projects.count()).toBe(0)
    expect(await grace.cache.products.count()).toBe(0)
  })

  it('deletions reach other browsers', async () => {
    const grace = server.person('Grace')
    const { project, product } = await seed()
    setMember(server.db, ada.id, project.id, grace.id, 'editor')
    await grace.refresh()
    await ada.use()
    const { deleteProduct } = await import('../src/db/repo')
    await deleteProduct(product)
    await grace.refresh()
    expect(await grace.cache.products.get(product.id)).toBeUndefined()
    expect((await grace.cache.projects.get(project.id))?.decisionProductId).toBeNull()
  })
})

/** Pictures of this server: `gone` answer 404, `broken` 500, `page` a sign-in page; `full` and `cutShort` are uploads. */
function pictureServer(
  state: {
    gone?: string[]
    broken?: string[]
    page?: string[]
    empty?: string[]
    proxy?: string[]
    full?: boolean
    busy?: number
    cutShort?: boolean
    answer?: object
  } = {},
) {
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string }) => {
    if (init?.method === 'POST')
      return state.full || (state.busy ?? 0) > 0
        ? Response.json({ error: 'x' }, { status: state.full ? 507 : (state.busy!--, 429) })
        : Response.json(state.answer ?? (state.cutShort ? {} : { path: `/api/images/${newId()}` }))
    if (state.page?.includes(url)) return new Response('<title>Sign in</title>', { headers: { 'content-type': 'text/html' } })
    if (state.empty?.includes(url)) return new Response(new Uint8Array(), { headers: { 'content-type': 'image/jpeg' } })
    if (state.proxy?.includes(url)) return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    if (state.gone?.includes(url)) return Response.json({ error: 'not-found' }, { status: 404 })
    if (state.broken?.includes(url)) return Response.json({ error: 'internal' }, { status: 500 })
    return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } })
  })
  vi.stubGlobal(
    'FileReader',
    class {
      result = ''
      onload = () => {}
      async readAsDataURL(b: Blob) {
        this.result = `data:${b.type};base64,${Buffer.from(await b.arrayBuffer()).toString('base64')}`
        this.onload()
      }
    },
  )
  return state
}

describe('a restore loses nothing', () => {
  afterEach(() => vi.unstubAllGlobals())
  const names = async () => (await db.projects.toArray()).map((p) => p.name).sort()
  /** What the server holds, not only this browser. */
  const onServer = async () => {
    await ada.refresh()
    return { names: await names(), products: await db.products.count() }
  }
  async function two() {
    for (const name of ['Lampe', 'Sideboard']) {
      const p = await createProject({ name })
      await addProduct(p.id, { brand: 'Nordhaus', model: name })
    }
    return exportAll()
  }
  /** Breaks the connection from the given request on; `back()` mends it. */
  function breaksAt(n: number) {
    let count = 0
    let broken = true
    useTransport({
      async push(changes) {
        if (broken && ++count >= n) throw new ApiError(0, 'offline')
        applyChanges(server.db, ada.id, JSON.parse(JSON.stringify(changes)))
      },
      pull: async (since) => sync(server.db, ada.id, since) as SyncResult,
    })
    return { back: () => void (broken = false) }
  }

  it('keeps the old comparisons when the server refuses one entry of the file', async () => {
    const file = await two()
    const newer = await createProject({ name: 'Newer than the file' })
    file.products[1].comments = 'a'.repeat(60_000)
    await expect(replace(file)).rejects.toMatchObject({ name: 'Error', leftover: false })
    expect(await onServer()).toEqual({ names: ['Lampe', newer.name, 'Sideboard'], products: 2 })
  })

  it('keeps them when the connection breaks, at every step, and says that a part may be left', async () => {
    const file = await two()
    for (let step = 1; step <= 4; step++) {
      const connection = breaksAt(step)
      const failed = await replace(file).catch((e: unknown) => e)
      expect(failed, `step ${step}`).toBeInstanceOf(RestoreError)
      expect((failed as RestoreError).leftover, `step ${step}`).toBe(true)
      connection.back()
      const now = await onServer()
      for (const name of ['Lampe', 'Sideboard']) expect(now.names, `step ${step}`).toContain(name)
      expect(now.products, `step ${step}`).toBeGreaterThanOrEqual(2)
    }
  })

  it('deletes the old ones once all is there, and says when that failed', async () => {
    const file = await two()
    expect(await replace(file)).toMatchObject({ lostPictures: 0, oldKept: false })
    expect(await onServer()).toEqual({ names: ['Lampe', 'Sideboard'], products: 2 })
    breaksAt(5) // two comparisons with their contents, then the first delete
    expect(await replace(file)).toMatchObject({ oldKept: true })
    expect((await onServer()).names).toEqual(['Lampe', 'Lampe', 'Sideboard', 'Sideboard'])
  })

  it('keeps every old one, with what is newer than the file, when the server refuses to delete one', async () => {
    const file = await two()
    const [first, second] = await db.projects.toArray()
    await updateProject(first.id, { notes: 'newer than the file' })
    // Deleted elsewhere meanwhile, unknown to this browser: the server refuses the whole step.
    applyChanges(server.db, ada.id, [{ op: 'delete', kind: 'projects', id: second.id, projectId: second.id }])
    expect(await replace(file)).toMatchObject({ oldKept: true })
    await ada.refresh()
    expect((await db.projects.get(first.id))!.notes).toBe('newer than the file')
  })

  it('keeps the old ones when the file holds a product of no comparison', async () => {
    const file = await two()
    const ids = (await db.projects.toArray()).map((p) => p.id)
    file.products[0] = { ...file.products[0], projectId: newId() }
    expect(await replace(file)).toMatchObject({ oldKept: true })
    expect((await db.projects.bulkGet(ids)).every(Boolean)).toBe(true)
  })

  it('keeps the old ones when the file lacks a field or requirement that something in it belongs to', async () => {
    const { project, depth } = await seed()
    await addProperty(project.id, { name: 'Je cm', type: 'number', formula: { a: 'price', op: '/', b: depth.id, factor: 1 } })
    const ids = [project.id]
    const whole = await exportAll()
    const bare = whole.products.map((p) => ({ ...p, values: {}, checks: {} }))
    const damaged: Partial<BackupFile>[] = [
      { properties: undefined },
      { properties: [] },
      { requirements: undefined },
      { requirements: [] },
      // Only the requirement, or only a calculation, still knows of the field.
      { properties: [], products: bare },
      { properties: whole.properties.filter((p) => p.id !== depth.id), products: bare, requirements: [] },
      // Nothing in the file knows of them, but every backup has both lists.
      { properties: undefined, products: bare, requirements: [] },
      { requirements: undefined, products: bare },
    ]
    for (const part of damaged) {
      const parsed = parseBackup(JSON.stringify({ ...whole, ...part }))
      if (!parsed.ok) throw new Error('parse failed')
      expect(await restoreReplace(parsed.file, ids), JSON.stringify(part)).toMatchObject({ oldKept: true })
      expect((await loadBundle(project.id))!.products[0].checks).toEqual(whole.products[0].checks)
    }
    for (const list of [{ 0: whole.properties[0] }, null, 'x']) {
      expect(parseBackup(JSON.stringify({ ...whole, properties: list }))).toEqual({ ok: false, error: 'invalid' })
      expect(parseBackup(JSON.stringify({ ...whole, requirements: list }))).toEqual({ ok: false, error: 'invalid' })
    }
    // Neither requirements nor results, and one set by hand for the budget, which is no requirement: nothing is missing.
    const plain = { ...whole, requirements: [], products: whole.products.map((p) => ({ ...p, checks: { [BUDGET_RULE]: 'pass' as const } })) }
    expect(await restoreReplace(plain, ids)).toMatchObject({ oldKept: false })
    expect(await db.projects.get(project.id)).toBeUndefined()
  })

  it('leaves out of a backup what was filled in while somebody else deleted its field, so it still replaces', async () => {
    const { project, depth, req, product } = await seed()
    await deleteProperty(depth)
    await deleteRequirement(req)
    const rule = await addRequirement(project.id, { label: 'Leise' })
    const sum = await addProperty(project.id, { name: 'Je cm', type: 'number' })
    // From a device that has not heard of it.
    const target = { kind: 'property' as const, propertyId: depth.id }
    applyChanges(server.db, ada.id, [
      { op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { values: { [depth.id]: 40 }, checks: { [req.id]: 'pass' } } },
      { op: 'patch', kind: 'requirements', id: rule.id, projectId: project.id, patch: { condition: { target, op: 'lte', value: 40 } } },
      { op: 'patch', kind: 'properties', id: sum.id, projectId: project.id, patch: { formula: { a: 'price', op: '/', b: depth.id, factor: 1 } } },
    ])
    await ada.refresh()
    expect((await db.products.get(product.id))!.values).toEqual({ [depth.id]: 40 })
    const file = await exportAll()
    expect(file.products[0]).toMatchObject({ values: {}, checks: {} })
    expect(file.requirements[0]).toMatchObject({ label: 'Leise', condition: null })
    expect(file.properties[0]).toMatchObject({ name: 'Je cm', formula: null })
    expect(await replace(file)).toMatchObject({ oldKept: false })
  })

  it('counts a picture as lost when the answer was cut short or there are too many', async () => {
    const { product } = await seed()
    const path = () => `/api/images/${newId()}`
    const state = pictureServer()
    const { products, lost } = await rehostImages([{ ...product, image: path(), images: Array.from({ length: 9 }, path) }], product.projectId)
    expect([products[0].images!.length, lost]).toEqual([8, 1])
    state.busy = 3
    expect((await rehostImages([{ ...product, image: path(), images: [path()] }], product.projectId, 1)).lost).toBe(0)
    expect(state.busy).toBe(0)
    // Only a restore waits: during a move somebody may still change the original.
    state.busy = 1
    expect((await rehostImages([{ ...product, image: path(), images: [] }], product.projectId)).lost).toBe(1)
    state.cutShort = true
    expect((await rehostImages([{ ...product, image: path(), images: [] }], product.projectId)).lost).toBe(1)
    state.answer = { path: [path()] }
    expect((await rehostImages([{ ...product, image: '', images: [path()] }], product.projectId)).lost).toBe(1)
  })

  it('keeps the old ones when a picture of the file could not be stored', async () => {
    const state = pictureServer()
    const { product } = await seed()
    const image = `/api/images/${newId()}`
    await updateProduct(product, { image })
    const file = { ...(await exportAll()), products: await db.products.toArray() }
    state.full = true
    expect(await replace(file)).toMatchObject({ lostPictures: 1, oldKept: true })
    expect((await onServer()).products).toBe(2)
    expect((await db.products.get(product.id))!.image).toBe(image)
  })

  it('takes no copy of what somebody else shares and is still there', async () => {
    const grace = server.person('Grace')
    await grace.use()
    const theirs = await createProject({ name: 'Grace’s sofa' })
    setMember(server.db, grace.id, theirs.id, ada.id, 'editor')
    await ada.use()
    await ada.refresh()
    const file = await two()
    expect(file.projects).toHaveLength(3)
    const first = await replace(file)
    expect(first.oldKept).toBe(false)
    expect(first.added.map((p) => p.name).sort()).toEqual(['Lampe', 'Sideboard'])
    expect((await onServer()).names).toEqual(['Grace’s sofa', 'Lampe', 'Sideboard'])

    // No longer shared: the copy in the file is all that is left of it.
    setMember(server.db, grace.id, theirs.id, ada.id, null)
    await ada.refresh()
    expect(await replace(file)).toMatchObject({ oldKept: false })
    expect((await onServer()).names).toEqual(['Grace’s sofa', 'Lampe', 'Sideboard'])
  })

  it('keeps the day a product was found, replaced or added; a duplicate is new', async () => {
    const file = await two()
    const day = '2026-03-01T10:00:00.000Z'
    for (const p of file.products) p.createdAt = day
    await replace(file)
    await restoreMerge(file)
    expect(new Set((await db.products.toArray()).map((p) => p.createdAt))).toEqual(new Set([day]))
    const id = (await duplicateProject((await db.projects.toArray())[0].id, 'Copy'))!
    expect((await loadBundle(id))!.products[0].createdAt).not.toBe(day)
  })

  it('names what others have access to, guests included, and not what is somebody else’s', async () => {
    await two()
    const [first, second, third] = [...(await db.projects.toArray()), await createProject({ name: 'Mine alone' })]
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      if (url.endsWith('/members')) return Response.json(url.includes(first.id) ? [{ role: 'owner' }, { role: 'viewer' }] : [{ role: 'owner' }])
      return Response.json(url.includes(second.id) ? [{ name: 'Joan' }] : [])
    })
    expect((await whatIsReplaced()).shared.sort()).toEqual([first.name, second.name].sort())
    expect(asked.filter((u) => u.includes(third.id))).toHaveLength(2)
    for (const answer of [() => Response.json({ error: 'x' }, { status: 503 }), () => new Response('<title>Sign in</title>')]) {
      vi.stubGlobal('fetch', async () => answer())
      await expect(whatIsReplaced()).rejects.toThrow()
    }
  })

  it('asks the server what is there right before, and deletes nothing that came later', async () => {
    const file = await two()
    vi.stubGlobal('fetch', async () => Response.json([]))
    // Made on another device: this browser has not heard of it.
    const record = (name: string) => ({ ...file.projects[0], id: newId(), name, decisionProductId: null })
    const create = (name: string) => applyChanges(server.db, ada.id, [{ op: 'create', kind: 'projects', record: record(name) }])
    create('From the phone')
    const { ids } = await whatIsReplaced()
    expect(ids).toHaveLength(3)
    create('While the question is open')
    await ada.refresh()
    expect(await restoreReplace(file, ids)).toMatchObject({ oldKept: false })
    expect((await onServer()).names).toEqual(['Lampe', 'Sideboard', 'While the question is open'])
  })

  it('an empty file replaces nothing', async () => {
    const file = { ...(await two()), projects: [], products: [], properties: [], requirements: [] }
    expect(await replace(file)).toMatchObject({ added: [], oldKept: true })
    expect((await onServer()).names).toEqual(['Lampe', 'Sideboard'])
  })

  it('adds all of a file or none of it', async () => {
    const file = await two()
    file.products[1].comments = 'a'.repeat(60_000)
    await expect(restoreMerge(file)).rejects.toBeInstanceOf(RestoreError)
    expect(await onServer()).toEqual({ names: ['Lampe', 'Sideboard'], products: 2 })
  })

  it('reads the pictures of one product after the other', async () => {
    const { product } = await seed()
    let [open, most] = [0, 0]
    pictureServer()
    const answer = fetch
    vi.stubGlobal('fetch', async (url: string) => {
      most = Math.max(most, ++open)
      await new Promise((resolve) => setTimeout(resolve, 1))
      open--
      return answer(url)
    })
    const many = Array.from({ length: 5 }, () => ({ ...product, image: `/api/images/${newId()}`, images: [`/api/images/${newId()}`] }))
    expect(unreadPictures(await inlineImages(many))).toBe(0)
    expect(most).toBeLessThan(5)
  })

  it('stops asking for pictures once the server does not answer in time', async () => {
    const { product } = await seed()
    let asked = 0
    vi.stubGlobal('fetch', async () => {
      asked++
      throw new DOMException('too slow', 'TimeoutError')
    })
    const many = Array.from({ length: 5 }, () => ({ ...product, image: `/api/images/${newId()}`, images: [`/api/images/${newId()}`] }))
    expect(unreadPictures(await inlineImages(many))).toBe(10)
    expect(asked).toBe(1)
  })

  it('never saves an error answer as a picture, and counts the ones that could not be read', async () => {
    const { product } = await seed()
    const [good, gone, broken, page, empty, proxy] = Array.from({ length: 6 }, () => `/api/images/${newId()}`)
    pictureServer({ gone: [gone], broken: [broken], page: [page], empty: [empty], proxy: [proxy] })
    await updateProduct(product, { image: good, images: [gone, broken, page, empty, proxy] })
    const [saved] = (await exportAll()).products
    expect(saved.image).toMatch(/^data:image\/jpeg;base64,/)
    expect(saved.images).toEqual([broken, page, empty, proxy])
    expect(unreadPictures([saved])).toBe(4)
  })
})
