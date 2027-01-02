// @vitest-environment node
/** Text in a number field is judged in the unit of the field, or not at all. */
import { expect, it } from 'vitest'
import { makeProduct, makeProperty, makeRequirement } from '../src/db/factories'
import type { ConditionOp, PropertyValue } from '../src/db/types'
import { calculate } from '../src/domain/formula'
import { compileQuery } from '../src/domain/query'
import { queryFields } from '../src/domain/query-fields'
import { evaluate } from '../src/domain/requirements'
import { baseUnit } from '../src/import/normalize'

const height = makeProperty('p', { name: 'Height', type: 'number', unit: 'cm' })
const note = makeProperty('p', { name: 'Note', type: 'text' })
const props = new Map([height, note].map((p) => [p.id, p]))
const product = (value: PropertyValue, field = height) => makeProduct('p', { price: 10, values: { [field.id]: value } })
const check = (value: PropertyValue, op: ConditionOp, limit: number | string, field = height) =>
  evaluate(
    makeRequirement('p', { priority: 'must', condition: { target: { kind: 'property', propertyId: field.id }, op, value: limit } }),
    product(value, field),
    props,
  )

it('a must-have does not take kilograms or metres for centimetres', () => {
  for (const foreign of ['3 kg', '24 inch', '24 in']) for (const op of ['lte', 'gte', 'eq', 'neq'] as const) expect(check(foreign, op, 180)).toBe('unknown')
  // Two thousand or two: nothing says which.
  for (const op of ['lte', 'eq', 'neq'] as const) expect(check('1.950 mm', op, 60)).toBe('unknown')
  expect(check('1,95 m', 'lte', 180)).toBe('fail')
  expect(check('1,75 m', 'lte', 180)).toBe('pass')
  expect(check('175 cm', 'lte', 180)).toBe('pass')
  expect(check('175', 'lte', 180)).toBe('pass')
  expect(check('3 kg', 'contains', 'kg')).toBe('pass')
  // A text field says what it says.
  expect(check('60 cm', 'lte', 180, note)).toBe('pass')
})

it('a unit full of spaces takes no time', () => {
  const start = performance.now()
  for (let i = 0; i < 100; i++) expect(baseUnit(`a${' '.repeat(49_998)}b`)).toBe('a')
  expect(performance.now() - start).toBeLessThan(2000)
})

it('neither do a calculated field and a filter', () => {
  const sum = (value: PropertyValue) => calculate({ a: 'price', op: '+', b: height.id, factor: 1 }, product(value), [height])
  expect(sum('3 kg')).toBeNull()
  expect(sum('1,95 m')).toBe(205)
  const found = (value: PropertyValue) => {
    const query = compileQuery(
      'Height <= 180',
      queryFields([height], () => undefined),
    )
    if (!('test' in query)) throw new Error('no query')
    return query.test(product(value))
  }
  expect(found('3 kg')).toBe(false)
  expect(found('1,95 m')).toBe(false)
  expect(found('1,75 m')).toBe(true)
})
