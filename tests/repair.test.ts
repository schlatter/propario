import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDB } from '../src/db/db'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import type { Product } from '../src/db/types'
import { avgStars, formatValue, isNew } from '../src/domain/display'
import { parseNumber } from '../src/domain/values'
import { fieldFromRequirement } from '../src/import/normalize'
import { makeFormatters } from '../src/i18n'
import { en } from '../src/i18n/en'
import { checkFields, repair, sanitize } from '../src/shared/records'

const project = makeProject()
const FIELD = '00000000-0000-4000-8000-0000000000f1'
/** A product as nobody should have been able to store it. */
const broken = () =>
  ({
    ...makeProduct(project.id, { model: 'Arvika', pros: 'solid' }),
    updatedAt: 'x',
    values: { [FIELD]: { toString: 1 }, kept: 5 },
    extra: { Colour: { a: 1 }, Wood: 'oak' },
    checks: { a: 'pass', b: 'maybe' },
    ratings: [null, 'a note', { person: 'Alan', stars: 4.5, note: 'x' }, { person: 'Ada', stars: -1, note: 'wobbly' }, { person: 'Grace', stars: 4, note: '' }],
    purchase: { status: 'purchased', date: 5, price: '450 €', retailer: 15, note: 'paid cash', returnUntil: '2027-01-02' },
  }) as unknown as Product

describe('records that a rule would refuse today', () => {
  it('are put right without losing what somebody wrote, and then accepted', () => {
    const r = sanitize('products', broken())
    expect(checkFields('products', r as unknown as Record<string, unknown>)).toBeNull()
    expect(r).toMatchObject({
      pros: 'solid',
      values: { [FIELD]: '{"toString":1}', kept: 5 },
      extra: { Colour: '{"a":1}', Wood: 'oak' },
      checks: { a: 'pass' },
      ratings: [
        { person: '', stars: null, note: 'a note' },
        { person: 'Alan', stars: null, note: '4.5 x' },
        { person: 'Ada', stars: null, note: '-1 wobbly' },
        { person: 'Grace', stars: 4, note: '' },
      ],
      purchase: { status: 'purchased', date: '5', price: null, retailer: '15', note: '450 € paid cash', returnUntil: '2027-01-02' },
    })
    for (const [kind, record] of [
      ['projects', { ...project, status: '__proto__', tableView: {}, createdAt: '' }],
      ['projects', { ...project, tableView: { columnOrder: 5 } }],
      ['properties', { ...makeProperty(project.id), type: 'constructor', options: [{ toString: 1 }] }],
      ['requirements', { ...makeRequirement(project.id), priority: '__proto__' }],
    ] as const) {
      expect(checkFields(kind, record as never), kind).toMatch(/must be/)
      expect(checkFields(kind, sanitize(kind, record as never) as never), kind).toBeNull()
    }
  })

  it('leaves a sound record as it is, and only adds what an older one lacks', () => {
    for (const [kind, r] of [
      ['projects', project],
      ['products', makeProduct(project.id, { ratings: [{ person: 'Ada', stars: 3 } as never] })],
      ['properties', makeProperty(project.id)],
      ['requirements', makeRequirement(project.id)],
    ] as const)
      expect(repair(kind, r)).toBe(r)
    const old = { id: project.id, projectId: project.id, brand: 'Nordhaus', purchase: { status: 'purchased' } }
    const r = repair('products', old) as unknown as Product
    expect(r).toMatchObject({ brand: 'Nordhaus', model: '', values: {}, purchase: { status: 'purchased', date: '', price: null, retailer: '', note: '' } })
    expect(isNew(r.createdAt)).toBe(false)
  })

  it('a wrong part of a table view does not cost the right ones', () => {
    const tableView = { hiddenColumns: ['brand'], columnWidths: { model: 200 }, columnOrder: 5, hideExcluded: { toString: 1 }, hideBought: 'x' }
    expect(checkFields('projects', { tableView })).toMatch(/must be/)
    expect(repair('projects', { ...project, tableView }).tableView).toEqual({ hiddenColumns: ['brand'], columnWidths: { model: 200 }, hideExcluded: false })
  })

  it('stays within what may be stored', () => {
    const long = 'a'.repeat(50_000)
    const r = sanitize('products', {
      ...makeProduct(project.id),
      extra: { a: { b: long } },
      ratings: [{ person: 'Ada', stars: 9, note: long }],
    } as unknown as Product)
    expect(checkFields('products', r as unknown as Record<string, unknown>)).toBeNull()
  })

  it('never reach a page: this browser puts them right when it reads its copy', async () => {
    const db = new AppDB('repair')
    await db.products.put(broken())
    for (const p of [
      await db.products.get({ projectId: project.id }),
      (await db.products.toArray())[0],
      (await db.products.where({ projectId: project.id }).toArray())[0],
    ]) {
      expect(avgStars(p!)).toBe(4)
      expect(formatValue(makeProperty(project.id, { id: FIELD }), p!.values[FIELD], en, makeFormatters('en-GB'))).toBe('{"toString":1}')
    }
    db.close()
  })

  it('very long names and values are read at once', () => {
    const long = 'a' + ' '.repeat(49_000) + 'b'
    const start = performance.now()
    for (let i = 0; i < 20; i++) {
      expect(formatValue(makeProperty('p', { name: long, type: 'number' }), 5, en, makeFormatters('en-GB'))).toBe('5')
      expect(parseNumber('a'.repeat(49_000) + '1')).toBeNull()
      fieldFromRequirement('1'.repeat(49_999) + 'x', '1'.repeat(49_999) + 'x')
    }
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
