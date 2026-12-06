import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty } from '../src/db/factories'
import type { Product, Vote } from '../src/db/types'
import { apart, leanOf, leanText, taste, wishFrom } from '../src/domain/taste'
import type { Formatters } from '../src/i18n'
import { en } from '../src/i18n/en'

const ADA = '00000000-0000-4000-8000-00000000000a'
const GRACE = '00000000-0000-4000-8000-00000000000b'
const project = makeProject({ name: 'Sofa' })
const weight = makeProperty(project.id, { name: 'Weight', type: 'number', unit: 'kg' })
const colour = makeProperty(project.id, { name: 'Colour', type: 'select', options: ['oak', 'white'] })
const fold = makeProperty(project.id, { name: 'Foldable', type: 'boolean' })
const props = [weight, colour, fold]

const product = (kg: number, c: string, f: boolean, votes: Record<string, Vote>, extra: Partial<Product> = {}) =>
  makeProduct(project.id, { price: kg * 100, values: { [weight.id]: kg, [colour.id]: c, [fold.id]: f }, votes, ...extra })

describe('taste', () => {
  it('leans a number where most liked and most disliked values part', () => {
    const all = (n: number) => [n, n] as [number, number]
    expect(leanOf([2, 3], [5, 6], weight)).toEqual({ kind: 'number', better: 'lower', liked: 3, disliked: 5, share: { liked: all(2), disliked: all(2) } })
    expect(leanOf([6, 7], [1, 2], weight)).toMatchObject({ better: 'higher', liked: 6, disliked: 2 })
    // One liked outlier does not hide a clear lean: three of four are cheap.
    expect(leanOf([400, 450, 500, 1200], [900, 1000], weight)).toEqual({
      kind: 'number',
      better: 'lower',
      liked: 500,
      disliked: 900,
      share: { liked: [3, 4], disliked: [2, 2] },
    })
    // Half on each side is no lean.
    expect(leanOf([2, 6], [5, 7], weight)).toBeNull()
    expect(leanOf([1, 2, 8, 9], [5, 6], weight)).toBeNull()
    // With three liked, one outlier is too many: three quarters of three is all three.
    expect(leanOf([1, 2, 9], [5, 6], weight)).toBeNull()
    // Too few verdicts say nothing: one disliked product says nothing about its every value.
    expect(leanOf([2], [5], weight)).toBeNull()
    expect(leanOf([2, 3, 4], [9], weight)).toBeNull()
  })

  it('shows liked and disliked limits that never overlap, with how many each rests on', () => {
    const lean = leanOf([1, 2, 3, 7], [6, 10], weight)!
    expect(lean).toMatchObject({ better: 'lower', liked: 3, disliked: 6, share: { liked: [3, 4], disliked: [2, 2] } })
    const fmt = { number: (n: number) => String(n), money: (n: number) => `€${n}` } as Formatters
    expect(leanText(lean, weight, en, fmt)).toEqual({ liked: '≤ 3 kg', disliked: '≥ 6 kg', likedOf: '3 of 4', dislikedOf: '2 of 2' })
  })

  it('leans a choice by what at least two liked products share and the disliked do not', () => {
    expect(leanOf(['oak', 'Oak', 'white'], ['white', 'white'], colour)).toEqual({ kind: 'values', liked: ['oak'], disliked: ['white'] })
    expect(leanOf(['oak', 'white'], ['oak'], colour)).toBeNull()
    // Long texts are descriptions, not values people pick.
    const text = makeProperty(project.id, { name: 'Note', type: 'text' })
    expect(leanOf(['x'.repeat(41), 'x'.repeat(41)], ['y'], text)).toBeNull()
  })

  it('follows every verdict, per person and together, and marks where people part', () => {
    const products = [
      product(2, 'oak', true, { [ADA]: 'like', [GRACE]: 'dislike' }),
      product(3, 'oak', true, { [ADA]: 'like', [GRACE]: 'dislike' }),
      product(8, 'white', false, { [ADA]: 'dislike', [GRACE]: 'like' }),
      product(9, 'white', false, { [ADA]: 'dislike', [GRACE]: 'like' }),
    ]
    const t = taste(products, props, GRACE)
    expect(t.people).toEqual([GRACE, ADA])
    const w = t.rows.find((r) => r.key === weight.id)!
    expect(w.people.get(ADA)).toMatchObject({ better: 'lower' })
    expect(w.people.get(GRACE)).toMatchObject({ better: 'higher' })
    expect(w.differs).toBe(true)
    // Their verdicts cancel out: together they lean nowhere.
    expect(w.together).toBeNull()
    expect(t.rows.find((r) => r.key === colour.id)!.differs).toBe(true)

    // Ada changes her mind on the light ones: now both lean to heavy.
    products[0].votes[ADA] = 'dislike'
    products[1].votes[ADA] = 'dislike'
    products[2].votes[ADA] = 'like'
    products[3].votes[ADA] = 'like'
    const after = taste(products, props).rows.find((r) => r.key === weight.id)!
    expect(after.differs).toBe(false)
    expect(after.together).toMatchObject({ better: 'higher', liked: 8 })
  })

  it('counts a star as a like where no verdict was given, neutral as nothing, and leaves references out', () => {
    const products = [
      product(2, 'oak', true, {}, { favorites: { [ADA]: true } }),
      product(3, 'oak', true, { [ADA]: 'like' }),
      product(9, 'white', false, { [ADA]: 'dislike' }),
      product(8, 'white', false, { [ADA]: 'dislike' }),
      product(1, 'white', false, { [ADA]: 'neutral' }),
      product(20, 'white', false, { [ADA]: 'like' }, { ownedFrom: 'elsewhere' }),
    ]
    const t = taste(products, props, ADA)
    expect(t.people).toEqual([ADA])
    const price = t.rows.find((r) => r.key === 'price')!
    expect(price.together).toMatchObject({ better: 'lower', liked: 300, disliked: 800 })
    expect(t.rows.find((r) => r.key === fold.id)!.together).toEqual({ kind: 'values', liked: [true], disliked: [false] })
  })

  it('suggests a wish with an automatic check', () => {
    const share = { liked: [2, 2], disliked: [2, 2] } as { liked: [number, number]; disliked: [number, number] }
    expect(wishFrom({ kind: 'number', better: 'lower', liked: 3, disliked: 5, share })).toEqual({ op: 'lte', value: 3 })
    expect(wishFrom({ kind: 'number', better: 'higher', liked: 7, disliked: 5, share })).toEqual({ op: 'gte', value: 7 })
    expect(wishFrom({ kind: 'values', liked: [false], disliked: [] }, fold)).toEqual({ op: 'isFalse' })
    expect(wishFrom({ kind: 'values', liked: ['oak'], disliked: ['white'] }, colour)).toEqual({ op: 'eq', value: 'oak' })
    expect(wishFrom({ kind: 'values', liked: [], disliked: ['white'] }, colour)).toEqual({ op: 'neq', value: 'white' })
    expect(wishFrom({ kind: 'values', liked: ['oak', 'ash'], disliked: [] }, colour)).toBeNull()
  })

  it('marks people apart also where they lean the same way but one likes what the other dislikes', () => {
    const a = leanOf([1, 2], [5, 6], weight)
    const b = leanOf([5, 6], [9, 10], weight)
    expect(a).toMatchObject({ better: 'lower' })
    expect(b).toMatchObject({ better: 'lower' })
    expect(apart(a, b)).toBe(true)
    expect(apart(a, leanOf([1, 3], [6, 7], weight))).toBe(false)
  })

  it('shows a rating of 0 as a number, not as nothing', () => {
    const stars = makeProperty(project.id, { name: 'Looks', type: 'rating' })
    const fmt = { number: (n: number) => String(n), money: (n: number) => `€${n}` } as Formatters
    expect(leanText(leanOf([0, 0], [4, 5], stars)!, stars, en, fmt).liked).toBe('≤ 0')
  })
})
