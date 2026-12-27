import { describe, expect, it } from 'vitest'
import { makeProduct, makeProperty, makeRequirement } from '../src/db/factories'
import { calculate, isCalculated, startFormula, withCalculated } from '../src/domain/formula'
import { makeLegoFields } from '../src/domain/lego'
import { planFacts } from '../src/domain/page-import'
import { evaluate, summarize } from '../src/domain/requirements'
import { asMoved } from '../src/domain/move'
import { checkFields } from '../src/shared/records'
import { remapBundle } from '../src/db/repo'
import { makeProject } from '../src/db/factories'
import { bundleToWorkbook } from '../src/export/xlsx'
import { parseRuleText } from '../src/import/excel'
import type { ConditionTarget, Priority } from '../src/db/types'
import { planRule } from '../src/domain/start'
import { planMerge } from '../src/import/merge'
import { textToGrids } from '../src/import/table-text'
import { en } from '../src/i18n/en'
import { de } from '../src/i18n/de'
import { makeFormatters } from '../src/i18n'
import { directionOf } from '../src/domain/ranking'
import * as XLSX from 'xlsx'

const pieces = makeProperty('p', { name: 'Teileanzahl (Stk.)', type: 'number' })
const per = makeProperty('p', { name: 'Preis pro Teil (ct)', type: 'number', formula: { a: 'price', op: '/', b: pieces.id, factor: 100 } })
const set = (price: number | null, n?: number | string, own?: number) =>
  makeProduct('p', {
    brand: 'LEGO',
    model: 'Mill',
    price,
    values: { ...(n === undefined ? {} : { [pieces.id]: n }), ...(own === undefined ? {} : { [per.id]: own }) },
  })
const shown = (p: ReturnType<typeof set>) => withCalculated([p], [pieces, per])[0]

describe('a calculated field', () => {
  it('follows price and pieces', () => {
    expect(shown(set(44.99, 364)).values[per.id]).toBe(12.36)
    expect(shown(set(40, 364)).values[per.id]).toBe(10.99)
  })
  it('stays empty without a part or when it cannot be worked out', () => {
    for (const p of [set(null, 364), set(44.99), set(44.99, 0), set(44.99, 'many')]) expect(shown(p).values[per.id] ?? null).toBeNull()
  })
  it('lets an entered value win, 0 included, and says which it is', () => {
    expect(shown(set(44.99, 364, 0)).values[per.id]).toBe(0)
    expect(isCalculated(per, shown(set(44.99, 364, 9)))).toBe(false)
    expect(isCalculated(per, shown(set(44.99, 364)))).toBe(true)
  })
  it('is not mistaken for an entered value of the same number', () => {
    expect(isCalculated(per, shown(set(44.99, 364, 12.36)))).toBe(false)
  })
  it('does not come back from an export as a field of its own', () => {
    for (const names of [en, de]) {
      const fields = makeLegoFields('p', [], names.lego.field)
      const count = fields.find((p) => p.name === names.lego.field.pieces)!
      const b = {
        project: makeProject(),
        properties: fields,
        products: [makeProduct('p', { brand: 'LEGO', model: 'Mill', price: 44.99, values: { [count.id]: 364 } })],
        requirements: [],
      }
      const wb = bundleToWorkbook(b, names)
      const grid = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 })
      expect(grid.flat()).toContain(12.36)
      const line = (r: string[]) => `| ${Array.from(r, (c) => c ?? '').join(' | ')} |`
      const text = [line(grid[0]), line(grid[0].map(() => '---')), ...grid.slice(1).map(line)].join('\n')
      const plan = planMerge(textToGrids(text), withCalculated(b.products, fields), fields)!
      expect(plan.newFields).toEqual([])
      expect(plan.items.flatMap((i) => i.changes.filter((c) => c.key === 'values'))).toEqual([])
    }
  })
  it('shows small results as they are checked', () => {
    const f = makeFormatters('en')
    expect([f.number(0.00012), f.number(0.0046), f.number(0), f.number(12.36)]).toEqual(['0.00012', '0.0046', '0', '12.36'])
  })
  it('does not change the stored product', () => {
    const p = set(44.99, 364)
    shown(p)
    expect(p.values).not.toHaveProperty(per.id)
  })
  it('adds, subtracts, multiplies and keeps small results', () => {
    const p = { price: 10, values: { x: 4 } }
    expect(calculate({ a: 'price', op: '+', b: 'x', factor: 1 }, p)).toBe(14)
    expect(calculate({ a: 'price', op: '-', b: 'x', factor: 1 }, p)).toBe(6)
    expect(calculate({ a: 'price', op: '*', b: 'x', factor: 1 }, p)).toBe(40)
    expect(calculate({ a: 'x', op: '/', b: 'price', factor: 0.01 }, p)).toBe(0.004)
  })
  it('is no part of another, so there are no circles', () => {
    const other = makeProperty('p', { name: 'Loop', type: 'number', formula: { a: per.id, op: '+', b: 'price', factor: 1 } })
    expect(withCalculated([set(44.99, 364)], [other, per, pieces])[0].values[other.id]).toBeNull()
  })
  it('is checked by requirements', () => {
    const r = makeRequirement('p', { condition: { target: { kind: 'property', propertyId: per.id }, op: 'lte', value: 13 } })
    const props = new Map([pieces, per].map((x) => [x.id, x]))
    expect(evaluate(r, shown(set(44.99, 364)), props)).toBe('pass')
    expect(evaluate(r, shown(set(59.99, 364)), props)).toBe('fail')
    expect(evaluate(r, shown(set(null, 364)), props)).toBe('unknown')
  })
  it('starts with what its name says', () => {
    const weight = makeProperty('p', { name: 'Gewicht', type: 'number', unit: 'kg' })
    const start = (name: string, unit = '') => startFormula(makeProperty('p', { name, unit, type: 'number' }), [weight, pieces])
    expect(start('Preis pro Teil (ct)')).toEqual({ a: 'price', op: '/', b: pieces.id, factor: 100 })
    expect(start('Preis pro Teil', 'ct')?.factor).toBe(100)
    expect(start('Price per kg', '€')).toEqual({ a: 'price', op: '/', b: weight.id, factor: 1 })
    expect(startFormula(per, [])).toBeNull()
  })
  it('comes with the LEGO fields, on the comparison’s own piece count', () => {
    const made = makeLegoFields('p', [pieces], en.lego.field)
    expect(made.find((p) => p.name === 'Price per piece')).toMatchObject({ unit: 'ct', formula: { a: 'price', op: '/', b: pieces.id, factor: 100 } })
    const all = makeLegoFields('p', [], en.lego.field)
    expect(all.find((p) => p.formula)?.formula?.b).toBe(all.find((p) => p.name === 'Pieces')?.id)
  })
  it('is left alone by shop pages, tables and moves', () => {
    const facts = { specs: [{ name: 'Preis pro Teil', value: '99', unit: '', table: true }] }
    expect(planFacts(set(10, 5), facts, [pieces, per]).patch.values).toBeUndefined()
    const plan = planMerge(
      textToGrids('| Hersteller | Modell | Preis pro Teil (ct) |\n|---|---|---|\n| LEGO | Mill | 99 |\n| LEGO | Tower | 99 |'),
      [set(10, 5)],
      [pieces, per],
    )!
    expect(plan.newFields).toEqual([])
    expect(plan.items.flatMap((i) => [...Object.keys(i.incoming.values), ...Object.keys(i.patch.values ?? {})])).toEqual([])
    const typed = makeProperty('q', { name: per.name, type: 'number' })
    const moved = asMoved(makeProduct('q', { values: { [typed.id]: 7 } }), [typed], [per])
    expect(moved.values).toEqual({})
    expect(moved.extra).toEqual({ [per.name]: '7' })
  })
  it('keeps its parts in a copy and is exported with its value', () => {
    const b = { project: makeProject(), properties: [pieces, per], products: [set(44.99, 364)], requirements: [] }
    const copy = remapBundle(b)
    expect(copy.properties[1].formula).toEqual({ a: 'price', op: '/', b: copy.properties[0].id, factor: 100 })
    const wb = bundleToWorkbook(b, en)
    expect(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]])[0][per.name]).toBe(12.36)
  })
  it('is refused by the server unless it is one', () => {
    const f = per.formula!
    expect(checkFields('properties', { formula: f })).toBeNull()
    expect(checkFields('properties', { formula: null })).toBeNull()
    for (const bad of [{ ...f, op: '%' }, { ...f, factor: 0 }, { ...f, b: 'x' }, { ...f, more: 1 }, { a: 'price' }, []])
      expect(checkFields('properties', { formula: bad as never })).not.toBeNull()
  })
})

it('reads crafted names and rules quickly', () => {
  const t = performance.now()
  startFormula(makeProperty('p', { name: '('.repeat(50_000), type: 'number' }), [pieces])
  parseRuleText(`a${' '.repeat(30_000)}b`)
  expect(performance.now() - t).toBeLessThan(500)
})

it('a stored check has a known target and comparison', () => {
  const ok = { target: { kind: 'price' }, op: 'lte', value: 5 }
  const check = (c: unknown) => checkFields('requirements', { condition: c as never })
  for (const c of [ok, { ...ok, target: { kind: 'brand' } }, { ...ok, target: { kind: 'property', propertyId: pieces.id } }, { target: ok.target, op: 'lte' }])
    expect(check(c)).toBeNull()
  for (const c of [
    { ...ok, target: null },
    { ...ok, target: { kind: '__proto__' } },
    { ...ok, op: 'like' },
    { ...ok, value: {} },
  ])
    expect(check(c)).not.toBeNull()
})

describe('a check of the brand', () => {
  const rule = (op: 'eq' | 'neq' | 'contains', value?: string) => makeRequirement('p', { condition: { target: { kind: 'brand' }, op, value } })
  const check = (brand: string, r: ReturnType<typeof rule>) => evaluate(r, makeProduct('p', { brand }), new Map())
  it('compares names whatever their case', () => {
    expect(check('Lego', rule('eq', 'LEGO '))).toBe('pass')
    expect(check('LEGO®', rule('contains', 'lego '))).toBe('pass')
    expect(check('Nordhaus', rule('contains', 'LEGO'))).toBe('fail')
    expect(check('3M', rule('eq', '3'))).toBe('fail')
  })
  it('keeps a brand with digits, a yes/no field with "contains" in its name, and no price that contains', () => {
    const three = planRule('x', parseRuleText('Brand = 3M'), [])
    expect(three).toEqual({ target: { kind: 'brand' }, op: 'eq', value: '3M' })
    expect(check('3M', rule('eq', '3M'))).toBe('pass')
    expect(parseRuleText('Box contains batteries = Yes')).toEqual({ propertyName: 'Box contains batteries', op: 'isTrue', value: '' })
    expect(planRule('x', parseRuleText('Price contains shipping'), [])).toBeNull()
    expect(
      directionOf(pieces, [makeRequirement('p', { condition: { target: { kind: 'property', propertyId: pieces.id }, op: 'lte', value: '' } })]),
    ).toBeUndefined()
  })
  it('says nothing without a brand or a value', () => {
    expect(check(' ', rule('eq', 'LEGO'))).toBe('unknown')
    for (const op of ['eq', 'neq', 'contains'] as const) expect(check('LEGO', rule(op, ''))).toBe('unknown')
  })
  it('comes back from an export', () => {
    const b = { project: makeProject(), properties: [], products: [], requirements: [rule('contains', 'LEGO')] }
    const wb = bundleToWorkbook(b, en)
    const row = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[1]], { header: 1 })[1]
    const back = parseRuleText(row[4])
    expect(back).toEqual({ propertyName: 'Brand', op: 'contains', value: 'LEGO' })
    expect(planRule('Original', back, [])).toEqual({ target: { kind: 'brand' }, op: 'contains', value: 'LEGO' })
    expect(planRule('Original', parseRuleText('Hersteller / Marke enthält LEGO'), [])?.target).toEqual({ kind: 'brand' })
  })
})

describe('a check that something is filled in', () => {
  const field = makeProperty('p', { name: 'Set number', type: 'text' })
  const props = new Map([[field.id, field]])
  const rule = (target: ConditionTarget, priority: Priority = 'must') => makeRequirement('p', { priority, condition: { target, op: 'filled', value: '' } })
  const own = { kind: 'property', propertyId: field.id } as const
  const check = (v: string | number | boolean | null, r = rule(own)) => evaluate(r, makeProduct('p', { values: { [field.id]: v } }), props)
  it('is met by any value, also 0 and no, and not met while empty', () => {
    for (const v of ['76430', 0, false]) expect(check(v)).toBe('pass')
    for (const v of ['', '  ', null]) expect(check(v)).toBe('fail')
    expect(evaluate(rule(own), makeProduct('p', {}), props)).toBe('fail')
  })
  it('works for the price and the brand, the other way round for an exclusion, and by hand', () => {
    const p = makeProduct('p', { price: 0, brand: ' ' })
    expect(evaluate(rule({ kind: 'price' }), p, props)).toBe('pass')
    expect(evaluate(rule({ kind: 'price' }), makeProduct('p', {}), props)).toBe('fail')
    expect(evaluate(rule({ kind: 'brand' }), p, props)).toBe('fail')
    expect(check('', rule(own, 'exclusion'))).toBe('pass')
    expect(check('x', rule(own, 'exclusion'))).toBe('fail')
    const r = rule(own)
    expect(evaluate(r, makeProduct('p', { checks: { [r.id]: 'pass' } }), props)).toBe('pass')
  })
  it('counts a price known only as a note', () => {
    expect(evaluate(rule({ kind: 'price' }), makeProduct('p', { priceNote: '830 – 900 €' }), props)).toBe('pass')
  })
  it('leaves a product with an empty must field in the running, unless someone says it fails', () => {
    const r = rule(own)
    const s = summarize([r], makeProduct('p', {}), props)
    expect([s.fail, s.blocked, s.qualified]).toEqual([1, false, false])
    expect(summarize([r], makeProduct('p', { checks: { [r.id]: 'fail' } }), props).blocked).toBe(true)
    expect(summarize([rule(own, 'exclusion')], makeProduct('p', { values: { [field.id]: 'x' } }), props).blocked).toBe(true)
  })
  it('keeps field names that hold other signs or words of a rule', () => {
    for (const name of ['Box contains charger', 'Load > 5 kg'])
      expect(parseRuleText(`${name} is filled in`)).toEqual({ propertyName: name, op: 'filled', value: '' })
  })
  it('says nothing about a field that is gone', () => {
    expect(evaluate(rule(own), makeProduct('p', {}), new Map())).toBe('unknown')
  })
  it('comes back from an export, in both languages', () => {
    for (const m of [en, de]) {
      for (const target of [own, { kind: 'price' }, { kind: 'brand' }] as ConditionTarget[]) {
        const wb = bundleToWorkbook({ project: makeProject(), properties: [field], products: [], requirements: [rule(target)] }, m)
        const text = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[1]], { header: 1 })[1][4]
        const back = planRule('x', parseRuleText(text), [field])
        expect(back).toEqual({ target: target.kind === 'property' ? { kind: 'field', id: field.id } : target, op: 'filled', value: '' })
      }
    }
  })
})
