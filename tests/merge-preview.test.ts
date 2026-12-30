// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { addProduct, addProperty, createProject, loadBundle, mergeProducts } from '../src/db/repo'
import type { Product, PropertyDef, Requirement } from '../src/db/types'
import { withCalculated } from '../src/domain/formula'
import { summarize, withBudget } from '../src/domain/requirements'
import { draftId, fieldsToSave, keptDrafts, knownRequirements, planMerge, planRequirements, previewProducts, savesColumn } from '../src/import/merge'
import { textToGrids } from '../src/import/table-text'
import { testServer } from './helpers/server'

const answer = `| Priority | Requirement | Rule |
| --- | --- | --- |
| Must have | Compact | Depth (cm) <= 35 |
| Nice to have | Pressure sensor | Pressure sensor = yes |
| Nice to have | Quiet | Noise (dB) <= 60 |
| Nice to have | Looks good | |

| Model | Price | Depth (cm) | Pressure sensor | Noise (dB) |
| --- | --- | --- | --- | --- |
| Ada | 80 | 30 | yes | 55 |
| Bo | 90 | 40 | yes | 65 |
| Cleo | 120 | 30 | no | |
| Dora | 70 | | yes | 50 |`

const labels = { max: 'Budget', min: 'Budget from' }
type Levels = [number, 'must' | 'nice' | 'out'][]

function preview(
  text: string,
  { products = [], properties = [], rules = [] }: { products?: Product[]; properties?: PropertyDef[]; rules?: Requirement[] },
  levels: Levels = [],
) {
  const grids = textToGrids(text)
  const plan = planMerge(grids, products, properties)!
  const fields = plan.newFields.map(({ key, ...f }) => ({ ...makeProperty('c', f), id: key }))
  const kept = keptDrafts(planRequirements(grids, rules), new Map(levels))
  return { table: plan, kept, ...previewProducts(plan.items, kept, { rules, properties: [...properties, ...fields] }) }
}
const standings = (p: ReturnType<typeof preview>) => Object.fromEntries(p.products.map((x) => [x.product.model, x.standing]))
const misses = (p: ReturnType<typeof preview>) => Object.fromEntries(p.products.map((x) => [x.product.model, x.misses.map((r) => r.label)]))

describe('the preview of a table against the requirements', () => {
  it('sorts the products, and never counts an unknown must-have as met', () => {
    const p = preview(answer, {})
    expect(standings(p)).toEqual({ Ada: 'meets', Bo: 'fails', Cleo: 'meets', Dora: 'open' })
    expect(p.products[3].open.map((r) => r.label)).toEqual(['Compact'])
    expect(p.products[2].open.map((r) => r.label)).toEqual(['Quiet'])
  })

  it('changes at once with a level, and back without loss', () => {
    const p = preview(answer, {}, [[1, 'must']])
    expect(standings(p)).toEqual({ Ada: 'meets', Bo: 'fails', Cleo: 'fails', Dora: 'open' })
    expect(misses(p)).toMatchObject({ Cleo: ['Pressure sensor'], Bo: ['Compact'] })
    expect(standings(preview(answer, {}, [[0, 'nice']]))).toEqual({ Ada: 'meets', Bo: 'meets', Cleo: 'meets', Dora: 'meets' })
  })

  it('keeps each rule with its own requirement when one before it is left out', () => {
    const p = preview(answer, {}, [
      [0, 'out'],
      [2, 'must'],
    ])
    expect(p.kept.map((k) => [k.index, k.draft.label, k.draft.priority])).toEqual([
      [1, 'Pressure sensor', 'wish'],
      [2, 'Quiet', 'must'],
      [3, 'Looks good', 'wish'],
    ])
    expect(p.requirements.map((r) => [r.id, r.condition?.op])).toEqual([
      [draftId(1), 'isTrue'],
      [draftId(2), 'lte'],
      [draftId(3), undefined],
    ])
    expect(standings(p)).toEqual({ Ada: 'meets', Bo: 'fails', Cleo: 'open', Dora: 'meets' })
  })

  it('checks the budget with them', () => {
    const rules = withBudget(makeProject({ budget: 100 }), [], labels)
    expect(misses(preview(answer, { rules }))).toMatchObject({ Ada: [], Cleo: ['Budget'] })
  })

  it('leaves open what an eye or a hand must judge, but not what is known to fail', () => {
    expect(standings(preview(answer, {}, [[3, 'must']]))).toEqual({ Ada: 'open', Bo: 'fails', Cleo: 'open', Dora: 'open' })
  })

  it('knows what is unwanted, at either level', () => {
    const text = answer.replace('Must have | Compact', 'Exclusion | Compact')
    const p = preview(text, {})
    expect(p.kept[0].draft.priority).toBe('exclusion')
    expect(standings(p)).toEqual({ Ada: 'fails', Bo: 'meets', Cleo: 'fails', Dora: 'open' })
    expect(preview(text, {}, [[0, 'nice']]).kept[0].draft.priority).toBe('avoid')
  })

  it('checks an update as it will be, calculated fields included', () => {
    const pieces = makeProperty('c', { name: 'Pieces', type: 'number' })
    const each = makeProperty('c', { name: 'Per piece', type: 'number', formula: { a: 'price', op: '/', b: pieces.id, factor: 1 } })
    const properties = [pieces, each]
    const stored = [
      makeProduct('c', { model: 'Ada', price: 100, values: { [pieces.id]: 10 } }),
      makeProduct('c', { model: 'Bo', price: 100, values: { [pieces.id]: 10, [each.id]: 3 } }),
    ]
    const rules = [makeRequirement('c', { label: 'Cheap each', condition: { target: { kind: 'property', propertyId: each.id }, op: 'lte', value: 5 } })]
    // As the page has them: the calculated value stands in the product.
    const products = withCalculated(stored, properties)
    expect(products[0].values[each.id]).toBe(10)
    const p = preview('| Model | Price |\n| --- | --- |\n| Ada | 40 |\n| Bo | 90 |', { products, properties, rules })
    expect(p.products.map((x) => [x.product.values[each.id], x.standing])).toEqual([
      [4, 'meets'],
      [3, 'meets'],
    ])
    expect(p.table.items.map((i) => i.patch)).toEqual([{ price: 40 }, { price: 90 }])
  })

  it('checks also a product the table does not change, with what was set by hand', () => {
    const good = makeRequirement('c', { label: 'Feels good' })
    const products = [makeProduct('c', { model: 'Ada', price: 80, checks: { [good.id]: 'pass' } }), makeProduct('c', { model: 'Bo', price: 90 })]
    const p = preview(
      '| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Cheap | Price <= 85 |\n\n| Model | Price |\n| --- | --- |\n| Ada | 80 |\n| Bo | 90 |',
      {
        products,
        rules: [good],
      },
    )
    expect(p.table.items.map((i) => i.kind)).toEqual(['same', 'same'])
    expect(standings(p)).toEqual({ Ada: 'meets', Bo: 'fails' })
  })

  it('names the requirements the comparison has already', () => {
    const have = [makeRequirement('c', { label: 'compact', priority: 'wish' })]
    expect(knownRequirements(textToGrids(answer), have)).toEqual(['Compact'])
    expect(planRequirements(textToGrids(answer), have).map((r) => r.label)).not.toContain('Compact')
    expect(knownRequirements(textToGrids(answer), [])).toEqual([])
  })
})

describe('a large table', () => {
  it('is checked in a moment', () => {
    const n = 300
    const reqs = Array.from({ length: n }, (_, i) => `| Must | Criterion ${i} | Field ${i} (cm) <= ${i} |`).join('\n')
    const rows = Array.from({ length: n }, (_, i) => `| Product ${i} | 10 | ${i} |`).join('\n')
    const started = performance.now()
    const p = preview(`| Priority | Requirement | Rule |\n| --- | --- | --- |\n${reqs}\n\n| Model | Price | Field 1 (cm) |\n| --- | --- | --- |\n${rows}`, {})
    expect(p.products).toHaveLength(n)
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('what the preview says is what is saved', () => {
  beforeEach(async () => {
    await testServer().person('Ada', true).use()
  })

  it.each<[string, Levels]>([
    ['as proposed', []],
    [
      'one left out, one promoted',
      [
        [0, 'out'],
        [2, 'must'],
      ],
    ],
    [
      'one judged by hand',
      [
        [1, 'must'],
        [3, 'must'],
      ],
    ],
  ])('%s', async (_name, levels) => {
    const project = await createProject({ name: 'Cabinets', budget: 100 })
    // The field is called otherwise and in millimetres: column and rule both mean it.
    await addProperty(project.id, { name: 'Tiefe', type: 'number', unit: 'mm' })
    await addProduct(project.id, { model: 'Ada', price: 60 })
    const b = (await loadBundle(project.id))!
    const rules = withBudget(b.project, b.requirements, labels)
    const grids = textToGrids(answer)
    const plan = planMerge(grids, b.products, b.properties)!
    const fields = plan.newFields
    const kept = keptDrafts(planRequirements(grids, rules), new Map(levels))
    const properties = [...b.properties, ...fields.map(({ key, ...f }) => ({ ...makeProperty(project.id, f), id: key }))]
    const before = previewProducts(plan.items, kept, { rules, properties })
    const adds = plan.items.filter((i) => i.kind === 'new').map((i) => i.incoming)
    const updates = plan.items.filter((i) => i.kind === 'update').map((i) => ({ product: i.existing!, patch: i.patch }))
    await mergeProducts(
      project.id,
      fields,
      adds,
      updates,
      kept.map((k) => k.draft),
    )

    const after = (await loadBundle(project.id))!
    expect(after.properties.map((p) => p.name).sort()).toEqual(['Noise', 'Pressure sensor', 'Tiefe'])
    const saved = withBudget(after.project, after.requirements, labels)
    const props = new Map(after.properties.map((p) => [p.id, p]))
    const stands = Object.fromEntries(
      withCalculated(after.products, after.properties).map((p) => {
        const s = summarize(saved, p, props)
        return [p.model, s.blocked ? 'fails' : s.qualified ? 'meets' : 'open']
      }),
    )
    expect(stands).toEqual(Object.fromEntries(before.products.map((x) => [x.product.model, x.standing])))
    expect(new Set(Object.values(stands)).size).toBeGreaterThan(1)
    expect(after.requirements.map((r) => [r.label, r.priority])).toEqual(kept.map((k) => [k.draft.label, k.draft.priority]))
  })

  it('also when the only product that fills a field is left out', async () => {
    const project = await createProject({ name: 'Cabinets' })
    const text =
      '| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Compact | Depth (cm) <= 35 |\n\n| Model | Price | Depth (cm) | Depth (mm) |\n| --- | --- | --- | --- |\n| Ada | 1 | | 300 |\n| Bo | 1 | 30 | |\n| Cleo | 1 | | 400 |'
    const p = preview(text, {})
    const adds = p.table.items.filter((_, i) => i !== 1).map((i) => i.incoming)
    const fields = fieldsToSave(p.table.newFields, adds, p.kept, p.plan.conditions)
    await mergeProducts(
      project.id,
      fields,
      adds,
      [],
      p.kept.map((k) => k.draft),
    )
    const after = (await loadBundle(project.id))!
    const props = new Map(after.properties.map((x) => [x.id, x]))
    const stands = after.products.map((x) => {
      const s = summarize(after.requirements, x, props)
      return [x.model, s.blocked ? 'fails' : s.qualified ? 'meets' : 'open']
    })
    expect(Object.fromEntries(stands)).toEqual({ Ada: standings(p).Ada, Cleo: standings(p).Cleo })
  })

  it('also when that field made a rule a check by hand', async () => {
    const project = await createProject({ name: 'Cabinets' })
    const text =
      '| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Compact | Depth (cm) <= 35 |\n\n| Model | Price | Tiefe (cm) | Depth (kg) |\n| --- | --- | --- | --- |\n| Ada | 1 | 30 | |\n| Bo | 1 | 30 | 3 |'
    const p = preview(text, {})
    expect(p.plan.conditions).toEqual([null])
    const adds = [p.table.items[0].incoming]
    await mergeProducts(
      project.id,
      fieldsToSave(p.table.newFields, adds, p.kept, p.plan.conditions),
      adds,
      [],
      p.kept.map((k) => k.draft),
    )
    expect((await loadBundle(project.id))!.requirements[0].condition).toBeNull()
  })

  it('also when that field has another name of the same meaning', async () => {
    const project = await createProject({ name: 'Cabinets' })
    const text =
      '| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Compact | Tiefe (cm) <= 35 |\n\n| Model | Price | Depth (kg) |\n| --- | --- | --- |\n| Ada | 1 | |\n| Bo | 1 | 3 |'
    const p = preview(text, {})
    expect(p.plan.conditions).toEqual([null])
    const adds = [p.table.items[0].incoming]
    await mergeProducts(
      project.id,
      fieldsToSave(p.table.newFields, adds, p.kept, p.plan.conditions),
      adds,
      [],
      p.kept.map((k) => k.draft),
    )
    expect((await loadBundle(project.id))!.requirements[0].condition).toBeNull()
  })

  it('says of a column that it is saved only when a product taken has something in it', () => {
    const ada = makeProduct('c', { model: 'Ada', foundBy: 'Ada', values: { depth: 30 } })
    const depth = makeProperty('c', { id: 'depth', name: 'Depth', type: 'number', unit: 'cm' })
    const read = (text: string) => planMerge(textToGrids(text), [ada], [depth])!
    const saved = (p: ReturnType<typeof read>, taken = p.items.map((x) => (x.kind === 'new' ? x.incoming : x.patch))) =>
      p.columns.filter((c) => savesColumn(c, taken)).map((c) => c.header)
    const all = read(
      '| Model | Variant | Shop | Found by | Link | Depth | Purchased |\n| --- | --- | --- | --- | --- | --- | --- |\n| Bo | red | | Grace | | 40 | yes |',
    )
    expect(saved(all)).toEqual(['Model', 'Variant', 'Found by', 'Depth', 'Purchased'])
    expect(saved(all, [])).toEqual([])
    const link = { header: '', kind: 'builtin' as const, target: 'link' }
    expect(savesColumn(link, [makeProduct('c')])).toBe(false)
    expect(savesColumn(link, [makeProduct('c', { links: ['https://shop.example/bo'] })])).toBe(true)
    // An existing product keeps who found it, and the same value is no news.
    expect(saved(read('| Model | Variant | Found by | Depth |\n| --- | --- | --- | --- |\n| Ada | red | Grace | 30 |'))).toEqual(['Variant'])
  })

  it('takes nothing from a column of an answer that is not used, its links neither', () => {
    const table = planMerge(textToGrids('| # | Model | Price |\n| --- | --- | --- |\n| [1](https://elsewhere.example/x) | Ada | 1 |'), [], [], true)!
    expect(table.columns[0].kind).toBe('ignore')
    expect(table.items[0].incoming.links).toEqual([])
  })

  it('leaves out a field that nothing fills or checks', () => {
    const p = preview('| Model | Price | Depth (cm) | Seats |\n| --- | --- | --- | --- |\n| Ada | 1 | 30 | |\n| Bo | 1 | | 3 |', {})
    expect(fieldsToSave(p.table.newFields, [p.table.items[0].incoming], [], []).map((f) => f.name)).toEqual(['Depth'])
  })
})
