import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { splitAnswer, startForAi } from '../src/domain/ai-export'
import { evaluate } from '../src/domain/requirements'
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
  it('carries what was written and asks for the two tables', () => {
    const project = makeProject({ name: 'Travel tripod', description: 'Light, always in the day bag. Ours: https://shop.example/big', budget: 80 })
    const text = startForAi({ project, products: [makeProduct(project.id, { url: 'https://shop.example/mini' })], rules: [], propMap: new Map() }, en, fmt)
    expect(text).toContain('# Travel tripod')
    expect(text).toContain(en.ai.startPrompt)
    expect(text).toContain(en.ai.linkRule)
    expect(text).toContain('Light, always in the day bag. Ours: https://shop.example/big')
    expect(text).toContain('Budget: ≤ €80')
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

  it('asks for up to 10 products, limits as <= or >=, and a check of each must rule', () => {
    const text = startForAi({ project: makeProject({ name: 'Stativ', description: 'leicht' }), products: [], rules: [], propMap: new Map() }, de, fmt)
    expect(text).toContain('bis zu 10 Produkte')
    expect(text).toContain('nie =')
    expect(text).toContain('Eine Muss-Regel, die keiner erfüllt, ist zu streng')
  })
})

describe('the check a requirement gets', () => {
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
