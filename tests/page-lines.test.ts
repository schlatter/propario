import { describe, expect, it } from 'vitest'
import { makeProduct, makeProperty } from '../src/db/factories'
import { planFacts, splitDimensions } from '../src/domain/page-import'
import { extractProductFacts, labelledSpecs } from '../src/shared/page-facts'

const read = (lines: string[]) => labelledSpecs(lines).map((s) => `${s.name}=${s.value}`)
const dimensions = (name: string, value: string) => splitDimensions({ name, value }).map((s) => `${s.name}=${s.value}`)

describe('labelled lines in a page’s text', () => {
  it('reads size, weight, material and colour', () => {
    expect(read(['• Maße (LxBxH): 21 x 4,5 x 9 cm', 'Product weight: 350g', 'Material: Bambus', 'Format 25 x 25 x 6,5 cm (H/B/T) | LED'])).toEqual([
      'Maße (LxBxH)=21 x 4,5 x 9 cm',
      'Product weight=350g',
      'Material=Bambus',
      'Format=25 x 25 x 6,5 cm (H/B/T)',
    ])
    expect(read(['Größe: 152 x 88 x 42 mm Gewicht: 260 g'])).toEqual(['Größe=152 x 88 x 42 mm', 'Gewicht=260 g'])
  })

  it.each([
    'Verpackung Breite: 28 cm',
    'Sitzhöhe: 45 cm',
    'Das Gehäuse hat eine Breite: 12 cm',
    'Größe: für jedes Schlafzimmer',
    'Material und Verarbeitung sind hochwertig',
    'Maße & Form',
  ])('leaves out "%s"', (line) => expect(read([line])).toEqual([]))

  it('takes L × B × H as width, depth and height, and guesses no other length', () => {
    expect(dimensions('Product size', 'L17.9 x W 5.4 x H 10.5 cm')).toEqual(['width=17.9', 'depth=5.4', 'height=10.5'])
    expect(dimensions('Maße (LxBxH)', '21 x 4,5 x 9 cm')).toEqual(['width=21', 'depth=4,5', 'height=9'])
    expect(dimensions('Maße', '19 x 12 x 7,5 cm (BxTxH)')).toEqual(['width=19', 'depth=12', 'height=7,5'])
    expect(dimensions('Maße (LxHxT)', '21 x 9 x 4 cm')).toEqual([])
  })

  it('fills only fields the comparison has from other lines, and keeps none of them as extras', () => {
    const facts = extractProductFacts('<ul><li>Stromversorgung: USB-C</li><li>Lieferumfang: Kabel</li></ul>')
    const power = makeProperty('p', { name: 'Stromversorgung' })
    const plan = planFacts(makeProduct('p', {}), facts, [power])
    expect(plan.patch.values).toEqual({ [power.id]: 'USB-C' })
    expect(plan.patch.extra).toBeUndefined()
  })

  it('lets a readable line follow one that does not fit the field', () => {
    const weight = makeProperty('p', { name: 'Gewicht', type: 'number', unit: 'kg' })
    const facts = {
      specs: [
        { name: 'Gewicht', value: '1.2 Zentner' },
        { name: 'Produktgewicht', value: '1.2 kg' },
      ],
    }
    expect(planFacts(makeProduct('p', {}), facts, [weight]).patch.values).toEqual({ [weight.id]: 1.2 })
  })

  it('takes a brand’s own name, not what else stands in its element', () => {
    const html = '<div itemtype="https://schema.org/Product"><dd itemprop="brand" itemscope>12.3456.78<meta itemprop="name" content="Nordhaus"></dd></div>'
    expect(extractProductFacts(html).brand).toBe('Nordhaus')
  })

  it.each([
    '<aside><p>Farbe: Rot</p></aside><footer><p>Breite: 90 cm</p></footer>',
    '<div class="product-reviews"><div><p>Farbe: Rot</p></div><p>Gewicht: 5 kg</p></div>',
    '<ul class="related products"><li>Material: Metall</li></ul>',
    '<div><label>Farbe:</label> <select><option>Bitte wählen</option><option>Rot</option></select></div>',
    '<!-- <p>Breite: 99 cm</p> -->',
    '<h3>Verpackung</h3><ul><li>Breite: 30 cm</li><li>Gewicht: 2 kg</li></ul>',
    '<h3>Display</h3><p>Breite: 5 cm</p>',
    '<div id="measurements-packaging"><h3>Verpackung</h3><h4>1 × CLEO</h4><ul><li>Breite: 39 cm</li><li>Gewicht: 23.30 kg</li></ul></div>',
    '<h3 class="specs-packaging">Verpackung</h3><p>Breite: 39 cm</p>',
    '<div class="x-packaging"><p>Packstück 1</p></div><p>Breite: 53 cm</p>',
    '<div class="pipf-seo-reviews"><p>Bewertung: Ada mag es</p><p>Breite: 90 cm</p></div>',
    '<div>Packstück 1</div><ul><li>Länge: 166 cm</li><li>Höhe: 10 cm</li><li>Volumen: 0,1 m³</li><li>Gewicht: 29,8 kg</li></ul><div>Packstück 2</div><ul><li>Höhe: 14 cm</li></ul>',
    ...['Paket 1 von 2:', 'Packstück 1 (von 2)', 'Paket Nr. 1', '1. Packstück', 'Kollo 1', 'Packstück 1: 166 x 53 cm'].map(
      (heading) => `<h4>${heading}</h4><p>Länge 166 cm</p><p>Volumen: 0,1 m<sup>3</sup></p><p>Breite: 53 cm</p>`,
    ),
    '<div itemscope itemtype="https://schema.org/Product"><p>Packstück 1</p><p>Länge: 166 cm</p><p>Breite: 53 cm</p></div>',
    '<div itemscope itemtype="https://schema.org/Product"><p>Packstück 1</p><p>Höhe:</p><p>10 cm</p><p>Breite</p><p>53 cm</p></div>',
    '<p>Anzeige: LCD, Stromversorgung: Batterie</p>',
  ])('takes nothing from %s', (html) => {
    const facts = extractProductFacts(html)
    expect([facts.specs, facts.lines, facts.color]).toEqual([undefined, undefined, undefined])
  })

  const row = (label: string, value: string, a = 'x-name', b = 'x-value') => `<li><span class="${a}">${label}</span> <span class="${b}">${value}</span></li>`

  it('reads list rows whose parts are marked as name and value', () => {
    const specs = extractProductFacts(`<ul>${row('Sitzhöhe', '45 cm')}${row('Breite', '60 cm')}</ul>`).specs
    expect(specs).toEqual([
      { name: 'Sitzhöhe', value: '45 cm', table: true },
      { name: 'Breite', value: '60 cm', table: true, text: true },
    ])
  })

  it.each([
    row('Sitzhöhe', '45 cm', 'x-title', 'x-text'),
    row('Regal Ada', '99 €', 'product-name', 'price-value'),
    `<div class="product-reviews">${row('Ada', '5')}</div>`,
    `<template>${row('Sitzhöhe', '55 cm')}</template>`,
    row('{{ item.name }}', '{{ item.value }}') + row('Sitzhöhe', '-'),
    `<h3>Verpackung</h3><ul>${row('Breite', '39 cm')}${row('Gewicht', '5 kg')}</ul>`,
    `<h3>Verpackung</h3><ul>${row('Breite', 'etwa 39 cm')}${row('B', '39 cm')}${row('Eigengewicht', '9 kg')}</ul>`,
    row('Breite', 'max. 120 cm'),
    `<h4>Packstück 1</h4><ul>${row('Breite', '53 cm')}${row('Länge', '166 cm')}</ul>`,
  ])('takes nothing from the list rows %s', (html) => expect(extractProductFacts(html).specs).toBeUndefined())

  it.each(['class="product show-reviews"', 'id="masse-und-verpackung"'])('keeps reading a part with %s', (name) =>
    expect(extractProductFacts(`<div ${name}><p>Breite: 60 cm</p></div>`).specs).toHaveLength(1),
  )

  const sizes = (html: string) => {
    const { create } = planFacts(makeProduct('p', {}), extractProductFacts(html), [])
    return Object.fromEntries(create.map((c) => [c.dimension, c.value]))
  }

  it('reads a data sheet of spans side by side, and none of its parcels', () => {
    const rows = ['Breite: 170 cm', 'Höhe: 94 cm', 'Tiefe/Ausladung: 42 cm', 'Gewicht: 79,20 kg'].map((r) => `<span class="x">${r}</span>`).join('')
    const parcels = '<span class="x"><b>Paketmaße</b><p>Paket 1: Maß 43/57/103 cm (Länge/Breite/Höhe), Gewicht 43 kg</p><p>Breite: 57 cm</p></span>'
    expect(sizes(`<div>${rows}${parcels}</div>`)).toEqual({ width: 170, height: 94, depth: 42, weight: 79.2 })
  })

  it('reads sizes behind a heading of their own', () => {
    const html =
      '<div><span><span>Material<!-- -->:<!-- --> </span>Holz</span><span><span>Größe: </span>Breite: 140,00 cm, Höhe: 76,00 cm, Tiefe: 45,00 cm</span></div>'
    expect(sizes(html)).toEqual({ width: 140, height: 76, depth: 45 })
    expect(extractProductFacts(html).specs).toContainEqual({ name: 'Material', value: 'Holz', table: true, text: true })
  })

  it.each(['Stellmaße: BxHxT ca. 60 x 70 x 35 cm', 'Maße: B x H x T 60 x 70 x 35 cm', 'Produktmaße: B/H/T: 60/70/35 cm'])('reads "%s"', (line) =>
    expect(sizes(`<p>${line}</p>`)).toEqual({ width: 60, height: 70, depth: 35 }),
  )

  it.each([
    '<span>Breite: </span><span><b>60 cm</b></span>',
    '<span>Breite:&nbsp;</span><span><b>60 cm</b></span>',
    '<span>Breite: ca.</span> <span><strong>60 cm</strong></span>',
    '<span>Breite</span><span>: 60 cm</span>',
  ])('keeps a label and its value together: %s', (html) => expect(sizes(`<div>${html}</div>`)).toEqual({ width: 60 }))

  it('guesses no width from a range in spans of its own', () => {
    expect(sizes('<div><span>Breite: 120 cm</span> <span>bis 160 cm</span></div>')).toEqual({})
  })

  const spans = (...rows: string[]) => rows.map((row) => `<span>${row}</span>`).join('')
  it.each([
    [
      `<div>${spans('Breite: 60 cm', 'Höhe: 72 cm')}</div><div>${spans('<b>Paketmaße</b>', 'Breite: 70 cm', 'Höhe: 10 cm', 'Gewicht: 30 kg')}</div>`,
      { width: 60, height: 72 },
    ],
    [`<div>${spans('Breite: 60 cm', 'Gewicht: 39 kg', '<b>Paketmaße</b>', 'Anzahl der Pakete: 2', 'Gewicht: 43 kg')}</div>`, { width: 60, weight: 39 }],
    [`<div>${spans('Breite: 60 cm', 'Verpackung: Karton', 'Gewicht: 43 kg')}</div>`, { width: 60 }],
    [`<div>${spans('Verpackungsmaße: 43 x 57 x 103 cm', 'Gewicht: 43 kg')}</div>`, {}],
    [`<p>Höhe: 72 cm</p><a>${spans('Kommode Ada', 'Breite: 80 cm', 'Höhe: 90 cm')}</a>`, { height: 72 }],
    [`<div>${spans('Kommode Ada', 'Breite: 80 cm', 'Höhe: 90 cm', 'Gewicht: 20 kg')}</div>`, {}],
    [`<div>${spans('Breite: 100 cm', 'Zubehör: Hocker', 'Gewicht: 5 kg')}</div>`, { width: 100 }],
    [`<div>${spans('Breite: 100 cm', '<b>Sitz</b>', 'Höhe: 47 cm')}</div>`, {}],
    [`<div>Sitz: ${spans('Breite: 45 cm', 'Höhe: 47 cm', 'Tiefe: 40 cm')}</div>`, {}],
  ])('takes nothing of a parcel, a seat or another product from spans: %s', (html, own) => expect(sizes(html)).toEqual(own))

  it.each([
    [['Breite: 60 cm', 'Höhe: 90 cm', 'Tiefe: 50 cm', 'Sitzhöhe: 45 cm', 'Gewicht: 20 kg'], { width: 60, height: 90, depth: 50, weight: 20 }],
    [['Höhe: 15 cm', 'Displaygröße: 17 cm', 'Breite: 7 cm', 'Gewicht: 200 g'], { width: 7, height: 15, weight: 0.2 }],
    [['Maße BxHxT 60 x 70 x 35 cm', 'Gewicht: 20 kg'], { width: 60, height: 70, depth: 35, weight: 20 }],
  ])('reads on after a row about a seat or a display: %j', (rows, own) => expect(sizes(`<div>${spans(...rows)}</div>`)).toEqual(own))

  it('keeps a value that goes on in bold', () => {
    const html = `<div>${spans('Material: Eiche', '<b>massiv</b>')}</div>`
    expect(extractProductFacts(html).specs?.map((s) => s.value)).toEqual(['Eiche massiv'])
  })

  it('keeps a stated order with its numbers', () => {
    expect(sizes('<div><span>Maße:</span><span><span>BxHxT: 60 x 70 x 35 cm</span></span></div>')).toEqual({ width: 60, height: 70, depth: 35 })
  })

  it('takes no parcel from a description', () => {
    const data = { '@type': 'Product', name: 'Cleo', description: 'Vitrine\nPackstück 1\nBreite: 53 cm' }
    expect(extractProductFacts(`<script type="application/ld+json">${JSON.stringify(data)}</script>`).specs).toBeUndefined()
  })

  it.each([
    ['Display: OLED', 'Diagonale: 17 cm', 'Breite: 7 cm'],
    ['Sitzbezug: Leder', 'Sitzhöhe: 45 cm', 'Breite: 60 cm'],
    ['Verpackungsart: Karton', 'Länge: 60 cm', 'Breite: 200 cm'],
  ])('still reads the size after "%s"', (...lines) => {
    const facts = extractProductFacts(lines.map((line) => `<p>${line}</p>`).join(''))
    expect(facts.specs?.map((s) => `${s.name}: ${s.value}`)).toEqual([lines[2]])
    expect(facts.lines?.map((s) => `${s.name}: ${s.value}`)).toContain(lines[1])
  })

  it.each(['<h1>Box 4</h1><p>Breite: 30 cm</p>', `<p>Paket 1: ${'Ein Text über das Regal. '.repeat(4)}</p><p>Breite: 30 cm</p>`])(
    'takes no product and no paragraph for a parcel: %s',
    (html) => expect(extractProductFacts(html).specs).toEqual([{ name: 'Breite', value: '30 cm', table: true, text: true }]),
  )

  it('reads on after the parcels', () => {
    const html = '<p>Packstück 1</p><p>Länge: 90 cm</p><p>Breite: 53 cm</p><h3>Merkmale</h3><p>Breite: 81 cm</p><p>Länge: 40 cm</p>'
    const facts = extractProductFacts(html)
    expect(facts.specs).toEqual([{ name: 'Breite', value: '81 cm', table: true, text: true }])
    expect(facts.lines).toEqual([{ name: 'Länge', value: '40 cm' }])
  })

  it('ends a comment where a browser does, also at "--!>"', () => {
    expect(extractProductFacts('<!-- x --!><p>Breite: 9 cm</p><!-- y -->').specs).toEqual([{ name: 'Breite', value: '9 cm', table: true, text: true }])
  })

  it('keeps reading after a part that is elsewhere, and a wrapper that only has reviews', () => {
    const html = '<div class="product has-reviews"><aside><div>x</div></aside><p>Breite: 9 cm</p></div>'
    expect(extractProductFacts(html).specs).toEqual([{ name: 'Breite', value: '9 cm', table: true, text: true }])
  })

  it('lets no later line overrule a material that does not fit its choices', () => {
    const material = makeProperty('p', { name: 'Material', type: 'select', options: ['Holz', 'Metall'] })
    const facts = {
      specs: [
        { name: 'Material', value: 'Kunststoff' },
        { name: 'Hauptmaterial', value: 'Metall' },
      ],
      lines: [{ name: 'Material', value: 'Holz' }],
    }
    expect(planFacts(makeProduct('p', {}), facts, [material]).patch.values).toBeUndefined()
  })

  it('reads no values from a variant picker', () => {
    expect(extractProductFacts('<table><tr><th>Farbe</th><td><select><option>Wählen</option></select></td></tr></table>').specs).toBeUndefined()
  })

  it.each([
    '<br>'.repeat(300_000),
    '<script>'.repeat(100_000),
    'Breite: 1 cm '.repeat(40_000),
    `<p>${'Gewicht '.repeat(100_000)}`,
    '<a'.repeat(500_000),
    '<!--'.repeat(300_000),
    '<aside>'.repeat(100_000),
    '<div class="x" '.repeat(100_000),
    `<p>size ${','.repeat(580)}x</p>`.repeat(6_000),
  ])('stays fast on a hostile page %#', (html) => {
    const start = performance.now()
    extractProductFacts(html)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
