import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject } from '../src/db/factories'
import { HOMEBOX_HEADERS, homeboxCsv } from '../src/export/homebox'
import { de } from '../src/i18n/de'

const project = makeProject({ id: '00000000-0000-4000-8000-000000000001', name: 'Reisestativ', category: 'Foto, Video' })
const bought = (id: string, p: Parameters<typeof makeProduct>[1]) => makeProduct(project.id, { id: `00000000-0000-4000-8000-0000000000${id}`, ...p })
const purchase = makeProduct(project.id).purchase

/** Invented products that try what a CSV can break: commas, quotes, line breaks, umlauts, formulas, long text. */
const products = [
  bought('a1', {
    brand: 'Gripa',
    model: 'Flex 3',
    mpn: 'GF3-BK',
    variant: 'schwarz',
    productType: 'Stativ',
    gtin: '4006381333931',
    url: 'https://shop.example/gripa-flex-3',
    purchase: {
      ...purchase,
      status: 'purchased',
      date: '2026-11-20',
      receivedOn: '2026-11-24',
      price: 63.5,
      retailer: 'Fotoladen Müller, Köln',
      note: 'Bestellnr. "A-17"\nmit Tasche',
      returnUntil: '2026-12-08',
      warrantyUntil: '2028-11-24',
    },
  }),
  bought('a2', {
    brand: 'Octo',
    model: 'Two',
    url: `https://shop.example/${'x'.repeat(520)}`,
    purchase: {
      ...purchase,
      status: 'purchased',
      date: '2025-03-01',
      price: null,
      retailer: '=HYPERLINK("x")',
      retiredOn: '2026-11-24',
      note: 'ersetzt durch Flex 3',
    },
  }),
  bought('a3', { brand: 'Pixa', model: 'Evo', purchase: { ...purchase, status: 'ordered', date: '2026-11-27' } }),
  bought('a4', { brand: 'Nordhaus', model: 'Ü'.repeat(200) }),
]

describe('the export for Homebox', () => {
  const csv = homeboxCsv(
    products.map((product) => ({ product, project })),
    de,
    'https://propario.example',
  )

  it('is written for scripts/check-homebox.ts, which imports it into a real Homebox', () => {
    // Git-ignored: the repository keeps no CSV files (scripts/check-repo-policy.sh).
    mkdirSync('test-results', { recursive: true })
    writeFileSync('test-results/homebox.csv', csv)
    expect(csv.endsWith('\r\n')).toBe(true)
  })

  it('holds what was bought – retired ones archived – and leaves out what was only ordered or not bought', () => {
    const lines = csv.trimEnd().split('\r\n')
    expect(lines[0]).toBe(HOMEBOX_HEADERS.join(','))
    expect(csv).toContain('propario:00000000-0000-4000-8000-0000000000a1')
    expect(csv).toContain('propario:00000000-0000-4000-8000-0000000000a2')
    expect(csv).not.toContain('Pixa')
    expect(csv).not.toContain('Nordhaus')
    expect(csv).toContain('"Fotoladen Müller, Köln"')
    expect(csv).toContain('"Bestellnr. ""A-17""\nmit Tasche\nErhalten am: 2026-11-24"')
    expect(csv).toContain(',false,')
    expect(csv).toContain(',true,')
  })

  it('keeps formulas text, and a link too long for Homebox out rather than broken', () => {
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).not.toContain('xxxxxxxxxx')
    expect(csv).toContain('https://propario.example/p/00000000-0000-4000-8000-000000000001?product=00000000-0000-4000-8000-0000000000a2')
  })

  it('shortens text to Homebox’s limits in bytes, not characters', () => {
    const long = homeboxCsv([{ product: bought('b1', { brand: 'Ä'.repeat(300), purchase: { ...purchase, status: 'purchased' } }), project }], de, '')
    const brand = long.split('\r\n')[1].split(',')[2]
    expect(new TextEncoder().encode(brand).length).toBeLessThanOrEqual(255)
    expect(brand.endsWith('…')).toBe(true)
  })
})
