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
    '<p>Anzeige: LCD, Stromversorgung: Batterie</p>',
  ])('takes nothing from %s', (html) => {
    const facts = extractProductFacts(html)
    expect([facts.specs, facts.lines, facts.color]).toEqual([undefined, undefined, undefined])
  })

  it('ends a comment where a browser does, also at "--!>"', () => {
    expect(extractProductFacts('<!-- x --!><p>Breite: 9 cm</p><!-- y -->').specs).toEqual([{ name: 'Breite', value: '9 cm', table: true }])
  })

  it('keeps reading after a part that is elsewhere, and a wrapper that only has reviews', () => {
    const html = '<div class="product has-reviews"><aside><div>x</div></aside><p>Breite: 9 cm</p></div>'
    expect(extractProductFacts(html).specs).toEqual([{ name: 'Breite', value: '9 cm', table: true }])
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
