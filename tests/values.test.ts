import { describe, expect, it } from 'vitest'
import { coerceValue, isTyped, parseBoolean, parseDate, parseNumber, parseLeadingNumber, parsePrice, safeHref, shortPath } from '../src/domain/values'
import { makeFormatters } from '../src/i18n'
import { splitUnit } from '../src/import/normalize'
import { makeProperty } from '../src/db/factories'

describe('parseNumber', () => {
  it.each([
    ['424 €', 424],
    ['1,500 €', 1500],
    ['13,850.00 €', 13850],
    ['1.234,50 €', 1234.5],
    ['0,35', 0.35],
    ['12.5 kg', 12.5],
    ['38g', 38],
    ['90kW', 90],
    [' 63 ', 63],
    [42, 42],
  ])('%s → %s', (input, expected) => {
    expect(parseNumber(input)).toBe(expected)
  })

  it.each(['830 – 900 €', '2x9g', '8l/100km', '1.072 x 1.448', 'abc', ''])('rejects %s', (input) => {
    expect(parseNumber(input)).toBeNull()
  })
})

describe('parseDate', () => {
  it('reads German, ISO and Excel serial dates', () => {
    expect(parseDate('09.11.2022')).toBe('2022-11-09')
    expect(parseDate('2024-07-29')).toBe('2024-07-29')
    expect(parseDate('29/07/2024')).toBe('2024-07-29')
    expect(parseDate(42044)).toBe('2015-02-09')
    expect(parseDate('August 2018')).toBeNull()
  })
})

describe('parseBoolean / coerceValue', () => {
  it('reads ja/nein', () => {
    expect(parseBoolean('Ja')).toBe(true)
    expect(parseBoolean('nein')).toBe(false)
    expect(parseBoolean('SmartFrost')).toBeNull()
  })
  it('keeps text that does not fit the type', () => {
    expect(coerceValue('number', '460 (550)')).toEqual({ ok: false, value: '460 (550)' })
    expect(coerceValue('number', '12,5')).toEqual({ ok: true, value: 12.5 })
    expect(coerceValue('boolean', 'Ja')).toEqual({ ok: true, value: true })
  })
})

describe('safeHref', () => {
  it('only allows http(s)', () => {
    expect(safeHref('www.example.org/x')).toBe('https://www.example.org/x')
    expect(safeHref('javascript:alert(1)')).toBeNull()
  })
})

describe('prices in German and English', () => {
  it.each([
    ['1.279', 1279],
    ['1,279', 1279],
    ['1.279,90 €', 1279.9],
    ['€1,279.90', 1279.9],
    ['1279,9', 1279.9],
    ['1279.90', 1279.9],
    ['1.234.567', 1234567],
    ['1.279,-', 1279],
    ['49,– €', 49],
    ['0,350', 0.35],
    ['12,5', 12.5],
    ['830 – 900 €', null],
    ['1 279 €', 1279],
    ['1’279 CHF', 1279],
  ])('reads %s as %s', (typed, price) => expect(parsePrice(typed)).toBe(price))

  it.each(['ab 1 279 €', 'ab 1’279 CHF', "ca. 1'279", 'ab 1.279,- €', 'ab 1279 €'])('takes the whole amount from %s', (note) =>
    expect(parseLeadingNumber(note, true)).toBe(1279),
  )

  it('leaves other numbers as they were: a length may have three decimals', () => expect(parseNumber('1.279')).toBe(1.279))

  const text = (s: string) => s.replace(/\s/g, ' ')
  it.each([
    ['de-DE', 1279.9, '1.279,90 €', '1279,90'],
    ['en-GB', 1279.9, '€1,279.90', '1279.90'],
    ['de-DE', 1279, '1.279 €', '1279'],
    ['en-GB', 0.5, '€0.50', '0.50'],
  ])('%s shows %s as %s and in a field as %s', (tag, n, shown, typed) => {
    const fmt = makeFormatters(tag)
    expect(text(fmt.money(n))).toBe(shown)
    expect(fmt.amount(n)).toBe(typed)
    // What a field shows is read back as the same price.
    expect(parsePrice(fmt.amount(n))).toBe(n)
    expect(parsePrice(fmt.money(n))).toBe(n)
  })
})

describe('what is stored but cannot be right never breaks a page', () => {
  it('shows an invalid date as it is', () => {
    const fmt = makeFormatters('en-GB')
    for (const show of [fmt.relative, fmt.date, fmt.dateTime]) expect(show('x')).toBe('x')
    expect(fmt.relative(new Date().toISOString())).toMatch(/now|second/)
  })

  it('takes only 0 to 5 as stars; anything else is shown as text', () => {
    const rating = makeProperty('p', { type: 'rating' })
    for (const n of [0, 3, 5]) expect(isTyped(rating, n), String(n)).toBe(true)
    for (const n of [-1, 6, 1e9, NaN]) expect(isTyped(rating, n), String(n)).toBe(false)
  })

  it('reads a name and its unit, and a very long name at once', () => {
    expect(splitUnit('Breite (cm)')).toEqual({ name: 'Breite', unit: 'cm' })
    for (const long of ['a' + ' '.repeat(50_000) + 'b', '('.repeat(50_000)]) {
      const start = performance.now()
      for (let i = 0; i < 20; i++) expect(splitUnit(long)).toEqual({ name: long, unit: '' })
      expect(performance.now() - start).toBeLessThan(1000) // before: about a second for one
    }
  })
})

describe('the part of a link after the shop', () => {
  it('shows path and query, and says when there is more', () => {
    expect(shortPath('https://shop.example/edda/')).toBe('/edda')
    expect(shortPath('https://shop.example/search?q=oak%20board')).toBe('/search?q=oak board')
    expect(shortPath(`https://shop.example/${'a'.repeat(80)}`)).toMatch(/^\/a{45}…$/)
    expect(shortPath(`https://shop.example/oak-100%/${'a'.repeat(80)}`)).toMatch(/^\/oak-100%\/a+…$/)
  })

  it('hides nothing behind characters nobody sees', () => {
    expect(shortPath('https://shop.example/%E2%80%8B%E2%80%AEx')).toBe('/%E2%80%8B%E2%80%AEx')
  })
})
