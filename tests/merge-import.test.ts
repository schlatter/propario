// @vitest-environment node
import * as XLSX from 'xlsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/db'
import { makeProduct, makeProperty } from '../src/db/factories'
import { addProduct, addProperty, createProject, mergeProducts } from '../src/db/repo'
import { productTable } from '../src/domain/ai-export'
import * as active from '../src/i18n/active'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { analyzeGrids, buildBundles, sheetToGrid } from '../src/import/excel'
import { onlyForNew, planMerge } from '../src/import/merge'
import { textToGrids } from '../src/import/table-text'
import { testServer } from './helpers/server'

const width = makeProperty('p', { name: 'Breite', type: 'number', unit: 'cm' })
const open = makeProperty('p', { name: 'Offene Mitte', type: 'boolean' })
const arvika = makeProduct('p', { brand: 'Nordhaus', model: 'Arvika', price: 499, url: 'https://shop.example/arvika?utm_source=x', values: { [width.id]: 90 } })
const bo = makeProduct('p', { brand: 'Lund', model: 'Bo', gtin: '4006381333931', comments: 'Lieferzeit lang' })
const products = [arvika, bo]
const properties = [width, open]
const planOf = (text: string) => planMerge(textToGrids(text), products, properties)

describe('tables as text', () => {
  it('finds a Markdown table inside prose, with links, emphasis and escaped pipes', () => {
    const [grid] = textToGrids(
      'Gern, hier die Tabelle:\n\n| Modell | Preis | Notiz |\n|:--|--:|---|\n| **Arvika** | 499 € | a \\| b |\n| [Bo](https://shop.example/bo) | | |\n\nViel Erfolg!',
    )
    expect(grid.map((r) => r.map((c) => c?.w ?? ''))).toEqual([
      ['Modell', 'Preis', 'Notiz'],
      ['Arvika', '499 €', 'a | b'],
      ['Bo', '', ''],
    ])
    expect(grid[2][0]?.link).toBe('https://shop.example/bo')
  })

  it('reads CSV with semicolons and quotes, tab-separated text and JSON', () => {
    const csv = textToGrids('﻿Modell;Preis;Kommentar\r\nArvika;1.299,00;"sagt ""gut""; schön"\r\nBo;;"zwei\nZeilen"')[0]
    expect(csv[1].map((c) => c?.w ?? '')).toEqual(['Arvika', '1.299,00', 'sagt "gut"; schön'])
    expect(csv[2][2]?.w).toBe('zwei\nZeilen')
    expect(textToGrids('Modell\tPreis\nArvika\t499')[0][1][1]?.w).toBe('499')
    const json = textToGrids('```json\n{"products":[{"Modell":"Arvika","Preis":499},{"Modell":"Bo","Breite":80}]}\n```')[0]
    expect(json[0].map((c) => c?.w)).toEqual(['Modell', 'Preis', 'Breite'])
    expect(json[2][2]?.v).toBe(80)
    expect(textToGrids('Nur ein Satz, keine Tabelle.')).toEqual([])
  })
})

describe('a new comparison from a text table', () => {
  it('imports CSV like an Excel sheet, named after the file', () => {
    const grids = Object.fromEntries(textToGrids('Modell;Preis;Breite (cm)\nArvika;499;90\nBo;1.299,00;120').map((g) => ['Regale', g]))
    const [bundle] = buildBundles(analyzeGrids(grids, 'Regale.csv', { people: [] }))
    expect(bundle.project.name).toBe('Regale')
    expect(bundle.products.map((p) => [p.model, p.price])).toEqual([
      ['Arvika', 499],
      ['Bo', 1299],
    ])
    expect(bundle.properties[0]).toMatchObject({ name: 'Breite', unit: 'cm', type: 'number' })
  })
})

describe('merging a table into a comparison', () => {
  it('knows the comparison’s fields as columns: a name and fields are enough', () => {
    const plan = planOf('Modell,Breite (cm),Offene Mitte\nArvika,95,ja\nCarl,80,nein')!
    expect(plan.items.map((i) => [i.incoming.model, i.kind])).toEqual([
      ['Arvika', 'update'],
      ['Carl', 'new'],
    ])
    expect(plan.items[0].patch.values).toEqual({ [width.id]: 95, [open.id]: true })
    // One field of the comparison is enough, and new columns come along.
    expect(planOf('Modell,Breite (mm),Farbe\nArvika,950,rot')!.items[0].patch.values?.[width.id]).toBe(95)
  })

  it('still wants a column that names the product, and one more it knows', () => {
    expect(planOf('Breite (cm),Offene Mitte\n95,ja')).toBeNull()
    expect(planOf('Modell,Farbe,Holz\nArvika,rot,Eiche')).toBeNull()
  })

  it('reads its own export back without a change, in both languages', () => {
    for (const m of [de, en]) {
      const plan = planOf(productTable({ products, properties }, m).join('\n'))
      expect(plan?.items.map((i) => i.kind)).toEqual(['same', 'same'])
      expect(plan?.newFields).toEqual([])
    }
  })

  it('updates the products it finds by link, GTIN or name, and adds the others', () => {
    const plan = planOf(
      [
        '| Link | Marke | Modell | Preis | Breite (mm) | Offene Mitte | Material |',
        '|---|---|---|---|---|---|---|',
        '| https://shop.example/arvika | | | 459 | 900 | ja | |',
        '| | Lund | Bo | | 800 | | Eiche |',
        '| https://shop.example/cleo | Lund | Cleo | 799 | 1000 | nein | Buche |',
      ].join('\n'),
    )!
    const [a, b, c] = plan.items
    // Same link despite the tracking parameter; millimetres converted into the field's centimetres.
    expect(a).toMatchObject({ kind: 'update', existing: arvika, patch: { price: 459, values: { [open.id]: true } } })
    expect(b.existing).toBe(bo)
    expect(b.patch.values).toEqual({ [width.id]: 80, 'new:6': 'Eiche' })
    expect(c).toMatchObject({ kind: 'new', incoming: { model: 'Cleo', price: 799, url: 'https://shop.example/cleo' } })
    expect(c.incoming.values).toEqual({ [width.id]: 100, [open.id]: false, 'new:6': 'Buche' })
    expect(plan.newFields).toEqual([expect.objectContaining({ key: 'new:6', name: 'Material', type: 'text' })])
  })

  it('never clears a value and adds to texts instead of replacing them', () => {
    const plan = planOf('| Modell | Preis | Kommentar | Breite |\n|---|---|---|---|\n| Arvika | | | |\n| Bo | | Gibt es auch in Weiß | |')!
    expect(plan.items[0].kind).toBe('same')
    expect(plan.items[1].patch).toEqual({ comments: 'Lieferzeit lang\nGibt es auch in Weiß' })
    // Saying the same again is no change.
    expect(planOf('| Modell | Kommentar |\n|---|---|\n| Bo | lieferzeit lang |')!.items[0].kind).toBe('same')
  })

  it('finds a product by GTIN and by model alone when the table has no brand', () => {
    const plan = planOf('| GTIN | Modell | Preis |\n|---|---|---|\n| 4006381333931 | Bo 2 | 199 |\n|  | Arvika | 479 |')!
    expect(plan.items.map((i) => i.existing)).toEqual([bo, arvika])
    expect(plan.items[0].patch).toMatchObject({ model: 'Bo 2', price: 199 })
  })

  it('says so when there is no product table', () => {
    expect(planOf('Arvika ist am besten, weil es am günstigsten ist.')).toBeNull()
  })
})

describe('columns that decide about a product', () => {
  const table = (head: string, row: string) => textToGrids(`| ${head} |\n${'|---'.repeat(head.split('|').length)}|\n| ${row} |`)
  const en = table(
    'Model | Price | Selection | Reason for exclusion | Rank | Purchased | Purchase price | Found by',
    'Dora | 299 | excluded | too wide | 2 | 2026-05-01 | 250 | Ada',
  )
  const de = table(
    'Modell | Preis | Auswahl | Ausschlussgrund | Rang | Gekauft | Kaufpreis | Gefunden von',
    'Dora | 299 | ausgeschlossen | zu breit | 2 | ja | 250 | Ada',
  )

  it('count in the person’s own table', () => {
    for (const grids of [en, de])
      expect(planMerge(grids, [], [])!.items[0].incoming).toMatchObject({
        candidate: 'excluded',
        favoriteRank: 2,
        purchase: { status: 'purchased', price: 250 },
        foundBy: 'Ada',
      })
  })

  it('change nothing in an AI’s answer, neither on a new product nor on one that is there, and are named', () => {
    const blank = makeProduct('')
    for (const grids of [en, de]) {
      const plan = planMerge(grids, [], [], true)!
      const { candidate, favorite, favoriteRank, exclusionReason, purchase, foundBy, extra, price } = plan.items[0].incoming
      expect({ candidate, favorite, favoriteRank, exclusionReason, purchase, foundBy, extra }).toEqual({
        candidate: blank.candidate,
        favorite: blank.favorite,
        favoriteRank: blank.favoriteRank,
        exclusionReason: blank.exclusionReason,
        purchase: blank.purchase,
        foundBy: blank.foundBy,
        extra: blank.extra,
      })
      expect(price).toBe(299)
      expect(plan.columns.map((c) => c.kind)).toEqual(['builtin', 'builtin', ...Array(6).fill('decision')])
      const there = makeProduct('c', { model: 'Dora', price: 299 })
      expect(planMerge(grids, [there], [], true)!.items[0].kind).toBe('same')
    }
    for (const word of ['favourite', 'top', 'yes', 'checked'])
      expect(planMerge(table('Model | Price | Shortlist', `Dora | 299 | ${word}`), [], [], true)!.items[0].incoming).toMatchObject({ candidate: 'open' })
  })

  it('leave nothing of an AI’s answer behind: no second column as a field, no link, and the product stays', () => {
    const two = planMerge(
      table('Model | Price | Selection | Shortlist | Purchased | Purchase date', 'Dora | 299 | excluded | yes | yes | 2026-05-01'),
      [],
      [],
      true,
    )!
    expect(two.newFields).toEqual([])
    expect(two.columns.filter((c) => c.kind === 'decision')).toHaveLength(4)
    const linked = planMerge(table('Model | Price | Selection', 'Dora | 299 | [excluded](https://shop.example/x)'), [], [], true)!
    expect(linked.items[0].incoming.links).toEqual([])
    expect(planMerge(table('Link | Rank', 'https://shop.example/dora | 1'), [], [], true)!.items).toHaveLength(1)
    // A row with nothing but decisions is no product.
    const empty = textToGrids('| Model | Price | Rank | Selection |\n|---|---|---|---|\n| Dora | 299 | 1 | |\n| | | 2 | excluded |')
    expect(planMerge(empty, [], [], true)!.items).toHaveLength(1)
  })

  it('are the only thing left out: a person’s own table keeps its rows and links', () => {
    const nr = makeProperty('c', { name: 'Nr', type: 'number' })
    const rows = textToGrids('| Nr | Model | Link |\n|---|---|---|\n| 7 | Dora | https://shop.example/d |\n| 8 | | https://shop.example/e |')
    expect(planMerge(rows, [], [nr])!.items).toHaveLength(2)
    const total = makeProperty('c', { name: 'Total', type: 'number', formula: { a: 'price', op: '*', b: 'price', factor: 1 } })
    const sums = textToGrids('| Model | Price | Total |\n|---|---|---|\n| Dora | 299 | 5 |\n| | 1200 | 45 |')
    expect(planMerge(sums, [], [total])!.items).toHaveLength(1)
    const linked = textToGrids('| Nr | Model | Price |\n|---|---|---|\n| [1](https://shop.example/d) | Dora | 299 |')
    expect(planMerge(linked, [], [])!.items[0].incoming.links).toEqual(['https://shop.example/d'])
    expect(buildBundles(analyzeGrids({ Liste: linked[0] }, 'Liste.xlsx', { people: [] }))[0].products[0].links).toEqual(['https://shop.example/d'])
  })

  it('say when only a new product takes them over', () => {
    expect(['purchaseDate', 'purchasePrice', 'foundBy'].every(onlyForNew)).toBe(true)
    expect(['candidate', 'favoriteRank', 'exclusionReason', 'price', 'model'].some(onlyForNew)).toBe(false)
  })

  it('are read as what they are when the comparison has a field of that name', () => {
    const rank = makeProperty('c', { name: 'Rank', type: 'number' })
    const plan = planMerge(en, [], [rank], true)!
    expect(plan.items[0].incoming.values).toEqual({ [rank.id]: 2 })
  })
})

describe('units of a column', () => {
  const planUnit = (header: string, cell: string) => planOf(`| Modell | ${header} |\n|---|---|\n| Arvika | ${cell} |\n| Neu | ${cell} |`)!
  it('converts into the field, and leaves out a column whose unit does not belong to it', () => {
    expect(planUnit('Breite (mm)', '950').items.map((i) => i.incoming.values)).toEqual([{ [width.id]: 95 }, { [width.id]: 95 }])
    for (const [header, cell] of [
      ['Breite (kg)', '95'],
      ['Breite (Zoll)', '95'],
      ['Breite', '95 kg'],
    ]) {
      const plan = planUnit(header, cell)
      expect(plan.columns[1]).toEqual({ header, kind: 'ignore', target: '' })
      expect(plan.items.map((i) => [i.kind, i.incoming.values])).toEqual([
        ['same', {}],
        ['new', {}],
      ])
    }
  })
})

describe('a value with a unit of its own', () => {
  const height = makeProperty('p', { name: 'Höhe', type: 'number', unit: 'cm' })
  const weight = makeProperty('p', { name: 'Gewicht', type: 'number', unit: 'kg' })
  const table = (header: string, cells: string[]) => textToGrids(`Modell;Preis;${header}\n${cells.map((c, i) => `M${i};9;${c}`).join('\n')}`)
  const into = (fields: (typeof height)[], header: string, ...cells: string[]) => {
    const plan = planMerge(table(header, cells), [], fields)!
    return {
      names: plan.newFields.map((f) => f.name),
      units: plan.newFields.map((f) => f.unit),
      values: plan.items.map((i) => Object.values(i.incoming.values)[0]),
    }
  }
  const imported = (header: string, ...cells: string[]) => {
    const [{ properties, products }] = buildBundles(analyzeGrids({ T: table(header, cells)[0] }, 'T.csv', { people: [] }))
    return { units: properties.map((p) => p.unit), values: products.map((p) => Object.values(p.values)[0]) }
  }
  afterEach(() => vi.restoreAllMocks())

  it.each([en, de])('is converted into the field, and lends its unit to no other', (m) => {
    vi.spyOn(active, 'activeDecimal').mockReturnValue(m === de ? ',' : '.')
    expect(into([height], 'Höhe', '146 cm', '1,95 m', '138 cm').values).toEqual([146, 195, 138])
    expect(into([height], 'Höhe', '146', '1.95 m', '138').values).toEqual([146, 195, 138])
    expect(into([height], 'Höhe', '146', '1,95 Meter', '1380 mm').values).toEqual([146, 195, 138])
    expect(into([weight], 'Gewicht', '1,2 kg', '850 g').values).toEqual([1.2, 0.85])
    expect(into([height], 'Höhe', m === de ? '1.950 mm' : '1,950 mm').values).toEqual([195])
    // The header speaks for the numbers that bring none.
    expect(into([height], 'Höhe (mm)', '1460', '1,95 m', '138 cm').values).toEqual([146, 195, 138])
  })

  it('agrees with the others in a field the table creates, and in a new comparison', () => {
    for (const read of [
      (h: string, ...c: string[]) => {
        const { units, values } = into([], h, ...c)
        return { units, values }
      },
      imported,
    ]) {
      expect(read('Höhe', '146 cm', '1,95 m', '138 cm')).toEqual({ units: ['cm'], values: [146, 195, 138] })
      expect(read('Höhe (cm)', '146', '1,95 m', '138')).toEqual({ units: ['cm'], values: [146, 195, 138] })
      expect(read('Gewicht', '1,2 kg', '850 g')).toEqual({ units: ['kg'], values: [1.2, 0.85] })
      // Nothing says what 146 is: no metres, and the metres are not 1.95 of it.
      expect(read('Höhe', '146', '1,95 m', '138')).toEqual({ units: [''], values: [146, '1,95 m', 138] })
      expect(read('Höhe', '146', '1,95 m')).toEqual({ units: [''], values: [146, '1,95 m'] })
      // The last word of a name is no unit where the numbers bring another.
      expect(read('Höhe min', '65 cm', '60 cm')).toEqual({ units: ['cm'], values: [65, 60] })
    }
    expect(into([], 'Höhe min', '65 cm').names).toEqual(['Höhe min'])
    expect(into([], 'Speicher GB', '1 TB', '512 GB', '2 TB')).toEqual({ names: ['Speicher'], units: ['GB'], values: ['1 TB', 512, '2 TB'] })
  })

  it('agrees with the others also where somebody corrects the column in the wizard', () => {
    const corrected = (change: object, ...cells: string[]) => {
      const draft = analyzeGrids({ T: table('Höhe', cells)[0] }, 'T.csv', { people: [] })
      Object.assign(draft.sheets[0].columns.at(-1)!, change)
      return buildBundles(draft)[0].products.map((p) => Object.values(p.values)[0])
    }
    expect(corrected({ unit: 'mm' }, '146 cm', '1,95 m')).toEqual([1460, 1950])
    expect(corrected({ unit: '' }, '146 cm', '138 cm')).toEqual([146, 138])
    expect(corrected({ propertyType: 'number' }, '146 cm', '138 cm', 'k.A.', 'offen')).toEqual([146, 138, 'k.A.', 'offen'])
  })

  it('counts where only the format of a workbook shows it', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Modell', 'Preis', 'Höhe', 'Anteil'],
      ['A', 9, 1.95, 0.8],
    ])
    Object.assign(sheet.C2, { z: '0.00 "m"', w: '1.95 m' })
    Object.assign(sheet.D2, { z: '0 %', w: '80 %' })
    const share = makeProperty('p', { name: 'Anteil', type: 'number', unit: '%' })
    const plan = planMerge([sheetToGrid(sheet)], [], [height, share])!
    expect(plan.items[0].incoming.values).toEqual({ [height.id]: 195, [share.id]: 0.8 })
    // What does not fit stays as it is shown: "3" alone would count as 3 cm.
    const heavy = XLSX.utils.aoa_to_sheet([
      ['Modell', 'Preis', 'Höhe'],
      ['A', 9, 146],
      ['B', 9, 3],
    ])
    Object.assign(heavy.C3, { z: '0 "kg"', w: '3 kg' })
    expect(planMerge([sheetToGrid(heavy)], [], [height])!.items.map((i) => i.incoming.values[height.id])).toEqual([146, '3 kg'])
  })

  it('reads a large table with units at once', () => {
    const rows = Array.from({ length: 2000 }, (_, i) => `M${i};9;${Array(20).fill('1 m').join(';')}`)
    const grids = textToGrids(`Modell;Preis;${Array.from({ length: 20 }, (_, i) => `Feld ${i}`).join(';')}\n${rows.join('\n')}`)
    const start = performance.now()
    expect(planMerge(grids, [], [])!.items).toHaveLength(2000)
    expect(performance.now() - start).toBeLessThan(5000)
  })

  it('stays text where it does not belong to the field', () => {
    expect(into([height], 'Höhe', '146 cm', '3 kg').values).toEqual([146, '3 kg'])
    expect(into([height], 'Höhe', '3 kg', '24 Zoll').values).toEqual([undefined, undefined])
    expect(into([], 'Höhe', '146 cm', '138 cm', '3 kg').values).toEqual([146, 138, '3 kg'])
    expect(into([height], 'Höhe', '146 cm', '24 in', '5 ft', '12 dm').values).toEqual([146, '24 in', '5 ft', '12 dm'])
    expect(into([weight], 'Gewicht', '1 kg', '3 lbs', '10 oz', '500 mg', '2 t').values).toEqual([1, '3 lbs', '10 oz', '500 mg', '2 t'])
    // A cell without a number does not let the others in.
    expect(into([height], 'Höhe', '24 Zoll', 'k.A.', '27 Zoll').values).toEqual([undefined, undefined, undefined])
  })

  it('fills a field without a unit in one unit', () => {
    expect(into([makeProperty('p', { name: 'Gewicht', type: 'number' })], 'Gewicht', '1,2 kg', '850 g').values).toEqual([1.2, 0.85])
    const bare = makeProperty('p', { name: 'Höhe min', type: 'number' })
    expect(into([makeProperty('p', { name: 'Höhe', type: 'number' })], 'Höhe min', '65 cm', '60 cm').values).toEqual([65, 60])
    expect(into([bare], 'Höhe min', '65 cm', '0,6 m', '70 cm', 'k.A.', 'offen').values).toEqual([65, 60, 70, 'k.A.', 'offen'])
  })

  it('may be a short or another way to write the field’s', () => {
    const read = (unit: string, cell: string) => into([makeProperty('p', { name: 'Wert', type: 'number', unit })], 'Wert', cell).values[0]
    expect(read('kWh/a', '150 kWh')).toBe(150)
    expect(read('€/Stück', '3 €')).toBe(3)
    expect(read('Stunden', '5 h')).toBe(5)
    expect(read('Wochen', '6 Wochen')).toBe(6)
    expect(read('kWh', '150 kWh/a')).toBe(150)
    expect(read('€ pro Monat', '9,99 €')).toBe(9.99)
    expect(read('Liter/100 km', '5 l')).toBe(5)
    expect(read('m2', '20 m²')).toBe(20)
    expect(read('Std.', '5 h')).toBe(5)
    expect(read('Prozent', '80 %')).toBe(80)
    expect(read('in', '27 inch')).toBe(27)
    expect(read('dB (A)', '38 dB')).toBe(38)
    expect(read('lbs', '3 lb')).toBe(3)
    expect(read('lb', '3 lbs')).toBe(3)
    expect(read('Tonnen', '2 t')).toBe(2)
    expect(read('Kilo', '10 kg')).toBe(10)
  })
})

describe('units in the name of a field', () => {
  it('a name that ends like a unit has none, and a unit in brackets counts', () => {
    const read = (name: string, unit: string, header: string, cell: string) => {
      const field = makeProperty('p', { name, type: 'number', unit })
      return planMerge(textToGrids(`| Modell | ${header} |\n|---|---|\n| Neu | ${cell} |`), [], [field])!.items[0].incoming.values[field.id]
    }
    expect(read('Höhe min', 'cm', 'Höhe min', '95')).toBe(95)
    expect(read('Höhe min', 'm', 'Höhe min', '95')).toBe(95)
    expect(read('Größe L', 'cm', 'Größe L', '95')).toBe(95)
    expect(read('Breite (mm)', '', 'Breite (cm)', '95')).toBe(950)
    expect(read('Leistung', 'Watt', 'Leistung (W)', '95')).toBe(95)
    expect(read('Laufzeit', 'Stunden', 'Laufzeit (h)', '95')).toBe(95)
    expect(read('Versand', '€', 'Versand (EUR)', '95')).toBe(95)
  })
})

describe('applying a merge', () => {
  beforeEach(async () => {
    await testServer().person('Ada', true).use()
  })

  it('creates the new fields, adds products found by the person and patches only the changed values', async () => {
    const project = await createProject({ name: 'Regal' })
    const w = await addProperty(project.id, { name: 'Breite', type: 'number', unit: 'cm' })
    const depth = await addProperty(project.id, { name: 'Tiefe', type: 'number', unit: 'cm' })
    const a = await addProduct(project.id, { model: 'Arvika', price: 499, values: { [w.id]: 90, [depth.id]: 38 } })
    const plan = planMerge(
      textToGrids('| Modell | Preis | Breite | Material |\n|---|---|---|---|\n| Arvika | 459 | 95 | Eiche |\n| Cleo | 799 | 100 | Buche |'),
      [a],
      [w, depth],
    )!
    const added = await mergeProducts(
      project.id,
      plan.newFields,
      plan.items.filter((i) => i.kind === 'new').map((i) => i.incoming),
      plan.items.filter((i) => i.kind === 'update').map((i) => ({ product: i.existing!, patch: i.patch })),
    )
    const fields = await db.properties.where('projectId').equals(project.id).sortBy('order')
    const material = fields.find((f) => f.name === 'Material')!
    expect(fields.map((f) => f.name)).toEqual(['Breite', 'Tiefe', 'Material'])
    const all = await db.products.where('projectId').equals(project.id).sortBy('order')
    expect(all.map((p) => p.model)).toEqual(['Arvika', 'Cleo'])
    expect(all[0]).toMatchObject({ price: 459, values: { [w.id]: 95, [depth.id]: 38, [material.id]: 'Eiche' } })
    expect(all[0].priceDate).not.toBe('')
    expect(all[1]).toMatchObject({ projectId: project.id, foundBy: 'Ada', price: 799, values: { [w.id]: 100, [material.id]: 'Buche' } })
    // The added products come back as saved, so their pages can be read next.
    expect(added.map((p) => [p.id, p.model])).toEqual([[all[1].id, 'Cleo']])
  })
})
