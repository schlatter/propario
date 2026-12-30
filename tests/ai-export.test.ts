import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { answerLinks, comparisonForAi, lettered, productTable, splitAnswer, verdictsColumn } from '../src/domain/ai-export'
import { summarize, withBudget } from '../src/domain/requirements'
import type { Formatters } from '../src/i18n'
import { en } from '../src/i18n/en'
import { textToGrids } from '../src/import/table-text'
import { planMerge } from '../src/import/merge'
import { productTargetFor } from '../src/import/synonyms'
import { de } from '../src/i18n/de'

const fmt = { money: (n) => `€${n}`, date: (s) => s, number: (n) => String(n), dateTime: (s) => s, relative: (s) => s, bytes: (n) => `${n}` } as Formatters

describe('copy for my AI', () => {
  it('gives requirements, budget and products, with verdicts – and no names of people', () => {
    const project = makeProject({ name: 'Küchenschrank', budget: 500 })
    const depth = makeProperty(project.id, { name: 'Tiefe', type: 'number', unit: 'cm' })
    const reqs = [
      makeRequirement(project.id, {
        label: 'Max. Tiefe',
        priority: 'must',
        condition: { target: { kind: 'property', propertyId: depth.id }, op: 'lte', value: 40 },
      }),
    ]
    const rules = withBudget(project, reqs, { max: 'Budget ≤ €500', min: 'Budget ≥ €0' })
    const a = makeProduct(project.id, {
      brand: 'Nordhaus',
      model: 'Arvika',
      price: 499,
      values: { [depth.id]: 45 },
      ratings: [{ person: 'Ada', stars: 4, note: 'schön' }],
    })
    const b = makeProduct(project.id, { model: 'Bo', candidate: 'excluded', exclusionCategory: 'size', exclusionReason: 'zu tief' })
    const propMap = new Map([[depth.id, depth]])
    const text = comparisonForAi(
      { project, products: [a, b], properties: [depth], rules, propMap, summaries: new Map([a, b].map((p) => [p.id, summarize(rules, p, propMap)])) },
      en,
      fmt,
    )
    expect(text).toContain('# Küchenschrank')
    expect(text).toContain(en.ai.prompt)
    expect(text).toContain('- [Must have] Budget ≤ €500 – Price ≤ 500')
    expect(text).toContain('- [Must have] Max. Tiefe – Tiefe (cm) ≤ 40')
    expect(text).toContain('### Nordhaus Arvika – Open')
    expect(text).toContain('- Not met: Max. Tiefe')
    expect(text).toContain('- Ratings: 4/5')
    expect(text).toContain('### Bo – Excluded: Size · zu tief')
    expect(text).not.toContain('Ada')
  })

  it('asks what the person asks instead – or, when that is empty, the default', () => {
    const project = makeProject({ name: 'Sofa' })
    const d = { project, products: [], properties: [], rules: [], propMap: new Map(), summaries: new Map() }
    const own = comparisonForAi(d, en, fmt, en.ai.suggestPrompt)
    expect(own).toContain(en.ai.suggestPrompt)
    expect(own).not.toContain(en.ai.prompt)
    expect(own).toContain(en.ai.tableHint)
    // Links as full addresses: a shop's name or a Markdown link loses its address when copied.
    expect(own).toContain(en.ai.linkRule)
    expect(comparisonForAi(d, en, fmt, '  ')).toContain(en.ai.prompt)
  })
})

describe('the products as a table, there and back', () => {
  it('keeps backslashes and pipes in a cell, also at the end of a row', () => {
    const tricky = ['Nordhaus \\ Söhne', 'Arvika a\\|b', 'Linea | Pro', 'C:\\']
    const products = tricky.map((brand, i) => makeProduct('p', { brand, model: `M${i}`, url: `https://shop.example/${i}` }))
    // The last column (here: Retailer, filled for one) ends the row with the backslash.
    products[0].retailer = 'Depot\\'
    const [head, ...grid] = textToGrids(productTable({ products, properties: [] }, en).join('\n'))[0]
    const header = head.map((c) => c?.w)
    const col = (name: string) => header.indexOf(name)
    expect(grid.map((row) => row[col(en.field.brand)]?.w)).toEqual(tricky)
    expect(grid[0][col(en.field.retailer)]?.w).toBe('Depot\\')
    expect(grid.every((row) => row.length === header.length)).toBe(true)
  })

  it('leaves a lone backslash in an AI’s answer as it is', () => {
    const [[, row]] = textToGrids('| Model | Path |\n| --- | --- |\n| Arvika | C:\\Temp\\new |')
    expect(row.map((c) => c?.w)).toEqual(['Arvika', 'C:\\Temp\\new'])
  })

  it('closes a row whose last cell ends in an escaped backslash, written without a space', () => {
    const [[, row]] = textToGrids('| Model | Path |\n| --- | --- |\n| Arvika |C:\\\\|')
    expect(row.map((c) => c?.w)).toEqual(['Arvika', 'C:\\'])
  })
})

describe('an answer from one’s own AI', () => {
  it('shows the prose without emphasis marks or the table, and counts the table’s products', () => {
    const answer = 'Take **Arvika**.\n\nTwo more:\n\n| Link | Model |\n| --- | --- |\n| https://a.example | Dora |\n| https://b.example | Edda |\n\nGood luck!'
    expect(splitAnswer(answer)).toEqual({ prose: 'Take Arvika.\n\nTwo more:\n\nGood luck!', rows: 2, requirements: 0, linked: true })
    expect(splitAnswer('Arvika fits best.')).toEqual({ prose: 'Arvika fits best.', rows: 0, requirements: 0, linked: false })
  })
})

describe('product links in an answer', () => {
  it('takes each new link once, from prose and Markdown links, without trailing punctuation', () => {
    const text =
      'Try [Dora](https://shop.example/dora?utm_source=chatgpt.com) or https://shop.example/edda. ' +
      'Also https://shop.example/dora again, and https://www.known.example/arvika/ (you have it).'
    expect(answerLinks(text, [{ url: 'https://known.example/arvika' }, { url: '' }])).toEqual(['https://shop.example/dora', 'https://shop.example/edda'])
    expect(answerLinks('No links here.', [])).toEqual([])
  })

  /** A chat's answer as copied: pictures and shop icons between the sentences, escaped links. */
  const copied =
    '[Dora lamp](https://images.openai.com/static-rsc-4/abc?purpose=inline)\n\n**Dora**\n\n' +
    '[image](https://www.google.com/s2/favicons?domain=https://shop.example\\&sz=32)\n\n![Dora](https://cdn.example/dora.jpg?w=200)\n'

  it('never offers pictures or shop icons as products', () => {
    expect(answerLinks(`${copied}\nhttps://shop.example/p?id=1\\&c\\_x=2`, [])).toEqual(['https://shop.example/p?id=1&c_x=2'])
  })

  it('offers no links beside a table of products, and reads the table’s links unescaped', () => {
    const table = '| Link | Model |\n| --- | --- |\n| [https://shop.example/dora?c=EUR](https://shop.example/dora?c=EUR\\&utm_source=chatgpt.com) | Dora |'
    const answer = `${copied}\nMore at https://shop.example/all\n\n${table}`
    expect(answerLinks(answer, [])).toEqual([])
    expect(textToGrids(answer)[0][1][0]?.link).toBe('https://shop.example/dora?c=EUR&utm_source=chatgpt.com')
  })

  it('still offers links beside a table that holds no products', () => {
    const links = 'Dora: https://shop.example/dora\n\n'
    for (const table of ['| Feature | Dora |\n| --- | --- |\n| Width | 40 |', '| Pros | Cons |\n| --- | --- |\n| small | dim |'])
      expect(answerLinks(links + table, [])).toEqual(['https://shop.example/dora'])
    expect(answerLinks('https://shop.example/s2/favicons-lamp', [])).toHaveLength(1)
  })

  it('knows a table of products without leading pipes, and one without addresses', () => {
    const bare = 'https://shop.example/dora\n\nModel | Link\n--- | ---\nDora | https://shop.example/dora'
    expect(splitAnswer(bare)).toMatchObject({ rows: 1, linked: true })
    expect(answerLinks(bare, [])).toEqual([])
    expect(splitAnswer('| Model | Price |\n| --- | --- |\n| Dora | 40 |')).toMatchObject({ rows: 1, linked: false })
  })

  it('gives each person’s verdicts under a letter, the asker first, and the taste they add up to', () => {
    const ada = '00000000-0000-4000-8000-00000000000a'
    const grace = '00000000-0000-4000-8000-00000000000b'
    const project = makeProject({ name: 'Sofa' })
    const weight = makeProperty(project.id, { name: 'Weight', type: 'number', unit: 'kg' })
    const p = (model: string, kg: number, votes: Record<string, 'like' | 'dislike'>) =>
      makeProduct(project.id, { model, price: kg * 100, values: { [weight.id]: kg }, votes })
    const products = [
      p('Lumo', 2, { [ada]: 'like', [grace]: 'dislike' }),
      p('Brisa', 3, { [ada]: 'like', [grace]: 'dislike' }),
      p('Tora', 9, { [ada]: 'dislike', [grace]: 'like' }),
      p('Vela', 8, { [ada]: 'dislike', [grace]: 'like' }),
    ]
    const d = { project, products, properties: [weight], rules: [], propMap: new Map([[weight.id, weight]]), summaries: new Map(), me: grace }
    const text = comparisonForAi(d, en, fmt, en.ai.suggestPrompt)
    expect(text).toContain(`## ${en.ai.tasteTitle}`)
    expect(text).toContain('- Weight: A: liked ≥ 8 kg (2 of 2), disliked ≤ 3 kg (2 of 2) · B: liked ≤ 3 kg (2 of 2), disliked ≥ 8 kg (2 of 2) (people differ)')
    expect(text).toContain('- Verdicts: A: Dislike; B: Like')
    expect(text).not.toContain(ada)
    // The table carries the verdicts too; reading it back ignores that column.
    const table = productTable(d, en, undefined)
    expect(table[0]).not.toContain('Verdicts')
    expect(text).toMatch(/\| Verdicts \(A, B …\) \|\n.*\n\| .*Lumo.* \| A: Dislike; B: Like \|/)
    const plan = planMerge(textToGrids(text.slice(text.indexOf(`## ${en.ai.tableTitle}`))), products, [weight])!
    expect(plan.columns.find((c) => c.header === 'Verdicts (A, B …)')?.kind).toBe('ignore')
    expect(plan.newFields).toEqual([])
    expect(productTargetFor(verdictsColumn(de))).toBe('ignore')
    // A workbook's own column of that name stays a field.
    expect(productTargetFor(de.verdict.column)).toBeNull()
  })

  it('makes the person copying A, even with only neutral verdicts, and keeps a field named like the column', () => {
    const me = '00000000-0000-4000-8000-00000000000a'
    const other = '00000000-0000-4000-8000-00000000000b'
    const project = makeProject({ name: 'Sofa' })
    const own = makeProperty(project.id, { name: 'Verdicts', type: 'text' })
    const products = [
      makeProduct(project.id, { model: 'Lumo', price: 1, values: { [own.id]: 'good' }, votes: { [other]: 'like' } }),
      makeProduct(project.id, { model: 'Brisa', price: 2, values: { [own.id]: 'fine' }, votes: { [other]: 'like' } }),
      makeProduct(project.id, { model: 'Tora', price: 9, values: { [own.id]: 'bad' }, votes: { [me]: 'neutral', [other]: 'dislike' } }),
      makeProduct(project.id, { model: 'Vela', price: 8, values: { [own.id]: 'bad' }, votes: { [other]: 'dislike' } }),
    ]
    const d = { project, products, properties: [own], rules: [], propMap: new Map([[own.id, own]]), summaries: new Map(), me }
    expect(lettered(products, me)).toEqual([me, other])
    const text = comparisonForAi(d, en, fmt)
    expect(text).toContain('- Verdicts: A: Neutral; B: Dislike')
    expect(text).toContain('- Price: liked ≤ €2 (2 of 2), disliked ≥ €8 (2 of 2)')
    const plan = planMerge(textToGrids(text.slice(text.indexOf(`## ${en.ai.tableTitle}`))), products, [own])!
    expect(plan.columns.filter((c) => c.kind === 'field').map((c) => c.header)).toEqual(['Verdicts'])
  })
})

describe('a field in a table for an AI', () => {
  it('has its unit in brackets, unless its name says it as a word of its own', () => {
    const header = (name: string, unit: string) => {
      const prop = makeProperty('c', { name, type: 'number', unit })
      return productTable({ products: [makeProduct('c', { model: 'Ada', values: { [prop.id]: 1 } })], properties: [prop] }, en).find((l) => l.startsWith('| '))
    }
    expect(header('Weight', 'g')).toContain('| Weight (g) |')
    expect(header('Charge time', 'h')).toContain('| Charge time (h) |')
    expect(header('Price per piece (ct)', 'ct')).toContain('| Price per piece (ct) |')
    expect(header('Gewicht kg', 'kg')).toContain('| Gewicht kg |')
  })
})
