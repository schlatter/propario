// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { extractProductFacts } from '../server/product-image'
import { makeProduct, makeProperty } from '../src/db/factories'
import { isLego, LEGO_FIELDS, missingLegoFields, readableFacts, setNumber, setNumberInUrl } from '../src/domain/lego'
import { describePlan, formatValue } from '../src/domain/display'
import { lookupLinks } from '../src/domain/lookup'
import { meaning, planFacts } from '../src/domain/page-import'
import { factsFromUrl } from '../src/domain/url-facts'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { makeFormatters } from '../src/i18n'

/** A page built like Brickset's, about an invented set. */
const row = (name: string, value: string) => `<dt>${name}</dt>\n<dd>${value}</dd>`
const PAGE = `<html><head><title>LEGO 99123 Harbour Mill | Brickset</title>
<meta property="og:title" content="LEGO 99123 Harbour Mill"><meta property="og:description" content="Comprehensive information about LEGO 99123">
</head><body><section><dl>
${row('Number', '99123-1')}
${row('Name', 'Harbour Mill')}
${row('Theme', '<a href="/sets/theme-Inventa">Inventa</a>')}
${row('Subtheme', 'Mills')}
${row('Year released', '2024')}
${row('Launch/exit', '05 Mar 24 - {t.b.a}')}
${row('Tags', 'Mill Water')}
${row('Pieces', '<a href="/inventories/99123-1">2345</a>')}
${row('Minifigs', '<a href="/minifigs/in-99123-1">7</a>, all unique to this set')}
${row('Designers', 'Ada Example')}
${row('RRP', '£189.99, $219.99, €209.99')}
${row('Age range', '18+')}
${row('Weight', '3.1Kg')}
${row('Barcodes', 'UPC: 673419375306<br/>EAN: 4006381333931')}
</dl></section></body></html>`
const URL = 'https://brickset.com/sets/99123-1/'

describe('a LEGO set’s number', () => {
  it('comes from the address, the part number or the name', () => {
    expect(setNumberInUrl('https://www.lego.com/de-de/product/harbour-mill-99123')).toBe('99123')
    expect(setNumberInUrl('https://www.lego.com/product/99123?icmp=x')).toBe('99123')
    expect(setNumberInUrl('https://brickset.com/sets/99123-1/Harbour-Mill')).toBe('99123')
    expect(setNumberInUrl('https://brickset.com/sets/71999-3/')).toBe('71999-3')
    expect(setNumber(makeProduct('p', { brand: 'LEGO®', mpn: '99123' }))).toBe('99123')
    expect(setNumber(makeProduct('p', { model: 'LEGO Inventa 99123 Harbour Mill, 2345 Teile, ab 2024' }))).toBe('99123')
    expect(setNumber(makeProduct('p', { brand: 'LEGO', model: 'Tower 99124 with 10001 pieces' }))).toBe('99124')
  })

  it('is not guessed', () => {
    // LEGO's own article number, two candidates, no number, another site's address.
    expect(setNumber(makeProduct('p', { brand: 'LEGO', mpn: '6426503' }))).toBe('')
    // A shop's own number beside the one in the name; a variant of the same set is no contradiction.
    for (const mpn of ['482913', '2024']) expect(setNumber(makeProduct('p', { brand: 'LEGO', model: 'Mill 99123', mpn })), mpn).toBe('')
    expect(setNumber(makeProduct('p', { brand: 'LEGO', model: 'Mill 71999', mpn: '71999-3' }))).toBe('71999-3')
    for (const model of ['Tower 10001 Teile', 'World Map (11695 Teile)', 'Tower, 10001-teilig', 'Tower 10001 Pieces', 'Mill 99123 or 99124'])
      expect(setNumber(makeProduct('p', { brand: 'LEGO', model })), model).toBe('')
    expect(setNumber(makeProduct('p', { brand: 'LEGO', model: 'Harbour Mill 2024' }))).toBe('')
    expect(setNumberInUrl('https://lego.com.example/product/harbour-mill-99123')).toBe('')
    expect(setNumberInUrl('https://www.lego.com/de-de/themes/icons')).toBe('')
  })

  it('belongs to LEGO only: a lamp for a set and other brands are none', () => {
    expect(isLego(makeProduct('p', { brand: 'Lumina', model: 'LEGO 99123 lighting kit' }))).toBe(false)
    expect(isLego(makeProduct('p', { model: 'Lighting for LEGO 99123' }))).toBe(false)
    expect(isLego(makeProduct('p', { brand: 'Legowood', model: 'Bench 99123' }))).toBe(false)
    expect(lookupLinks(makeProduct('p', { brand: 'Nordhaus', model: 'Arvika', mpn: '99123' })).some((l) => l.id === 'brickset')).toBe(false)
  })

  it('gives name, brand and number of a lego.com link without reading it', () => {
    expect(factsFromUrl('https://www.lego.com/de-de/product/porsche-911-mill-of-the-harbour-99123')).toEqual({
      brand: 'LEGO',
      mpn: '99123',
      name: 'Porsche 911 Mill of the Harbour',
    })
    expect(factsFromUrl('https://www.lego.com/de-de/product/99123')).toEqual({ brand: 'LEGO', mpn: '99123' })
    // A crafted address gives no line breaks and no endless name.
    expect(factsFromUrl('https://www.lego.com/de-de/product/harbour%0Amill-99123').name).toBe('Harbour mill')
    expect(factsFromUrl(`https://www.lego.com/de-de/product/${'mill-'.repeat(60)}99123`)).toEqual({ brand: 'LEGO', mpn: '99123' })
  })

  it('leads to the set at LEGO, BrickLink and Brickset', () => {
    const links = Object.fromEntries(lookupLinks(makeProduct('p', { brand: 'LEGO', mpn: '71999-3' })).map((l) => [l.id, l.href]))
    expect(links.lego).toBe('https://www.lego.com/de-de/search?q=71999')
    expect(links.bricklink).toBe('https://www.bricklink.com/v2/catalog/catalogitem.page?S=71999-3')
    expect(links.brickset).toBe('https://brickset.com/sets/71999-3/')
  })
})

describe('the LEGO fields', () => {
  it.each([
    ['en', en],
    ['de', de],
  ])('are filled from a Brickset page under their %s names', (_, m) => {
    const props = LEGO_FIELDS.map((f) => makeProperty('p', { name: m.lego.field[f.key], type: f.type }))
    expect(missingLegoFields(props)).toEqual([])
    const plan = planFacts(makeProduct('p'), readableFacts(URL, extractProductFacts(PAGE))!, props)
    expect(props.map((p) => plan.patch.values?.[p.id])).toEqual([2345, undefined, 7, undefined, 'Inventa', 'Mills', '2024', '18+'])
    expect(plan.patch).toMatchObject({ brand: 'LEGO', model: 'Harbour Mill', mpn: '99123', gtin: '4006381333931' })
    // The list price is no offer, the packed weight not the set's, an unknown end date nothing to keep.
    expect(plan.patch.price).toBeUndefined()
    expect(plan.create).toEqual([])
    expect(plan.patch.extra).toEqual({ RRP: '209.99 €' })
  })

  it('take a barcode only with a valid check digit', () => {
    const page = PAGE.replace('EAN: 4006381333931', 'EAN: 4006381333932')
    expect(readableFacts(URL, extractProductFacts(page))).not.toHaveProperty('gtin')
  })

  it('leave what someone entered, and know a comparison’s own names', () => {
    const own = makeProperty('p', { name: 'Anzahl Teile', type: 'number' })
    expect(missingLegoFields([own]).map((f) => f.key)).not.toContain('pieces')
    const facts = readableFacts(URL, extractProductFacts(PAGE))!
    expect(planFacts(makeProduct('p'), facts, [own]).patch.values).toEqual({ [own.id]: 2345 })
    expect(planFacts(makeProduct('p', { model: 'Mühle', price: 180, values: { [own.id]: 2000 } }), facts, [own]).patch).not.toHaveProperty('values')
  })

  it('take nothing from another page than the set’s, and touch no other shop’s facts', () => {
    expect(readableFacts('https://brickset.com/sets/99124-1/', extractProductFacts(PAGE))).toBeNull()
    expect(readableFacts('https://brickset.com/sets/theme-Inventa', { name: 'Inventa sets' })).toBeNull()
    const shop = { name: 'Arvika', price: 99 }
    expect(readableFacts('https://shop.example/a', shop)).toBe(shop)
  })

  it('are cleaned for a set whose number has letters too', () => {
    const facts = readableFacts('https://brickset.com/sets/K99123-1/', extractProductFacts(PAGE.replace('99123-1</dd>', 'K99123-1</dd>')))!
    expect(facts.mpn).toBe('K99123')
    const plan = planFacts(makeProduct('p'), facts, [])
    expect(plan.create).toEqual([])
    expect(plan.patch.extra).not.toHaveProperty('Tags')
  })

  it('give a choice field the theme it does not offer yet, from Brickset only', () => {
    const facts = readableFacts(URL, extractProductFacts(PAGE))!
    const theme = makeProperty('p', { name: 'Themenwelt', type: 'select', options: ['Harry Potter'] })
    const plan = planFacts(makeProduct('p'), facts, [theme], { newOptions: true })
    expect([plan.patch.values, plan.options]).toEqual([{ [theme.id]: 'Inventa' }, { [theme.id]: 'Inventa' }])
    expect(describePlan(makeProduct('p'), plan, [theme], de, makeFormatters('de-DE'))).toContain('Themenwelt: Inventa (neuer Auswahlwert)')
    // One it offers, in its own spelling; one entered stays.
    const known = planFacts(makeProduct('p'), facts, [{ ...theme, options: ['INVENTA'] }], { newOptions: true })
    expect([known.patch.values, known.options]).toEqual([{ [theme.id]: 'INVENTA' }, {}])
    expect(planFacts(makeProduct('p', { values: { [theme.id]: 'Harry Potter' } }), facts, [theme], { newOptions: true }).options).toEqual({})
    // The list of choices is written with ";" between them.
    const split = { ...facts, specs: [{ name: 'Theme', value: 'City; Town', table: true }] }
    expect(planFacts(makeProduct('p'), split, [theme], { newOptions: true }).options).toEqual({})
    // Spacing makes no second choice; a count in ranges gets none.
    const spaced = [{ ...theme, options: ['Star\u00a0 Wars'] }, makeProperty('p', { name: 'Teile', type: 'select', options: ['0-5000'] })]
    const wars = {
      ...facts,
      specs: [
        { name: 'Theme', value: 'Star Wars' },
        { name: 'Pieces', value: '2345' },
      ],
    }
    expect(planFacts(makeProduct('p'), wars, spaced, { newOptions: true })).toMatchObject({ options: {}, patch: { values: { [theme.id]: 'Star\u00a0 Wars' } } })
    // A shop's page adds no choices, and neither does another brand's.
    expect(planFacts(makeProduct('p'), facts, [theme])).toMatchObject({ options: {} })
    expect(planFacts(makeProduct('p', { brand: 'Nordhaus' }), facts, [theme], { newOptions: true }).options).toEqual({})
  })

  it('take a count whatever the field’s unit', () => {
    const own = makeProperty('p', { name: 'Teile', type: 'number', unit: 'Stück' })
    expect(planFacts(makeProduct('p'), readableFacts(URL, extractProductFacts(PAGE))!, [own]).patch.values).toEqual({ [own.id]: 2345 })
    // An import keeps a unit it does not know in the name.
    const named = makeProperty('p', { name: 'Teileanzahl (Stk.)', type: 'number' })
    expect(planFacts(makeProduct('p'), readableFacts(URL, extractProductFacts(PAGE))!, [named]).patch.values).toEqual({ [named.id]: 2345 })
  })

  it('fill a comparison’s own fields for set number and list price', () => {
    const facts = readableFacts(URL, extractProductFacts(PAGE))!
    const p = makeProduct('p', { brand: 'LEGO', model: 'Harbour Mill 99123', mpn: '6470525' })
    for (const type of ['number', 'text'] as const) {
      const number = makeProperty('p', { name: 'Setnummer', type })
      expect(planFacts(p, facts, [number]).patch.values).toEqual({ [number.id]: type === 'number' ? 99123 : '99123' })
      // Known from the name alone, whatever the page says; an entered one stays.
      expect(planFacts(p, { price: 5 }, [number]).patch.values).toEqual({ [number.id]: type === 'number' ? 99123 : '99123' })
      expect(planFacts({ ...p, values: { [number.id]: 'x' } }, facts, [number]).patch).not.toHaveProperty('values')
    }
    for (const field of [
      { name: 'UVP', unit: '€' },
      { name: 'UVP (€)', unit: '' },
      { name: 'UVP', unit: '' },
      { name: 'RRP', unit: 'EUR' },
    ]) {
      const rrp = makeProperty('p', { ...field, type: 'number' })
      const { patch } = planFacts(p, facts, [rrp])
      expect(patch.values, field.name + field.unit).toEqual({ [rrp.id]: 209.99 })
      expect(patch.price).toBeUndefined()
    }
    const dollars = makeProperty('p', { name: 'RRP', unit: '$', type: 'number' })
    expect(planFacts(p, facts, [dollars]).patch).not.toHaveProperty('values')
    // The known number goes before what a page calls so.
    for (const value of ['99123-1', '6470525', '3', 'LEGO 99123']) {
      const own = makeProperty('p', { name: 'Setnummer', type: 'text' })
      expect(planFacts(p, { specs: [{ name: 'Set-Nr.', value }] }, [own]).patch.values, value).toEqual({ [own.id]: '99123' })
    }
    // A part number alone may be the shop's own: the page's line, or nothing. Brickset's number is the set's.
    const own = makeProperty('p', { name: 'Setnummer', type: 'number' })
    const unnamed = makeProduct('p', { brand: 'LEGO', model: 'Mühle' })
    expect(planFacts(unnamed, { mpn: '447123' }, [own]).patch).not.toHaveProperty('values')
    expect(planFacts({ ...unnamed, mpn: '447123' }, { price: 5 }, [own]).patch).not.toHaveProperty('values')
    expect(planFacts(unnamed, { mpn: '447123', specs: [{ name: 'Setnummer', value: '99123' }] }, [own]).patch.values).toEqual({ [own.id]: 99123 })
    expect(planFacts(unnamed, facts, [own]).patch.values).toEqual({ [own.id]: 99123 })
    // The words of a parts list, read as a product page, are no facts.
    expect(readableFacts('https://brickset.com/inventories/99123-1', { specs: [{ name: 'owl', value: '6' }] })).toEqual({})
    // A shop's own list price is read as before.
    for (const [unit, line] of [
      ['EUR', { value: '39,99 EUR' }],
      ['EUR', { value: '39,99', unit: 'EUR' }],
      ['', { value: '39,99' }],
      ['€', { value: '39,99', unit: '€' }],
    ] as const) {
      const uvp = makeProperty('p', { name: 'UVP', unit, type: 'number' })
      expect(planFacts(p, { specs: [{ name: 'UVP', ...line }] }, [uvp]).patch.values, unit + line.value).toEqual({ [uvp.id]: 39.99 })
    }
    expect(readableFacts(URL, extractProductFacts(PAGE.replace('€209.99', '€209,99')))!.specs).not.toContainEqual(expect.objectContaining({ unit: '€' }))
    // Another line called "Number" is not the set's number; without a euro price nothing is converted.
    const number = makeProperty('p', { name: 'Setnummer', type: 'number' })
    expect(planFacts(p, { specs: [{ name: 'Number', value: '5' }] }, [number]).patch.values).toEqual({ [number.id]: 99123 })
    const noEuros = readableFacts(URL, extractProductFacts(PAGE.replace(', €209.99', '')))!
    expect(planFacts(p, noEuros, [makeProperty('p', { name: 'UVP', unit: '€', type: 'number' })]).patch).not.toHaveProperty('values')
  })

  it('show a year and a set number without a thousands separator, other numbers with one', () => {
    const shown = (name: string, v: number, unit = '') => formatValue(makeProperty('p', { name, unit, type: 'number' }), v, de, makeFormatters('de-DE'))
    for (const name of ['Erscheinungsjahr', 'Baujahr', 'Jahr', 'Year released', 'Model year', 'Year', 'Release-Jahr'])
      expect(shown(name, 2024), name).toBe('2024')
    expect(shown('Setnummer', 76430)).toBe('76430')
    expect(shown('Teile', 2024)).toBe('2.024')
    for (const name of ['Stromkosten pro Jahr', 'Per year', 'kWh/year', 'Cost/year', 'Vorjahr', 'Halbjahr']) expect(shown(name, 2024), name).toBe('2.024')
    expect(shown('Jahr', 2024, 'km')).toBe('2.024 km')
  })
})

describe('other comparisons', () => {
  const facts = {
    name: 'Bo',
    brand: 'Nordhaus',
    specs: [
      { name: 'Teile', value: '4 Teller, 4 Tassen' },
      { name: 'Anzahl Teile', value: '16' },
    ],
  }
  const count = makeProperty('p', { name: 'Anzahl Teile', type: 'number' })
  const parts = makeProperty('p', { name: 'Teile', type: 'text' })

  it('keep “Teile” and “Anzahl Teile” apart', () => {
    const one = planFacts(makeProduct('p'), facts, [count]).patch
    expect(one.values).toEqual({ [count.id]: 16 })
    expect(one.extra).toEqual({ Teile: '4 Teller, 4 Tassen' })
    expect(planFacts(makeProduct('p'), facts, [count, parts]).patch.values).toEqual({ [count.id]: 16, [parts.id]: '4 Teller, 4 Tassen' })
    expect(planFacts(makeProduct('p'), facts, []).patch.extra).toEqual({ Teile: '4 Teller, 4 Tassen', 'Anzahl Teile': '16' })
    // The table import matches its columns by this (src/import/merge.ts).
    expect(meaning('Teile')).not.toBe(meaning('Anzahl Teile'))
  })
})
