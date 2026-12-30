import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { splitAnswer, startForAi } from '../src/domain/ai-export'
import { evaluate, withBudget } from '../src/domain/requirements'
import { planRule, planRules } from '../src/domain/start'
import type { Formatters } from '../src/i18n'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { analyzeGrids, buildBundles, parseRuleText, ruleHolds } from '../src/import/excel'
import { planMerge, planRequirements } from '../src/import/merge'
import { fieldFromRequirement } from '../src/import/normalize'
import { textToGrids } from '../src/import/table-text'

const fmt = { money: (n) => `€${n}`, date: (s) => s, number: (n) => String(n), dateTime: (s) => s, relative: (s) => s, bytes: (n) => `${n}` } as Formatters

describe('the start request for one’s own AI', () => {
  it('carries what was written, each requirement once with its rule, and asks for the two tables', () => {
    const project = makeProject({ name: 'Travel tripod', description: 'Light, always in the day bag. Ours: https://shop.example/big', budget: 80 })
    const load = makeProperty(project.id, { name: 'Load capacity', type: 'number', unit: 'kg' })
    const rules = withBudget(
      project,
      [
        makeRequirement(project.id, { label: 'Carries our camera', condition: { target: { kind: 'property', propertyId: load.id }, op: 'gte', value: 2 } }),
        makeRequirement(project.id, { label: 'Feels solid', priority: 'wish' }),
      ],
      { max: 'Budget ≤ €80', min: '' },
    )
    const text = startForAi(
      { project, products: [makeProduct(project.id, { url: 'https://shop.example/mini' })], rules, propMap: new Map([[load.id, load]]) },
      en,
      fmt,
    )
    expect(text).toContain('# Travel tripod')
    expect(text).toContain(en.ai.startPrompt)
    expect(text).toContain(en.ai.linkRule)
    expect(text).toContain('Light, always in the day bag. Ours: https://shop.example/big')
    expect(text).toContain('- [Must have] Budget ≤ €80\n- [Must have] Carries our camera – Load capacity (kg) ≥ 2\n- [Nice to have] Feels solid\n')
    expect(text.match(/€80/g)).toHaveLength(1)
    expect(text).toContain('https://shop.example/mini')
    expect(text).toContain('| Priority | Requirement | Rule | Description |')
    expect(text).toContain(`| ${en.field.url} | Brand | Model | Price | … |`)
  })
})

/** An answer in the asked format, as an AI writes it: prose, two tables, questions. */
const answerEn = `Here is a start.

| Priority | Requirement | Rule | Description |
| --- | --- | --- | --- |
| Must | Carries at least 2 kg | Load capacity (kg) >= 2 | camera and lens weigh 1.4 kg |
| Must | Price | Price <= 80 | |
| Important | Short when packed | Packed length (cm) <= 35 | |
| Wish | Holds a phone too | | |

| Link | Brand | Model | Price | Load capacity (kg) | Packed length (cm) |
| --- | --- | --- | --- | --- | --- |
| https://shop.example/grip-3 | Gripa | Flex 3 | 63 | 3 | 30.5 |
| https://shop.example/octo-2 | Octo | Two | 26 | 2 | 31 |

Which lens do you use most?`

describe('an answer to the start request, read back', () => {
  it('gives the requirements with their rules', () => {
    const reqs = planRequirements(textToGrids(answerEn), [])
    expect(reqs.map((r) => [r.priority, r.label])).toEqual([
      ['must', 'Carries at least 2 kg'],
      ['must', 'Price'],
      ['wish', 'Short when packed'],
      ['wish', 'Holds a phone too'],
    ])
    expect(reqs[0].condition).toEqual({ propertyName: 'Load capacity (kg)', op: 'gte', value: 2 })
    expect(reqs[0].description).toBe('camera and lens weigh 1.4 kg')
    expect(reqs[1].condition).toEqual({ propertyName: null, op: 'lte', value: 80 })
    expect(reqs[3].condition).toBeNull()
  })

  it('is counted as products and requirements, its prose kept', () => {
    const parts = splitAnswer(answerEn)
    expect([parts.rows, parts.requirements]).toEqual([2, 4])
    expect(parts.prose).toBe('Here is a start.\n\nWhich lens do you use most?')
  })

  it('leaves out requirements the comparison already has', () => {
    expect(planRequirements(textToGrids(answerEn), [makeRequirement('c', { label: 'carries at least 2 KG' })]).map((r) => r.label)).not.toContain(
      'Carries at least 2 kg',
    )
  })

  it('gives the products with new fields for the values the rules check', () => {
    const plan = planMerge(textToGrids(answerEn), [], [])!
    expect(plan.items.map((i) => [i.kind, i.incoming.brand, i.incoming.price, i.incoming.url])).toEqual([
      ['new', 'Gripa', 63, 'https://shop.example/grip-3'],
      ['new', 'Octo', 26, 'https://shop.example/octo-2'],
    ])
    expect(plan.newFields.map((f) => [f.name, f.type, f.unit])).toEqual([
      ['Load capacity', 'number', 'kg'],
      ['Packed length', 'number', 'cm'],
    ])
  })

  it('reads the German answer the same way', () => {
    const answerDe = `| Priorität | Anforderung | Regel | Beschreibung |
| --- | --- | --- | --- |
| Muss | Trägt mindestens 2 kg | Traglast (kg) >= 2 | |
| Ausschluss | Kugelkopf aus Plastik | | |

| Produktlink | Hersteller / Marke | Modell / Produktname | Preis | Traglast (kg) |
| --- | --- | --- | --- | --- |
| https://shop.example/grip-3 | Gripa | Flex 3 | 63 | 3 |`
    expect(planRequirements(textToGrids(answerDe), []).map((r) => [r.priority, r.condition?.propertyName ?? null])).toEqual([
      ['must', 'Traglast (kg)'],
      ['exclusion', null],
    ])
    expect(planMerge(textToGrids(answerDe), [], [])!.newFields.map((f) => f.name)).toEqual(['Traglast'])
    expect(startForAi({ project: makeProject({ name: 'Stativ' }), products: [], rules: [], propMap: new Map() }, de, fmt)).toContain(
      '| Priorität | Anforderung | Regel | Beschreibung |',
    )
  })
})

describe('an answer as a chat AI really writes it', () => {
  // Shape of a real answer (invented products): links as [Shop](url?utm_source=…), prices with a
  // decimal comma, and a rule with "=" that mixes up rows.
  const answer = `## Anforderungen

| Priorität | Anforderung | Regel | Beschreibung |
| --- | --- | --- | --- |
| Muss | Ausreichende Tragfähigkeit | Traglast (kg) >= 2 | für Kamera und Objektiv |
| Muss | Kompaktes Transportmaß | Packmaß (cm) = 3 | Reserve für größere Objektive |

## Produktvorschläge

| Produktlink | Hersteller / Marke | Modell / Produktname | Preis | Traglast (kg) | Packmaß (cm) |
| --- | --- | --- | --- | --- | --- |
| [Shop A](https://www.shop-a.example/gripa-flex-3.html?utm_source=chatgpt.com) | Gripa | Flex 3 | 79,00 | 3 | 30,5 |
| [Shop B](https://shop-b.example/p/octo-two?utm_source=chatgpt.com) | Octo | Two | 29,69 | 2 | 31 |
`

  it('keeps a requirement with an exact number, but checks it by hand', () => {
    const reqs = planRequirements(textToGrids(answer), [])
    expect(reqs.map((r) => [r.label, r.condition])).toEqual([
      ['Ausreichende Tragfähigkeit', { propertyName: 'Traglast (kg)', op: 'gte', value: 2 }],
      ['Kompaktes Transportmaß', null],
    ])
  })

  it('takes links without tracking, the shop as retailer and decimal commas as numbers', () => {
    const items = planMerge(textToGrids(answer), [], [])!.items
    expect(items.map((i) => [i.incoming.url, i.incoming.retailer, i.incoming.price])).toEqual([
      ['https://www.shop-a.example/gripa-flex-3.html', 'shop-a.example', 79],
      ['https://shop-b.example/p/octo-two', 'shop-b.example', 29.69],
    ])
  })

  it.each([
    [
      'en',
      en,
      ['at most 7, at most 3 of them Must have', 'Up to 8 products', 'without asking us anything first', 'both complete tables again', 'one code block'],
    ],
    [
      'de',
      de,
      ['höchstens 7, davon höchstens 3 Muss', 'Bis zu 8 Produkte', 'ohne uns vorher etwas zu fragen', 'beiden vollständigen Tabellen', 'einem Codeblock'],
    ],
  ])('is asked for with a name alone, in one go and with few criteria (%s)', (_lang, m, asked) => {
    const text = startForAi({ project: makeProject({ name: 'Stativ' }), products: [], rules: [], propMap: new Map() }, m, fmt)
    for (const words of asked) expect(text).toContain(words)
    expect(text).not.toContain(`## ${m.product.requirements}`)
  })

  it.each([
    ['en', en],
    ['de', de],
  ])('shows rules by examples that Propario checks by itself (%s)', (_lang, m) => {
    const line = m.ai.startFormat.split('\n').find((l) => l.includes('USB-C'))!
    const rules = [...line.matchAll(/[“„]([^“”„]+)[”“]/g)].map(([, rule]) => rule)
    expect(rules).toHaveLength(4)
    expect(
      planRules(
        rules.map((rule) => ({ label: 'x', rule, condition: parseRuleText(rule) })),
        [],
      ).byHand.size,
    ).toBe(0)
  })

  it('may have its tables right below each other', () => {
    const grids = textToGrids(answerEn.replace(/\n\n(?=\|)/g, '\n'))
    expect(grids).toHaveLength(textToGrids(answerEn).length)
    expect(grids.map((g) => g.length)).toEqual(textToGrids(answerEn).map((g) => g.length))
  })

  it('keeps every product of a table with lines of dashes in it', () => {
    const models = (...rows: string[]) =>
      textToGrids(['| Model | Price | Weight (g) |', '| --- | --- | --- |', ...rows].join('\n')).map((g) => g.slice(1).map((r) => r[0]?.w))
    const [a, b, c] = ['| Ada | 1 | 10 |', '| Bo | 2 | 20 |', '| Cleo | 3 | 30 |']
    expect(models(a, b, '| --- | --- | --- |', c)).toEqual([['Ada', 'Bo', 'Cleo']])
    expect(models(a, b, '| --- | --- | --- |')).toEqual([['Ada', 'Bo']])
    expect(models(a, '| --- |', b, '| -- | -- | -- |', c)).toEqual([['Ada', 'Bo', 'Cleo']])
  })

  it('takes no product for the next header, and a header said twice for one', () => {
    const read = (text: string) => textToGrids(text).map((g) => g.slice(1).map((r) => r[0]?.w))
    const linked = (n: string) => `| ${n} | 1 | [Shop](https://shop.example/${n}) | [Link](https://maker.example/${n}) |`
    const head = '| Model | Price | Shop | Link |\n| --- | --- | --- | --- |'
    expect(read([head, linked('A'), linked('B'), '| --- | --- | --- | --- |', linked('C')].join('\n'))).toEqual([['A', 'B', 'C']])
    expect(read([head, linked('A'), head, linked('B')].join('\n'))).toEqual([['A', 'B']])
    expect(
      read('| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Price | Price (max. 100 €) |\n| --- | --- | --- |\n| Must | Quiet | |'),
    ).toEqual([['Must', 'Must']])
    expect(read('| Priority | Requirement |\n| --- | --- |\n| Must | Quiet |\n| Model | Price |\n| --- | --- |\n| A | 1 |')).toEqual([['Must'], ['A']])
  })

  it('reads a line of very many spaces in a moment', () => {
    const started = performance.now()
    textToGrids(`| Model | Price |\n| --- | --- |\n| Ada | 1 |\n${' '.repeat(200_000)}x\n|${' '.repeat(200_000)}x`)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('says a rule only when it is a whole one', () => {
    const depth = makeProperty('c', { name: 'Tiefe', type: 'number', unit: 'mm' })
    const half = makeRequirement('c', { label: 'Half', condition: { target: { kind: 'property', propertyId: depth.id }, op: 'lte' } })
    const text = startForAi({ project: makeProject({ name: 'Cabinet' }), products: [], rules: [half], propMap: new Map([[depth.id, depth]]) }, en, fmt)
    expect(text).toContain('- [Must have] Half\n')
  })

  it('may come in a code block, which is no part of its words', () => {
    const fenced = answer.replace('## Anforderungen', 'Kurz:\n\n```markdown').replace(/$/, '```\nPasst das?')
    expect(splitAnswer(fenced)).toMatchObject({ rows: 2, requirements: 2 })
    expect(splitAnswer(fenced).prose).not.toContain('`')
  })

  it('does not double the budget, but keeps another price limit', () => {
    const table = (rule: string) => textToGrids(`| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must | Affordable | ${rule} |\n| Must | Quiet | |`)
    const budget = withBudget(makeProject({ budget: 100 }), [], { max: 'Budget ≤ €100', min: '' })
    const labels = (rule: string, rules = budget) => planRequirements(table(rule), rules).map((r) => r.label)
    expect(labels('Price <= 100')).toEqual(['Quiet'])
    expect(labels('Price <= 80')).toEqual(['Affordable', 'Quiet'])
    expect(labels('Price >= 100')).toEqual(['Affordable', 'Quiet'])
    expect(labels('Price <= 100', [])).toEqual(['Affordable', 'Quiet'])
    // Only a limit that counts at least as much makes another superfluous.
    const budgetAs = (priority: 'avoid' | 'exclusion' | 'wish') =>
      withBudget(makeProject({ budget: 100, budgetPriority: priority }), [], { max: 'Budget ≤ €100', min: '' })
    expect(labels('Price <= 100', budgetAs('avoid'))).toEqual(['Affordable', 'Quiet'])
    expect(labels('Price <= 100', budgetAs('wish'))).toEqual(['Affordable', 'Quiet'])
    expect(labels('Price <= 100', budgetAs('exclusion'))).toEqual(['Affordable', 'Quiet'])
    expect(planRequirements(textToGrids('| Priority | Requirement |\n| --- | --- |\n| Must | Price at most 100 |'), budget)).toEqual([])
  })
})

describe('the check a requirement gets', () => {
  it('finds the field a column finds, by its meaning', () => {
    const field = (name: string, type: 'number' | 'text', unit = '') => makeProperty('c', { name, type, unit })
    const depth = field('Tiefe', 'number', 'mm')
    const colour = field('Farbe', 'text')
    expect(planRule('Depth at most 35 cm', null, [depth])).toMatchObject({ target: { id: depth.id }, value: 350 })
    expect(planRule('Black', parseRuleText('Colour = black'), [colour])).toMatchObject({ target: { id: colour.id } })
    // Of two, the first: the column's values go there.
    const all = [field('Gesamttiefe', 'number', 'mm'), field('Tiefe', 'number', 'cm')]
    expect(planRule('Compact', parseRuleText('Depth (cm) <= 35'), all)).toMatchObject({ target: { id: all[0].id }, value: 350 })
  })

  const load = makeProperty('c', { name: 'Load capacity', type: 'number', unit: 'kg' })

  it('uses the field the rule names, with or without its unit', () => {
    expect(planRule('Carries 2 kg', { propertyName: 'Load capacity (kg)', op: 'gte', value: 2 }, [load])).toEqual({
      target: { kind: 'field', id: load.id },
      op: 'gte',
      value: 2,
    })
  })

  it('asks for a new number field when the comparison has none, and checks the price as the price', () => {
    expect(planRule('Short', { propertyName: 'Packed length (cm)', op: 'lte', value: 35 }, [load])?.target).toEqual({
      kind: 'newField',
      name: 'Packed length',
      unit: 'cm',
      type: 'number',
    })
    expect(planRule('Price', { propertyName: null, op: 'lte', value: 80 }, [])?.target).toEqual({ kind: 'price' })
    expect(planRule('Preis max. 100', null, [])).toEqual({ target: { kind: 'price' }, op: 'lte', value: 100 })
  })

  describe('takes a limit in the unit of its field', () => {
    const mm = makeProperty('c', { name: 'Tiefe', type: 'number', unit: 'mm' })
    const cm = makeProperty('c', { name: 'Tiefe', type: 'number', unit: 'cm' })
    const named = makeProperty('c', { name: 'Tiefe (mm)', type: 'number' })
    const typed = (label: string, fields = [mm], unit = '') => planRule(label, null, fields, unit)
    const pasted = (rule: string, fields = [mm]) => planRule('x', parseRuleText(rule), fields)

    it('typed and pasted, so that 320 mm is met and 580 mm is not', () => {
      const depth = makeProperty('c', { name: 'Depth', type: 'number', unit: 'mm' })
      const rules = [
        [depth, typed('Depth at most 35 cm', [depth])],
        [depth, typed('Depth at most 35', [depth], 'cm')],
        [depth, pasted('Depth <= 35 centimeters', [depth])],
        [depth, pasted('Depth (cm) <= 35', [depth])],
        [depth, pasted('Depth <= 35 cm', [depth])],
        [mm, typed('Tiefe max. 35 cm')],
        [mm, typed('Tiefe höchstens 0,35 m')],
        [mm, typed('Tiefe max. 350')],
        [mm, pasted('Tiefe (cm) ≤ 35')],
        [mm, pasted('Tiefe ≤ 35 Zentimeter')],
        [named, typed('Tiefe max. 35 cm', [named])],
        [named, pasted('Tiefe (cm) <= 35', [named])],
      ] as const
      for (const [field, rule] of rules) {
        expect(rule).toEqual({ target: { kind: 'field', id: field.id }, op: 'lte', value: 350 })
        const req = makeRequirement('c', { priority: 'must', condition: { target: { kind: 'property', propertyId: field.id }, op: 'lte', value: rule!.value } })
        const result = (n: number) => evaluate(req, makeProduct('c', { values: { [field.id]: n } }), new Map([[field.id, field]]))
        expect([result(320), result(580)]).toEqual(['pass', 'fail'])
      }
    })

    it('checked by hand when the units do not belong together', () => {
      for (const label of ['Tiefe max. 35 kg', 'Tiefe max. 14 Zoll']) expect(typed(label)).toBeNull()
      for (const rule of ['Tiefe (kg) <= 35', 'Tiefe <= 35 kg', 'Tiefe <= 14 inches', 'Tiefe (Zoll) <= 14']) expect(pasted(rule)).toBeNull()
      expect(planRules([{ label: 'x', condition: parseRuleText('Tiefe (kg) <= 35') }], [mm]).byHand).toEqual(new Set([0]))
    })

    it('of two fields with one name, the one in its own unit', () => {
      expect(typed('Tiefe max. 35 cm', [mm, cm])).toMatchObject({ target: { id: cm.id }, value: 35 })
      expect(pasted('Tiefe (cm) <= 35', [mm, cm])).toMatchObject({ target: { id: cm.id }, value: 35 })
    })

    it('also in a workbook that brings the field and the requirement', () => {
      const conditionFor = (label: string, rule = '', details = '') => {
        const [products, reqs] = textToGrids(`Marke;Modell;Preis;Tiefe (mm)\nNordhaus;Arvika;499;320\nLund;Bo;399;580`).concat(
          textToGrids(`Priorität;Anforderung;Regel;Details\nMuss;${label};${rule};${details}`),
        )
        return buildBundles(analyzeGrids({ Schrank: products, Anforderungen: reqs }, 'Schrank.xlsx', { people: [] }))[0].requirements[0].condition
      }
      expect(conditionFor('Tiefe max. 35 cm')).toMatchObject({ op: 'lte', value: 350 })
      expect(conditionFor('Flach', 'Tiefe <= 35 cm')).toMatchObject({ op: 'lte', value: 350 })
      expect(conditionFor('Tiefe max. 35 kg')).toBeNull()
      expect(conditionFor('Maximale Tiefe', '', '"max. 800, Kabel 2 m"')).toMatchObject({ value: 800 })
    })

    it('in a workbook, a unit word in a column keeps its columns apart, and a description is no unit', () => {
      const ruleOf = (label: string, details: string, ...headers: string[]) => {
        const [products] = textToGrids(`Marke;Modell;Preis;${headers.join(';')}\nNordhaus;Arvika;499;5;600\nLund;Bo;399;8;700`)
        const [reqs] = textToGrids(`Priorität;Anforderung;Details\nMuss;${label};${details}`)
        const [b] = buildBundles(analyzeGrids({ Schrank: products, Anforderungen: reqs }, 'Schrank.xlsx', { people: [] }))
        const c = b.requirements[0].condition
        return c && [b.properties.find((p) => c.target.kind === 'property' && p.id === c.target.propertyId)?.name, c.value]
      }
      expect(ruleOf('Akku mindestens 500 Watt', '', 'Akku Stunden', 'Akku Watt')).toEqual(['Akku Watt', 500])
      expect(ruleOf('Breite max. 800', 'wegen der Nische', 'Höhe (mm)', 'Breite (mm)')).toEqual(['Breite', 800])
      expect(ruleOf('Akku mindestens 500 Watt', '', 'Preis pro Stück', 'Akku Stunden')).toBeNull()
      expect(ruleOf('Breite max. 80', '190 cm hoch', 'Höhe (cm)', 'Breite (cm)')).toEqual(['Breite', 80])
      expect(ruleOf('Breite max. 80 Zentimeter', '', 'Höhe (mm)', 'Breite (mm)')).toEqual(['Breite', 800])
    })

    it('in a workbook by the unit its column has when it is saved, and the preview says what will not hold', () => {
      const [products] = textToGrids('Marke;Modell;Preis;Tiefe (mm);Leistung (W)\nNordhaus;Arvika;499;32;500\nLund;Bo;399;58;700')
      const [reqs] = textToGrids('Priorität;Anforderung;Regel\nMuss;Tiefe max. 65 cm;\nMuss;Stark;Leistung >= 500 Watt\nMuss;Schwer;Tiefe >= 5 kg')
      const draft = analyzeGrids({ Schrank: products, Anforderungen: reqs }, 'Schrank.xlsx', { people: [] })
      const columns = draft.sheets[0].columns
      expect(draft.sheets[1].requirements.map((r) => ruleHolds(r.condition!, columns))).toEqual([true, true, false])
      columns.find((c) => c.propertyName === 'Tiefe')!.unit = 'cm'
      expect(buildBundles(draft)[0].requirements.map((r) => r.condition?.value)).toEqual([65, 500, undefined])
    })

    it('not on a field whose name only ends like a unit', () => {
      const field = (name: string, unit = 'cm') => makeProperty('c', { name, type: 'number', unit })
      const height = field('Höhe')
      for (const other of ['Höhe min', 'Höhe L']) {
        for (const fields of [
          [field(other), height],
          [height, field(other)],
        ]) {
          expect(typed('Höhe max. 120 cm', fields)).toMatchObject({ target: { id: height.id }, value: 120 })
          expect(pasted('Höhe (cm) <= 120', fields)).toMatchObject({ target: { id: height.id }, value: 120 })
        }
        expect(pasted('Höhe (cm) <= 120', [field(other)])).toMatchObject({ target: { kind: 'newField', name: 'Höhe' } })
        const own = field(other)
        expect(pasted(`${other} (cm) <= 120`, [height, own])).toMatchObject({ target: { id: own.id }, value: 120 })
        expect(pasted(`${other} <= 120`, [height, own])).toMatchObject({ target: { id: own.id }, value: 120 })
      }
    })

    it('with the unit of its own number, never of a later one', () => {
      expect(typed('Tiefe max. 800 (0,8 m)')).toMatchObject({ value: 800 })
      expect(typed('Tiefe max. 60 (0,6 m)', [cm])).toMatchObject({ value: 60 })
      expect(typed('Tiefe max. 800 – 0,8 m')).toMatchObject({ value: 800 })
      expect(typed('Tiefe max. 40–60 cm')).toMatchObject({ value: 400 })
      expect(planRule('Tiefe max. 1.200 – 2 m', null, [mm], '', ',')).toMatchObject({ value: 1200 })
      expect(planRule('Tiefe max. 800–1.200 mm', null, [cm], '', ',')).toMatchObject({ value: 80 })
      expect(fieldFromRequirement('Tiefe max. 80', '190 cm hoch')).toMatchObject({ name: 'Tiefe', value: 80 })
      for (const end of ['!', '*', '/600 mm']) expect(typed(`Tiefe max. 60 cm${end}`)).toMatchObject({ value: 600 })
      expect(typed('Tiefe max. 1 200 mm', [cm])).toMatchObject({ value: 120 })
      expect(typed('Tiefe max. 35 Zentimeter')).toMatchObject({ target: { id: mm.id }, value: 350 })
      expect(typed('Tiefe max. 35 Zentimeter', [])).toMatchObject({ target: { kind: 'newField', name: 'Tiefe', unit: 'cm' }, value: 35 })
      expect(typed('Mindestens 5 Stunden', [])).toMatchObject({ target: { kind: 'newField', name: 'Stunden' }, value: 5 })
      expect(typed('Tiefe max. 14 inches')).toBeNull()
      for (const name of ['Kosten pro Stunde', 'Akku Stunden']) {
        const field = makeProperty('c', { name, type: 'number' })
        expect(typed(`${name} max. 5`, [field])).toMatchObject({ target: { id: field.id }, value: 5 })
        expect(typed('Akku mindestens 5 Stunden', [field])?.target.kind).toBe(name === 'Akku Stunden' ? 'field' : 'newField')
      }
    })

    it('on a field without a unit only when no other fits, and a new field keeps the unit', () => {
      const none = makeProperty('c', { name: 'Tiefe', type: 'number' })
      expect(pasted('Tiefe (cm) <= 35', [none, cm])).toMatchObject({ target: { id: cm.id }, value: 35 })
      expect(pasted('Tiefe (cm) <= 35', [none, mm])).toMatchObject({ target: { id: mm.id }, value: 350 })
      expect(pasted('Tiefe (cm) <= 35', [none])).toMatchObject({ target: { id: none.id }, value: 35 })
      expect(pasted('Tiefe <= 35 Zentimeter', [])).toMatchObject({ target: { kind: 'newField', unit: 'cm' }, value: 35 })
    })

    it('as it is where the field names the same unit in other words, or none', () => {
      const field = (unit: string) => makeProperty('c', { name: 'Wert', type: 'number', unit })
      for (const [label, unit] of [
        ['Wert max. 40 l', 'Liter'],
        ['Wert max. 40 dB(A)', 'dB'],
        ['Wert max. 40 m²', 'm²'],
        ['Wert max. 40 kWh/a', 'kWh/a'],
        ['Wert max. 40 kg', ''],
        ['Wert max. 40 EUR', '€'],
      ])
        expect(typed(label, [field(unit)]), label).toMatchObject({ target: { kind: 'field' }, value: 40 })
      expect(pasted('Wert <= 40 rpm', [field('rpm')])).toMatchObject({ target: { kind: 'field' }, value: 40 })
    })
  })

  it('reads the words when there is no rule, and stays manual without a number', () => {
    expect(planRule('Breite max. 60 cm', null, [])?.target).toEqual({ kind: 'newField', name: 'Breite', unit: 'cm', type: 'number' })
    expect(planRule('Holds a phone too', null, [])).toBeNull()
  })
})
