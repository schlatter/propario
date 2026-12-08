/** A price rule kept as text is read like any price. */
import { describe, expect, it } from 'vitest'
import { makeProduct, makeRequirement } from '../src/db/factories'
import { evaluate } from '../src/domain/requirements'

describe('a price rule written as text', () => {
  it.each(['1.279', '1,279', '1.279,-'])('lets a 999 € product pass "at most %s"', (value) => {
    const rule = makeRequirement('p', { priority: 'must', condition: { target: { kind: 'price' }, op: 'lte', value } })
    expect(evaluate(rule, makeProduct('p', { price: 999 }), new Map())).toBe('pass')
  })
})
