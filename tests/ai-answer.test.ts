import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/db'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { addProperty, createProject, mergeProducts } from '../src/db/repo'
import type { PropertyDef } from '../src/db/types'
import { answerTables, lostTable, splitAnswer, startForAi } from '../src/domain/ai-export'
import { fieldFor } from '../src/domain/page-import'
import { evaluate, withBudget } from '../src/domain/requirements'
import { fieldKey, planRule, planRules } from '../src/domain/start'
import type { Formatters } from '../src/i18n'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { parseRuleText } from '../src/import/excel'
import { planMerge, planRequirements } from '../src/import/merge'
import { textToGrids } from '../src/import/table-text'
import { useTransport } from '../src/sync'
import { testServer } from './helpers/server'

const reqTable = (...rows: string[]) => ['| Priority | Requirement | Rule |', '| --- | --- | --- |', ...rows].join('\n')
const byName = (fields: PropertyDef[], name: string) => fields.find((f) => f.name === name)!

describe('criteria pasted without products', () => {
  it.each([
    ['en', reqTable('| Must | Warns | Pressure sensor = yes |', '| Nice to have | Kind | Type = sonic |'), 'Pressure sensor', 'Type', 'Sonic', 'Rotating'],
    [
      'de',
      '| Priorität | Anforderung | Regel |\n| --- | --- | --- |\n| Muss | Warnt | Drucksensor = ja |\n| Wunsch | Art | Technik = Schall |',
      'Drucksensor',
      'Technik',
      'schall',
      'Rotierend',
    ],
  ])('get a yes/no and a text field and are checked (%s)', (_lang, table, sensor, kind, right, wrong) => {
    const drafts = planRequirements(textToGrids(table), [])
    const { conditions, fields, byHand } = planRules(drafts, [])
    expect([...byHand]).toEqual([])
    const records = fields.map((f) => f.record)
    expect(records.map((f) => [f.name, f.type])).toEqual([
      [sensor, 'boolean'],
      [kind, 'text'],
    ])
    const map = new Map(records.map((f) => [f.id, f]))
    const results = (values: Record<string, unknown>) =>
      drafts.map((d, i) =>
        evaluate(
          makeRequirement('c', { priority: d.priority, condition: conditions[i] }),
          makeProduct('c', { values: Object.fromEntries(Object.entries(values).map(([n, v]) => [byName(records, n).id, v])) as never }),
          map,
        ),
      )
    expect(results({ [sensor]: true, [kind]: right })).toEqual(['pass', 'pass'])
    expect(results({ [sensor]: false, [kind]: wrong })).toEqual(['fail', 'fail'])
    expect(results({})).toEqual(['unknown', 'unknown'])
  })

  it('stay by hand when no product could ever have exactly that value', () => {
    const rules = [
      'sonic or rotating',
      'sonic / rotating',
      'sonic, rotating',
      'sonic & rotating',
      'sonic + rotating',
      'sonic (preferred)',
      'not manual',
      'kein Akku',
    ]
    rules.push('any', 'none', 'yes (visual)', '?', 'at least 14 days', 'min. 14 days', 'mindestens 14 Tage', '≥ 14 days', '14+', '40-60 cm', '40 – 60 cm')
    rules.push('minimum 14 days', 'around 14', 'ungefähr 14 Tage', 'Schall bzw. rotierend', 'sonic vs rotating', 'sonic – rotating', 'anything but manual')
    rules.push('required', 'available', 'included', 'vorhanden', 'optional', 'unknown', 'with app', 'after 2024')
    // Also on a field that is there, or that an earlier rule adds; only a choice of exactly that name counts.
    const text = makeProperty('c', { name: 'Kind', type: 'text' })
    for (const value of rules) for (const fields of [[], [text]]) expect(planRule('x', parseRuleText(`Kind = ${value}`), fields), value).toBeNull()
    expect(planRule('x', parseRuleText('= yes'), [])).toBeNull()
    expect(planRule('x', parseRuleText('Kind = a long description of it'), [])).toBeNull()
    // The product's own data: a field "Model" would take the next table's names.
    for (const rule of ['Model = X5', 'Art = Schall', 'Retailer = Octo']) expect(planRule('x', parseRuleText(rule), []), rule).toBeNull()
    const date = makeProperty('c', { name: 'Release', type: 'date' })
    expect(planRule('x', parseRuleText('Release = 2024-05-01'), [date])).toMatchObject({ value: '2024-05-01' })
    const both = planRequirements(textToGrids(reqTable('| Must | A | Kind = sonic |', '| Must | B | Kind = sonic or rotating |')), [])
    expect([...planRules(both, []).byHand]).toEqual([1])
    const choice = makeProperty('c', { name: 'Kind', type: 'select', options: ['Black/White'] })
    expect(planRule('x', parseRuleText('Kind = black/white'), [choice])).toMatchObject({ target: { id: choice.id } })
    expect(planRule('x', parseRuleText('Charging = USB-C'), [])).toMatchObject({ target: { type: 'text' }, value: 'USB-C' })
  })

  it('are tied to a field only when its type can answer them', () => {
    const field = (type: PropertyDef['type']) => [makeProperty('c', { name: 'Dock', type })]
    const kind = (rule: string, type: PropertyDef['type']) => planRule('x', parseRuleText(rule), field(type))?.target.kind ?? null
    expect((['boolean', 'text', 'select', 'number', 'date', 'rating'] as const).map((t) => kind('Dock = yes', t))).toEqual([
      'field',
      'field',
      'field',
      null,
      null,
      null,
    ])
    expect([kind('Dock >= 2', 'boolean'), kind('Dock >= 2', 'number'), kind('Dock >= 2', 'text')]).toEqual([null, 'field', 'field'])
    expect([kind('Dock = magnetic', 'number'), kind('Dock = magnetic', 'boolean'), kind('Dock = magnetic', 'select')]).toEqual([null, null, 'field'])
    expect(planRule('x', parseRuleText('Price = cheap'), [])).toBeNull()
  })

  it('understand "not yes" in every way of writing it', () => {
    for (const rule of ['Dock != yes', 'Dock ≠ yes', 'Dock = no', 'Dock = nein']) expect(parseRuleText(rule), rule).toMatchObject({ op: 'isFalse' })
    for (const rule of ['Dock != no', 'Dock == yes']) expect(parseRuleText(rule), rule).toMatchObject({ op: 'isTrue' })
  })

  it('are read without quotes around the value, in a pasted table only', () => {
    const read = (rule: string) => planRequirements(textToGrids(reqTable(`| Must | x | ${rule} |`)), [])[0].condition
    expect(read('Type = "sonic"')).toEqual({ propertyName: 'Type', op: 'eq', value: 'sonic' })
    expect(read('Type == “sonic”')).toEqual({ propertyName: 'Type', op: 'eq', value: 'sonic' })
    expect(read('Type contains "sonic"')).toEqual({ propertyName: 'Type', op: 'contains', value: 'sonic' })
    expect(read('Brand = "Octo"')).toMatchObject({ value: 'Octo' })
    expect(read('Dock = "yes"')).toMatchObject({ op: 'isTrue' })
    expect(read('Type = "42"')).toBeNull()
    // Feet, inches and an inch mark in the name are no quotes.
    for (const rule of [`Width <= 2' 6"`, `Height <= 5' 11"`]) expect(read(rule), rule).toEqual(parseRuleText(rule))
    expect(read('Width (") >= 5"')?.propertyName).toBe('Width (")')
    expect(parseRuleText('Line = "Eco"')).toMatchObject({ value: '"Eco"' })
  })

  it('do not ask for another field when the one they share is left out, and still name it', () => {
    const drafts = planRequirements(textToGrids(reqTable('| Must | Lasts | Battery hours >= 4 |', '| Must | Battery at least 5 hours | |')), [])
    const plan = (leaveOut: string[]) => planRules(drafts, [], { leaveOut: new Set(leaveOut) })
    const shown = plan(['battery hours']).fields.map((f) => [f.record.name, f.left])
    expect(shown[0]).toEqual(['Battery hours', true])
    expect(plan(['battery hours']).conditions).toEqual([null, null])
  })

  it('share one field, and one left out is brought back by none of them', () => {
    const drafts = planRequirements(textToGrids(reqTable('| Must | Flat | Depth (cm) <= 35 |', '| Must | Not too flat | Depth (mm) >= 200 |')), [])
    const all = planRules(drafts, [])
    expect(all.fields.map((f) => [f.record.name, f.record.unit, f.draft])).toEqual([['Depth', 'cm', 0]])
    expect(all.conditions.map((c) => c?.value)).toEqual([35, 20])
    const none = planRules(drafts, [], { leaveOut: new Set([fieldKey('Depth (cm)')]) })
    expect([none.fields.map((f) => f.left), [...none.byHand]]).toEqual([[true], [0, 1]])
  })
})

/** A whole chat, as one marks and copies it: our example, a first proposal, a shortlist, the final tables, a summary. */
const chat = `Finish with these tables.

${reqTable('| Must | Example | Example = yes |')}

Here are my criteria.

${reqTable('| Must | Warns | Pressure sensor = yes |', '| Nice to have | Travel case | Case = yes |')}

| Battery type | Advantage | Disadvantage |
| --- | --- | --- |
| Built in | common | not replaceable |

| Model | Price | Battery life |
| --- | ---: | --- |
| [Octo One](https://shop.example/octo-one) | €40 | 14 days |

And the final ones:

${reqTable('| Must | Warns | Pressure sensor = yes |', '| Nice to have | Lasts | Battery life (days) >= 14 |', '| Nice to have | Quiet | |')}

| Link | Brand | Model | Price | Pressure sensor | Battery life (days) |
| --- | --- | --- | --- | --- | --- |
| https://shop.example/octo-one | Octo | One | 40 | yes | 14 |
| https://shop.example/gripa-two | Gripa | Two | 60 | | 21 |

| Model | Best for |
| --- | --- |
| Octo One | small budgets |

| Model | Source |
| --- | --- |
| Octo One | https://test.example/octo-one |

| Product | Link |
| --- | --- |
| Octo One | https://test.example/again |
`

describe('an answer with several tables', () => {
  it('counts and reads the last of each kind, not the sum and not the first', () => {
    expect(splitAnswer(chat)).toMatchObject({ rows: 2, requirements: 3, linked: true })
    const t = answerTables(chat)
    expect([t.requirements.length, t.requirement, t.products.length, t.product]).toEqual([3, 2, 3, 1]) // sources and advice are no products to read; the last one is short
    expect(planRequirements([t.requirements[t.requirement]], []).map((r) => r.label)).toEqual(['Warns', 'Lasts', 'Quiet'])
    expect(planMerge([t.products[t.product]], [], [])!.items.map((i) => i.incoming.model)).toEqual(['One', 'Two'])
  })

  it('offers only tables the import can read, also with the comparison’s own fields', () => {
    for (const g of answerTables(chat).products) expect(planMerge([g], [], [])).not.toBeNull()
    const own = '| Model | Colour |\n| --- | --- |\n| Dora | red |'
    expect(answerTables(own).products).toHaveLength(0)
    expect(splitAnswer(own, (h) => h === 'Colour').rows).toBe(1)
    expect(splitAnswer('| Priority | Model | Price | Link |\n| --- | --- | --- | --- |\n| 1 | Dora | 40 | https://shop.example/dora |')).toMatchObject({
      rows: 1,
      requirements: 0,
      linked: true,
    })
  })

  it('takes no table with prices for the requirements when another is there', () => {
    const t = answerTables(
      `${reqTable('| Must | Quiet | |')}\n\n| Priority | Name | Price | Link |\n| --- | --- | --- | --- |\n| 1 | Dora | 40 | https://shop.example/dora |`,
    )
    expect([t.requirements.length, t.requirement]).toEqual([2, 0])
  })

  it('skips a header without rows and a priority column that names no requirement', () => {
    const t = answerTables(`${reqTable()}\n\n| Priority | Details |\n| --- | --- |\n| Must | x |`)
    expect([t.requirements, t.products, t.requirement, t.product]).toEqual([[], [], -1, -1])
  })

  it('leaves the person’s own text as it was: its first table counts', () => {
    expect(planRequirements(textToGrids(chat), []).map((r) => r.label)).toEqual(['Example'])
  })
})

describe('a table that lost its format in copying', () => {
  const cells = (sep: string) =>
    [['Link', 'Brand', 'Model', 'Price'].join(sep), ['https://shop.example/octo-one', 'Octo', 'One', '40 https://test.example/review'].join(sep)].join('\n\n')

  it('is noticed, cell by cell or with tabs', () => {
    for (const text of [cells('\n\n'), cells('\t'), 'Priorität\n\nAnforderung\n\nRegel\n\nMuss\n\nLeise\n\nhttps://test.example/a']) {
      expect(lostTable(text)).toBe(true)
    }
  })

  it('is not seen in an intact answer or in prose', () => {
    expect(lostTable(chat)).toBe(false)
    expect(lostTable('What I looked at:\n- Price\n- Brand\n- Description\n\nhttps://shop.example/dora')).toBe(false)
    expect(lostTable('**Price**\n**Brand**\n**Model**')).toBe(false)
    expect(lostTable('Price\nis what matters. Brand less.\n\nLook at https://shop.example/dora')).toBe(false)
  })
})

describe('a very long text', () => {
  it('is looked through in a moment, whatever it holds', () => {
    const start = performance.now()
    for (const text of [`a${'('.repeat(200_000)}`, 'short line\n'.repeat(180_000), `${'x\t'.repeat(900_000)}`]) lostTable(text)
    const own = [makeProperty('c', { name: 'Colour' })]
    const isField = (h: string) => fieldFor(own, h) !== undefined
    splitAnswer(`| Model | ${'('.repeat(200_000)} |\n| --- | --- |\n| x | y |`, isField)
    splitAnswer(`${'| a '.repeat(50_000)}|\n${'| --- '.repeat(50_000)}|\n| x |`, isField)
    planRule('x', { propertyName: '('.repeat(200_000), op: 'eq', value: 'x' }, own)
    expect(performance.now() - start).toBeLessThan(5_000)
  })
})

describe('a budget held as unwanted', () => {
  const fmt = { money: (n) => `€${n}` } as Formatters
  const text = (m: typeof en, priorities: object) => {
    const project = makeProject({ name: 'Lamp', budget: 900, budgetMin: 500, ...priorities })
    const rules = withBudget(project, [], { max: `${m.budget.label} ≤ €900`, min: `${m.budget.label} ≥ €500` })
    return startForAi({ project, products: [], rules, propMap: new Map() }, m, fmt)
  }
  it.each([
    ['en', en],
    ['de', de],
  ])('is stated once, with that word (%s)', (_lang, m) => {
    for (const p of ['exclusion', 'avoid'] as const) {
      const lines = text(m, { budgetPriority: p, budgetMinPriority: p })
        .split('\n')
        .filter((l) => /€(900|500)/.test(l))
      expect(lines).toEqual([`- [${m.priority[p]}] ${m.budget.label} ≤ €900`, `- [${m.priority[p]}] ${m.budget.label} ≥ €500`])
    }
    expect(text(m, {})).toContain(`- ${m.budget.label}: ≤ €900\n- ${m.budget.label}: ≥ €500\n`)
  })
})

describe('saving an answer', () => {
  beforeEach(async () => {
    await testServer().person('Ada', true).use()
  })
  const stored = async (projectId: string) => {
    const of = (t: 'properties' | 'products' | 'requirements') => db[t].where('projectId').equals(projectId).sortBy('order')
    return { fields: await of('properties'), products: await of('products'), reqs: await of('requirements') } as {
      fields: PropertyDef[]
      products: ReturnType<typeof makeProduct>[]
      reqs: ReturnType<typeof makeRequirement>[]
    }
  }
  const t = answerTables(chat)
  const plan = () => planMerge([t.products[t.product]], [], [])!
  const drafts = () => planRequirements([t.requirements[t.requirement]], [])

  it('ties the checks to the fields the products bring, and adds the others behind them', async () => {
    const { id } = await createProject({ name: 'Toothbrush' })
    await addProperty(id, { name: 'Colour' })
    const p = plan()
    const extra = planRequirements(textToGrids(reqTable('| Must | Kind | Type = sonic |')), [])
    await mergeProducts(
      id,
      p.newFields,
      p.items.map((i) => i.incoming),
      [],
      [...drafts(), ...extra],
    )
    const { fields, products, reqs } = await stored(id)
    expect(fields.map((f) => [f.name, f.type, f.order])).toEqual([
      ['Colour', 'text', 0],
      ['Pressure sensor', 'boolean', 1],
      ['Battery life (days)', 'number', 2],
      ['Type', 'text', 3],
    ])
    const map = new Map(fields.map((f) => [f.id, f]))
    expect(reqs.map((r) => [r.label, r.order, ...products.map((x) => evaluate(r, x, map))])).toEqual([
      ['Warns', 0, 'pass', 'unknown'],
      ['Lasts', 1, 'pass', 'pass'],
      ['Quiet', 2, 'unknown', 'unknown'],
      ['Kind', 3, 'unknown', 'unknown'],
    ])
  })

  it('does not bring back a field that was unticked', async () => {
    const { id } = await createProject({ name: 'Toothbrush' })
    const p = plan()
    const kept = p.newFields.filter((f) => f.name === 'Pressure sensor')
    await mergeProducts(
      id,
      kept,
      p.items.map((i) => i.incoming),
      [],
      drafts(),
      new Set([fieldKey('Battery life (days)')]),
    )
    const { fields, reqs } = await stored(id)
    expect(fields.map((f) => f.name)).toEqual(['Pressure sensor'])
    expect(reqs.map((r) => r.condition !== null)).toEqual([true, false, false])
  })

  it('takes the same one of two fields that fit as the preview, which has them in order', async () => {
    // Ids decide the order in the database; whichever comes first there, `order` counts.
    for (const type of ['boolean', 'number', 'boolean', 'number'] as const) {
      const project = await createProject({ name: `Dock ${type}` })
      await addProperty(project.id, { name: 'Dock', type })
      await addProperty(project.id, { name: 'Dock', type: type === 'boolean' ? 'number' : 'boolean' })
      const reqs = planRequirements(textToGrids(reqTable('| Must | Stands | Dock = yes |')), [])
      const fields = (await stored(project.id)).fields
      await mergeProducts(project.id, [], [], [], reqs)
      expect((await stored(project.id)).reqs[0].condition).toEqual(planRules(reqs, fields).conditions[0])
    }
  })

  it('leaves nothing behind when the server refuses', async () => {
    const { id } = await createProject({ name: 'Toothbrush' })
    useTransport({ push: () => Promise.reject(new Error('refused')), pull: () => Promise.reject(new Error('refused')) })
    const p = plan()
    await expect(
      mergeProducts(
        id,
        p.newFields,
        p.items.map((i) => i.incoming),
        [],
        drafts(),
      ),
    ).rejects.toThrow()
    expect(await stored(id)).toEqual({ fields: [], products: [], reqs: [] })
  })
})
