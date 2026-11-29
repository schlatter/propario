import { describe, expect, it } from 'vitest'
import { makeProduct, makeProperty } from '../src/db/factories'
import { asReference } from '../src/domain/owned'
import { checkFields } from '../src/shared/records'

describe('what you have, as a reference in another comparison', () => {
  const width = makeProperty('old', { name: 'Width', type: 'number', unit: 'cm' })
  const colour = makeProperty('old', { name: 'Colour', type: 'text', unit: '' })
  const weight = makeProperty('old', { name: 'Weight', type: 'number', unit: 'kg' })
  const old = makeProduct('old', {
    brand: 'Nordhaus',
    model: 'Arvika',
    url: 'https://shop.example/arvika',
    price: 549,
    pros: 'solid',
    values: { [width.id]: 120, [colour.id]: 'oak', [weight.id]: 40 },
    ratings: [{ person: 'Ada', stars: 4, note: '' }],
    votes: { '00000000-0000-4000-8000-000000000001': 'like' },
    candidate: 'favorite',
    comments: 'from the old comparison',
    purchase: { ...makeProduct('old').purchase, status: 'purchased', date: '2021-05-02', price: 499, retailer: 'Möbelhaus', retiredOn: '2026-11-28' },
  })

  it('keeps what describes it and what it cost, and names where it came from', () => {
    const ref = asReference(old, [width, colour, weight], [])
    expect(ref).toMatchObject({ brand: 'Nordhaus', model: 'Arvika', url: 'https://shop.example/arvika', pros: 'solid', ownedFrom: old.id })
    expect(ref).toMatchObject({ price: 499, priceDate: '2021-05-02', retailer: 'Möbelhaus' })
  })

  it('leaves behind votes, ratings, comments and the purchase, so it is not bought twice', () => {
    const ref = asReference(old, [], [])
    for (const k of ['purchase', 'votes', 'ratings', 'favorites', 'candidate', 'checks', 'comments', 'offers', 'id', 'projectId'] as const)
      expect(ref).not.toHaveProperty(k)
  })

  it('takes values into fields of the same name, type and unit – any case – and no others', () => {
    const here = [makeProperty('new', { name: 'width ', type: 'number', unit: 'CM' }), makeProperty('new', { name: 'Weight', type: 'number', unit: 'lb' })]
    const ref = asReference(old, [width, colour, weight], here)
    expect(ref.values).toEqual({ [here[0].id]: 120 })
  })

  it('is checked by the server: a product id or nothing', () => {
    expect(checkFields('products', { ownedFrom: '' })).toBeNull()
    expect(checkFields('products', { ownedFrom: old.id })).toBeNull()
    expect(checkFields('products', { ownedFrom: '../x' })).toMatch(/ownedFrom/)
  })
})
