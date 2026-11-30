// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { setMember } from '../server/store'
import { db } from '../src/db/db'
import { makeProduct, makeProperty } from '../src/db/factories'
import { addProduct, addProperty, createProject, MoveError, moveProducts, setDecision, updateProject } from '../src/db/repo'
import { asMoved } from '../src/domain/move'
import { testServer } from './helpers/server'

const ADA = '00000000-0000-4000-8000-000000000001'

describe('moving a product into another comparison', () => {
  const width = makeProperty('old', { name: 'Width', type: 'number', unit: 'cm' })
  const colour = makeProperty('old', { name: 'Colour', type: 'text', unit: '' })
  const weight = makeProperty('old', { name: 'Weight', type: 'number', unit: 'kg' })
  const fields = [width, colour, weight]
  const old = makeProduct('old', {
    brand: 'Nordhaus',
    model: 'Arvika',
    price: 549,
    comments: 'seen in the shop',
    ratings: [{ person: 'Ada', stars: 4, note: 'solid' }],
    offers: [{ id: 'o1', shop: 'Möbelhaus', price: 549, shipping: 0, date: '2026-11-01', url: 'https://shop.example/arvika' }],
    purchase: { ...makeProduct('old').purchase, status: 'ordered', date: '2026-11-20', price: 529 },
    values: { [width.id]: 120, [colour.id]: 'oak', [weight.id]: 40 },
    checks: { 'some-requirement': 'pass' },
    votes: { [ADA]: 'like' },
    favorites: { [ADA]: true },
    candidate: 'favorite',
    extra: { Note: 'from Excel' },
  })

  it('takes everything written about it, the purchase included', () => {
    const moved = asMoved(old, fields, [])
    expect(moved).toMatchObject({ brand: 'Nordhaus', model: 'Arvika', price: 549, comments: 'seen in the shop', ratings: old.ratings, offers: old.offers })
    expect(moved.purchase).toEqual(old.purchase)
  })

  it('leaves behind the checks and the marks of its people, and its identity', () => {
    const moved = asMoved(old, fields, [])
    for (const k of ['id', 'projectId', 'order', 'createdAt', 'updatedAt', 'votes', 'favorites', 'favorite', 'favoriteRank', 'checks'] as const)
      expect(moved).not.toHaveProperty(k)
    expect(moved.candidate).toBe('checked')
  })

  it('puts values into fields of the same name, type and unit, and keeps the rest under extras', () => {
    const here = [makeProperty('new', { name: 'width', type: 'number', unit: 'CM' }), makeProperty('new', { name: 'Weight', type: 'number', unit: 'lb' })]
    const moved = asMoved(old, fields, here)
    expect(moved.values).toEqual({ [here[0].id]: 120 })
    expect(moved.extra).toEqual({ Note: 'from Excel', Colour: 'oak', 'Weight (kg)': '40' })
  })

  it('never overwrites an extra of the same name', () => {
    const clash = { ...old, extra: { Colour: 'white' } }
    expect(asMoved(clash, fields, []).extra).toMatchObject({ Colour: 'white', 'Colour 2': 'oak' })
    expect(asMoved({ ...old, extra: { Colour: 'oak' } }, fields, []).extra?.Colour).toBe('oak')
  })
})

describe('moving products between comparisons, with the server', () => {
  let server: ReturnType<typeof testServer>
  let ada: ReturnType<ReturnType<typeof testServer>['person']>
  beforeEach(async () => {
    server = testServer()
    ada = server.person('Ada', true)
    await ada.use()
  })

  it('creates them at the end of the target, removes them here and clears what pointed at them', async () => {
    const from = await createProject({ name: 'Sideboard' })
    const to = await createProject({ name: 'Living room' })
    const w = await addProperty(from.id, { name: 'Width', type: 'number', unit: 'cm' })
    const w2 = await addProperty(to.id, { name: 'Width', type: 'number', unit: 'cm' })
    const a = await addProduct(from.id, { model: 'Arvika', values: { [w.id]: 120 } })
    const b = await addProduct(from.id, { model: 'Bo' })
    const stays = await addProduct(from.id, { model: 'Cleo' })
    await addProduct(to.id, { model: 'Already there' })
    await setDecision((await db.projects.get(from.id))!, a.id)
    await updateProject(from.id, { priceReference: b.id })

    await moveProducts([a, b], to.id)
    await ada.refresh()

    expect((await db.products.where('projectId').equals(from.id).toArray()).map((p) => p.id)).toEqual([stays.id])
    const there = await db.products.where('projectId').equals(to.id).sortBy('order')
    expect(there.map((p) => p.model)).toEqual(['Already there', 'Arvika', 'Bo'])
    expect(there[1].values).toEqual({ [w2.id]: 120 })
    expect(there[1].id).not.toBe(a.id)
    expect(await db.projects.get(from.id)).toMatchObject({ decisionProductId: null, priceReference: '' })
  })

  it('into a comparison one may only view: refused, and nothing is lost', async () => {
    const grace = server.person('Grace')
    await grace.use()
    const theirs = await createProject({ name: 'Grace’s' })
    setMember(server.db, grace.id, theirs.id, ada.id, 'viewer')
    await ada.use()
    const mine = await createProject({ name: 'Mine' })
    const a = await addProduct(mine.id, { model: 'Arvika' })
    await ada.refresh()

    await expect(moveProducts([a], theirs.id)).rejects.toThrow()
    await ada.refresh()
    expect((await db.products.where('projectId').equals(mine.id).toArray()).map((p) => p.model)).toEqual(['Arvika'])
    expect(await db.products.where('projectId').equals(theirs.id).count()).toBe(0)
  })

  it('stops before anything changes when a picture cannot be copied', async () => {
    const from = await createProject({ name: 'Sideboard' })
    const to = await createProject({ name: 'Living room' })
    // A picture this test cannot fetch stands for one the server no longer gives.
    const a = makeProduct(from.id, { model: 'Arvika', image: '/api/images/00000000-0000-4000-8000-0000000000aa' })
    await expect(moveProducts([a], to.id)).rejects.toBeInstanceOf(MoveError)
    expect(await db.products.where('projectId').equals(to.id).count()).toBe(0)
  })
})
