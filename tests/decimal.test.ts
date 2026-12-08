/** Sizes and weights in German and English: what is typed, written out, and read from a shop page. */
import { describe, expect, it } from 'vitest'
import { makeProduct } from '../src/db/factories'
import { pageDecimal, planFacts } from '../src/domain/page-import'
import { compileQuery } from '../src/domain/query'
import { planRule } from '../src/domain/start'
import { coerceValue, eitherNumber, parseNumber, plainNumber } from '../src/domain/values'
import { extractProductFacts } from '../src/shared/page-facts'

describe('typed numbers', () => {
  it.each([
    ['1,279', ',', 1.279],
    ['1.279', ',', 1279],
    ['1.279,5 kg', ',', 1279.5],
    ['1.5', ',', 1.5],
    ['0,350', ',', 0.35],
    ['0.350', ',', 0.35],
    ['1,234,567', ',', 1234567],
    ['1,279', '.', 1279],
    ['1.279', '.', 1.279],
    ['1,5', '.', 1.5],
    ['1,279.5', ',', 1279.5],
  ] as const)('reads %s with "%s" as %s', (typed, decimal, n) => expect(parseNumber(typed, decimal)).toBe(n))

  it.each([',', '.'] as const)('reads back what a field with "%s" shows', (decimal) => {
    for (const n of [0, 0.35, 1.279, 12.5, 1279, 1279.125, -3.5]) expect(coerceValue('number', plainNumber(n, decimal), decimal).value).toBe(n)
  })

  it('filters in the language of the person', () => {
    const fields = [{ names: ['Weight'], kind: 'number' as const, get: () => 1.279 }]
    const matches = (q: string, decimal: ',' | '.') => {
      const c = compileQuery(q, fields, decimal)
      return c.ok && c.test({})
    }
    expect(matches('weight < 1,3', ',')).toBe(true)
    expect(matches('weight = 1,279', ',')).toBe(true)
    expect(matches('weight = 1.279', '.')).toBe(true)
  })
})

describe('numbers on a shop page', () => {
  const sheet = (...rows: [string, string][]) => `<table>${rows.map(([n, v]) => `<tr><td>${n}</td><td>${v}</td></tr>`).join('')}</table>`
  const taken = (html: string) => {
    const plan = planFacts(makeProduct('p'), extractProductFacts(html), [])
    return Object.fromEntries(plan.create.map((c) => [c.dimension, c.value]))
  }

  it('reads a German page as German, whoever looks', () => {
    expect(taken(sheet(['Breite', '1.200 mm'], ['Gewicht', '1,279 kg'], ['Funk', 'Bluetooth 5.3']))).toEqual({ width: 120, weight: 1.279 })
  })

  it('reads an English page as English', () => {
    expect(taken(sheet(['Width', '1,200 mm'], ['Height', '60.5 cm']))).toEqual({ width: 120, height: 60.5 })
  })

  it('reads structured data with a dot, also on a German page', () => {
    const ld = `<script type="application/ld+json">{"@type":"Product","weight":{"value":1.279,"unitCode":"KGM"},"width":{"value":"60.000","unitCode":"CMT"}}</script>`
    expect(taken(ld + sheet(['Tiefe', '40,5 cm']))).toEqual({ weight: 1.279, width: 60, depth: 40.5 })
  })

  it.each([
    [[['Width', '1,200 mm']], { width: 120 }],
    [[['Weight', '1,250 g']], { weight: 1.25 }],
    [
      [
        ['WLAN', '802.11 g'],
        ['Breite', '1.200 mm'],
      ],
      { width: 120 },
    ],
    [
      [
        ['Kabellänge', '1.5 m'],
        ['Breite', '1.200 mm'],
      ],
      { width: 120 },
    ],
  ] as [[string, string][], object][])('judges the notation by sizes and weights: %j', (rows, expected) => expect(taken(sheet(...rows))).toEqual(expected))

  it('keeps a number of a shop’s data as it is', () => {
    const state = {
      apolloState: {
        'GraphqlProductFeatureGroups:1': { featureGroups: [{ features: [{ name: 'Gewicht', value: 1.279, unit: 'kg' }] }] },
      },
    }
    const html = `<script type="application/ld+json">{"@type":"Product","sku":"1"}</script><script>window.__PRELOADED_STATE__ = ${JSON.stringify(state)};</script>`
    expect(taken(html)).toEqual({ weight: 1.279 })
  })

  it('takes German for a page that does not say', () => expect(pageDecimal([{ name: 'Breite', value: '1.200 mm' }])).toBe(','))
})

describe('requirements', () => {
  it.each([
    ['Gewicht max. 1,279 kg', 1.279],
    ['Breite max. 1.200 mm', 1200],
  ])('typed in German, "%s" limits to %s', (label, value) => expect(planRule(label, null, [], '', ',')?.value).toBe(value))

  it('does not judge a value kept as text that the two languages read differently', () => {
    expect(eitherNumber('1,279')).toBeNull()
    expect(eitherNumber('1,5')).toBe(1.5)
    expect(eitherNumber('1279')).toBe(1279)
  })
})
