import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject } from '../src/db/factories'
import type { ProjectStatus } from '../src/db/types'
import { orderComparisons } from '../src/domain/comparison-order'
import { boughtForAi, boughtTable } from '../src/export/bought'
import { en } from '../src/i18n/en'

const project = makeProject({ name: 'Tripods' })
const purchase = makeProduct(project.id).purchase
const flex = makeProduct(project.id, {
  brand: 'Gripa',
  model: 'Flex 3',
  purchase: {
    ...purchase,
    status: 'purchased',
    date: '2026-11-20',
    price: 63.5,
    retailer: 'Shop | North',
    note: 'with bag\nand strap',
    returnUntil: '2026-12-08',
  },
})
const two = makeProduct(project.id, {
  brand: 'Octo',
  model: 'Two',
  purchase: { ...purchase, status: 'purchased', date: '2025-03-01', retiredOn: '2026-11-24' },
})
const evo = makeProduct(project.id, { brand: 'Pixa', model: 'Evo', purchase: { ...purchase, status: 'ordered', date: '2026-11-27' } })
const items = [flex, two, evo].map((product) => ({ product, project }))

describe('the list of what was bought', () => {
  it('is one table with plain values for a spreadsheet: dates ISO, prices as numbers, its state in words', () => {
    const [header, ...rows] = boughtTable(items, en)
    expect(header.slice(0, 5)).toEqual(['Product', 'Comparison', 'Status', 'Purchase date', 'Actual price paid'])
    expect(rows[0].slice(0, 7)).toEqual(['Gripa Flex 3', 'Tripods', 'Bought', '2026-11-20', 63.5, 'Shop | North', '2026-12-08'])
    expect(rows[1][2]).toBe('Retired')
    expect(rows[2][2]).toBe('Ordered')
    expect(rows[2][4]).toBeNull()
  })

  it('goes to one’s AI as a Markdown table with the question, or with a default one', () => {
    const text = boughtForAi(items, en, '  Which warranty ends first?  ')
    const lines = text.split('\n')
    expect(lines.slice(0, 3)).toEqual(['# Bought', '', 'Which warranty ends first?'])
    // Pipes and line breaks would break the table.
    expect(text).toContain('| Gripa Flex 3 | Tripods | Bought | 2026-11-20 | 63.5 | Shop \\| North |')
    expect(text).toContain('with bag / and strap')
    expect(lines.filter((l) => l.startsWith('| '))).toHaveLength(2 + items.length) // header, line, rows
    expect(boughtForAi(items, en, ' ')).toContain(en.bought.askPrompt)
  })

  it('keeps its columns when a cell holds a backslash: it cannot turn an escaped pipe into a column', () => {
    const odd = makeProduct(project.id, { brand: 'Nordhaus', model: 'Box', purchase: { ...purchase, status: 'purchased', retailer: 'C:\\', note: 'a\\|b' } })
    const row = boughtForAi([{ product: odd, project }], en, 'Q')
      .split('\n')
      .at(-2)!
    expect(row).toContain('| C:\\\\ |')
    expect(row).toContain('| a\\\\\\|b |')
    // As Markdown reads it: escape pairs first, then every pipe left splits; as many as the header.
    const cells = (line: string) => line.replace(/\\./g, '').split('|').length
    expect(cells(row)).toBe(cells(boughtForAi([], en, 'Q').split('\n')[4]))
  })
})

describe('the order of the comparisons', () => {
  const at = (name: string, status: ProjectStatus, updatedAt: string) => ({ p: makeProject({ name, status, updatedAt }) })
  const list = [
    at('Sofa', 'purchased', '2026-11-01'),
    at('lamp', 'comparing', '2026-10-01'),
    at('Bed', 'research', '2026-09-01'),
    at('Desk', 'decided', '2026-11-20'),
    at('Chair', 'comparing', '2026-11-10'),
    at('Shelf 10', 'archived', '2026-11-30'),
    at('Shelf 9', 'archived', '2026-08-01'),
  ]
  const names = (order: Parameters<typeof orderComparisons>[1]) => orderComparisons(list, order, 'en').map((x) => x.p.name)

  it('is last changed first by default', () => {
    expect(names('changed')).toEqual(['Shelf 10', 'Desk', 'Chair', 'Sofa', 'lamp', 'Bed', 'Shelf 9'])
  })
  it('puts the open ones first, or the decided ones, each group last changed first; the archive last', () => {
    expect(names('open')).toEqual(['Bed', 'Chair', 'lamp', 'Desk', 'Sofa', 'Shelf 10', 'Shelf 9'])
    expect(names('done')).toEqual(['Sofa', 'Desk', 'Chair', 'lamp', 'Bed', 'Shelf 10', 'Shelf 9'])
  })
  it('sorts names as people read them: case and numbers', () => {
    expect(names('name')).toEqual(['Bed', 'Chair', 'Desk', 'lamp', 'Sofa', 'Shelf 9', 'Shelf 10'])
  })
  it('leaves the list it was given as it was', () => {
    orderComparisons(list, 'name')
    expect(list[0].p.name).toBe('Sofa')
  })
})
